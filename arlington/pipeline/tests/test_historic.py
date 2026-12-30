import gzip
import json
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[3]))
from arlington.historic.assemble import norm,style_family,polygon,ROOT
from shapely.geometry import Point

class HistoricTests(unittest.TestCase):
    def test_unknown_and_conflicting_historical_styles_are_withheld(self):
        for value in ['', 'No style;', 'Not researched;', 'Colonial Revival; Queen Anne;',
                      'Altered beyond recognition; Craftsman;', 'English Revival;', 'Craftsman;']:
            self.assertIsNone(style_family(value))
        self.assertEqual(style_family('Colonial Revival; Garrison Colonial;'),'colonial')
        self.assertEqual(style_family('Greek Revival; Classical Revival;'),'greek')
        self.assertEqual(style_family('Second Empire;'),'italianate')

    def test_joins_agree_with_native_addresses_parcels_and_main_building_points(self):
        doc=json.loads((ROOT/'data/arlington/historic/catalogue.json').read_text())
        snap=json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
        parcels={p['id']:p for p in snap['parcels']}
        for r in doc['records']:
            parcel=parcels[r['loc_id']];p=Point(*r['source_point'])
            self.assertIn(norm(r['address']),{norm(v) for v in [parcel['address'],*parcel['addresses']]})
            self.assertLessEqual(polygon(parcel['rings']).distance(p),.02)
            self.assertLessEqual(polygon(snap['buildings'][r['row']-1]['rings']).distance(p),30.02)
            self.assertEqual(style_family(r['architectural_style']),r['family'])

if __name__=='__main__':unittest.main()
