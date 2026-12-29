"""Offline public-place search index from the existing pinned OSM extract.

No downloads, personal contacts, opening-hours claims or new business inference.
Coordinates and parcel links are navigation aids, not surveyed entrances.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import sys

import pyproj
import shapely
from shapely.geometry import Point, Polygon

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from cities import load

CITY = load('arlington')
AMENITIES = {'school', 'kindergarten', 'college', 'university', 'library', 'townhall',
             'community_centre', 'arts_centre', 'social_centre', 'post_office',
             'fire_station', 'police', 'hospital', 'place_of_worship', 'grave_yard'}
LEISURE = {'park', 'playground', 'pitch', 'sports_centre', 'stadium', 'nature_reserve',
           'recreation_ground', 'swimming_pool', 'garden'}
TOURISM = {'museum', 'attraction', 'viewpoint', 'artwork', 'gallery'}


def polygon(rings):
    return shapely.make_valid(shapely.union_all([
        Polygon([(r[i]/10, r[i+1]/10) for i in range(0, len(r), 2)],
                [[(h[i]/10, h[i+1]/10) for i in range(0, len(h), 2)] for h in holes])
        for r, *holes in rings]))


def main(cache):
    raw = (cache/'osm-places.json').read_bytes()
    source = json.loads(raw)
    snapshot = json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    boundary = polygon(snapshot['boundary'])
    parcels = [polygon(p['rings']) for p in snapshot['parcels']]
    tree = shapely.STRtree(parcels)
    transform = pyproj.Transformer.from_crs(4326, CITY.grid.crs, always_xy=True)
    ox, oy = CITY.grid.origin
    records = []

    def point(lon, lat):
        x, y = transform.transform(lon, lat)
        return Point(x-ox, y-oy)

    for e in source['elements']:
        t = e.get('tags', {})
        category = next((t[k] for k, allowed in [('amenity', AMENITIES), ('leisure', LEISURE), ('tourism', TOURISM)]
                         if t.get(k) in allowed), None)
        if not category or not t.get('name'):
            continue
        if t.get('access') == 'private' or any(t.get(k) in ('yes', 'true', '1') for k in ('disused', 'abandoned')):
            continue
        if any(k.startswith(('disused:', 'abandoned:', 'was:')) for k in t):
            continue
        if e['type'] == 'node':
            p = point(e['lon'], e['lat'])
        elif e.get('geometry') and len(e['geometry']) >= 4 and e['geometry'][0] == e['geometry'][-1]:
            geom = shapely.make_valid(Polygon([point(v['lon'], v['lat']).coords[0] for v in e['geometry']]))
            p = geom.representative_point()
        elif e.get('center'):
            p = point(e['center']['lon'], e['center']['lat'])
        elif e.get('bounds'):
            b = e['bounds']
            p = point((b['minlon']+b['maxlon'])/2, (b['minlat']+b['maxlat'])/2)
        else:
            continue
        if not boundary.covers(p):
            continue
        aliases = sorted({v.strip() for k in ('alt_name', 'short_name', 'official_name', 'name:en')
                          for v in t.get(k, '').split(';') if v.strip() and v.strip() != t['name']})
        candidates = [int(i) for i in tree.query(p, predicate='intersects')]
        osm_id = f"{e['type']}/{e['id']}"
        records.append({'id': osm_id, 'name': t['name'], 'aliases': aliases,
                        'category': category, 'xy': [round(p.x, 2), round(p.y, 2)],
                        'address': ' '.join(t.get(k, '') for k in ('addr:housenumber', 'addr:street')).strip(),
                        'parcel': snapshot['parcels'][candidates[0]]['id'] if len(candidates) == 1 else None,
                        'source': {'provider': 'OpenStreetMap', 'url': 'https://www.openstreetmap.org/'+osm_id,
                                   'license': 'ODbL-1.0', 'snapshot': source['osm3s']['timestamp_osm_base']}})
    records.sort(key=lambda r: (r['name'].casefold(), r['id']))
    out = ROOT/CITY.town.out/'search'
    out.mkdir(parents=True, exist_ok=True)
    (out/'places.json').write_text(json.dumps({'source_sha256': hashlib.sha256(raw).hexdigest(),
                                              'places': records}, indent=2)+'\n')
    (out/'NOTICE.txt').write_text('Public-place names, aliases and geometry: © OpenStreetMap contributors, ODbL 1.0.\n'
                                'https://www.openstreetmap.org/copyright\n'
                                'Per-record source links and snapshot dates are in places.json.\n'
                                'Search points and parcel associations are navigation aids, not surveyed entrances.\n')
    print(f'Indexed {len(records)} public places; {sum(bool(r["parcel"]) for r in records)} parcel links')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, default=Path.home()/'Library/Caches/open-arlington/businesses')
    main(parser.parse_args().cache)
