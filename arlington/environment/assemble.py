"""Offline pedestrian/street environment adapter, configured by cities/arlington.py."""
from collections import Counter
import gzip
import hashlib
import json
import math
from pathlib import Path
import sys
import pyproj
import shapely
from shapely.geometry import Point,LineString,Polygon

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from cities import load
CITY=load('arlington');GRID=CITY.grid;CONFIG=CITY.streetscape
OUT=ROOT/CONFIG.out
CACHE=Path.home()/'Library/Caches/open-arlington'/CONFIG.cache
ORIGIN=GRID.origin
TAGS={'highway','crossing','crossing:markings','crossing:signals','traffic_signals','direction','barrier','height','material','fence_type','natural','kerb','wheelchair','access','foot','bicycle','layer','bridge','tunnel','width','surface','footway','traffic_signals:direction'}
DEFAULTS={'motorway':44,'trunk':40,'primary':40,'secondary':34,'tertiary':30,'unclassified':24,'residential':24,'living_street':20,'service':12,'track':10,'busway':12}

def read(path):
    p=Path(path);b=p.read_bytes();return json.loads(gzip.decompress(b) if p.suffix=='.gz' else b)

def polygon(rings):
    return shapely.make_valid(shapely.union_all([Polygon([(r[i]/10,r[i+1]/10)for i in range(0,len(r),2)],
        [[(h[i]/10,h[i+1]/10)for i in range(0,len(h),2)]for h in holes])for r,*holes in rings]))

def encode(g):
    if g.is_empty:return []
    if g.geom_type=='Polygon':
        def ring(r):return [round(v*10)for xy in list(r.coords)[:-1]for v in xy]
        return [[ring(g.exterior),*[ring(r)for r in g.interiors]]]
    return [p for part in getattr(g,'geoms',[])for p in encode(part)]

def line_parts(g):
    if g.is_empty:return []
    if g.geom_type=='LineString':return [g] if g.length>=1 else []
    return [p for x in getattr(g,'geoms',[])for p in line_parts(x)]

def flat(line):return [round(v*10)for xy in line.coords for v in xy]

def width_ft(value,default=5,maximum=30):
    try:
        s=str(value).lower().strip()
        if s.endswith(('ft','feet')):v=float(s.replace('feet','').replace('ft','').strip())
        else:v=float(s.replace('m','').strip())*3937/1200
        return v if .5<=v<=maximum else default
    except (ValueError,TypeError):return default

def feature_lines(f):
    parts=[f['g']]if isinstance(f['g'][0],(int,float))else f['g']
    return [LineString([(r[i]/10,r[i+1]/10)for i in range(0,len(r),2)])for r in parts if len(r)>=4]

def walkable(tags):
    return tags.get('access')not in ['private','no'] and tags.get('foot')!='no' and tags.get('bridge')not in ['yes','viaduct'] and tags.get('tunnel')!='yes' and tags.get('layer','0')in ['0',0,None]

def assemble():
    snap=read(ROOT/CONFIG.snapshot);boundary=polygon(snap['boundary']);context=boundary.buffer(400)
    buildings=[polygon(b['rings'])for b in snap['buildings']];occupied=shapely.union_all(buildings).buffer(.35)
    shapely.prepare(context);shapely.prepare(occupied)
    def clear_native(line):
        g=line if context.covers(line)else line.intersection(context)
        return g.difference(occupied)if occupied.intersects(g)else g
    roads=read(ROOT/CITY.town.out/'streets/roads.json.gz')['features']
    profiles=read(ROOT/CITY.town.out/'streets/profiles.json');by_town={r['OBJECTID']:r for r in profiles['records']}
    by_osm={r['osm']:r for r in profiles['profiles']}
    walk_sources=read(ROOT/CITY.town.out/'osm/sidewalks.json.gz')['features']
    path_sources=read(ROOT/CITY.town.out/'osm/paths.json.gz')['features']
    # A road inventory width can describe an older/narrower carriageway. Override
    # only its display width when an independent OSM width AND parallel mapped
    # sidewalks on both sides corroborate a much wider corridor. Raw facts stay.
    side_lines=[g for f in walk_sources if walkable(f.get('tags',{}))for g in feature_lines(f)]
    side_tree=shapely.STRtree(side_lines)
    def corroborated_width(line,town,osm):
        if not town or osm<town+12:return False
        votes=0
        for fraction in [.2,.5,.8]:
            d=line.length*fraction;p=line.interpolate(d);a=line.interpolate(max(0,d-3));b=line.interpolate(min(line.length,d+3))
            dx,dy=b.x-a.x,b.y-a.y;length=math.hypot(dx,dy)
            if not length:continue
            dx/=length;dy/=length;sides={1:math.inf,-1:math.inf}
            for i in side_tree.query(p.buffer(75)):
                g=side_lines[int(i)];at=g.project(p);q=g.interpolate(at);a=g.interpolate(max(0,at-3));b=g.interpolate(min(g.length,at+3));ex,ey=b.x-a.x,b.y-a.y
                if abs(ex*dx+ey*dy)<.9*math.hypot(ex,ey):continue
                dist=p.distance(q);sign=1 if dx*(q.y-p.y)-dy*(q.x-p.x)>0 else -1
                if dist>=8:sides[sign]=min(sides[sign],dist)
            corridor=sum(sides.values())-5
            if abs(corridor-osm)<=max(12,osm*.2)and corridor>town+12:votes+=1
        return votes>=2
    raw_path=CACHE/'osm-street-details.json';assert hashlib.sha256(raw_path.read_bytes()).hexdigest()==CONFIG.sources['osm-details'].sha256
    details=read(raw_path);convert=pyproj.Transformer.from_crs(4326,GRID.crs,always_xy=True)
    barriers=[];crossings=[];signals=[];counts=Counter()
    for r in details['elements']:
        tags={k:v for k,v in r.get('tags',{}).items()if k in TAGS}
        if r['type']=='node':
            x,y=convert.transform(r['lon'],r['lat']);geom=Point(x-ORIGIN[0],y-ORIGIN[1])
        elif r.get('geometry'):
            xy=[convert.transform(p['lon'],p['lat'])for p in r['geometry']];geom=LineString([(x-ORIGIN[0],y-ORIGIN[1])for x,y in xy])
        else:continue
        if not context.intersects(geom):continue
        geom=geom.intersection(context);identity=f'{r["type"]}/{r["id"]}'
        if tags.get('highway')in ['crossing','traffic_signals'] and geom.geom_type=='Point':
            f={'id':identity,'kind':'point','g':[round(geom.x*10),round(geom.y*10)],'tags':tags}
            (crossings if tags['highway']=='crossing'else signals).append(f)
            if boundary.intersects(geom):counts[tags['highway']+'_nodes']+=1
        if tags.get('barrier'):
            for part in line_parts(geom) if geom.geom_type!='Point'else [geom]:
                barriers.append({'id':identity,'kind':'point'if part.geom_type=='Point'else'line',
                    'g':[round(part.x*10),round(part.y*10)]if part.geom_type=='Point'else flat(part),'tags':tags})
                if boundary.intersects(part):counts['barrier_'+tags['barrier']]+=1
    # Existing OSM crossing ways are actual line geometry; the new node import
    # supplies marking/signal information missing from the old way-only extract.
    for f in path_sources:
        if f.get('tags',{}).get('footway')=='crossing':
            for g in feature_lines(f):
                for part in line_parts(g.intersection(context)):
                    crossings.append({**f,'id':'way/'+str(f['id']),'g':flat(part)})
    road_shapes=[];fallback=[];fallback_lines=[];road_geoms=[];road_names=[]
    for f in roads:
        tags=f['tags'];kind=tags.get('highway','').replace('_link','')
        osm_width=width_ft(tags.get('width'),0,120);town_width=tags.get('arlington:surface_ft')
        if any(corroborated_width(g,town_width,osm_width)for g in feature_lines(f)):
            tags['arlington:draw_surface_ft']=round(osm_width,2)
            tags['arlington:draw_width_basis']='OSM tagged width corroborated by parallel mapped sidewalks on both sides; Town raw width retained'
            counts['display_width_conflicts_reconciled']+=1
        width=tags.get('arlington:draw_surface_ft')or town_width or osm_width or DEFAULTS.get(kind,0)
        if not width:continue
        p=by_osm.get(f['id']);left=tags.get('arlington:left_sidewalk_ft');right=tags.get('arlington:right_sidewalk_ft')
        if p:
            row=min((by_town[i]['ROW_Width']or 0)for i in p['town_ids'])
            verge=max(.5,min(4,(row-width-left-right)/2))if row else .5
        else:
            side=tags.get('sidewalk','both');eligible=kind in ['primary','secondary','tertiary','residential','unclassified','living_street']or(kind=='trunk'and tags.get('sidewalk')in ['both','left','right','yes'])
            left=5 if eligible and side not in ['no','none','right']and tags.get('sidewalk:left')!='no'else 0
            right=5 if eligible and side not in ['no','none','left']and tags.get('sidewalk:right')!='no'else 0
            verge=1.5
        tags['arlington:verge_ft']=round(verge,2)
        for line in feature_lines(f):
            road_shapes.append(line.buffer(width/2,cap_style=2,join_style=2));road_geoms.append(line);road_names.append(tags.get('name',''))
            if not walkable(tags)or kind=='motorway':continue
            for sign,sw in [(1,left),(-1,right)]:
                if not sw:continue
                off=sign*(width/2+verge+sw/2)
                for center in line_parts(line.offset_curve(off,join_style=2)):
                    fallback_lines.append((center,tags.get('name',''),sw));fallback.append(center.buffer(sw/2,cap_style=2,join_style=2))
    road_union=shapely.union_all(road_shapes);road_tree=shapely.STRtree(road_geoms)
    def name_at(line):
        mid=line.interpolate(.5,normalized=True);i=int(road_tree.nearest(mid));return road_names[i]or'Footpath'
    explicit=[];mapped_routes=[];crossing_routes=[];other_routes=[]
    for f in walk_sources+path_sources:
        tags=f.get('tags',{});is_side=tags.get('footway')=='sidewalk';is_cross=tags.get('footway')=='crossing'
        if not is_side and tags.get('highway')not in ['footway','path','pedestrian','cycleway','steps']:continue
        if not walkable(tags):continue
        for line in feature_lines(f):
            for part in line_parts(clear_native(line)):
                name=tags.get('name')or name_at(part)
                if is_side:
                    explicit.append(part.buffer(width_ft(tags.get('width'),5)/2,cap_style=2,join_style=2))
                    mapped_routes.append((part,name,'mapped-sidewalk'))
                elif is_cross:crossing_routes.append((part,name,'mapped-crossing'))
                else:other_routes.append((part,name,'mapped-footpath'))
    explicit_area=shapely.union_all(explicit).difference(occupied)
    print(f'Mapped sidewalks: {len(mapped_routes)}; crossing ways: {len(crossing_routes)}',flush=True)
    # Give actual mapped sidewalk locations priority. Inferred bands do not
    # widen them or run alongside as a second, parallel sidewalk.
    inferred=shapely.union_all(fallback).difference(explicit_area.buffer(25)).difference(road_union.buffer(.3)).difference(occupied)
    walk_area=shapely.union_all([explicit_area,inferred]).intersection(context)
    walk_features=[{'id':i,'kind':'area','g':p,'p':{'basis':'OSM sidewalk position/width, else Town-width/ROW-informed offset; curb/planting-strip extents inferred'}}for i,p in enumerate(encode(walk_area))]
    inferred_routes=[]
    inferred_clip=inferred.buffer(.05)
    clip_parts=list(shapely.get_parts(inferred_clip));clip_tree=shapely.STRtree(clip_parts)
    for line,name,width in fallback_lines:
        local_clip=shapely.union_all([clip_parts[int(i)]for i in clip_tree.query(line)])
        for part in line_parts(clear_native(line.intersection(local_clip))):
            if part.length>=6:inferred_routes.append((part,name or name_at(part),'inferred-sidewalk'))
    routes=mapped_routes+crossing_routes+other_routes+inferred_routes
    # Close small longitudinal gaps only through sidewalk ground, never by
    # inventing a crossing over a roadway or through a native building.
    points=[]
    for line,_,_ in routes:points.extend([Point(line.coords[0]),Point(line.coords[-1])])
    ptree=shapely.STRtree(points);connectors=[];seen=set()
    available=walk_area.buffer(.3).difference(occupied)
    clear_ground=context.difference(road_union.buffer(.2)).difference(occupied)
    shapely.prepare(available);shapely.prepare(clear_ground)
    connector_ground=[]
    for i,p in enumerate(points):
        for j in ptree.query(p.buffer(15)):
            j=int(j)
            if j<=i or (i,j)in seen:continue
            seen.add((i,j));q=points[j];d=p.distance(q)
            if .2<d<=15:
                link=LineString([p,q])
                allowed=available.covers(link)
                if not allowed and routes[i//2][1]==routes[j//2][1] and clear_ground.covers(link):
                    dx,dy=(q.x-p.x)/d,(q.y-p.y)/d
                    aligned=[]
                    for endpoint in [i,j]:
                        coords=list(routes[endpoint//2][0].coords);a,b=coords[:2]if endpoint%2==0 else coords[-2:]
                        ex,ey=b[0]-a[0],b[1]-a[1];aligned.append(abs(dx*ex+dy*ey)/max(.01,math.hypot(ex,ey))>.85)
                    allowed=all(aligned)
                    if allowed:connector_ground.append(link.buffer(2.5,cap_style=2))
                if allowed:connectors.append((link,name_at(link),'sidewalk-join'))
    routes+=connectors
    if connector_ground:
        walk_area=shapely.union_all([walk_area,*connector_ground]).difference(occupied)
        walk_features=[{'id':i,'kind':'area','g':p,'p':{'basis':'Mapped sidewalks take priority; inferred widths, verges and short joins'}}for i,p in enumerate(encode(walk_area))]
    # Fence/wall records stop pedestrian routes except at mapped, accessible gates.
    wall_shapes=[g for f in barriers if f['kind']=='line'and f['tags']['barrier']in ['fence','wall','retaining_wall','hedge','guard_rail','chain']for g in feature_lines(f)]
    gate_shapes=[Point(f['g'][0]/10,f['g'][1]/10).buffer(5)for f in barriers if f['kind']=='point'and f['tags']['barrier']in ['gate','lift_gate']and f['tags'].get('access')not in ['private','no']and f['tags'].get('foot')!='no']
    blocked=shapely.union_all(wall_shapes).buffer(.6).difference(shapely.union_all(gate_shapes))
    if not blocked.is_empty:routes=[(part,name,basis)for line,name,basis in routes for part in line_parts(line.difference(blocked))]
    print(f'Pedestrian source parts: {len(routes)}; short sidewalk joins: {len(connectors)}',flush=True)
    noded=shapely.union_all([r[0]for r in routes]);r_geoms=[r[0]for r in routes];rtree=shapely.STRtree(r_geoms)
    paths=[];route_features=[];lengths=Counter()
    for line in line_parts(noded):
        if line.length<.6:continue
        i=int(rtree.nearest(line.interpolate(.5,normalized=True)));_,name,basis=routes[i]
        g=flat(line)
        # The same rounded geometry supplies endpoints and node IDs.
        paths.append([name,g,0,f'ped:{g[0]},{g[1]}',f'ped:{g[-2]},{g[-1]}'])
        route_features.append({'id':len(paths)-1,'kind':'line','g':g,'tags':{'name':name,'highway':'footway','basis':basis}});lengths[basis]+=line.length
    parent={}
    def find(a):
        parent.setdefault(a,a)
        while parent[a]!=a:parent[a]=parent[parent[a]];a=parent[a]
        return a
    for p in paths:
        a,b=find(p[3]),find(p[4]);parent[a]=b
    components=Counter()
    for p in paths:components[find(p[3])]+=LineString([(p[1][i]/10,p[1][i+1]/10)for i in range(0,len(p[1]),2)]).length
    OUT.mkdir(parents=True,exist_ok=True)
    def write(name,obj):
        raw=json.dumps(obj,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode();p=OUT/name;p.write_bytes(gzip.compress(raw,mtime=0)if name.endswith('.gz')else raw)
        return {'path':str(p.relative_to(ROOT)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size}
    write('roads.json.gz',{'features':roads});write('sidewalks.json.gz',{'features':walk_features});write('walking.json.gz',{'features':route_features,'paths':paths})
    write('crossings.json.gz',{'features':crossings});write('signals.json.gz',{'features':signals});write('barriers.json.gz',{'features':barriers})
    report={'schema':1,'profile':CITY.name,'grid':{'crs':GRID.crs,'origin':GRID.origin},'osm_timestamp':details['osm3s']['timestamp_osm_base'],
        'counts':dict(counts),'sidewalk_polygons':len(walk_features),'mapped_sidewalk_parts':len(mapped_routes),'walking_edges':len(paths),
        'walking_length_ft':{k:round(v)for k,v in lengths.items()},'walking_components':len(components),'largest_components_ft':sorted([round(v)for v in components.values()],reverse=True)[:10],
        'limits':['Mapped sidewalk locations take priority; unmapped widths, planting strips and joins remain inferred.',
            'No Town vector-tile export was attempted. Native buildings, heights, roofs and original road graph remain unchanged.',
            'Pedestrian graph includes mapped crossings; disconnected components stop rather than create unrecorded road crossings.',
            'Mapillary remains paused. Barrier dimensions/materials are illustrative where OSM tags are absent.']}
    write('report.json',report)
    manifest=read(ROOT/CITY.town.out/'walk/manifest.json')
    replacements={'sidewalks':('sidewalks.json.gz',len(walk_features),'area'),'street-profile':('roads.json.gz',len(roads),'line'),
        'walking':('walking.json.gz',len(route_features),'line'),'barriers':('barriers.json.gz',len(barriers),'line')}
    manifest['city']['layers']=[r for r in manifest['city']['layers']if r['key']not in replacements]
    for key,(filename,count,kind)in replacements.items():
        p=OUT/filename;manifest['city']['layers'].append({'key':key,'path':str(p.relative_to(ROOT)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size,'count':count,'kind':kind,'label':key,'group':'Pedestrian environment'})
    for key,features in [('crossings',crossings),('signals',signals)]:
        p=OUT/(key+'.json.gz');ref=next(r for r in manifest['osm']['layers']if r['key']==key)
        ref.update(path=str(p.relative_to(ROOT)),sha256=hashlib.sha256(p.read_bytes()).hexdigest(),bytes=p.stat().st_size,count=len(features))
    manifest['profile']={'name':CITY.name,'registry':'cities/arlington.py','crs':GRID.crs,'origin':GRID.origin}
    (ROOT/CITY.town.out/'walk/manifest.json').write_text(json.dumps(manifest,separators=(',',':'),ensure_ascii=False))
    print(json.dumps(report,indent=2))

if __name__=='__main__':assemble()
