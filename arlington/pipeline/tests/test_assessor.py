"""Exterior parsing and authorized bulk imports must not leak unrelated data."""
import csv
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'assessor'))
from acquire import exterior, card, AccessStopped, STOP, request
from assemble import read_bulk, validate_record


class AssessorTests(unittest.TestCase):
    def test_html_uses_exterior_allowlist_not_owner_or_condo_sections(self):
        raw=b'''<span>Card 1 of 1</span><section aria-labelledby="exterior-heading"><dt>House color</dt><dd>BLUE</dd><dt>Frame</dt><dd>Wood</dd><dt>Primary exterior siding</dt><dd>Vinyl</dd><dt>Owner</dt><dd>DO NOT RETAIN</dd></section><section><dt>Story height</dt><dd>1</dd></section>'''
        self.assertEqual(exterior(raw), {'color': 'BLUE', 'frame': 'Wood', 'siding': 'Vinyl', 'cards': 1})

    def test_card_extracts_only_parcel_and_known_subarea_facts(self):
        text=' 006.0     0001    0007.0     1 of 1\nOWNER DO NOT RETAIN\nSUB AREA  SUB AREA DETAIL\nOFP Open Porch 592 21.700 12,844\nEFP Enclos Porch 20 64.690 1,294\nNet Sketched Area: 4,486\n'
        with patch('acquire.subprocess.run', return_value=SimpleNamespace(stdout=text.encode())):
            got=card(b'%PDF-synthetic')
        self.assertEqual(got['parcel_id'], '006.0-0001-0007.0')
        self.assertEqual(got['subareas'], [{'code': 'OFP', 'label': 'Open Porch', 'sqft': 592}])
        self.assertNotIn('OWNER', json.dumps(got))
        self.assertTrue(got['open_porch_code_audited'])

    def test_bulk_export_distinguishes_unknown_and_zero_porch_and_ignores_extra_columns(self):
        index=[{'CAMA_ID': '006.0-0001-0007.0', 'LOC_ID': 'F_1', 'AssessorURL': 'https://arlington.patriotproperties.com/landing.asp?anum=552', 'LUC': '104'}]
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'bulk.csv'
            path.write_text('AssessmentYear,CAMA_ID,CardCount,Color,PrimeWall,OpenPorchSqFt,Owner\n2026,006.0-0001-0007.0,1,BEIGE,Vinyl,,DO NOT RETAIN\n')
            got=read_bulk(path,index)[0]
            self.assertFalse(got['card']['subareas_complete'])
            self.assertNotIn('DO NOT RETAIN',json.dumps(got))
            path.write_text(path.read_text().replace('Vinyl,,','Vinyl,0,'))
            self.assertTrue(read_bulk(path,index)[0]['card']['subareas_complete'])
            path.write_text(path.read_text().replace('2026,','2027,'))
            with self.assertRaises(ValueError):read_bulk(path,index)

    def test_access_stop_prevents_all_further_network_requests(self):
        STOP.set()
        try:
            with patch('acquire.urllib.request.urlopen') as network:
                with self.assertRaises(AccessStopped):request('https://example.org')
                network.assert_not_called()
        finally:STOP.clear()

    def test_nonallowlisted_json_is_rejected(self):
        with self.assertRaises(ValueError):validate_record({'exterior': {}, 'Owner': 'DO NOT RETAIN'})


if __name__ == '__main__':unittest.main()
