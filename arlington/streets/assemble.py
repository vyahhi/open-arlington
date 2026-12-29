"""Conservative Town street profiles on the unchanged OSM graph; native buildings stay fixed."""
import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
import shapely
from shapely.geometry import LineString, Point, Polygon
from fetch import CACHE, FIELDS

ROOT=Path(__file__).resolve().parents[2]
from cities import load as load_city
CITY=load_city('arlington')
OUT=ROOT/CITY.town.out/'streets'
FT={ 'motorway':44,'trunk':40,'primary':40,'secondary':34,'tertiary':30,'unclassified':24,
    'residential':24,'living_street':20,'service':12,'track':10,'busway':12 }


def norm(name):
    s=re.sub(r'[^A-Z0-9 ]',' ',str(name or '').upper())
    words={'MASSACHUSETTS':'MASS','AVENUE':'AVE','STREET':'ST','ROAD':'RD','PLACE':'PL','COURT':'CT',
        'DRIVE':'DR','LANE':'LN','TERRACE':'TER','PARKWAY':'PKWY','BOULEVARD':'BLVD','CIRCLE':'CIR','SQUARE':'SQ'}
    return ' '.join(words.get(w,w) for w in s.split())


def load(p):
    b=p.read_bytes();return json.loads(gzip.decompress(b) if p.suffix=='.gz' else b)


def polygon(rings):
    return shapely.make_valid(shapely.union_all([Polygon([(r[i]/10,r[i+1]/10) for i in range(0,len(r),2)],
        [[(h[i]/10,h[i+1]/10) for i in range(0,len(h),2)] for h in holes]) for r,*holes in rings]))


def encode(g):
    if g.is_empty:return []
    if g.geom_type=='Polygon':
        def ring(r):return [round(v*10) for xy in list(r.coords)[:-1] for v in xy]
        return [[ring(g.exterior),*[ring(r) for r in g.interiors]]]
    return [p for part in getattr(g,'geoms',[]) for p in encode(part)]


def road_width(tags):
    w=float(str(tags.get('width','')).split()[0]) if re.match(r'^\d+(\.\d+)?(?:\s*m)?$',str(tags.get('width',''))) else 0
    return w*3.2808 if 2<w<40 else FT.get(re.sub('_link$','',tags.get('highway','')),0)


def nearest_match(line, name, segments, tree):
    """Same-name, nearly parallel segment, <=18 ft away; ambiguous profiles withheld."""
    a,b=line.coords[0],line.coords[-1];length=line.length
    if length<.5:return None
    ux,uy=(b[0]-a[0])/length,(b[1]-a[1])/length
    p=line.interpolate(.5,normalized=True);candidates=[]
    for i in tree.query(p.buffer(18)):
        s=segments[int(i)]
        if name not in s['names']:continue
        dot=ux*s['u'][0]+uy*s['u'][1]
        d=s['line'].distance(p)
        if abs(dot)<.90 or d>18:continue
        r=s['record'];sw=(r['LT_Sidewalk'],r['RT_Sidewalk']) if dot>=0 else (r['RT_Sidewalk'],r['LT_Sidewalk'])
        candidates.append((d+10*(1-abs(dot)),r,sw,d))
    if not candidates:return None
    candidates.sort(key=lambda r:(r[0],r[1]['OBJECTID']))
    best=candidates[0]
    if any(c[0]-best[0]<2 and (c[1]['Surface_Wd'],c[2])!=(best[1]['Surface_Wd'],best[2]) for c in candidates[1:]):return None
    return best


def assemble(cache):
    snap=load(ROOT/CITY.streetscape.snapshot)
    source={name:load(cache/(name+'.source.json')) for name in FIELDS}
    for name,fields in FIELDS.items():
        assert hashlib.sha256((cache/(name+'.json')).read_bytes()).hexdigest()==source[name]['sha256']
        assert source[name]['sha256']==next(r.sha256 for r in CITY.streetscape.sources.values()if r.name==name), 'Update the city source edition before rebuilding from changed Town data'
        assert source[name]['out_sr']==2249
        assert set(source[name]['fields'])==set(fields)
    boundary=polygon(snap['boundary'])
    buildings=[polygon(b['rings']) for b in snap['buildings']]
    occupied=shapely.union_all(buildings)
    building_tree=shapely.STRtree(buildings)
    roads=load(ROOT/CITY.town.out/'osm/streets.json.gz')['features']
    segments=[];records=[]
    for f in load(cache/'Arlington_Roads.json')['features']:
        r={k:f['attributes'].get(k) for k in FIELDS['Arlington_Roads']}
        if r['Muni_ID']!=CITY.town.town_id:continue
        records.append(r)
        for path in f['geometry'].get('paths',[]):
            for a,b in zip(path,path[1:]):
                a=(a[0]-CITY.grid.origin[0],a[1]-CITY.grid.origin[1]);b=(b[0]-CITY.grid.origin[0],b[1]-CITY.grid.origin[1])
                line=LineString([a,b]);n=line.length
                if n<.1:continue
                segments.append({'line':line,'u':((b[0]-a[0])/n,(b[1]-a[1])/n),'record':r,
                    'names':{norm(r['Name_Full']),norm(r['Name_Abbr'])}})
    tree=shapely.STRtree([s['line'] for s in segments]);counts=Counter();enriched=[];profile=[];walks=[];road_shapes=[]
    for f in roads:
        g=f['g'];parts=[g] if isinstance(g[0],(int,float)) else g
        total=0;matches=[]
        for part in parts:
            xy=[(part[i]/10,part[i+1]/10) for i in range(0,len(part),2)]
            for a,b in zip(xy,xy[1:]):
                line=LineString([a,b]);total+=line.length
                # Sample long OSM segments every 35 ft to catch profile changes.
                n=max(1,math.ceil(line.length/35))
                for j in range(n):
                    sub=LineString([line.interpolate(j/n,normalized=True),line.interpolate((j+1)/n,normalized=True)])
                    m=nearest_match(sub,norm(f['tags'].get('name')),segments,tree)
                    if m:matches.append((sub.length,m))
        weights=defaultdict(float)
        for length,(_,r,sw,_) in matches:weights[(r['Surface_Wd'],*sw)]+=length
        winner=max(weights,key=weights.get) if weights else None
        tags=dict(f['tags']);p=None;reason='no-confident-name-and-geometry-match'
        if winner and weights[winner]>=.8*total:
            w,left,right=winner
            selected=[m for length,m in matches if (m[1]['Surface_Wd'],*m[2])==winner]
            divided=tags.get('oneway') in ['yes','1','-1'] and any(m[1]['Operation']=='Two-way' or (m[1]['Med_Width'] or 0)>0 for m in selected)
            valid=all(isinstance(v,(int,float)) for v in winner) and 10<=w<=90 and 0<=left<=16 and 0<=right<=16
            # A wide surface centred on this OSM way must not run through a native building.
            ribbons=shapely.union_all([LineString([(part[i]/10,part[i+1]/10) for i in range(0,len(part),2)]).buffer(w/2,cap_style=2) for part in parts]) if valid else None
            conflict=ribbons is not None and ribbons.intersection(occupied).area>max(15,ribbons.area*.005)
            if divided:reason='divided-carriageway-ambiguity'
            elif not valid:reason='missing-or-implausible-width'
            elif conflict:reason='centreline-width-conflicts-with-native-building'
            else:
                ids=sorted({m[1]['OBJECTID'] for m in selected})
                p={'osm':f['id'],'town_ids':ids,'surface_ft':w,'left_sidewalk_ft':left,'right_sidewalk_ft':right,
                    'matched_fraction':round(weights[winner]/max(total,1),3),'max_offset_ft':round(max(m[3] for m in selected),2)}
                tags['arlington:surface_ft']=w;tags['arlington:street_profile']=len(profile)
                tags['arlington:left_sidewalk_ft']=left;tags['arlington:right_sidewalk_ft']=right
                profile.append(p);counts['matched_ways']+=1
        counts[reason if not p else 'accepted']+=1
        enriched.append({**f,'tags':tags})
        width=p['surface_ft'] if p else road_width(tags)
        if width<=0:continue
        for part in parts:
            line=LineString([(part[i]/10,part[i+1]/10) for i in range(0,len(part),2)])
            road_shapes.append(line.buffer(width/2,cap_style=1,join_style=2))
            if p:left,right=p['left_sidewalk_ft'],p['right_sidewalk_ft']
            else:
                eligible=tags.get('highway') in ['trunk','primary','secondary','tertiary','residential','unclassified','living_street']
                side=tags.get('sidewalk','both')
                left=5 if eligible and side not in ['no','none','right'] and tags.get('sidewalk:left')!='no' else 0
                right=5 if eligible and side not in ['no','none','left'] and tags.get('sidewalk:right')!='no' else 0
            for sign,sidewidth in [(1,left),(-1,right)]:
                if sidewidth<=0:continue
                # Width is a record when matched. Its lateral placement is derived, not surveyed.
                outer=line.buffer(sign*(width/2+.5+sidewidth),single_sided=True,cap_style=2,join_style=2)
                inner=line.buffer(sign*(width/2+.5),single_sided=True,cap_style=2,join_style=2)
                walks.append(outer.difference(inner))
    # Retain separately mapped OSM sidewalks, including where Town records say zero.
    for f in load(ROOT/CITY.town.out/'osm/sidewalks.json.gz')['features']:
        parts=[f['g']] if isinstance(f['g'][0],(int,float)) else f['g']
        for part in parts:
            walks.append(LineString([(part[i]/10,part[i+1]/10) for i in range(0,len(part),2)]).buffer(2.5,cap_style=2))
    road_union=shapely.union_all(road_shapes)
    walk_area=shapely.union_all(walks).difference(road_union.buffer(.1)).difference(occupied.buffer(.2)).intersection(boundary.buffer(400)).simplify(.12,preserve_topology=True)
    walk_features=[{'id':i,'kind':'area','g':p,'p':{'basis':'Town width / OSM centerline-derived extent, or OSM sidewalk line / illustrative fallback; not surveyed sidewalk polygons'}} for i,p in enumerate(encode(walk_area))]
    poles=[];pole_counts=Counter()
    for f in load(cache/'Arlington_Street_Poles.json')['features']:
        r={k:f['attributes'].get(k) for k in FIELDS['Arlington_Street_Poles']};p=f['geometry']
        if r['town']!=CITY.town.town_id:pole_counts['other-town']+=1;continue
        x,y=p['x']-CITY.grid.origin[0],p['y']-CITY.grid.origin[1];point=Point(x,y)
        if not boundary.covers(point):pole_counts['outside-boundary']+=1;continue
        if r['pole_use'] in ['Traffic Signal Pole','Pedestrian Signal Pole']:
            pole_counts['signal-not-rendered-as-lamp']+=1;continue
        if any(buildings[int(i)].buffer(1.5).covers(point) for i in building_tree.query(point.buffer(1.5))):
            pole_counts['building-conflict-withheld']+=1;continue
        utility=r['pole_use'].lower() in ['utility pole','utility pole with street light']
        lit=r['pole_use'].lower()=='utility pole with street light' or r['pole_use']=='Light Pole'
        decorative=str(r['lt_type']).startswith('Decorative')
        kind='utility' if utility and lit else 'utility-bare' if utility else 'decorative' if decorative else 'davit'
        # Inventory location is retained, never snapped to a road edge.
        near=tree.nearest(point);line=segments[int(near)]['line'];q=line.interpolate(line.project(point))
        dx,dy=q.x-x,q.y-y;length=math.hypot(dx,dy) or 1
        poles.append({'id':r['OBJECTID'],'kind':'point','g':[round(x*10),round(y*10)],'p':{
            'pole_id':r['pole_id'],'use':r['pole_use'],'material':r['material'],'light_type':r['lt_type'],
            'source_height':r['height'],'height_unit':'not stated in layer metadata; model heights illustrative',
            'model':kind,'u':round(dx/length,6),'v':round(dy/length,6),'street':r['street']}})
        pole_counts[kind]+=1
    OUT.mkdir(parents=True,exist_ok=True)
    def write(name,d):
        raw=json.dumps(d,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
        (OUT/name).write_bytes(gzip.compress(raw,mtime=0) if name.endswith('.gz') else raw)
    write('roads.json.gz',{'features':enriched})
    write('sidewalks.json.gz',{'features':walk_features})
    write('poles.json.gz',{'features':poles})
    write('profiles.json',{'profiles':profile,'records':records})
    report={'schema':1,'sources':source,'counts':dict(counts),'poles':dict(pole_counts),
        'road_features':len(enriched),'sidewalk_polygons':len(walk_features),'pole_features':len(poles),
        'invariants':{'osm_graph_geometry_unchanged':True,'native_buildings_unchanged':True,'source_roofs_unchanged':True},
        'limits':['Widths and pole positions are dated inventory facts, not current field verification.',
            'Road and sidewalk edges are derived from OSM centerlines, not surveyed polygons. ROW_Width is never pavement width.',
            'Ambiguous, zero-width, divided-carriageway and building-conflicting road matches retain the OSM/default illustration.',
            'Pole heights, arms, crossarms and decorative shapes remain illustrative. Wire connectivity is unavailable and is not generated for recorded poles.',
            'Blank source copyright/licence fields remain blank; no named open-data licence is asserted for Town GIS facts. OSM-derived data retains ODbL.']}
    write('report.json',report)
    manifest=load(ROOT/CITY.town.out/'walk/manifest.json')
    manifest['city']['layers']=[r for r in manifest['city']['layers'] if r['key'] not in ['sidewalks','street-profile','street-poles']]
    for key,file,label,kind,count in [('sidewalks','sidewalks.json.gz','Inventory-informed sidewalk illustration','area',len(walk_features)),
        ('street-profile','roads.json.gz','Town road widths on unchanged OSM centerlines','line',len(enriched)),
        ('street-poles','poles.json.gz','Town pole inventory positions; illustrative models','point',len(poles))]:
        path=OUT/file
        manifest['city']['layers'].append({'key':key,'path':str(path.relative_to(ROOT)),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
            'bytes':path.stat().st_size,'count':count,'label':label,'group':'Street inventory','kind':kind})
    (ROOT/CITY.town.out/'walk/manifest.json').write_text(json.dumps(manifest,separators=(',',':'),ensure_ascii=False))
    print(json.dumps({k:report[k] for k in ['counts','poles','road_features','sidewalk_polygons','pole_features']},indent=2))


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--cache',type=Path,default=CACHE);assemble(p.parse_args().cache)
