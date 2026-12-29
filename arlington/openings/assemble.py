"""Join actual mapped entrances to native buildings; no fabricated window survey."""
from collections import Counter
import gzip
import hashlib
import json
from pathlib import Path
import pyproj
import shapely
from shapely.geometry import Point,Polygon
from fetch import CACHE

ROOT=Path(__file__).resolve().parents[2]
FIELDS={'entrance','door','automatic_door','wheelchair','access','level','height','width'}


def polygon(rings):
    return shapely.make_valid(shapely.union_all([Polygon([(r[i]/10,r[i+1]/10) for i in range(0,len(r),2)],
        [[(h[i]/10,h[i+1]/10) for i in range(0,len(h),2)] for h in holes]) for r,*holes in rings]))


def choose_building(point,shapes,tree):
    candidates=sorted((shapes[int(i)].boundary.distance(point),int(i)) for i in tree.query(point.buffer(10)))
    candidates=[p for p in candidates if p[0]<=10]
    if not candidates:return None,'no-native-wall-within-10ft'
    if len(candidates)>1 and candidates[1][0]-candidates[0][0]<3:return None,'ambiguous-neighbor-buildings'
    return candidates[0],None


def assemble(cache=CACHE):
    snap=json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    boundary=polygon(snap['boundary']);shapes=[polygon(b['rings']) for b in snap['buildings']];tree=shapely.STRtree(shapes)
    transform=pyproj.Transformer.from_crs(4326,2249,always_xy=True)
    sources={name:json.loads((cache/(name+'.source.json')).read_text()) for name in ['osm-openings','osm-components']}
    for name,source in sources.items():assert hashlib.sha256((cache/(name+'.json')).read_bytes()).hexdigest()==source['sha256']
    doc=json.loads((cache/'osm-openings.json').read_bytes());counts=Counter();entrances=[]
    for r in doc['elements']:
        tags={k:str(v) for k,v in r.get('tags',{}).items() if k in FIELDS}
        if r['type']!='node' or 'lon' not in r:counts['non-point-withheld']+=1;continue
        if tags.get('entrance') in ['no','exit']:counts['not-an-entrance']+=1;continue
        if tags.get('level','0') not in ['0','0.0','ground']:counts['non-ground-level-withheld']+=1;continue
        x,y=transform.transform(r['lon'],r['lat']);point=Point(x-746000,y-2977000)
        if not boundary.covers(point):counts['outside-town']+=1;continue
        chosen,reason=choose_building(point,shapes,tree)
        if reason:counts[reason]+=1;continue
        distance,i=chosen;b=snap['buildings'][i]
        entrances.append({'id':'node/'+str(r['id']),'row':i+1,'structure':b['id'],'point':[round(point.x,2),round(point.y,2)],
            'wall_offset_ft':round(distance,2),'tags':tags,'source':'https://www.openstreetmap.org/node/'+str(r['id']),
            'as_of':sources['osm-openings']['timestamp'],'license':'ODbL-1.0'})
        counts['matched-entrances']+=1
    components=json.loads((cache/'osm-components.json').read_bytes())['elements']
    catalogue={'schema':1,'sources':sources,'counts':dict(counts),'entrances':entrances,
        'source_audit':{'entrance_records_in_bbox':len(doc['elements']),'mapped_window_records':sum('window'in r.get('tags',{}) for r in components),
            'mapped_porch_records':sum('porch'in [r.get('tags',{}).get(k) for k in ['building','building:part','man_made']] for r in components),
            'other_building_parts_not_used':len(components),
            'assessor_sketches':'Known public cards contain component/area plan sketches, not window/door elevations. No accessible town-wide sketch export; refused WebPro portal not retried.',
            'town_gis':'Public Arlington structure schema has no window, door or porch component geometry. Town Hall doorway lines cover one photo-supported landmark, not town-wide homes.'},
        'limits':['Entrance points are projected onto compatible native outer walls within 10 ft; this offset is not a survey correction.',
            'A mapped entrance is not proof of door width/style or level unless tagged. Emergency/service entrances do not become main fronts.',
            'No town-wide measured window survey or assessor-sketch geometry is claimed. Remaining layouts are style-informed illustration.']}
    out=ROOT/'data/arlington/openings';out.mkdir(parents=True,exist_ok=True)
    (out/'catalogue.json').write_text(json.dumps(catalogue,indent=2)+'\n')
    print(json.dumps({'counts':dict(counts),'source_audit':catalogue['source_audit']},indent=2))


if __name__=='__main__':assemble()
