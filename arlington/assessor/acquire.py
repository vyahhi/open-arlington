"""Public FY2026 assessor exterior facts, using the Town's published account links.

Raw cards contain unrelated personal/financial information. They exist only in
memory; the resumable local cache and published output use explicit allowlists.
No photos, sketches, owner names, valuations or free-text comments are retained.
"""
import argparse
import concurrent.futures
import datetime
import gzip
import hashlib
import html
import http.client
import json
import re
import subprocess
import threading
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = 'https://arlington.patriotproperties.com/'
SERVICE = 'https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Parcels_with_Assessor_Info/FeatureServer/0'
FIELDS = 'OBJECTID,CAMA_ID,LOC_ID,AssessorURL,StoryHgt,BuildingType,LUC,YearBuilt,DateLastPulled'
ALLOW = {'Building type': 'form', 'Frame': 'frame', 'House color': 'color',
         'Primary exterior siding': 'siding', 'Second exterior siding': 'secondary_siding',
         'Story height': 'story_code', 'Roof structure': 'roof_form',
         'Roof cover': 'roof_cover', 'Foundation': 'foundation', 'Year built': 'year'}
SUBAREAS = {'OFP': 'Open Porch', 'EFP': 'Enclosed Porch', 'SFP': 'Screen Porch',
            'WDK': 'Wood Deck', 'DK': 'Deck', 'PAT': 'Patio', 'FGR': 'Frame Garage',
            'BGR': 'Built-in Garage', 'GAR': 'Garage'}
LOCAL = threading.local()
STOP = threading.Event()


class AccessStopped(RuntimeError):
    """Do not retry access refusals or continue the remaining batch."""


def request(url):
    # Slow, resumable fallback; prefer a Town bulk export for full coverage.
    for attempt in range(4):
        if STOP.is_set():
            raise AccessStopped('Batch stopped after access refusal')
        delta = 1 - (time.monotonic() - getattr(LOCAL, 'last', 0))
        if delta > 0:
            time.sleep(delta)
        LOCAL.last = time.monotonic()
        try:
            parsed = urllib.parse.urlparse(url)
            if parsed.hostname == 'arlington.patriotproperties.com':
                if not getattr(LOCAL, 'connection', None):
                    LOCAL.connection = http.client.HTTPSConnection(parsed.hostname, timeout=45)
                LOCAL.connection.request('GET', parsed.path + '?' + parsed.query,
                    headers={'User-Agent': 'OpenArlington-public-exterior-data/1.0 (github.com/vyahhi/open-arlington)'})
                response = LOCAL.connection.getresponse()
                data = response.read()
                if response.status in (401, 403, 429):
                    STOP.set()
                    raise AccessStopped(f'HTTP {response.status}: stopped; use a bulk export')
                if response.status != 200:
                    raise ValueError(f'HTTP {response.status}')
                return data
            req = urllib.request.Request(url, headers={'User-Agent': 'OpenArlington-public-exterior-data/1.0'})
            with urllib.request.urlopen(req, timeout=45) as response:
                return response.read()
        except AccessStopped:
            raise
        except Exception as exc:
            if getattr(LOCAL, 'connection', None):
                LOCAL.connection.close()
                LOCAL.connection = None
            if getattr(exc, 'code', None) in (401, 403, 429):
                STOP.set()
                raise AccessStopped(f'HTTP {exc.code}: stopped; use a bulk export') from exc
            if attempt == 3:
                raise
            time.sleep(2 ** (attempt + 1))


def clean(value):
    return ' '.join(html.unescape(re.sub('<[^>]+>', '', value)).split())


def exterior(raw):
    text = raw.decode('utf-8', errors='replace')
    section = re.search(r'<section[^>]*aria-labelledby="exterior-heading"[^>]*>(.*?)</section>', text, re.S)
    if not section:
        raise ValueError('No exterior section')
    facts = {ALLOW[clean(k)]: clean(v) for k, v in re.findall(r'<dt>(.*?)</dt>\s*<dd>(.*?)</dd>', section[1], re.S) if clean(k) in ALLOW}
    count = re.search(r'Card\s+(\d+)\s+of\s+(\d+)', text)
    facts['cards'] = int(count[2]) if count else None
    return facts


def card(raw):
    if not raw.startswith(b'%PDF'):
        raise ValueError('Expected PDF card')
    text = subprocess.run(['pdftotext', '-layout', '-', '-'], input=raw, stdout=subprocess.PIPE, check=True).stdout.decode()
    identity = re.search(r'^\s*(\d{3}\.[A-Z\d])\s+(\d{4})\s+(\d{4}\.[A-Z\d])\s+', text, re.M)
    start = text.find('SUB AREA')
    end = text.find('Net Sketched Area', start)
    complete = start >= 0 and end > start
    areas = []
    if complete:
        table = text[start:end]
        # The subarea table is beside other columns; require an exact code and
        # known label and capture ONLY square feet, never the valuation columns.
        for code, label in SUBAREAS.items():
            for hit in re.finditer(r'\b' + code + r'\s+' + re.escape(label) + r'\s+([\d,]+)\b', table, re.I):
                areas.append({'code': code, 'label': label, 'sqft': int(hit[1].replace(',', ''))})
    # Only these exact code/label pairs were extracted. Absence of other types
    # (especially EFP, whose label may be "Enclos Porch") is NOT negative evidence.
    return {'parcel_id': '-'.join(identity.groups()) if identity else None,
            'subareas_complete': complete, 'subareas': areas,
            'parser_schema': 1, 'open_porch_code_audited': complete,
            'sha256': hashlib.sha256(raw).hexdigest()}


def index(cache):
    path = cache / 'index.json'
    if path.exists():
        return json.loads(path.read_text())
    rows = []
    for offset in range(0, 100000, 2000):
        params = {'where': '1=1', 'outFields': FIELDS, 'returnGeometry': 'false',
                  'resultOffset': offset, 'resultRecordCount': 2000,
                  'orderByFields': 'OBJECTID', 'f': 'json'}
        data = json.loads(request(SERVICE + '/query?' + urllib.parse.urlencode(params)))
        if 'error' in data:
            raise ValueError(data['error'])
        rows.extend(f['attributes'] for f in data['features'])
        if not data.get('exceededTransferLimit'):
            break
    path.write_text(json.dumps(rows, separators=(',', ':')))
    return rows


def eligible(snapshot):
    buildings = defaultdict(list)
    for row, b in enumerate(snapshot['buildings'], 1):
        if b['overlaps']:
            buildings[b['overlaps'][0][0]].append((b, row))
    selected, excluded = {}, defaultdict(int)
    for i, p in enumerate(snapshot['parcels']):
        bs = sorted(buildings[i], key=lambda v: -v[0]['area_sqft'])
        reason = ('no-building' if not bs else 'weak-overlap' if bs[0][0]['overlaps'][0][1] < .8
                  else 'multiple-large-buildings' if len(bs) > 1 and bs[1][0]['area_sqft'] > max(900, bs[0][0]['area_sqft'] * .6) else None)
        if reason:
            excluded[reason] += 1
        else:
            selected[p['id']] = {'row': bs[0][1], 'structure': bs[0][0]['id'], 'parcel_id': p['map_id']}
    return selected, dict(excluded)


def acquire(row, cache):
    observed = urllib.parse.urlparse(row['AssessorURL'])
    if observed.hostname != 'arlington.patriotproperties.com' or observed.path.lower() != '/landing.asp':
        raise ValueError('Unexpected published assessor link')
    account = urllib.parse.parse_qs(observed.query)['anum'][0]
    if not account.isdigit():
        raise ValueError('Invalid account')
    path = cache / (account + '.json')
    if path.exists():
        return json.loads(path.read_text())
    query = urllib.parse.urlencode({'AccountNumber': account, 'Card': 1})
    raw = request(BASE + 'exterior.asp?' + query)
    facts = exterior(raw)
    # Condominiums: paint/material consensus only; unit floors/subareas are not
    # a description of the complete building. Other multi-card parcels withheld.
    pdf = None
    if str(row['LUC']) != '102' and facts['cards'] == 1:
        pdf = card(request(BASE + 'pcard.asp?' + query))
    result = {'account': int(account), 'parcel_id': row['CAMA_ID'], 'loc_id': row['LOC_ID'],
              'use': str(row['LUC']), 'exterior': facts, 'card': pdf,
              'exterior_sha256': hashlib.sha256(raw).hexdigest(),
              'retrieved': datetime.datetime.now(datetime.timezone.utc).date().isoformat()}
    path.write_text(json.dumps(result, separators=(',', ':')))
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, default=Path.home() / 'Library/Caches/open-arlington/assessor-fy2026')
    parser.add_argument('--workers', type=int, default=2, choices=range(1, 5))
    parser.add_argument('--limit', type=int)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    snap = json.loads(gzip.decompress((ROOT / 'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    selected, excluded = eligible(snap)
    rows = [r for r in index(args.cache) if r['LOC_ID'] in selected]
    # Collapse duplicated GIS polygons, not condominium records.
    unique = {r['AssessorURL']: r for r in rows}
    rows = list(unique.values())[:args.limit]
    print(f'Fetching {len(rows)} unique published accounts; {len(selected)} eligible parcels; exclusions {excluded}', flush=True)
    errors = []
    started = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(acquire, r, args.cache): r for r in rows}
        for n, future in enumerate(concurrent.futures.as_completed(futures), 1):
            try:
                future.result()
            except Exception as exc:
                r = futures[future]
                errors.append({'parcel_id': r['CAMA_ID'], 'url': r['AssessorURL'], 'error': type(exc).__name__})
                if isinstance(exc, AccessStopped):
                    for pending in futures:
                        pending.cancel()
                    raise SystemExit('Portal refused access; stopped without bypass. Use an authorized bulk export or the existing sanitized cache.')
            if n % 250 == 0 or n == len(rows):
                print(f'{n}/{len(rows)} complete; {len(errors)} errors; elapsed {time.monotonic()-started:.0f}s', flush=True)
    (args.cache / 'errors.json').write_text(json.dumps(errors))
    if errors:
        raise SystemExit(f'{len(errors)} errors; rerun to resume')


if __name__ == '__main__':
    main()
