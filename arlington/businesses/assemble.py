"""Match public business listings to native structures; publish no personal contacts.

Town-wide matching is automatic. Two operator-verified venue exceptions correct
taxonomy disagreements. Raw snapshots stay in the local cache, outside Git.
"""
import argparse
from collections import Counter, defaultdict
import difflib
import gzip
import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path
from urllib.parse import urlparse
import pyproj
import shapely
from shapely.geometry import Polygon, Point, LineString

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from medford_walk.signs import personal, kind as osm_kind
from arlington.businesses.fetch import CACHE, RELEASE


def norm(value):
    s = unicodedata.normalize('NFKD', str(value)).encode('ascii', 'ignore').decode().lower()
    return ' '.join(re.sub(r'[^a-z0-9 ]', ' ', s).split())


def address(value):
    s = str(value).upper().split('#')[0]
    for old, new in [('MASSACHUSETTS', 'MASS'), ('AVENUE', 'AVE'), ('STREET', 'ST'), ('ROAD', 'RD'), ('BOULEVARD', 'BLVD'), ('SQUARE', 'SQ'), ('DRIVE', 'DR'), ('LANE', 'LN'), ('EXTENSION', 'EXT')]:
        s = re.sub(r'\b'+old+r'\b', new, s)
    s = re.sub(r'\s+(?:SUITE|STE|UNIT)\s+[A-Z0-9-]+.*$', '', s)
    m = re.match(r'^\s*(\d+)(?:\s*[-–]\s*(\d+))?(?:[A-Z])?\s+([A-Z0-9 .]+)', s)
    return (int(m[1]), int(m[2] or m[1]), norm(m[3])) if m else None


def address_agrees(a, b):
    aa, bb = address(a), address(b)
    return bool(aa and bb and aa[2] == bb[2] and max(aa[0], bb[0]) <= min(aa[1], bb[1]))


def overture_tag(row):
    tax = row.get('taxonomy') or {}
    primary = tax.get('primary') or row.get('basic_category') or ''
    hierarchy = tax.get('hierarchy') or []
    if primary == 'movie_theater': return 'amenity=cinema'
    if primary in ('theater', 'performing_arts_venue', 'theatre'): return 'amenity=theatre'
    if 'food_and_drink' in hierarchy:
        for k, v in [('ice_cream', 'amenity=ice_cream'), ('bakery', 'shop=bakery'), ('coffee', 'amenity=cafe'), ('cafe', 'amenity=cafe'), ('bar', 'amenity=bar')]:
            if k in primary: return v
        return 'amenity=restaurant'
    if primary in ('pharmacy', 'drugstore'): return 'shop=chemist'
    if 'shopping' in hierarchy:
        for k, v in [('grocery', 'supermarket'), ('supermarket', 'supermarket'), ('florist', 'florist'), ('clothing', 'clothes'), ('hair', 'hairdresser')]:
            if k in primary: return 'shop='+v
        return 'shop='+primary
    if primary == 'bank_or_credit_union': return 'amenity=bank'
    if primary in ('personal_or_beauty_service', 'beauty_salon', 'hair_salon', 'barber_shop', 'nail_salon'):
        return 'shop=hairdresser' if 'hair' in primary or 'barber' in primary else 'shop=beauty'
    if primary in ('dental_clinic', 'dentist'): return 'amenity=dentist'
    if primary in ('medical_clinic', 'health_clinic'): return 'amenity=clinic'
    if primary in ('corporate_or_business_office', 'financial_service', 'real_estate_service', 'professional_service'):
        return 'office='+primary
    return None


def public_category(tag):
    key, value = tag.split('=', 1)
    if value in ('cinema', 'theatre'): return value
    if value in ('restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'ice_cream'): return value
    if key == 'shop': return 'shop'
    if key == 'office' or value in ('bank', 'dentist', 'clinic', 'doctors'): return 'office'
    return None


def polygon(rings):
    return shapely.union_all([Polygon([(v[i]/10, v[i+1]/10) for i in range(0, len(v), 2)],
        [[(h[i]/10, h[i+1]/10) for i in range(0, len(h), 2)] for h in holes]) for v, *holes in rings])


def main(cache):
    snap = json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    fronts = json.loads(gzip.decompress((ROOT/'data/arlington/walk/fronts/fronts.json.gz').read_bytes()))
    verified = json.loads((ROOT/'arlington/businesses/verified.json').read_text())
    overrides = {r['osm']: r for r in verified['records']}
    transform = pyproj.Transformer.from_crs(4326, 2249, always_xy=True)
    boundary = polygon(snap['boundary'])
    buildings = [polygon(b['rings']) for b in snap['buildings']]
    tree = shapely.STRtree(buildings)
    counts = Counter()
    candidates = []

    def add(name, lon, lat, tag, source, addr='', website='', official=None):
        category = public_category(tag) if tag else None
        if not category:
            counts['outside-business-scope'] += 1; return
        if personal(name, tag):
            counts['personal-name-withheld'] += 1; return
        if re.search(r'\b(?:realty trust|holdings|nominee trust)\b',name,re.I):
            counts['non-storefront-legal-entity-withheld'] += 1; return
        x, y = transform.transform(lon, lat); x -= 746000; y -= 2977000
        point = Point(x, y)
        if not boundary.covers(point):
            counts['outside-town'] += 1; return
        candidates.append({'name': name, 'tag': tag, 'category': category, 'xy': [round(x, 2), round(y, 2)],
                           'address': addr, 'website': website if website.startswith(('https://', 'http://')) else '',
                           'sources': [source], **({'verified': official} if official else {})})

    osm = json.loads((cache/'osm-places.json').read_text())
    for e in osm['elements']:
        t = e['tags']; osm_id = e['type']+'/'+str(e['id'])
        if any(t.get(k) in ('yes', 'true', '1') for k in ('disused', 'abandoned')) or any(k.startswith(('disused:', 'abandoned:', 'was:')) for k in t):
            counts['closed-or-disused'] += 1; continue
        tag = osm_kind(t); o = overrides.get(osm_id)
        pos = e if e['type'] == 'node' else e.get('center')
        if not pos: continue
        source = {'provider': 'OpenStreetMap', 'id': osm_id, 'url': 'https://www.openstreetmap.org/'+osm_id,
                  'license': 'ODbL-1.0', 'source_tag': tag, 'snapshot': osm['osm3s']['timestamp_osm_base']}
        addr = ' '.join(t.get(k, '') for k in ['addr:housenumber', 'addr:street']).strip()
        add(t['name'], pos['lon'], pos['lat'], o['tag'] if o else tag, source,
            o['address'] if o else addr, o['website'] if o else t.get('website', ''), o)
    overture_rows=json.loads((cache/'overture-places.json').read_text())
    closed=[]
    for r in overture_rows:
        if r.get('operating_status')=='permanently_closed' and (r.get('confidence') or 0)>=.9:
            pt=shapely.from_wkb(bytes.fromhex(r['geometry']));x,y=transform.transform(pt.x,pt.y)
            closed.append((norm((r.get('names') or {}).get('primary','')),Point(x-746000,y-2977000)))
    # Preserve a disagreement as an exception instead of confidently displaying
    # a stale OSM business whose matching high-confidence provider says closed.
    retained=[]
    for r in candidates:
        if 'verified' not in r and any(norm(r['name'])==name and Point(*r['xy']).distance(pt)<100 for name,pt in closed):
            counts['provider-closure-conflict-withheld']+=1
        else:retained.append(r)
    candidates=retained
    for r in overture_rows:
        if r.get('operating_status') == 'permanently_closed': counts['closed-or-disused'] += 1; continue
        if (r.get('confidence') or 0) < .9: counts['low-confidence-overture'] += 1; continue
        point = shapely.from_wkb(bytes.fromhex(r['geometry']))
        name = (r.get('names') or {}).get('primary')
        if not name: continue
        addr = next((a.get('freeform', '') for a in (r.get('addresses') or []) if a.get('country') == 'US'), '')
        source = {'provider': 'Overture', 'id': r['id'], 'url': 'https://explore.overturemaps.org/?gers='+r['id'],
                  'release': RELEASE, 'version': r['version'], 'confidence': round(r['confidence'], 4),
                  'operating_status': r.get('operating_status'), 'taxonomy': r.get('taxonomy'),
                  'licenses': sorted({s['license'] for s in r['sources'] if s.get('license')}),
                  'datasets': sorted({s['dataset'] for s in r['sources'] if s.get('dataset')}),
                  'updated': sorted({s['update_time'] for s in r['sources'] if s.get('update_time')})}
        add(name, point.x, point.y, overture_tag(r), source, addr, next(iter(r.get('websites') or []), ''))

    merged = []
    for r in candidates:
        match = None
        for prev in merged:
            if Point(*prev['xy']).distance(Point(*r['xy'])) > 100: continue
            if prev['address'] and r['address'] and not address_agrees(prev['address'], r['address']): continue
            a, b = norm(prev['name']), norm(r['name'])
            if a == b or (min(len(a), len(b)) > 8 and difflib.SequenceMatcher(None, a, b).ratio() >= .88):
                match = prev; break
        if match:
            match['sources'].extend(r['sources']); counts['duplicate-places-merged'] += 1
            if not match['address']: match['address'] = r['address']
            if not match['website']: match['website'] = r['website']
        else: merged.append(r)

    accepted, exceptions, by_building = [], [], defaultdict(list)
    for r in merged:
        point = Point(*r['xy']); options = []
        for i in tree.query(point.buffer(45)):
            b = snap['buildings'][i]; g = buildings[i]; dist = g.distance(point)
            parcels = [snap['parcels'][n] for n, share in b['overlaps'] if share >= .05]
            address_match = bool(r['address'] and any(address_agrees(r['address'], a) for p in parcels for a in p['addresses']))
            if dist > (45 if address_match else 12): continue
            if not b['overlaps']: continue
            parcel_index = b['overlaps'][0][0]; fr = fronts['parcels'][parcel_index]
            use, style, cls = fr[1], fronts['styles'][fr[2]], fronts['fronts'][fr[6]]
            commercial = cls in ('shop', 'office', 'industrial') or str(use).startswith(('03', '3', '4')) or style in ('Comm. Block', 'Mixed Old', 'Theater')
            corroborated = len({s['provider'] for s in r['sources']}) > 1 or 'verified' in r
            if not commercial and not (r['category'] != 'office' and corroborated and address_match): continue
            options.append((not address_match, dist > 0, dist, -b['area_sqft'], int(i), commercial))
        if not options:
            counts['unmatched-or-residential-withheld'] += 1
            exceptions.append({'name': r['name'], 'category': r['category'], 'reason': 'No close, compatible commercial footprint/address match', 'sources': r['sources']})
            continue
        options.sort(); best = options[0]; i = best[4]; b = snap['buildings'][i]
        if len(options)>1 and options[1][:3] == best[:3] and abs(options[1][3]-best[3]) < 100:
            counts['ambiguous-footprint-withheld'] += 1; continue
        r.update(id='business-'+str(len(accepted)+1), row=i+1, structure=b['id'], loc_id=snap['parcels'][b['overlaps'][0][0]]['id'],
                 match={'method': 'address-and-footprint' if not best[0] else 'contained-or-near-compatible-commercial-footprint', 'distance_ft': round(best[2], 2),
                        'address_verified': not best[0], 'not_exclusive_building_use': len(b['overlaps']) > 1})
        accepted.append(r); by_building[i+1].append(r)

    # A geocoder can put duplicate records >100 ft apart inside one long native
    # footprint. Merge exact names after footprint matching, preserving branches
    # with distinct, known addresses and keeping every provider's provenance.
    unique = []
    for r in accepted:
        key = re.sub(r'\s+arlington(?: ma)?$', '', norm(r['name']))
        previous = next((u for u in unique if u['row']==r['row'] and re.sub(r'\s+arlington(?: ma)?$', '',norm(u['name']))==key
                         and (not u['address'] or not r['address'] or address_agrees(u['address'],r['address']))),None)
        if previous:
            previous['sources'].extend(r['sources']);counts['duplicate-places-merged']+=1
        else:unique.append(r)
    accepted = unique
    by_building = defaultdict(list)
    for r in accepted:
        first=r['sources'][0]
        r['id']=('osm-' if first['provider']=='OpenStreetMap' else 'overture-')+first['id'].replace('/','-')
        by_building[r['row']].append(r)
    road_rows=[r for r in snap['osm']['roads'] if r.get('name') and r['kind'] not in ('motorway','footway','cycleway','path','steps')
               and (r['kind']!='trunk' or r['name']=='Massachusetts Avenue')]
    roads = [LineString([(r['xy'][i], r['xy'][i+1]) for i in range(0,len(r['xy']),2)]) for r in road_rows]
    road_tree = shapely.STRtree(roads)
    import math
    for r in accepted:
        point = Point(*r['xy']);ri=road_tree.nearest(point);street_address=address(r['address']);basis='nearest-street-illustration'
        if street_address:
            matches=[i for i,rr in enumerate(road_rows) if address('1 '+rr['name']) and address('1 '+rr['name'])[2]==street_address[2] and roads[i].distance(point)<300]
            if matches:ri=min(matches,key=lambda i:roads[i].distance(point));basis='source-address-street-projection'
        road = roads[ri];v = road.interpolate(road.project(point))
        if any(buildings[i].covers(v) for i in tree.query(v)):
            options=[]
            for j in road_tree.query(point.buffer(300)):
                rr=roads[j];at=rr.project(point)
                for offset in (0,-15,15,-30,30,-60,60):
                    q=rr.interpolate(max(0,min(rr.length,at+offset)))
                    if not any(buildings[i].covers(q) for i in tree.query(q)):
                        options.append((q.distance(point),q))
            if options:v=min(options,key=lambda q:q[0])[1]
        from shapely.ops import nearest_points
        edge=nearest_points(buildings[r['row']-1].boundary,v)[0]
        r['frontage']={'xy':[round(edge.x,2),round(edge.y,2)],'street':road_rows[ri]['name'],'basis':basis,'illustrative':True}
        r['view'] = [round(v.x, 1), round(v.y, 1), round(math.degrees(math.atan2(edge.x-v.x, edge.y-v.y))) % 360]

    buildings_out = []
    for row, records in sorted(by_building.items()):
        b = snap['buildings'][row-1]; fi = fronts['parcels'][b['overlaps'][0][0]]; original = fronts['fronts'][fi[6]]
        retail = any(r['category'] != 'office' for r in records)
        front = 'shop' if retail else 'office' if original in ('office','other','industrial') else original
        for r in records:
            r['render_sign'] = r['category']!='office' or r['tag'] in ('amenity=bank','amenity=dentist','amenity=clinic') or not retail
        buildings_out.append({'row': row, 'structure': b['id'], 'original_front': original, 'render_front': front,
                              'business_ids': [r['id'] for r in records]})
    counts.update({'source_osm_named_places': len(osm['elements']), 'source_overture_bbox_places': len(json.loads((cache/'overture-places.json').read_text())),
                   'matched_businesses': len(accepted), 'matched_structures': len(buildings_out),
                   'front_classifications_corrected': sum(b['render_front'] != b['original_front'] for b in buildings_out),
                   'operator_verified_venues': sum('verified' in r for r in accepted)})
    output = ROOT/'data/arlington/businesses'; output.mkdir(parents=True, exist_ok=True)
    sources = {k:json.loads((cache/(k+'.source.json')).read_text()) for k in ['osm-places','overture-places']}
    doc = {'schema': 1, 'sources': sources, 'counts': dict(counts), 'limits': [
        'Listings may be incomplete or stale; Overture confidence >= 0.9 is not proof of operation.',
        'Business category describes a matched tenant or ground-floor frontage, not every floor or occupant of the footprint.',
        'Native structures can span multiple parcels: do not spread one theatre identity over the whole block.',
        'Sign position, lettering style, storefront bays and interiors remain illustrative. No business photos/logos or personal contact fields are published.'],
        'buildings': buildings_out, 'businesses': accepted, 'exceptions': exceptions}
    (output/'catalogue.json').write_text(json.dumps(doc, separators=(',', ':'), ensure_ascii=False)+'\n')
    signs = [[round(r['frontage']['xy'][0]*10),round(r['frontage']['xy'][1]*10),r['name'],r['tag'],r['id'],r['row'],'public-business-record'] for r in accepted if r['render_sign']]
    (ROOT/'data/arlington/walk/fronts/signs.json.gz').write_bytes(gzip.compress(json.dumps({'schema':1,'signs':signs,'about':'OSM / Overture public business names, bound to validated native structure rows. Per-listing provenance in data/arlington/businesses/catalogue.json.'},separators=(',',':')).encode(),mtime=0))
    print(json.dumps(dict(counts), indent=2))
    print('Venues',[(r['name'],r['row'],r['structure'],r['category']) for r in accepted if r['category'] in ('cinema','theatre')])


if __name__ == '__main__':
    p=argparse.ArgumentParser();p.add_argument('--cache',type=Path,default=CACHE);args=p.parse_args();main(args.cache)
