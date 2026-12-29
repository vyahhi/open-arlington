"""Deterministic, offline parcel/building joins for assessor exterior appearance.

--bulk can ingest an authorized JSON export with the same allowlisted record
schema as acquire.py. Raw data must be converted to that schema outside Git.
"""
import argparse
import csv
import datetime
import gzip
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
from acquire import ROOT, BASE, SERVICE, eligible

FACT_FIELDS = {'form', 'frame', 'color', 'siding', 'secondary_siding', 'story_code',
               'roof_form', 'roof_cover', 'foundation', 'year', 'cards'}
RECORD_FIELDS = {'account', 'parcel_id', 'loc_id', 'use', 'exterior', 'card', 'source_kind',
                 'exterior_sha256', 'retrieved'}
CARD_FIELDS = {'parcel_id', 'subareas_complete', 'subareas', 'sha256', 'parser_schema', 'open_porch_code_audited'}


def validate_record(r):
    if set(r) - RECORD_FIELDS or set(r['exterior']) - FACT_FIELDS:
        raise ValueError('Record contains non-allowlisted fields')
    if r.get('card') and set(r['card']) - CARD_FIELDS:
        raise ValueError('Card contains non-allowlisted fields')
    for area in (r.get('card') or {}).get('subareas', []):
        if set(area) != {'code', 'label', 'sqft'} or not isinstance(area['sqft'], int) or area['sqft'] < 0:
            raise ValueError('Invalid public subarea fact')
    return r


def read_bulk(path, index):
    """Explicit normalized CSV contract, also accepting sanitized JSON records.

    Extra CSV columns are ignored, never serialized. A card count and parcel ID
    are mandatory; blank porch area means unknown, not zero. No sketch needed.
    """
    if path.suffix.lower() != '.csv':
        return [validate_record(r) for r in json.loads(path.read_text())]
    by_parcel = defaultdict(list)
    for src in index:
        by_parcel[src['CAMA_ID']].append(src)
    out = []
    with path.open(newline='', encoding='utf-8-sig') as file:
        for row in csv.DictReader(file):
            if row.get('AssessmentYear') != '2026':
                raise ValueError('Bulk export must identify AssessmentYear=2026')
            matches = by_parcel[row['CAMA_ID']]
            if len(matches) != 1:
                raise ValueError('Bulk parcel needs exactly one published GIS account')
            src = matches[0]
            if row.get('LOC_ID') and row['LOC_ID'] != src['LOC_ID']:
                raise ValueError('Bulk LOC_ID mismatch')
            from urllib.parse import urlparse, parse_qs
            account = int(parse_qs(urlparse(src['AssessorURL']).query)['anum'][0])
            fields = {'BuildingType': 'form', 'Frame': 'frame', 'Color': 'color', 'PrimeWall': 'siding',
                      'SecWall': 'secondary_siding', 'StoryHgt': 'story_code', 'RoofStructure': 'roof_form',
                      'RoofCover': 'roof_cover', 'Foundation': 'foundation', 'YearBuilt': 'year'}
            facts = {dst: row.get(key, '').strip() for key, dst in fields.items()}
            facts['cards'] = int(row['CardCount'])
            area = row.get('OpenPorchSqFt', '').strip()
            subareas = []
            if area:
                sqft = int(area)
                if sqft < 0:
                    raise ValueError('Negative porch area')
                if sqft:
                    subareas.append({'code': 'OFP', 'label': 'Open Porch', 'sqft': sqft})
            digest = hashlib.sha256(json.dumps({'parcel': row['CAMA_ID'], 'facts': facts, 'open_porch_sqft': area}, sort_keys=True).encode()).hexdigest()
            out.append(validate_record({'account': account, 'parcel_id': row['CAMA_ID'], 'loc_id': src['LOC_ID'],
                'use': str(src['LUC']), 'exterior': facts, 'source_kind': 'normalized-authorized-bulk-export',
                'card': {'parcel_id': row['CAMA_ID'], 'subareas_complete': bool(area), 'subareas': subareas,
                         'sha256': digest, 'parser_schema': 1},
                'exterior_sha256': digest, 'retrieved': datetime.datetime.now(datetime.timezone.utc).date().isoformat()}))
    return out


def assemble(cache, bulk=None):
    snap = json.loads(gzip.decompress((ROOT / 'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    selected, excluded = eligible(snap)
    ix = json.loads((cache / 'index.json').read_text())
    records = [validate_record(json.loads(p.read_text())) for p in sorted(cache.glob('[0-9]*.json'))]
    if bulk:
        records.extend(read_bulk(bulk, ix))
    by_account = {r['account']: r for r in records}
    groups = defaultdict(dict)
    for r in ix:
        if r['LOC_ID'] in selected:
            # Published links carry internal WebPro accounts, not printed CAMA accounts.
            from urllib.parse import urlparse, parse_qs
            account = int(parse_qs(urlparse(r['AssessorURL']).query)['anum'][0])
            groups[r['LOC_ID']][account] = r
    forms, stories, buildings, exteriors = [''], [''], [], []
    flags = Counter()
    dates = set()
    for loc, group in sorted(groups.items()):
        main = selected[loc]
        condo = all(str(v['LUC']) == '102' for v in group.values())
        if len(group) > 1 and not condo:
            flags['multiple-noncondo-assessor-accounts'] += 1
            continue
        values = list(group.items())
        account, src = values[0]
        form = str(src['BuildingType'] or '').strip() if not condo else ''
        story = str(src['StoryHgt'] or '').strip() if not condo else ''
        if form not in forms:
            forms.append(form)
        if story not in stories:
            stories.append(story)
        buildings.append([main['row'], main['structure'], loc, main['parcel_id'], account,
                          forms.index(form), stories.index(story), int(condo)])
        candidates = [by_account.get(a) for a in group]
        if any(r is None for r in candidates):
            if any(candidates):
                flags['incomplete-condominium-consensus'] += 1
            continue
        if any(r['loc_id'] != loc or r['parcel_id'] != group[r['account']]['CAMA_ID'] for r in candidates):
            flags['identity-mismatch'] += 1
            continue
        if any(r['exterior']['cards'] != 1 for r in candidates):
            flags['multiple-or-unknown-cards'] += 1
            continue
        if not condo and any(not r['card'] or r['card']['parcel_id'] != main['parcel_id'] for r in candidates):
            flags['unverified-card-parcel'] += 1
            continue
        if condo:
            facts = {}
            for k in ('color', 'siding', 'secondary_siding', 'frame', 'roof_form', 'roof_cover', 'foundation'):
                vals = {r['exterior'].get(k) for r in candidates}
                if len(vals) == 1:
                    facts[k] = next(iter(vals))
                else:
                    flags['condominium-field-conflict-' + k] += 1
            # An individual unit never supplies whole-building form, floors or porch.
            card = None
        else:
            facts = candidates[0]['exterior']
            card = candidates[0]['card']
        dates.update(r['retrieved'] for r in candidates)
        exteriors.append({'row': main['row'], 'accounts': sorted(group), 'facts': facts,
            'method': 'all-unit-exterior-consensus' if condo else 'single-card-parcel-verified',
            'open_porch_sqft': sum(a['sqft'] for a in card['subareas'] if a['code'] == 'OFP') if card and card['subareas_complete'] else None,
            'subareas': card['subareas'] if card else [],
            'support': [{'account': r['account'], 'retrieved': r['retrieved'], 'exterior_sha256': r['exterior_sha256'],
                         'source_kind': r.get('source_kind', 'public-webpro-exterior-and-card'),
                         'card_sha256': r['card']['sha256'] if r['card'] else None} for r in candidates]})
    counts = {'source_structures': len(snap['buildings']), 'source_parcels': len(snap['parcels']),
              'bulk_accounts': len(ix), 'eligible_main_buildings': len(buildings),
              'whole_building_forms': sum(bool(forms[b[5]]) for b in buildings),
              'condominium_unit_floors_ignored': sum(b[7] for b in buildings),
              'acquired_exterior_accounts': len(by_account), 'verified_exterior_buildings': len(exteriors),
              'with_recorded_color': sum(r['facts'].get('color', 'N/A') not in ('', 'N/A') for r in exteriors),
              'with_recorded_siding': sum(r['facts'].get('siding', 'N/A') not in ('', 'N/A') for r in exteriors),
              'with_open_porch_area': sum((r['open_porch_sqft'] or 0) > 0 for r in exteriors),
              'with_no_open_porch_code': sum(r['open_porch_sqft'] == 0 for r in exteriors)}
    dates_pulled = sorted({v['DateLastPulled'] for v in ix if v['DateLastPulled']})
    return {'schema': 1, 'assessment_year': 2026,
            'source': {'exterior': BASE, 'bulk': SERVICE, 'town': 'https://www.arlingtonma.gov/departments/finance/assessor',
                       'bulk_pulled_utc': [datetime.datetime.fromtimestamp(d / 1000, datetime.timezone.utc).isoformat() for d in dates_pulled],
                       'exterior_retrieved': sorted(dates)},
            'terms': 'Data © Town of Arlington, Massachusetts; portal © Catalis Tax & CAMA, Inc. Factual exterior attributes only, used at the project owner’s instruction. No explicit named open-data licence was found; this is not a CC0 declaration. No assessor photos, card graphics or raw cards are redistributed.',
            'coverage_note': 'Bulk GIS forms/story codes cover eligible main buildings. Rich exterior coverage is partial: the portal returned HTTP 403 during acquisition and requests were stopped. Missing color/siding remain illustrative. FY2026 is the assessment year, not an exterior inspection or paint-observation date.',
            'limits': ['Only largest, strongly overlapping buildings on parcels without another similarly large building.',
                       'Multiple cards and non-condo accounts are withheld; condos require complete agreement for each exterior field.',
                       'Named colors become approximate palettes; mixed colors and unknown siding stay illustrative.',
                       'Open-porch code presence/area does not locate the porch or establish tiers. Other subarea types are only partial; their absence is not evidence.',
                       'Original footprints, source heights and accepted measured roofs are retained. Existing photo observations take precedence.'],
            'counts': counts, 'excluded': {**excluded, **dict(flags)},
            'fields': ['row', 'structure', 'loc_id', 'parcel_id', 'webpro_account', 'form_index', 'story_index', 'condominium'],
            'forms': forms, 'stories': stories, 'buildings': sorted(buildings), 'exteriors': sorted(exteriors, key=lambda r: r['row'])}


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--cache', type=Path, default=Path.home() / 'Library/Caches/open-arlington/assessor-fy2026')
    p.add_argument('--bulk', type=Path)
    args = p.parse_args()
    data = assemble(args.cache, args.bulk)
    path = ROOT / 'data/arlington/assessor/catalogue.json'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n')
    print(json.dumps(data['counts'], indent=2))
