import gzip
import importlib.util
import json
from pathlib import Path
import sys
import unittest
import shapely
from shapely.geometry import LineString

ROOT=Path(__file__).resolve().parents[3]
folder=ROOT/'arlington/streets'
# Existing assembler tests also use a module called fetch. Load this dependency
# under its own name rather than accidentally inheriting their module cache.
spec=importlib.util.spec_from_file_location('street_fetch',folder/'fetch.py')
fetch=importlib.util.module_from_spec(spec);spec.loader.exec_module(fetch)
old=sys.modules.get('fetch');sys.modules['fetch']=fetch
spec=importlib.util.spec_from_file_location('street_assembler',folder/'assemble.py')
streets=importlib.util.module_from_spec(spec);spec.loader.exec_module(streets)
if old is None:sys.modules.pop('fetch',None)
else:sys.modules['fetch']=old


def load(path):
    raw=(ROOT/path).read_bytes();return json.loads(gzip.decompress(raw) if str(path).endswith('.gz') else raw)


class StreetMatchingTests(unittest.TestCase):
    def test_left_and_right_reverse_with_opposing_source_direction(self):
        line=LineString([(0,0),(100,0)])
        r={'OBJECTID':1,'Surface_Wd':26,'LT_Sidewalk':4,'RT_Sidewalk':0}
        segments=[{'line':line,'u':(1,0),'record':r,'names':{'FREEMAN ST'}}]
        tree=shapely.STRtree([line])
        self.assertEqual(streets.nearest_match(LineString([(10,2),(90,2)]),'FREEMAN ST',segments,tree)[2],(4,0))
        self.assertEqual(streets.nearest_match(LineString([(90,2),(10,2)]),'FREEMAN ST',segments,tree)[2],(0,4))
        self.assertIsNone(streets.nearest_match(LineString([(10,2),(90,2)]),'OTHER ST',segments,tree))
        self.assertIsNone(streets.nearest_match(LineString([(10,30),(90,30)]),'FREEMAN ST',segments,tree))

    def test_ambiguous_parallel_profiles_are_withheld(self):
        a,b=LineString([(0,0),(100,0)]),LineString([(0,2),(100,2)])
        segments=[{'line':line,'u':(1,0),'record':{'OBJECTID':i,'Surface_Wd':width,'LT_Sidewalk':4,'RT_Sidewalk':0},'names':{'MASS AVE'}} for i,line,width in [(1,a,26),(2,b,40)]]
        self.assertIsNone(streets.nearest_match(LineString([(10,1),(90,1)]),'MASS AVE',segments,shapely.STRtree([a,b])))

    def test_published_walks_do_not_cover_native_buildings(self):
        snap=load('arlington/pipeline/public/data/atlas.json.gz')
        buildings=shapely.union_all([streets.polygon(b['rings']) for b in snap['buildings']])
        walks=shapely.union_all([streets.polygon([r['g']]) for r in load('data/arlington/streets/sidewalks.json.gz')['features']])
        self.assertLess(walks.intersection(buildings).area,.01)

    def test_source_allowlists_and_terms_are_preserved(self):
        report=load('data/arlington/streets/report.json')
        for name,fields in fetch.FIELDS.items():
            self.assertEqual(set(report['sources'][name]['fields']),set(fields))
            self.assertEqual(report['sources'][name]['copyright'],'')
        for r in load('data/arlington/streets/profiles.json')['records']:
            self.assertEqual(set(r),set(fetch.FIELDS['Arlington_Roads']))
        notice=(ROOT/'data/arlington/streets/NOTICE.txt').read_text()
        self.assertIn('not a CC0',notice);self.assertIn('ODbL',notice)


if __name__=='__main__':unittest.main()
