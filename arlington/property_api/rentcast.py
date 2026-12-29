"""Capped RentCast exterior-data pilot; never imported by the public viewer.

Default operation is offline. --fetch makes at most ONE request, requires a
verified free quota, and has a persistent five-attempt pilot ceiling. Responses
are allowlisted in memory before writing; no owners, transactions or photos.
"""
import argparse
from collections import Counter, defaultdict
import datetime
import fcntl
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from cities import load

CITY = load('arlington')
CACHE = Path.home()/'Library/Caches/open-arlington/property-api/rentcast'
KEY_FILE = Path.home()/'Library/Application Support/Open Arlington/rentcast-api-key'
ENDPOINT = 'https://api.rentcast.io/v1/properties'
TERMS = 'https://www.rentcast.io/terms-api'
FEATURES = ('architectureType', 'exteriorType', 'floorCount', 'foundationType', 'garageType')
STRINGS = ('id', 'addressLine1', 'addressLine2', 'city', 'state', 'zipCode', 'assessorID', 'propertyType')
PILOT_ATTEMPTS = 5


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def text(value):
    return ' '.join(value.split())[:200] if isinstance(value, str) else None


def number(value, low, high):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and low <= value <= high else None


def sanitize(record):
    out = {k: text(record.get(k)) for k in STRINGS}
    out.update(latitude=number(record.get('latitude'), -90, 90),
               longitude=number(record.get('longitude'), -180, 180),
               yearBuilt=number(record.get('yearBuilt'), 1500, 2100))
    source = record.get('features') or {}
    if not isinstance(source, dict):
        raise ValueError('Unexpected property features schema')
    out['features'] = {k: number(source.get(k), 1, 100) if k == 'floorCount' else text(source.get(k)) for k in FEATURES}
    return out


def private_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, name = tempfile.mkstemp(dir=path.parent, prefix='.property-api-')
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(data, f, indent=2, allow_nan=False)
            f.write('\n')
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def credential():
    value = os.environ.get('RENTCAST_API_KEY', '').strip()
    if not value and KEY_FILE.exists():
        if KEY_FILE.stat().st_mode & 0o077:
            raise ValueError('RentCast credential must have owner-only permissions (0600)')
        value = KEY_FILE.read_text().strip()
    if not value:
        raise ValueError('RentCast credential missing; sign in and save the approved key privately first')
    return value


def reserve_attempt(cache, free_remaining, query):
    if free_remaining is None or free_remaining < 1:
        raise ValueError('Verify remaining FREE requests in the API dashboard, then pass --free-calls-remaining N')
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    lock = cache/'pilot.lock'
    fd = os.open(lock, os.O_CREAT | os.O_RDWR, 0o600)
    with os.fdopen(fd, 'w') as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        path = cache/'usage.json'
        data = json.loads(path.read_text()) if path.exists() else {'attempts': [], 'ceiling': min(PILOT_ATTEMPTS, free_remaining)}
        data['ceiling'] = min(data.get('ceiling', PILOT_ATTEMPTS), len(data['attempts'])+free_remaining)
        if len(data['attempts']) >= data['ceiling']:
            raise ValueError('Pilot request ceiling reached; no further API calls')
        # Reserve BEFORE the network call. Timeouts/errors consume the local
        # budget too: a timed-out request may have been billed by the provider.
        data['attempts'].append({'started': now(), 'query': query})
        private_write(path, data)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Never forward the API key to another origin.


def fetch_sample(cache, limit, offset, free_remaining):
    if not 1 <= limit <= 500 or offset < 0:
        raise ValueError('Invalid sample limit or offset; no API call made')
    query = {'city': 'Arlington', 'state': 'MA', 'limit': limit, 'offset': offset, 'includeTotalCount': 'true'}
    digest = hashlib.sha256(json.dumps(query, sort_keys=True).encode()).hexdigest()[:16]
    path = cache/f'sample-{digest}.json'
    if path.exists():
        return json.loads(path.read_text()), path
    key = credential()
    reserve_attempt(cache, free_remaining, query)
    req = urllib.request.Request(ENDPOINT+'?'+urllib.parse.urlencode(query),
                                 headers={'X-Api-Key': key, 'Accept': 'application/json'})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=45) as response:
            raw = response.read(32*1024*1024+1)
            if len(raw) > 32*1024*1024:
                raise ValueError('Oversized API response; stopped without saving raw data')
            rows = json.loads(raw)
            total = response.headers.get('X-Total-Count')
    except urllib.error.HTTPError as exc:
        raise ValueError(f'RentCast HTTP {exc.code}; stopped without retrying or logging the response') from None
    except (urllib.error.URLError, TimeoutError):
        raise ValueError('RentCast connection failed; stopped without retrying') from None
    if not isinstance(rows, list) or len(rows) > limit or any(not isinstance(r, dict) for r in rows):
        raise ValueError('Unexpected API schema; stopped without saving raw data')
    result = {'schema': 1, 'provider': 'RentCast', 'endpoint': ENDPOINT, 'terms': TERMS,
              'retrieved': now(), 'query': query, 'total_count': int(total) if total and total.isdigit() else None,
              'records': [sanitize(r) for r in rows]}
    private_write(path, result)
    return result, path


def norm(value):
    words = re.sub(r'[^A-Z0-9 ]', ' ', str(value or '').upper()).split()
    aliases = {'MASSACHUSETTS': 'MASS', 'AVENUE': 'AVE', 'STREET': 'ST', 'ROAD': 'RD', 'COURT': 'CT',
               'DRIVE': 'DR', 'LANE': 'LN', 'PLACE': 'PL', 'TERRACE': 'TER', 'BOULEVARD': 'BLVD'}
    return ' '.join(aliases.get(w, w) for w in words)


def apn(value):
    # Only punctuation/case equivalence; never guess missing leading zeroes,
    # condo unit identifiers or a vendor's undocumented APN representation.
    return re.sub('[^A-Z0-9]', '', str(value or '').upper())


def cladding(value):
    return {'VINYL': 'vinyl', 'VINYL SIDING': 'vinyl', 'ALUMINUM': 'aluminum', 'ALUMINUM SIDING': 'aluminum',
            'ALUMINUM LAP': 'aluminum', 'WOOD SIDING': 'wood siding', 'CLAPBOARD': 'wood siding',
            'WOOD SHINGLE': 'wood shingle', 'BRICK': 'brick', 'BRICK VENEER': 'brick veneer',
            'STONE': 'stone', 'STONE VENEER': 'stone veneer', 'STUCCO': 'stucco',
            'ASBESTOS SHINGLE': 'asbestos shingle', 'BOARD BATTEN': 'board and batten'}.get(norm(value))


def audit(sample):
    import pyproj
    import shapely
    from shapely.geometry import Point, Polygon
    snap = json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    catalogue = json.loads((ROOT/'data/arlington/assessor/catalogue.json').read_text())
    parcels = snap['parcels']
    def polygon(rings):
        return shapely.make_valid(shapely.union_all([Polygon([(r[i]/10, r[i+1]/10) for i in range(0, len(r), 2)],
            [[(h[i]/10, h[i+1]/10) for i in range(0, len(h), 2)] for h in holes]) for r, *holes in rings]))
    geometry = [polygon(p['rings']) for p in parcels]
    tree = shapely.STRtree(geometry)
    by_apn, by_address = defaultdict(set), defaultdict(set)
    for i, p in enumerate(parcels):
        if p['map_id']:
            by_apn[apn(p['map_id'])].add(i)
        for address in [p['address'], *p['addresses']]:
            if address:
                by_address[norm(address)].add(i)
    main = {b[2]: b for b in catalogue['buildings']}
    rich = {r['row']: r['facts'] for r in catalogue['exteriors']}
    transform = pyproj.Transformer.from_crs(4326, CITY.grid.crs, always_xy=True)
    counts, fields, matched_fields, materials, reasons = Counter(), Counter(), Counter(), Counter(), Counter()
    details, pending = [], defaultdict(list)
    for source in sample['records']:
        r = sanitize(source)
        counts['records'] += 1
        fields.update(k for k, v in r['features'].items() if v is not None)
        if norm(r['city']) != 'ARLINGTON' or norm(r['state']) != 'MA':
            reasons['outside-city-state'] += 1; continue
        if r['addressLine2'] or r['propertyType'] == 'Condo' or re.search(r'#|\b(?:apt|unit|suite)\b', r['addressLine1'] or '', re.I):
            reasons['unit-record-not-whole-building'] += 1; continue
        address_set = by_address.get(norm(r['addressLine1']), set())
        apn_set = by_apn.get(apn(r['assessorID']), set()) if r['assessorID'] else set()
        spatial = set()
        if r['latitude'] is not None and r['longitude'] is not None:
            x, y = transform.transform(r['longitude'], r['latitude'])
            spatial = set(map(int, tree.query(Point(x-CITY.grid.origin[0], y-CITY.grid.origin[1]), predicate='intersects')))
        # Require two independent identity signals and a unique native parcel.
        candidates = (apn_set & spatial) if apn_set else (address_set & spatial)
        if apn_set and address_set and apn_set.isdisjoint(address_set):
            reasons['apn-address-conflict'] += 1; continue
        if len(candidates) != 1:
            reasons['missing-or-ambiguous-parcel-evidence'] += 1; continue
        p = parcels[next(iter(candidates))]
        b = main.get(p['id'])
        if not b or b[7]:
            reasons['no-unambiguous-whole-building'] += 1; continue
        pending[b[1]].append((r, p, b, bool(apn_set)))
    for group in pending.values():
        if len(group) != 1:
            reasons['duplicate-building-record-withheld'] += len(group); continue
        r, p, b, matched_apn = group[0]
        counts['matched_whole_buildings'] += 1
        matched_fields.update(k for k, v in r['features'].items() if v is not None)
        material = cladding(r['features']['exteriorType'])
        prior = rich.get(b[0], {})
        if prior:
            counts['matched_with_rich_assessor_exterior'] += 1
        if material:
            materials[material] += 1
            if not prior.get('siding'):
                counts['potential_new_cladding_records'] += 1
            elif cladding(prior['siding']) == material:
                counts['cladding_agrees_with_rich_assessor'] += 1
            else:
                counts['cladding_difference_requires_review'] += 1
        elif r['features']['exteriorType']:
            counts['ambiguous_or_unsupported_exterior_withheld'] += 1
        details.append({'provider_id': r['id'], 'structure': b[1], 'row': b[0], 'loc_id': p['id'],
                        'identity': 'apn-and-parcel-point' if matched_apn else 'site-address-and-parcel-point',
                        'features': r['features'], 'cladding_candidate': material,
                        'existing_siding': prior.get('siding'), 'applied_to_renderer': False})
    return {'schema': 1, 'provider': 'RentCast', 'retrieved': sample['retrieved'], 'terms': TERMS,
            'sample_query': sample['query'], 'provider_total_count': sample['total_count'],
            'representative_town_sample': False, 'counts': dict(counts), 'withheld': dict(reasons),
            'fields_present': dict(fields), 'matched_fields_present': dict(matched_fields),
            'cladding_candidates': dict(materials), 'matches': details,
            'limits': ['One paginated batch; not a random or complete town survey.',
                       'No documented paint, exact window/door layout or porch geometry fields.',
                       'Frame, Wood Frame and generic Wood do not establish siding.',
                       'No appearance, floors, footprints or roofs have been changed.']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--cache', type=Path, default=CACHE)
    parser.add_argument('--limit', type=int, default=500, choices=range(1, 501), metavar='1..500')
    parser.add_argument('--offset', type=int, default=0)
    parser.add_argument('--free-calls-remaining', type=int)
    parser.add_argument('--sample', type=Path, help='Audit an existing sanitized sample offline')
    args = parser.parse_args()
    if args.offset < 0:
        parser.error('offset must be nonnegative')
    if args.fetch:
        sample, path = fetch_sample(args.cache, args.limit, args.offset, args.free_calls_remaining)
    elif args.sample:
        path = args.sample
        sample = json.loads(path.read_text())
    else:
        print('Offline by default. Sign in at https://app.rentcast.io/app/api, then use --fetch with verified free quota.')
        return
    report = audit(sample)
    target = path.with_name(path.stem+'-audit.json')
    private_write(target, report)
    print(json.dumps({'sample': str(path), 'audit': str(target), 'counts': report['counts'],
                      'fields_present': report['fields_present'], 'withheld': report['withheld']}, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as exc:
        raise SystemExit(str(exc)) from None
