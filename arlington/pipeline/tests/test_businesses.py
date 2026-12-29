import importlib.util
from pathlib import Path
import sys
import unittest

folder=Path(__file__).resolve().parents[2]/'businesses'
sys.path.insert(0,str(folder))
spec=importlib.util.spec_from_file_location('business_assembler',folder/'assemble.py')
business=importlib.util.module_from_spec(spec)
spec.loader.exec_module(business)


class BusinessMatchingTests(unittest.TestCase):
    def test_address_ranges_match_street_and_number_not_nearest_neighbor(self):
        self.assertTrue(business.address_agrees('204 Massachusetts Avenue','202-218 MASS AVE'))
        self.assertTrue(business.address_agrees('7 Medford Street','7-13 MEDFORD ST'))
        self.assertFalse(business.address_agrees('204 Massachusetts Avenue','204 MEDFORD ST'))
        self.assertFalse(business.address_agrees('204 Massachusetts Avenue','193-201 MASS AVE'))
        self.assertFalse(business.address_agrees('','202-218 MASS AVE'))

    def test_current_overture_taxonomy_distinguishes_movie_theatre_from_office(self):
        self.assertEqual(business.overture_tag({'taxonomy':{'primary':'movie_theater','hierarchy':['arts_and_entertainment','movie_theater']}}),'amenity=cinema')
        self.assertEqual(business.overture_tag({'taxonomy':{'primary':'corporate_or_business_office'}}),'office=corporate_or_business_office')
        self.assertIsNone(business.overture_tag({'taxonomy':{'primary':'home_service'}}))

    def test_home_services_and_unrelated_named_amenities_are_not_storefronts(self):
        self.assertIsNone(business.public_category('amenity=bench'))
        self.assertEqual(business.public_category('amenity=theatre'),'theatre')
        self.assertEqual(business.norm('Café & Co.'),'cafe co')


if __name__=='__main__':unittest.main()
