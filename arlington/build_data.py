"""Adapt Arlington's audited snapshot to the existing OpenMedford data contracts.

No renderer lives here. Geometry, streets, buildings, trees and movement are all
drawn by the upstream Medford/Cambridge modules.
"""
import csv
import gzip
import hashlib
import json
import math
import sys
from collections import defaultdict, Counter
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import Polygon, LineString, box

ROOT=Path(__file__).resolve().parents[1]
PIPE=ROOT/'arlington/pipeline'
sys.path.insert(0,str(ROOT));sys.path.insert(0,str(PIPE/'scripts'))
from medford_walk.fronts import front_class, FRONTS
from check_snapshot import ground
from build_data import read_table
from fetch_sources import SOURCES
import zipfile

from cities import load
CITY=load('arlington')
OUT=ROOT/CITY.town.out
SNAPSHOT=json.loads(gzip.decompress((ROOT/CITY.streetscape.snapshot).read_bytes()))
D=SNAPSHOT


def write(path,value,compressed=False):
    path=OUT/path;path.parent.mkdir(parents=True,exist_ok=True)
    raw=json.dumps(value,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
    path.write_bytes(gzip.compress(raw,mtime=0) if compressed else raw)
    return {'path':str(path.relative_to(ROOT)),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'bytes':path.stat().st_size}


def ref(path,**values):
    path=OUT/path
    return {'path':str(path.relative_to(ROOT)),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'bytes':path.stat().st_size,**values}


def numeric(value):
    try:return float(value)
    except (ValueError,TypeError):return 0


def shape(rings):
    return shapely.union_all([Polygon(np.array(p[0]).reshape(-1,2)/10,
        [np.array(h).reshape(-1,2)/10 for h in p[1:]]) for p in rings])


def encode(geometry):
    parts=getattr(geometry,'geoms',[geometry]);out=[]
    for p in parts:
        if p.geom_type!='Polygon' or p.area<.1:continue
        out.append([[int(round(v*10)) for xy in list(r.coords)[:-1] for v in xy] for r in [p.exterior,*p.interiors]])
    return out


def assemble():
    buildings=D['buildings'];parcels=D['parcels'];t=D['terrain']
    tiles=defaultdict(lambda:{'b':[],'p':[]})
    for row,b in enumerate(buildings,1):
        cell=(math.floor(b['xy'][0]/1000),math.floor(b['xy'][1]/1000))
        tiles[cell]['b'].append([row,b['id'],b['imagery_date'],b['source'],b['source_type'],b['rings']])
    for p in parcels:
        g=shape(p['rings']);x0,y0,x1,y1=g.bounds
        for i in range(math.floor(x0/1000),math.floor(x1/1000)+1):
            for j in range(math.floor(y0/1000),math.floor(y1/1000)+1):
                rings=encode(g.intersection(box(i*1000,j*1000,(i+1)*1000,(j+1)*1000)))
                if rings:tiles[i,j]['p'].append([p['id'],p['address'],'FEE',rings])
    entries=[]
    for (i,j),tile in sorted(tiles.items()):
        name=f'walk/tiles/{i}_{j}.json.gz';write(Path(name),{'schema':1,'tile':[i,j],**tile},True)
        entries.append({'tile':[i,j],'file':f'tiles/{i}_{j}.json.gz','buildings':len(tile['b']),'parcels':len(tile['p']),
            **{k:v for k,v in ref(Path(name)).items() if k!='path'}})
    print(f'Adapted {len(buildings)} buildings and {len(parcels)} parcels into {len(entries)} upstream Walk tiles',flush=True)
    # Upstream terrain contract uses square posts. Resample the georeferenced display DEM, without claiming added accuracy.
    step=50;cols=math.ceil((t['east']-t['west'])/step)+1;rows=math.ceil((t['north']-t['south'])/step)+1
    values=[[round(ground(t,t['west']+c*step,t['north']-r*step)*10) for c in range(cols)] for r in range(rows)]
    write(Path('layers/terrain.json'),{'grid':{'west':t['west'],'north':t['north'],'step':step,'cols':cols,'rows':rows},
        'values':values,'min_ft':min(t['values']),'max_ft':max(t['values']),'source':'USGS 3DEP 2021; interpolated from georeferenced Arlington snapshot'})
    # OSM source tags are retained instead of making another street renderer.
    raw=json.loads((SOURCES/'osm.json').read_text());tags={f['id']:f.get('tags',{}) for f in raw['elements']}
    layers=defaultdict(list);street_shapes=[];walk_shapes=[]
    footprints=[shape(b['rings']) for b in buildings];footprint_union=shapely.union_all(footprints)
    boundary=shape(D['boundary']);context=boundary.buffer(400)
    def width(r):
        defaults={'motorway':65,'trunk':48,'primary':38,'secondary':34,'tertiary':29,'residential':22,'service':13,'living_street':17,'unclassified':22}
        try:
            w=float(str(r.get('width','')).replace(' m',''))*3937/1200
            if 4<=w<=140:return w
        except ValueError:pass
        return defaults.get(r['kind'],22 if r['kind'].endswith('_link') else 0)
    for r in D['osm']['roads']:
        xy=np.array(r['xy']).reshape(-1,2);g=LineString(xy).intersection(context)
        if g.is_empty:continue
        rt={**tags.get(r['id'],{}),'highway':r['kind'],'name':r['name']}
        target='sidewalks' if rt.get('footway')=='sidewalk' else 'streets' if width(r)>0 else 'paths'
        for part in getattr(g,'geoms',[g]):
            if part.geom_type!='LineString':continue
            points=[int(round(v*10)) for xy in part.coords for v in xy]
            layers[target].append({'id':r['id'],'kind':'line','g':points,'tags':rt})
            if target=='streets':
                w=width(r);street_shapes.append(part.buffer(w/2,cap_style=2,join_style=2))
                if r['kind'] in ['primary','secondary','tertiary','residential','unclassified','living_street'] and rt.get('sidewalk') not in ['no','none']:
                    walk_shapes.append(part.buffer(w/2+6,cap_style=2,join_style=2).difference(part.buffer(w/2+.5,cap_style=2,join_style=2)))
            elif target=='sidewalks':walk_shapes.append(part.buffer(2.5,cap_style=2,join_style=2))
    road_union=shapely.union_all(street_shapes)
    walks=shapely.union_all(walk_shapes).difference(road_union).difference(footprint_union).simplify(.25,preserve_topology=True)
    for i,p in enumerate(encode(walks)):
        layers['derived-sidewalks'].append({'id':i,'kind':'area','g':p,'p':{'basis':'Illustrative sidewalk extent inferred from OSM centerline/side tags; not municipal sidewalk polygons'}})
    for a in D['osm']['areas']:
        for p in a['rings']:layers['water' if a['kind']=='water' else 'parks'].append({'id':a['id'],'kind':'area','g':p,'tags':{'name':a['name']}})
    for s in D['osm']['streams']:layers['water'].append({'kind':'line','g':[round(v*10) for v in s['xy']],'tags':{'name':s['name']}})
    layers['boundary']=[{'kind':'area','g':p} for p in D['boundary']]
    osm=[]
    for key in ['streets','sidewalks','paths','crossings','signals','parks','water','boundary','sand','pools']:
        name=Path(f'osm/{key}.json.gz');write(name,{'features':layers[key]},True)
        osm.append(ref(name,key=key,count=len(layers[key]),label=key.replace('-',' ').title()))
    sw=Path('city/sidewalks.json.gz');write(sw,{'features':layers['derived-sidewalks']},True)
    city_layers=[ref(sw,key='sidewalks',count=len(layers['derived-sidewalks']),label='Inferred sidewalk sections (illustration)',group='Street illustration',kind='area',last_edit='2026-12-28')]
    # Upstream native tree table, with Arlington height preserved as a distinct source field.
    strings=sorted({r['common_name'] or r['genus'] or 'Tree' for r in D['trees']});string_index={s:i for i,s in enumerate(strings)}
    tree_fields=['OBJECTID','east','north','Common_Name','Diameter_at_Breast_Height','Height']
    tree_rows=[[r['object_id'],round(r['xy'][0]*10),round(r['xy'][1]*10),string_index[r['common_name'] or r['genus'] or 'Tree'],r['dbh_inches'] or 0,r['height_ft']] for r in D['trees']]
    write(Path('city/trees.json.gz'),{'fields':tree_fields,'strings':strings,'trees':tree_rows},True)
    fp_tree=shapely.STRtree(footprints)
    clear=[]
    for r in D['trees']:
        p=shapely.Point(*r['xy']);nearest=fp_tree.nearest(p);clear.append([r['object_id'],round(min(60,p.distance(footprints[nearest]))*10)])
    crowns=[]
    for x,y,top in D['canopy']['samples']:
        h=top-ground(t,x,y)
        if not 15<=h<=150:continue
        p=shapely.Point(x,y);nearest=fp_tree.nearest(p);distance=p.distance(footprints[nearest])
        crowns.append([round(x*10),round(y*10),round(h*10),round(min(36,max(14,h*.42))*10),None,round(min(60,distance)*10)])
    write(Path('walk/green/canopy.json.gz'),{'rows':crowns,'city_clear':clear,'missing':[],'basis':'Original USGS peak positions/heights; crown widths illustrative'},True)
    heights=OUT/'city/heights.csv';heights.parent.mkdir(parents=True,exist_ok=True)
    with heights.open('w',newline='') as file:
        writer=csv.writer(file,lineterminator='\n');writer.writerow(['source_row','struct_id','height_ft'])
        writer.writerows([row,b['id'],b['height_ft'] if b['height_ft'] is not None else ''] for row,b in enumerate(buildings,1))
    # Preserve actual public assessor style/storeys for upstream facade planning; no ownership fields.
    assess=read_table(zipfile.ZipFile(SOURCES/'parcels.zip'),'M010Assess_CY26_FY26',['LOC_ID','USE_CODE','STYLE','STORIES','YEAR_BUILT','UNITS'])
    by_loc=defaultdict(list)
    for a in assess:by_loc[str(a['LOC_ID']).strip()].append(a)
    styles=[''];p_rows=[]
    for p in parcels:
        records=by_loc[p['id']];a=max(records,key=lambda a:numeric(a.get('STORIES'))) if records else {}
        style=str(a.get('STYLE') or '').strip();use=str(a.get('USE_CODE') or (p['use_codes'][0] if p['use_codes'] else '')).strip()
        if style not in styles:styles.append(style)
        cls=front_class(use+'0' if len(use)==3 else use,style)
        p_rows.append([p['id'],use,styles.index(style),numeric(a.get('STORIES')),int(numeric(a.get('YEAR_BUILT'))),int(numeric(a.get('UNITS'))),FRONTS.index(cls),0,p['address']])
    largest={}
    for row,b in enumerate(buildings,1):
        if b['overlaps']:
            parcel=b['overlaps'][0][0]
            if parcel not in largest or b['area_sqft']>largest[parcel][0]:largest[parcel]=(b['area_sqft'],row)
    fronts=[[row,b['overlaps'][0][0],int(largest[b['overlaps'][0][0]][1]==row),round(b['overlaps'][0][1]*100)] for row,b in enumerate(buildings,1) if b['overlaps']]
    write(Path('walk/fronts/fronts.json.gz'),{'snapshot':D['meta']['snapshot'],'styles':styles,'uses':['Public assessor use code'],'fronts':list(FRONTS),'parcels':p_rows,'structures':fronts},True)
    write(Path('walk/ground/parcel-ground.json'),{'paved':[p['id'] for p in parcels if any(str(c).startswith(('3','4','03','04')) for c in p['use_codes'])]})
    # The separate, pinned businesses/ importer owns the non-empty sign layer.
    # A general GIS data rebuild must not silently erase those public listings.
    if not (OUT/'walk/fronts/signs.json.gz').exists():
        write(Path('walk/fronts/signs.json.gz'),{'signs':[]},True)
    write(Path('walk/feel/addresses.json.gz'),{'addresses':[[a,round(parcels[i]['xy'][0]*10),round(parcels[i]['xy'][1]*10),parcels[i]['id']] for a,i in D['search']]},True)
    skyline=[]
    for row,(b,g) in enumerate(zip(buildings,footprints),1):
        corners=np.array(g.minimum_rotated_rectangle.exterior.coords)[:4];edge=corners[1]-corners[0];length=np.linalg.norm(edge);wide=np.linalg.norm(corners[2]-corners[1]);cx,cy=g.centroid.coords[0]
        skyline.append([row,math.floor(b['xy'][0]/1000),math.floor(b['xy'][1]/1000),cx,cy,length/2,wide/2,math.atan2(edge[1],edge[0])])
    write(Path('walk/skyline/boxes.gz'),{'rows':skyline},True)
    for key,empty in [('service-shapes',{'routes':[],'shapes':[],'stations':[]}),('bus-routes',{'routes':[],'stops':[]})]:write(Path(f'layers/{key}.json'),empty)
    places=[{'key':'arlington-'+p['id'],'name':p['name'],'point':[round(v*10) for v in p['xy']],'source':'https://www.arlingtonma.gov/'} for p in D['places']]
    # Camera configuration on Massachusetts Avenue, not a fabricated source feature.
    start={'x':2874.7,'y':-96.8,'heading':100,'street':'Massachusetts Avenue'}
    places[0]['point']=[round(start['x']*10),round(start['y']*10)]
    manifest={'schema':1,'title':'Arlington Walk','snapshot':D['meta']['snapshot'],'origin':D['meta']['origin'],'crs':D['meta']['crs'],'tile_ft':1000,
        'unit':'0.1 US survey foot','counts':{**D['meta']['counts'],'tiles':len(entries)},'start':{'place':places[0]['key'],'heading_deg':100,'eye_ft':5.5},'places':places,
        'height_basis':['Unknown','2021 USGS roof p99 minus ground-ring median, feet','Arlington TopHeight minus BaseElev, interpreted as feet'],
        'height_basis_by_row':[0]+[1 if b['height_source']=='usgs-lidar-2021' else 2 if b['height_ft'] is not None else 0 for b in buildings],
        'massgis':{'structures':{'title':'MassGIS / Arlington GIS building catalogue','url':'https://www.mass.gov/info-details/massgis-data-building-structures-2-d','credit':'MassGIS and Town of Arlington GIS'},'parcels':{'title':'MassGIS FY2026 parcels','url':'https://www.mass.gov/info-details/massgis-data-property-tax-parcels','credit':'MassGIS'}},
        'osm':{'attribution':'© OpenStreetMap contributors','notice':'OSM layers, ODbL. Sidewalk extents inferred for illustration.','license':'ODbL-1.0','copyright_url':'https://www.openstreetmap.org/copyright','extract_timestamp':D['osm']['timestamp'],'layers':osm},
        'city':{'notice':'Town of Arlington GIS · recorded trees and normalized heights','credit':'Town of Arlington GIS; MassGIS; USGS','terms':'Sources retain their own metadata; illustrations are identified separately.',
            'heights':ref(Path('city/heights.csv'),count=D['meta']['counts']['heights'],basis='USGS LiDAR or Arlington elevation difference; see per-record basis'),
            'trees':ref(Path('city/trees.json.gz'),count=len(tree_rows)),'layers':city_layers},
        'layers':[ref(Path(f'layers/{name}.json'),key=name) for name in ['terrain','service-shapes','bus-routes']],
        'tiles':entries,'notes':['A fork of OpenMedford using its shared Cambridge street renderer.','Tree positions, species and dimensions come from Arlington inventory.','Sidewalk extent, facade/roof forms, cars, people and street furniture are illustrations.','No audio or music is included.']}
    write(Path('walk/manifest.json'),manifest)
    atlas_meta={'title':'Arlington','snapshot':D['meta']['snapshot'],'origin':D['meta']['origin'],'crs':D['meta']['crs'],'unit':'US survey foot','fiscal_year':2026,
        'notice':'Independent dated public-record visualization. Parcel boundaries are for planning, not legal surveys.',
        'walk':'walk/','sources':[{'name':s['name'],'url':s['url'],'modified':'2026','retrieved':'2026-12-28','credit':s['name']} for s in [
            {'name':'Town of Arlington GIS','url':'https://www.arcgis.com/home/item.html?id=1268850555014b0894b4864452029376'},
            {'name':'MassGIS','url':'https://www.mass.gov/info-details/massgis-data-building-structures-2-d'},
            {'name':'USGS 3DEP','url':'https://www.mass.gov/info-details/massgis-data-lidar-terrain-data'}]],
        'heights':{'basis':'2021 USGS LiDAR and normalized Arlington elevation differences','terms':'Source metadata retained; no field survey accuracy claim.','credit':'USGS and Town of Arlington GIS',
            'rule':'LiDAR retained; town gaps transferred only on strong reciprocal footprint overlaps.','matched':len(buildings),'with_height':D['meta']['counts']['heights'],'rate':96.14,'retrieved':'2026-12-28','url':'https://www.arcgis.com/home/item.html?id=1268850555014b0894b4864452029376'},
        'counts':{'parcels':len(parcels),'structures':len(buildings),'heights':D['meta']['counts']['heights']}}
    atlas_parcels=[[p['id'],p['address'],p['area_sqft'],None,'','Assessor use '+','.join(p['use_codes']),'FEE',p['assessor_records'],round(p['xy'][0]*10),round(p['xy'][1]*10),p['rings'],styles[p_rows[i][2]],p_rows[i][4] or '', ''] for i,p in enumerate(parcels)]
    atlas_buildings=[[row,b['id'],b['height_ft'],b['imagery_date'],b['source_type'],b['rings'],[[i,share*100] for i,share in b['overlaps']],'',b['source']] for row,b in enumerate(buildings,1)]
    write(Path('atlas.json.gz'),{'meta':atlas_meta,'p':atlas_parcels,'b':atlas_buildings,'line':D['boundary'],'a':[[a,i] for a,i in D['search'] if a!=parcels[i]['address']]},True)
    write(Path('source-records.json.gz'),{'buildings':buildings,'trees':D['trees'],'meta':D['meta']},True)
    (ROOT/'arlington/views.json').write_text(json.dumps({'arlington-center':start},indent=2)+'\n')
    print(json.dumps({'snapshot':manifest['snapshot'],'counts':manifest['counts'],'upstream':'natea/OpenMedford@ea11a70fa5941bbb8d761645ad777114b2d0620e'},indent=2),flush=True)


if __name__=='__main__':
    assemble()
    from arlington.terrain.assemble import assemble as ground_contact
    ground_contact()
