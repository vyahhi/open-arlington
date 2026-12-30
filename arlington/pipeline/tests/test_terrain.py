import sys
import unittest
from pathlib import Path
import numpy as np

ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT))
from arlington.terrain.assemble import CITY,OUT,cached_raster,raster_sample,legacy_grid,read,surface


class TerrainTests(unittest.TestCase):
    def test_pixel_centres_recover_cached_samples_without_aspect_stretch(self):
        values,source=cached_raster()
        r=CITY.terrain.raster
        west,south,east,north=r['bbox']
        for row,col in [(0,0),(1024,1024),(120,817),(512,512)]:
            x=west+(col+.5)*(east-west)/r['cols']-CITY.grid.origin[0]
            y=north-(row+.5)*(north-south)/r['rows']-CITY.grid.origin[1]
            self.assertAlmostEqual(float(raster_sample(values,x,y)),values[row,col],places=7)
        self.assertIn('adjustAspectRatio=false',source['url'])

    def test_building_anchor_reproduces_the_previous_display_grid(self):
        snapshot=read(ROOT/CITY.streetscape.snapshot)
        self.assertEqual(read(OUT/'layers/terrain-anchor.json'),legacy_grid(snapshot['terrain']))

    def test_fine_grid_and_report_preserve_source_identity_and_registration(self):
        data=read(OUT/'layers/terrain.json');g=data['grid']
        self.assertEqual(g['step'],25);self.assertEqual(g['west']%25,0);self.assertEqual(g['north']%25,0)
        self.assertEqual(np.asarray(data['values']).shape,(g['rows'],g['cols']))
        values,_=cached_raster()
        for row,col in [(100,200),(410,600),(1,1)]:
            x=g['west']+col*25;y=g['north']-row*25
            self.assertLessEqual(abs(data['values'][row][col]/10-float(raster_sample(values,x,y))),.051)
            self.assertAlmostEqual(float(surface(data,x,y)),data['values'][row][col]/10,places=6)
        report=read(OUT/'terrain/report.json')
        self.assertLess(report['reference_check']['max_abs_ft'],1.1)
        self.assertEqual(report['source_sha256'],CITY.terrain.raster['sha256'])


if __name__=='__main__':unittest.main()
