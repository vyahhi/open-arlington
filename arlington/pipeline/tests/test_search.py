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
from arlington.search.directory import search_admission,aliases,merge
from arlington.businesses.assemble import address_agrees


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

    def test_verified_roadside_points_require_a_unique_nearby_matching_address(self):
        self.parcels['parcels'][0].update(rings=[[[0,0,1000,0,1000,1000,0,1000]]],use_codes=['325'])
        self.boundary=shapely.box(0,0,200,200)
        self.rows[0]['geometry']=shapely.Point(120,20).wkb_hex;self.save()
        self.assertEqual(self.run_import()[0]['parcel'],'native')
        self.rows[0]['geometry']=shapely.Point(180,20).wkb_hex;self.save()
        with self.assertRaisesRegex(ValueError,'unambiguous native parcel'):self.run_import()


class CoveragePolicyTests(unittest.TestCase):
    def test_navigation_evidence_is_distinct_from_a_confidence_only_cutoff(self):
        public={'nonresidential':True,'residential':False,'address_match':True,'contradictory_address':False}
        self.assertEqual(search_admission(.95,None,public),'high-confidence-public-location')
        self.assertEqual(search_admission(.8,'open',public),'address-corroborated')
        self.assertEqual(search_admission(.8,None,public),'insufficient-confidence-or-corroboration')
        self.assertEqual(search_admission(.8,None,public,True),'address-corroborated')
        self.assertEqual(search_admission(.5,'open',public),'insufficient-confidence-or-corroboration')
        self.assertEqual(search_admission(.99,'permanently_closed',public),'closed')
        self.assertEqual(search_admission(.99,'open',{**public,'residential':True}),'residential-location')
        self.assertEqual(search_admission(.95,'open',{**public,'address_match':False,'contradictory_address':True}),'insufficient-location-evidence')

    def test_address_units_and_long_street_names_keep_number_safety(self):
        self.assertTrue(address_agrees('13A Medford Street #6','13 MEDFORD ST'))
        self.assertTrue(address_agrees('85 Park Avenue Extension','85 PARK AVE EXT'))
        self.assertTrue(address_agrees('12 Mill Brook Drive','12 MILL BROOK DR'))
        self.assertFalse(address_agrees('14 Mill Brook Drive','12 MILL BROOK DR'))

    def test_aliases_expand_only_source_acronyms_and_location_variants(self):
        values=aliases('Russian School of Mathematics (RSM)')
        self.assertIn('RSM Arlington',values)
        self.assertTrue(any('Math' in v for v in values))
        self.assertNotIn('LKA',aliases('Little Kids Academy'))

    def record(self,name,address,xy,id,quality='mapped-place',category='cafe'):
        source={'provider':'OpenStreetMap','id':id,'url':'https://www.openstreetmap.org/'+id}
        return {'id':id,'name':name,'aliases':[],'address':address,'xy':xy,'parcel':'lot',
            'source':source,'sources':[source],'quality':quality,'category':category,'business':None}

    def test_branches_and_current_school_points_are_not_collapsed_or_relocated(self):
        first=self.record('Example Cafe','10 MASS AVE',[0,0],'node/1')
        branches=[first]
        merge(branches,self.record('Example Cafe','12 MASS AVE',[30,0],'node/2'))
        self.assertEqual(len(branches),2)
        school=self.record('Hardy School','52 Lake St',[100,100],'school/1','authoritative-school','school')
        entity,reason=merge([school],self.record('Hardy Elementary School','180 Mountain Ave',[1000,1000],'node/3',category='school'))
        self.assertEqual(reason,'school-location-conflict')
        self.assertEqual(entity['xy'],[100,100]);self.assertEqual(entity['address'],'52 Lake St')


if __name__=='__main__':unittest.main()
