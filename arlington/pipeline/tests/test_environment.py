import hashlib,json,sys,unittest
from pathlib import Path
import shapely
ROOT=Path(__file__).resolve().parents[3];sys.path.insert(0,str(ROOT))
from cities import load,available
from arlington.environment.assemble import read,polygon,feature_lines,walkable,width_ft

class EnvironmentTests(unittest.TestCase):
    def test_profile_is_registered_and_preserves_other_city_origins(self):
        self.assertIn('arlington',available());c=load('arlington');self.assertEqual(c.grid.origin,(746000,2977000));self.assertEqual(c.town.town_id,10)
        self.assertNotEqual(load('medford').grid.origin,c.grid.origin)
        self.assertEqual(c.streetscape.snapshot,'arlington/pipeline/public/data/atlas.json.gz')
        self.assertNotIn('mapillary',c.streetscape.sources)
        for a in [c.town.parcel_archive,c.town.structure_archive,c.town.boundary_archive]:
            self.assertRegex(a.sha256,r'^[0-9a-f]{64}$')
            if (ROOT/a.path).exists():self.assertEqual(hashlib.sha256((ROOT/a.path).read_bytes()).hexdigest(),a.sha256)

    def test_no_inferred_walk_or_route_runs_through_native_buildings(self):
        snap=read(ROOT/'arlington/pipeline/public/data/atlas.json.gz')
        buildings=shapely.union_all([polygon(b['rings'])for b in snap['buildings']])
        walks=shapely.union_all([polygon([f['g']])for f in read(ROOT/'data/arlington/environment/sidewalks.json.gz')['features']])
        self.assertLess(walks.intersection(buildings).area,.01)
        routes=shapely.union_all([g for f in read(ROOT/'data/arlington/environment/walking.json.gz')['features']for g in feature_lines(f)])
        self.assertLess(routes.intersection(buildings).length,.01)

    def test_environment_roads_retain_original_coordinates_and_widths(self):
        original=read(ROOT/'data/arlington/streets/roads.json.gz')['features'];after=read(ROOT/'data/arlington/environment/roads.json.gz')['features']
        self.assertEqual(len(original),len(after))
        for a,b in zip(original,after):
            self.assertEqual(a['id'],b['id']);self.assertEqual(a['g'],b['g'])
            for k,v in a['tags'].items():self.assertEqual(b['tags'][k],v)
            if 'arlington:verge_ft'in b['tags']:self.assertTrue(.5<=b['tags']['arlington:verge_ft']<=4)

    def test_grade_access_and_width_parsing(self):
        for tags in [{'foot':'no'},{'access':'private'},{'bridge':'yes'},{'tunnel':'yes'},{'layer':'1'}]:self.assertFalse(walkable(tags))
        self.assertTrue(walkable({'highway':'cycleway','foot':'yes'}));self.assertEqual(width_ft('5 ft'),5);self.assertAlmostEqual(width_ft('1.5'),4.92125)
        self.assertAlmostEqual(width_ft('18.3',40,120),60.03925)

if __name__=='__main__':unittest.main()
