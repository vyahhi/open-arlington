import sys,unittest
from pathlib import Path
import numpy as np
import shapely
ROOT=Path(__file__).resolve().parents[3];sys.path.insert(0,str(ROOT))
from arlington.aerial.assemble import spectral,connected_parts,read,polygon,CITY,OUT,town_exclusions

class AerialTests(unittest.TestCase):
    def test_rgbir_rejects_darkness_vegetation_saturation_and_unknown(self):
        # Neutral asphalt; live foliage; deep shadow; red soil; clipped; nodata.
        pixels=np.array([[95,60,15,130,254,0],[96,85,16,80,254,0],[98,45,17,60,254,0],[100,165,20,150,254,0]],dtype=np.uint8)[:,None,:]
        hard,veg,valid,ndvi=spectral(pixels)
        self.assertEqual(hard.tolist(),[[True,False,False,False,False,False]])
        self.assertTrue(veg[0,1]);self.assertFalse(valid[0,4]);self.assertFalse(valid[0,5])
        occupied=np.zeros((12,12),bool);occupied[3:9,3:9]=True
        clean,wide,narrow=connected_parts(np.ones((12,12),bool),occupied,np.ones((12,12),bool))
        self.assertFalse(clean[5,5]);self.assertFalse(wide[5,5]);self.assertFalse(narrow[5,5])

    def test_all_paving_retains_native_parcels_and_excludes_buildings_and_sidewalks(self):
        snap=read(ROOT/CITY.streetscape.snapshot);parcels={p['id']:polygon(p['rings'])for p in snap['parcels']}
        buildings=[polygon(b['rings'])for b in snap['buildings']];bt=shapely.STRtree(buildings)
        town=town_exclusions();xt=shapely.STRtree(town)
        walks=[polygon([f['g']])for f in read(ROOT/CITY.streetscape.out/'sidewalks.json.gz')['features']];wt=shapely.STRtree(walks)
        count=0
        for name in ['driveways','paths']:
            for f in read(OUT/(name+'.json.gz'))['features']:
                g=polygon([f['g']]);self.assertTrue(g.is_valid);self.assertGreater(g.area,0)
                self.assertLess(g.difference(parcels[f['p']['parcel']].buffer(.08)).area,.1)
                for i in bt.query(g):self.assertLess(g.intersection(buildings[int(i)]).area,.1)
                for i in xt.query(g):self.assertLess(g.intersection(town[int(i)]).area,.1)
                for i in wt.query(g):self.assertLess(g.intersection(walks[int(i)]).area,.1)
                count+=1
        self.assertGreater(count,1000)

if __name__=='__main__':unittest.main()
