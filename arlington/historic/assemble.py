"""Join public MHC architectural styles to native Arlington buildings offline.

Raw statewide data stays in the local cache. Only exact address + parcel-point
matches on eligible native main buildings are published. Names, makers and
historic ownership text are deliberately outside the output allowlist.
"""
from collections import Counter, defaultdict
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import zipfile
from urllib.parse import urlparse

import pyproj
import shapefile
import shapely
from shapely.geometry import Point, Polygon

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from cities import load
CITY = load('arlington')
DATASET = 'https://www.mass.gov/info-details/massgis-data-mhc-historic-inventory'
CACHE = Path.home()/'Library/Caches/open-arlington/historic'


def norm(value):
    words = re.sub(r'[^A-Z0-9 ]', ' ', str(value or '').upper()).split()
    aliases = {'MASSACHUSETTS':'MASS','AVENUE':'AVE','STREET':'ST','ROAD':'RD','COURT':'CT',
               'DRIVE':'DR','LANE':'LN','PLACE':'PL','TERRACE':'TER','BOULEVARD':'BLVD','EXTENSION':'EXT'}
    return ' '.join(aliases.get(w,w) for w in words)


STYLES = {'Colonial Revival':'colonial','Garrison Colonial':'colonial','Georgian':'colonial',
          'Federal':'federal','Greek Revival':'greek','Classical Revival':'greek',
          'Italianate':'italianate','Second Empire':'italianate','Queen Anne':'victorian',
          'Victorian Eclectic':'victorian','Shingle Style':'victorian','Stick Style':'victorian',
          'Tudor Revival':'tudor','Cape':'cape','Ranch':'ranch','Contemporary':'modern',
          'International Style':'modern'}


def style_family(value):
    styles = [s.strip() for s in str(value or '').split(';') if s.strip()]
    if not styles or any(s not in STYLES for s in styles):
        return None
    families = {STYLES[s] for s in styles}
    return next(iter(families)) if len(families) == 1 else None


def polygon(rings):
    return shapely.make_valid(shapely.union_all([Polygon([(r[i]/10,r[i+1]/10) for i in range(0,len(r),2)],
        [[(h[i]/10,h[i+1]/10) for i in range(0,len(h),2)] for h in holes]) for r,*holes in rings]))


def assemble(cache=CACHE):
    archive = cache/Path(urlparse(CITY.historic.download).path).name
    receipt = json.loads((cache/'source.json').read_text())
    if receipt['url'] != CITY.historic.download or receipt['sha256'] != CITY.historic.sha256:
        raise ValueError('Historic source receipt mismatch')
    if hashlib.sha256(archive.read_bytes()).hexdigest() != CITY.historic.sha256:
        raise ValueError('Historic archive does not match the pinned city source')
    snapshot = json.loads(gzip.decompress((ROOT/CITY.streetscape.snapshot).read_bytes()))
    assessor = json.loads((ROOT/'data/arlington/assessor/catalogue.json').read_text())
    parcels = snapshot['parcels']; buildings = snapshot['buildings']
    address_index = defaultdict(set)
    for i,p in enumerate(parcels):
        for address in [p['address'],*p['addresses']]:
            if address: address_index[norm(address)].add(i)
    parcel_shapes = [polygon(p['rings']) for p in parcels]
    tree = shapely.STRtree(parcel_shapes)
    boundary = polygon(snapshot['boundary'])
    main = {b[2]:b for b in assessor['buildings']}
    counts,raw_styles,reasons = Counter(),Counter(),Counter()
    pending = defaultdict(list)
    with zipfile.ZipFile(archive) as z:
        base = next(n[:-4] for n in z.namelist() if n.lower().endswith('mhcinv_pt.shp'))
        crs = pyproj.CRS.from_wkt(z.read(base+'.prj').decode())
        if not crs.equals(pyproj.CRS.from_user_input(CITY.historic.crs),ignore_axis_order=True):
            raise ValueError('Historic source CRS differs from the city registry')
        transform = pyproj.Transformer.from_crs(crs,CITY.grid.crs,always_xy=True)
        reader = shapefile.Reader(shp=io.BytesIO(z.read(base+'.shp')),shx=io.BytesIO(z.read(base+'.shx')),
                                 dbf=io.BytesIO(z.read(base+'.dbf')),encoding='utf-8',encodingErrors='replace')
        for sr in reader.iterShapeRecords():
            r = sr.record.as_dict()
            if str(r['TOWN_NAME']).strip().lower() != CITY.name: continue
            counts['town_resources'] += 1
            if r['TYPE'] != 'Building': reasons['not-building'] += 1; continue
            counts['building_records'] += 1
            if str(r['DEMOLISHED']).strip().lower() == 'y': reasons['marked-demolished'] += 1; continue
            styles = '; '.join(s.strip() for s in str(r['ARCHITECTU'] or '').split(';') if s.strip())
            raw_styles[styles or '(blank)'] += 1
            family = style_family(styles)
            if not family: reasons['unsupported-unknown-or-conflicting-styles'] += 1; continue
            counts['supported_style_records'] += 1
            x,y = transform.transform(*sr.shape.points[0]); point = Point(x-CITY.grid.origin[0],y-CITY.grid.origin[1])
            if not boundary.covers(point): reasons['point-outside-town'] += 1; continue
            candidates = set(map(int,tree.query(point,predicate='intersects'))) & address_index.get(norm(r['ADDRESS']),set())
            if len(candidates) != 1: reasons['address-and-parcel-point-not-unique'] += 1; continue
            p = parcels[next(iter(candidates))]; b = main.get(p['id'])
            if not b or b[7]: reasons['unsafe-or-condominium-main-building'] += 1; continue
            # A campus/large parcel alone does not identify its historical house.
            distance = polygon(buildings[b[0]-1]['rings']).distance(point)
            if distance > 30: reasons['point-more-than-30ft-from-main-building'] += 1; continue
            pending[b[1]].append({'row':b[0],'structure':b[1],'loc_id':p['id'],
                'mhc_id':str(r['MHCN']).strip(),'address':str(r['ADDRESS']).strip(),
                'architectural_style':styles,'family':family,'construction_text':str(r['CONSTRUCTI'] or '').strip(),
                'source_point':[round(point.x,2),round(point.y,2)],'building_offset_ft':round(distance,2),
                'assessor_form':assessor['forms'][b[5]],'source':DATASET,
                'identity_method':'exact site address plus native parcel containment; main building within 30 ft'})
    records = []
    for group in pending.values():
        if len(group) != 1: reasons['multiple-historic-records-for-one-building'] += len(group); continue
        records.extend(group)
    records.sort(key=lambda r:r['row'])
    counts['matched_main_buildings'] = len(records)
    counts['generic_assessor_form_matches'] = sum(bool(re.search(r'old style|mixed old|convent',r['assessor_form'],re.I)) for r in records)
    doc = {'schema':1,'source':{'title':CITY.historic.title,'url':DATASET,'archive':CITY.historic.download,
        'sha256':CITY.historic.sha256,'retrieved':receipt['retrieved'],'release':CITY.historic.date,'credit':'Massachusetts Historical Commission; MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS',
        'terms':'Public-domain MassGIS distribution; source credit requested. Historical attributes may not reflect present conditions.'},
        'native_snapshot':snapshot['meta']['snapshot'],'counts':dict(counts),'withheld':dict(reasons),'source_style_counts':dict(raw_styles.most_common()),
        'records':records,'limits':['Historical inventory styles are dated evidence, not a current facade survey.',
            'Construction dates are inconsistent source text and never replace assessor years.',
            'Only existing illustrative window/door families change; no paint, siding, roof, height, footprint, floor count or porch geometry is inferred.']}
    out = ROOT/CITY.town.out/'historic'; out.mkdir(parents=True,exist_ok=True)
    (out/'catalogue.json').write_text(json.dumps(doc,indent=2)+'\n')
    (out/'NOTICE.txt').write_text(doc['source']['credit']+'\n'+DATASET+'\n'+doc['source']['terms']+'\n'
        'https://www.mass.gov/info-details/massgis-frequently-asked-questions\n'
        'Only architectural-style facts and verified native-building joins are published. Images, names and makers are not imported.\n')
    print(json.dumps({'counts':dict(counts),'withheld':dict(reasons),'families':dict(Counter(r['family'] for r in records))},indent=2))
    return doc


if __name__ == '__main__': assemble()
