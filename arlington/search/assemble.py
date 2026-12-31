"""Offline search from pinned OSM and explicit operator-verified place records.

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
from arlington.businesses.assemble import address_agrees
from medford_walk.signs import personal

CITY = load('arlington')
AMENITIES = {'school', 'kindergarten', 'college', 'university', 'library', 'townhall',
             'community_centre', 'arts_centre', 'social_centre', 'post_office',
             'fire_station', 'police', 'hospital', 'place_of_worship', 'grave_yard'}
LEISURE = {'park', 'playground', 'pitch', 'sports_centre', 'stadium', 'nature_reserve',
           'recreation_ground', 'swimming_pool', 'garden'}
TOURISM = {'museum', 'attraction', 'viewpoint', 'artwork', 'gallery'}
VERIFIED = ROOT/'arlington/search/verified.json'


def polygon(rings):
    return shapely.make_valid(shapely.union_all([
        Polygon([(r[i]/10, r[i+1]/10) for i in range(0, len(r), 2)],
                [[(h[i]/10, h[i+1]/10) for i in range(0, len(h), 2)] for h in holes])
        for r, *holes in rings]))


def verified_places(cache, config, snapshot, boundary, tree, point):
    """Only explicitly verified IDs; never relax the bulk confidence cutoff."""
    raw = (cache/'overture-places.json').read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != config['overture_sha256']:
        raise ValueError('Reverify supplemental places before changing the pinned Overture snapshot')
    source = json.loads((cache/'overture-places.source.json').read_text())
    if source['sha256'] != digest or source['release'] != config['overture_release']:
        raise ValueError('Overture cache provenance mismatch')
    rows = {r['id']: r for r in json.loads(raw)}
    records = []
    for verified in config['records']:
        r = rows.get(verified['overture'])
        if not r or r.get('operating_status') == 'permanently_closed':
            raise ValueError('Verified place is missing or reported closed')
        if verified['category'] not in AMENITIES | {'tutoring_service', 'education'} or personal(verified['name']):
            raise ValueError('Unsupported verified public place')
        if not verified['source'].startswith('https://') or not config['checked']:
            raise ValueError('Verified place needs a dated operator source')
        addresses = [a.get('freeform','') for a in r.get('addresses') or []
                     if a.get('country') == 'US' and a.get('locality','').casefold() == CITY.title.casefold()]
        if not any(address_agrees(verified['address'], a) for a in addresses):
            raise ValueError('Operator and cached place addresses disagree')
        geom = shapely.from_wkb(bytes.fromhex(r['geometry']))
        if geom.geom_type != 'Point':
            raise ValueError('Verified place needs a source point')
        p = point(geom.x,geom.y)
        candidates = [int(i) for i in tree.query(p,predicate='intersects')]
        if len(candidates)!=1:
            from arlington.search.directory import location
            polygons=[polygon(v['rings'])for v in snapshot['parcels']]
            linked=location(p,verified['address'],snapshot,polygons,tree)['parcel']
            candidates=[i for i,v in enumerate(snapshot['parcels'])if v['id']==linked]
        if not boundary.covers(p) or len(candidates) != 1:
            raise ValueError('Verified place needs an unambiguous native parcel')
        parcel = snapshot['parcels'][candidates[0]]
        if not address_agrees(verified['address'],parcel['address']):
            raise ValueError('Verified place point and native parcel address disagree')
        contributions = sorted({(s['dataset'],s['license'],s.get('update_time') or '')
                                for s in r['sources'] if s.get('dataset') and s.get('license')})
        records.append({'id':'overture/'+r['id'],'name':verified['name'],'aliases':verified['aliases'],
            'category':verified['category'],'xy':[round(p.x,2),round(p.y,2)],
            'address':verified['address'],'parcel':parcel['id'],
            'source':{'provider':'Overture','id':r['id'],'url':'https://explore.overturemaps.org/?gers='+r['id'],
                'release':config['overture_release'],'version':r['version'],'name':r['names']['primary'],
                'confidence':r.get('confidence'),'taxonomy':(r.get('taxonomy')or{}).get('primary'),
                'licenses':sorted({v[1] for v in contributions}),
                'contributions':[{'dataset':a,'license':b,'updated':c} for a,b,c in contributions],
                'verification':{'provider':'Official operator','url':verified['source'],'checked':verified.get('checked',config['checked']),
                    'fields':['name','address'],'note':verified['note']}}})
    return records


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
    config_raw = VERIFIED.read_bytes()
    config = json.loads(config_raw)
    records.extend(verified_places(cache,config,snapshot,boundary,tree,point))
    from arlington.search.directory import expand_directory
    records, coverage = expand_directory(cache,snapshot,records,source,parcels,boundary,tree,point)
    records.sort(key=lambda r: (r['name'].casefold(), r['id']))
    out = ROOT/CITY.town.out/'search'
    out.mkdir(parents=True, exist_ok=True)
    (out/'coverage.json').write_text(json.dumps(coverage,indent=2)+'\n')
    (out/'places.json').write_text(json.dumps({'source_sha256': hashlib.sha256(raw).hexdigest(),
                                              'verified_sha256': hashlib.sha256(config_raw).hexdigest(),
                                              'overture_sha256': config['overture_sha256'],
                                              'schools_sha256': CITY.streetscape.sources['school-directory'].sha256,
                                              'places': records}, indent=2)+'\n')
    runtime=[]
    for r in records:
        item={k:r[k]for k in ['id','name','aliases','category','xy','address','parcel','business','quality']}
        item['links']=[{'provider':v['provider'],'url':v['url']}for v in r['sources']]
        for v in r['sources']:
            operator=v.get('verification')or v.get('physical_location')
            if operator:item['links'].append({'provider':'Official operator','url':operator['url']})
        runtime.append(item)
    (out/'index.json').write_text(json.dumps({'places':runtime},separators=(',',':'),ensure_ascii=False)+'\n')
    (out/'NOTICE.txt').write_text('Public-place names, aliases and geometry: © OpenStreetMap contributors, ODbL 1.0.\n'
                                'https://www.openstreetmap.org/copyright\n'
                                'Per-record source links and snapshot dates are in places.json.\n'
                                'Verified supplemental places: Overture Maps Foundation / Foursquare, '
                                'CDLA Permissive 2.0 / Apache 2.0; per-contribution licences retained.\n'
                                'The combined search database is an ODbL derivative. This does not '
                                'relicense individual source contributions.\n'
                                'Licences and Foursquare NOTICE: ../businesses/LICENSE.txt, '
                                '../businesses/CDLA-PERMISSIVE-2.0.txt, ../businesses/APACHE-2.0.txt, '
                                '../businesses/FOURSQUARE-NOTICE.txt.\n'
                                'Open Arlington filters and normalizes these source records and '
                                'adds operator-verified facts and search aliases; no logos or photos copied.\n'
                                'School directory: MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS / DESE, November 2026, public domain.\n'
                                'https://www.mass.gov/info-details/massgis-data-massachusetts-schools-pre-k-through-high-school\n'
                                'https://www.mass.gov/info-details/massgis-frequently-asked-questions\n'
                                'Search destinations do not establish current operation, exclusive building use or permission to enter.\n'
                                'Search points and parcel associations are navigation aids, not surveyed entrances.\n')
    print(f'Indexed {len(records)} public places; {sum(bool(r["parcel"]) for r in records)} parcel links')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, default=Path.home()/'Library/Caches/open-arlington/businesses')
    main(parser.parse_args().cache)
