import importlib.util
import json
from pathlib import Path
import sys
import unittest
import shapely
from shapely.geometry import Point,box

ROOT=Path(__file__).resolve().parents[3];folder=ROOT/'arlington/openings'
spec=importlib.util.spec_from_file_location('opening_fetch',folder/'fetch.py');fetch=importlib.util.module_from_spec(spec);spec.loader.exec_module(fetch)
old=sys.modules.get('fetch');sys.modules['fetch']=fetch
spec=importlib.util.spec_from_file_location('opening_assembler',folder/'assemble.py');opening=importlib.util.module_from_spec(spec);spec.loader.exec_module(opening)
if old is None:sys.modules.pop('fetch',None)
else:sys.modules['fetch']=old


class OpeningMatchingTests(unittest.TestCase):
    def test_entrances_require_a_nearby_unambiguous_native_wall(self):
        buildings=[box(0,0,20,30),box(25,0,45,30)];tree=shapely.STRtree(buildings)
        chosen,error=opening.choose_building(Point(-2,10),buildings,tree)
        self.assertEqual(chosen,(2,0));self.assertIsNone(error)
        self.assertEqual(opening.choose_building(Point(22.5,10),buildings,tree)[1],'ambiguous-neighbor-buildings')
        self.assertEqual(opening.choose_building(Point(-20,10),buildings,tree)[1],'no-native-wall-within-10ft')

    def test_published_facts_exclude_identity_and_contact_fields(self):
        data=json.loads((ROOT/'data/arlington/openings/catalogue.json').read_text())
        self.assertEqual(data['counts']['matched-entrances'],28)
        for r in data['entrances']:
            self.assertEqual(set(r),{'id','row','structure','point','wall_offset_ft','tags','source','as_of','license'})
            self.assertLessEqual(set(r['tags']),opening.FIELDS)
        self.assertEqual(data['source_audit']['mapped_window_records'],0)
        notice=(ROOT/'data/arlington/openings/NOTICE.txt').read_text();self.assertIn('ODbL',notice);self.assertIn('not window/door elevations',notice)


if __name__=='__main__':unittest.main()
