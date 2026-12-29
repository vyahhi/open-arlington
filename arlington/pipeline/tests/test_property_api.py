"""No paid/live API calls: budget, privacy and native-building matching checks."""
import gzip
import io
import json
from pathlib import Path
import stat
import sys
import tempfile
import unittest
import urllib.error
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from arlington.property_api import rentcast as api


class PropertyApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import pyproj
        snapshot = json.loads(gzip.decompress((api.ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
        catalogue = json.loads((api.ROOT/'data/arlington/assessor/catalogue.json').read_text())
        b = next(b for b in catalogue['buildings'] if not b[7])
        p = next(p for p in snapshot['parcels'] if p['id'] == b[2])
        lon, lat = pyproj.Transformer.from_crs(api.CITY.grid.crs, 4326, always_xy=True).transform(
            p['xy'][0]+api.CITY.grid.origin[0], p['xy'][1]+api.CITY.grid.origin[1])
        cls.structure = b[1]
        cls.other_address = next(v['address'] for v in snapshot['parcels'] if v['address'] and v['address'] != p['address'])
        cls.record = {'id': 'synthetic-property-record', 'addressLine1': p['address'], 'city': 'Arlington',
                      'state': 'MA', 'latitude': lat, 'longitude': lon, 'assessorID': p['map_id'],
                      'propertyType': 'Single Family', 'features': {'exteriorType': 'Vinyl Siding', 'floorCount': 2}}

    def sample(self, rows):
        return {'retrieved': '2026-12-29T00:00:00Z', 'query': {'city': 'Arlington', 'state': 'MA'},
                'total_count': None, 'records': rows}

    def test_sanitizer_discards_contacts_owners_prices_photos_and_unknown_features(self):
        record = {**self.record, 'owner': {'names': ['DO NOT RETAIN']}, 'lastSalePrice': 999999,
                  'photos': ['https://invalid.example/photo.jpg'], 'email': 'private@example.invalid',
                  'features': {'exteriorType': 'Vinyl', 'floorCount': True, 'ownerNotes': 'DO NOT RETAIN'}}
        cleaned = api.sanitize(record)
        self.assertIsNone(cleaned['features']['floorCount'])
        self.assertNotIn('DO NOT RETAIN', json.dumps(cleaned))
        self.assertNotIn('999999', json.dumps(cleaned))
        self.assertNotIn('private@example.invalid', json.dumps(cleaned))
        self.assertNotIn('photos', cleaned)

    def test_frame_and_unspecified_wood_are_not_siding(self):
        for value in ['Frame', 'Wood Frame', 'Frame Siding', 'Wood', 'Combination', None]:
            self.assertIsNone(api.cladding(value))
        self.assertEqual(api.cladding('Vinyl Siding'), api.cladding('Vinyl'))
        self.assertEqual(api.cladding('Wood Siding'), api.cladding('Clapboard'))
        self.assertNotEqual(api.cladding('Brick'), api.cladding('Brick Veneer'))

    def test_only_unique_native_whole_building_receives_candidate_and_nothing_is_applied(self):
        report = api.audit(self.sample([self.record]))
        self.assertEqual(report['counts']['matched_whole_buildings'], 1)
        self.assertEqual(report['matches'][0]['structure'], self.structure)
        self.assertEqual(report['matches'][0]['identity'], 'apn-and-parcel-point')
        self.assertFalse(report['matches'][0]['applied_to_renderer'])
        self.assertFalse(report['representative_town_sample'])
        fallback = api.audit(self.sample([{**self.record, 'assessorID': None}]))
        self.assertEqual(fallback['matches'][0]['identity'], 'site-address-and-parcel-point')

    def test_units_conflicting_identity_outside_locations_and_duplicate_buildings_are_withheld(self):
        for change in [{'propertyType': 'Condo'}, {'addressLine2': 'Unit 1'},
                       {'latitude': 0, 'longitude': 0}, {'city': 'Cambridge'},
                       {'latitude': None}, {'addressLine1': '999999 UNKNOWN STREET'}]:
            report = api.audit(self.sample([{**self.record, **change}]))
            # An APN plus a contained point is sufficient even if an address is
            # absent from our address index. A different known parcel conflicts.
            if 'addressLine1' in change:
                self.assertEqual(report['counts'].get('matched_whole_buildings'), 1)
            else:
                self.assertEqual(report['counts'].get('matched_whole_buildings', 0), 0)
        report = api.audit(self.sample([self.record, {**self.record, 'features': {'exteriorType': 'Brick'}}]))
        self.assertEqual(report['withheld']['duplicate-building-record-withheld'], 2)
        self.assertEqual(report['matches'], [])
        conflict = api.audit(self.sample([{**self.record, 'addressLine1': self.other_address}]))
        self.assertEqual(conflict['withheld']['apn-address-conflict'], 1)

    def test_budget_persists_across_calls_and_missing_quota_reserves_nothing(self):
        with tempfile.TemporaryDirectory() as folder:
            cache = Path(folder)
            with self.assertRaises(ValueError):
                api.reserve_attempt(cache, None, {})
            self.assertFalse((cache/'usage.json').exists())
            for _ in range(5):
                api.reserve_attempt(cache, 50, {'city': 'Arlington'})
            with self.assertRaisesRegex(ValueError, 'ceiling'):
                api.reserve_attempt(cache, 50, {})
            self.assertEqual(len(json.loads((cache/'usage.json').read_text())['attempts']), 5)
            self.assertEqual(stat.S_IMODE((cache/'usage.json').stat().st_mode), 0o600)

    def test_one_request_is_cached_without_secret_or_raw_data_and_cache_reuse_is_free(self):
        response = io.BytesIO(json.dumps([{**self.record, 'owner': 'DO NOT RETAIN'}]).encode())
        response.headers = {'X-Total-Count': '12345'}
        with tempfile.TemporaryDirectory() as folder, patch.object(api, 'credential', return_value='synthetic-key'), \
                patch.object(api.urllib.request, 'build_opener') as opener:
            opener.return_value.open.return_value = response
            sample, path = api.fetch_sample(Path(folder), 500, 0, 50)
            again, _ = api.fetch_sample(Path(folder), 500, 0, None)
            self.assertEqual(again, sample)
            self.assertEqual(sample['total_count'], 12345)
            opener.return_value.open.assert_called_once()
            self.assertNotIn('DO NOT RETAIN', path.read_text())
            self.assertNotIn('synthetic-key', path.read_text())
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)

    def test_smaller_verified_quota_cannot_be_expanded_by_repeating_the_command(self):
        with tempfile.TemporaryDirectory() as folder:
            cache = Path(folder)
            api.reserve_attempt(cache, 1, {})
            with self.assertRaisesRegex(ValueError, 'ceiling'):
                api.reserve_attempt(cache, 50, {})

    def test_credential_file_is_private_and_redirects_never_forward_the_key(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(api.os.environ, {'RENTCAST_API_KEY': ''}), \
                patch.object(api, 'KEY_FILE', Path(folder)/'key'):
            api.KEY_FILE.write_text('synthetic-key')
            api.KEY_FILE.chmod(0o644)
            with self.assertRaisesRegex(ValueError, '0600'):
                api.credential()
            api.KEY_FILE.chmod(0o600)
            self.assertEqual(api.credential(), 'synthetic-key')
        self.assertIsNone(api.NoRedirect().redirect_request(None, None, 302, '', {}, 'https://other.invalid'))

    def test_access_refusal_stops_without_retry_or_logging_sensitive_body(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(api, 'credential', return_value='synthetic-key'), \
                patch.object(api.urllib.request, 'build_opener') as opener:
            opener.return_value.open.side_effect = urllib.error.HTTPError(api.ENDPOINT, 403, 'secret body', {}, None)
            with self.assertRaisesRegex(ValueError, 'HTTP 403') as error:
                api.fetch_sample(Path(folder), 500, 0, 50)
            self.assertNotIn('secret body', str(error.exception))
            opener.return_value.open.assert_called_once()
            self.assertEqual(len(json.loads((Path(folder)/'usage.json').read_text())['attempts']), 1)
            self.assertEqual(list(Path(folder).glob('sample-*.json')), [])


if __name__ == '__main__':
    unittest.main()
