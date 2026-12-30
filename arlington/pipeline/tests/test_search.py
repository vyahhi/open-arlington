import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

import shapely

ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT))
from arlington.search.assemble import verified_places


class VerifiedSearchTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.cache=Path(self.tmp.name)
        self.rows=[{'id':'campus','names':{'primary':'Math School'},'confidence':.77,
            'operating_status':None,'version':1,'geometry':shapely.Point(20,20).wkb_hex,
            'taxonomy':{'primary':'education'},'addresses':[{'freeform':'50 Mill St','country':'US','locality':'Arlington'}],
            'sources':[{'dataset':'Foursquare','license':'Apache-2.0','update_time':'2026-11-16'}],
            'email':'private@example.invalid','staff':'not a public output'}]
        self.config={'checked':'2026-12-30','overture_release':'test-release','records':[
            {'overture':'campus','name':'Math School','aliases':['MS Arlington'],'category':'tutoring_service',
             'address':'50 Mill Street','source':'https://example.invalid/arlington','note':'Verified name/address only.'}]}
        self.parcels={'parcels':[{'id':'native','address':'30-50 MILL ST'}]}
        self.boundary=shapely.box(0,0,100,100)
        self.tree=shapely.STRtree([self.boundary])
        self.save()

    def save(self):
        raw=json.dumps(self.rows).encode()
        (self.cache/'overture-places.json').write_bytes(raw)
        self.config['overture_sha256']=hashlib.sha256(raw).hexdigest()
        (self.cache/'overture-places.source.json').write_text(json.dumps({
            'sha256':self.config['overture_sha256'],'release':self.config['overture_release']}))

    def run_import(self,config=None):
        return verified_places(self.cache,config or self.config,self.parcels,self.boundary,self.tree,shapely.Point)

    def test_explicit_verification_retains_low_confidence_and_excludes_private_fields(self):
        record=self.run_import()[0]
        self.assertEqual(record['source']['confidence'],.77)
        self.assertEqual(record['parcel'],'native')
        self.assertEqual(record['source']['licenses'],['Apache-2.0'])
        self.assertNotIn('private@example.invalid',json.dumps(record))
        self.assertNotIn('not a public output',json.dumps(record))

    def test_other_records_are_not_automatically_admitted(self):
        self.rows.append({**self.rows[0],'id':'unverified'})
        self.save()
        self.assertEqual([r['source']['id'] for r in self.run_import()],['campus'])

    def test_operator_and_native_addresses_must_agree_and_closed_records_stay_out(self):
        config=copy.deepcopy(self.config);config['records'][0]['address']='51 Mill Street'
        with self.assertRaisesRegex(ValueError,'addresses disagree'):self.run_import(config)
        self.parcels['parcels'][0]['address']='60 MILL ST'
        with self.assertRaisesRegex(ValueError,'parcel address disagree'):self.run_import()
        self.parcels['parcels'][0]['address']='30-50 MILL ST'
        self.rows[0]['operating_status']='permanently_closed';self.save()
        with self.assertRaisesRegex(ValueError,'reported closed'):self.run_import()

    def test_changed_cache_requires_reverification(self):
        with (self.cache/'overture-places.json').open('ab') as file:file.write(b' ')
        with self.assertRaisesRegex(ValueError,'Reverify'):self.run_import()


if __name__=='__main__':unittest.main()
