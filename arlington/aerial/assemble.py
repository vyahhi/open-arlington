"""Offline RGB-IR ground evidence for the retained Medford street section.

Spectral thresholds are deliberately abstaining: this is a dated, approximate
paving/vegetation interpretation, not a survey, material classifier or access map.
"""
import base64,gzip,hashlib,json,math,sys
from collections import Counter
from pathlib import Path
import numpy as np
import laspy,pyproj
import rasterio
from rasterio import features
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.vrt import WarpedVRT
from rasterio.warp import transform_bounds
from rasterio.windows import Window
from scipy import ndimage as ndi
import shapely
from shapely.geometry import shape

ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT))
from cities import load
from arlington.environment.assemble import read,polygon,encode,feature_lines,width_ft,DEFAULTS
from arlington.aerial.fetch import CACHE,digest
CITY=load('arlington');OUT=ROOT/'data/arlington/aerial';STEP=1.5;SUPPORT_STEP=4.5
METHOD='aerial-rgbir-2025-v1'

def disk(radius):
    y,x=np.ogrid[-radius:radius+1,-radius:radius+1]
    return x*x+y*y<=radius*radius

def spectral(rgbir):
    r,g,b,n=rgbir.astype(np.float32)
    ndvi=(n-r)/np.maximum(n+r,1)
    bright=(r+g+b)/3
    chroma=(np.maximum.reduce([r,g,b])-np.minimum.reduce([r,g,b]))/np.maximum(bright,1)
    valid=(np.min(rgbir,axis=0)>2)&(np.max(rgbir,axis=0)<253)
    # Darkness is unknown, not asphalt. Brown soil and dormant turf are also
    # withheld by the NIR/chroma gates. No grayscale-only paving guess.
    hard=valid&(bright>=48)&(bright<=212)&(chroma<=.25)&(ndvi>=-.18)&(ndvi<=.10)&(n>=30)
    vegetation=valid&(ndvi>=.25)&(n>=55)
    return hard,vegetation,valid,ndvi

def mosaic(snap,receipt):
    boundary=polygon(snap['boundary']);w,s,e,n=boundary.bounds
    w=math.floor((w-12)/SUPPORT_STEP)*SUPPORT_STEP;n=math.ceil((n+12)/SUPPORT_STEP)*SUPPORT_STEP
    cols=math.ceil((e+12-w)/SUPPORT_STEP)*3;rows=math.ceil((n-s+12)/SUPPORT_STEP)*3
    transform=Affine(STEP,0,w,0,-STEP,n)
    pin=hashlib.sha256(json.dumps(receipt,sort_keys=True).encode()).hexdigest()
    path=CACHE/f'mosaic-{STEP}ft-{pin[:12]}.tif'
    if not path.exists():
        absolute=Affine(STEP,0,w+CITY.grid.origin[0],0,-STEP,n+CITY.grid.origin[1])
        tmp=path.with_suffix('.part.tif')
        with rasterio.open(tmp,'w+',driver='GTiff',width=cols,height=rows,count=4,dtype='uint8',crs=CITY.grid.crs,
                           transform=absolute,compress='deflate',tiled=True)as dst:
            for row in receipt['tiles']:
                p=CACHE/row['image']
                if digest(p)!=row['image_sha256']:raise ValueError('Changed image: '+str(p))
                with rasterio.open(p)as src:
                    if src.count!=4 or src.crs.to_epsg()!=6348:raise ValueError('Expected RGB-IR NAD83(2011) UTM 19N')
                    l,b,r,t=transform_bounds(src.crs,CITY.grid.crs,*src.bounds,densify_pts=21)
                    x0=max(0,math.floor((l-absolute.c)/STEP));x1=min(cols,math.ceil((r-absolute.c)/STEP))
                    y0=max(0,math.floor((absolute.f-t)/STEP));y1=min(rows,math.ceil((absolute.f-b)/STEP))
                    if x0>=x1 or y0>=y1:continue
                    win=Window(x0,y0,x1-x0,y1-y0)
                    with WarpedVRT(src,crs=CITY.grid.crs,transform=absolute,width=cols,height=rows,
                                   resampling=Resampling.average,nodata=0)as vrt:
                        data=vrt.read(window=win)
                    # Bounding boxes overlap at the rotated UTM tile boundaries;
                    # their nodata must never erase a previous tile's real pixels.
                    old=dst.read(window=win);covered=data[0]>0
                    old[:,covered]=data[:,covered];dst.write(old,window=win)
                print('Resampled',row['name'],flush=True)
        tmp.rename(path)
    return path,transform,cols,rows,boundary

def bounded_window(bounds,t,cols,rows):
    w,s,e,n=bounds;x0=max(0,math.floor((w-t.c)/STEP));x1=min(cols,math.ceil((e-t.c)/STEP))
    y0=max(0,math.floor((t.f-n)/STEP));y1=min(rows,math.ceil((t.f-s)/STEP))
    return Window(x0,y0,max(0,x1-x0),max(0,y1-y0))

def mask(g,t,dimensions):
    return features.rasterize([(g,1)],out_shape=dimensions,transform=t,dtype='uint8').astype(bool)if not g.is_empty else np.zeros(dimensions,bool)

def connected_parts(hard,occupied,parcel_mask):
    clean=hard&~occupied&parcel_mask
    # Opening removes thin noise; it never adds a pixel outside the original
    # low-NDVI neutral evidence. Unknown/occluded gaps are not reconstructed.
    wide=ndi.binary_opening(clean,structure=disk(2))
    narrow=clean&~ndi.binary_dilation(wide,structure=disk(1))
    return clean,wide,narrow

def elevated_roofs(snap):
    """An independent 2021 class-6 veto for roofs missing from old footprints.

    Absence is unknown; this never claims a current elevation or changes roofs.
    Class-6 returns >6 ft above the existing bare-earth DEM exclude paving.
    """
    source=ROOT/'arlington/pipeline/sources/ept';selection=(source/'selection.json').read_bytes()
    pin=hashlib.sha256(selection).hexdigest();cache=CACHE/f'roof-veto-3ft-{pin[:12]}.npz'
    terrain=snap['terrain'];w,s,e,n=[terrain[k]for k in ['west','south','east','north']];step=3
    cols,rows=math.ceil((e-w)/step),math.ceil((n-s)/step)
    if cache.exists():return np.load(cache)['mask'],Affine(step,0,w,0,-step,n),pin
    top=np.full((rows,cols),-np.inf,np.float32);convert=pyproj.Transformer.from_crs(3857,CITY.grid.crs,always_xy=True)
    for i,key in enumerate(json.loads(selection)['nodes']):
        data=laspy.read(source/'data'/f'{key}.laz');use=np.asarray(data.classification)==6
        if use.any():
            x,y=convert.transform(np.asarray(data.x)[use],np.asarray(data.y)[use]);x-=CITY.grid.origin[0];y-=CITY.grid.origin[1]
            z=np.asarray(data.z)[use]*3937/1200;c=np.floor((x-w)/step).astype(int);r=np.floor((n-y)/step).astype(int)
            keep=(c>=0)&(c<cols)&(r>=0)&(r<rows);np.maximum.at(top,(r[keep],c[keep]),z[keep])
        if i%500==0:print('Independent elevated-roof veto',i,flush=True)
    size=terrain['size'];dem=np.asarray(terrain['values']).reshape(size,size);occupied=np.zeros((rows,cols),bool)
    for start in range(0,rows,256):
        end=min(rows,start+256);rr,cc=np.mgrid[start:end,0:cols];x=w+(cc+.5)*step;y=n-(rr+.5)*step
        cx=np.clip((x-w)/(e-w)*(size-1),0,size-1.000001);ry=np.clip((n-y)/(n-s)*(size-1),0,size-1.000001)
        ix,jy=cx.astype(int),ry.astype(int);u,v=cx-ix,ry-jy
        ground=dem[jy,ix]*(1-u)*(1-v)+dem[jy,ix+1]*u*(1-v)+dem[jy+1,ix]*(1-u)*v+dem[jy+1,ix+1]*u*v
        occupied[start:end]=top[start:end]-ground>6
    occupied=ndi.binary_dilation(occupied,structure=disk(1));np.savez_compressed(cache,mask=occupied)
    return occupied,Affine(step,0,w,0,-step,n),pin

def town_exclusions():
    # Reuse the existing fork's Esri polygon/hole decoder. Only geometry and the
    # active flag are read; none of the original attributes are published.
    sys.path.insert(0,str(ROOT/'arlington/pipeline/scripts'))
    from town_data import esri_polygon
    files=sorted((ROOT/'arlington/pipeline/sources/town').glob('buildings-[0-9][0-9][0-9][0-9][0-9].json'))
    pin=hashlib.sha256();geoms=[]
    for p in files:
        data=p.read_bytes();pin.update(data)
        for f in json.loads(data)['features']:
            if f['attributes'].get('IsActive')!='N':
                g=esri_polygon(f['geometry'])
                geoms.append(shapely.transform(g,lambda xy:xy-np.array(CITY.grid.origin)))
    layer=CITY.streetscape.sources['town-structure-mask']
    if pin.hexdigest()!=layer.sha256 or len(geoms)!=layer.rows:raise ValueError('Changed Town exclusion snapshot')
    return geoms

def source_notice():
    return ('Source: MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS; MassDOT; State 911 Department. Spring 2025 RGB-IR orthophotography. No data-use restrictions; source credit requested.\n'+CITY.aerial.metadata+
        '\nDerived paving/vegetation interpretations are approximate and dated; no public-access or surveyed geometry claim. Native parcels/buildings and Town structure/width records retain their separate terms; blank Town licence fields are not relabelled. Road/sidewalk context: © OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright . Independent elevated-roof exclusion: cached USGS 2021 class-6 LiDAR (public domain), not an elevation update.\n')

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    receipt=read(ROOT/'arlington/aerial/sources.json')
    assert receipt['index_sha256']==CITY.aerial.sha256
    snap=read(ROOT/CITY.streetscape.snapshot);path,t,cols,rows,boundary=mosaic(snap,receipt)
    roof_veto,roof_t,roof_pin=elevated_roofs(snap)
    buildings=[polygon(b['rings'])for b in snap['buildings']];btree=shapely.STRtree(buildings)
    exclusions=town_exclusions();xtree=shapely.STRtree(exclusions)
    roads=read(ROOT/CITY.streetscape.out/'roads.json.gz')['features'];roadlines=[];roadpolys=[]
    for f in roads:
        tags=f['tags'];width=tags.get('arlington:draw_surface_ft')or tags.get('arlington:surface_ft')or width_ft(tags.get('width'),DEFAULTS.get(tags.get('highway','').replace('_link',''),24),120)
        for g in feature_lines(f):roadlines.append(g);roadpolys.append(g.buffer(width/2,cap_style=2))
    rtree=shapely.STRtree(roadpolys);ltree=shapely.STRtree(roadlines)
    walks=[polygon([f['g']])for f in read(ROOT/CITY.streetscape.out/'sidewalks.json.gz')['features']]
    wtree=shapely.STRtree(walks)
    water=shapely.union_all([polygon([[f['g']]]if isinstance(f['g'][0],(int,float))else[f['g']])for f in read(ROOT/CITY.town.out/'osm/water.json.gz')['features']if f['kind']=='area'])
    counters=Counter();driveways=[];paths=[];examples=[]
    with rasterio.open(path)as src:
        for parcel in snap['parcels']:
            # Small residential sites only: refuse municipal parks, commercial
            # lots, unbuilt lots, shared institutional parcels and water.
            codes=parcel.get('use_codes',[])
            if not codes or not all(str(c).isdigit()and 101<=int(c)<=111 for c in codes):continue
            if not 1200<=parcel['area_sqft']<=25000:continue
            pg=polygon(parcel['rings']).intersection(boundary)
            if pg.is_empty or water.intersects(pg):continue
            ids=btree.query(pg);bg=shapely.union_all([buildings[int(i)]for i in ids if buildings[int(i)].intersects(pg)])
            if bg.is_empty:continue
            occupied=shapely.union_all([bg,*[exclusions[int(i)]for i in xtree.query(pg)if exclusions[int(i)].intersects(pg)]])
            near=pg.buffer(12);rp=shapely.union_all([roadpolys[int(i)]for i in rtree.query(near)if roadpolys[int(i)].intersects(near)])
            wp=shapely.union_all([walks[int(i)]for i in wtree.query(near)if walks[int(i)].intersects(near)])
            anchor=shapely.union_all([rp.buffer(7),wp.buffer(4)])
            if anchor.is_empty or not pg.intersects(anchor):continue
            win=bounded_window(pg.bounds,t,cols,rows)
            if not win.width or not win.height:continue
            local=t*Affine.translation(win.col_off,win.row_off);data=src.read(window=win)
            hard,veg,valid,ndvi=spectral(data);dims=hard.shape
            pm=mask(pg,local,dims);blocked=mask(occupied.buffer(1.5).union(rp).union(wp),local,dims)
            # Sample the independent height veto at aerial pixel centers.
            rr,cc=np.mgrid[0:dims[0],0:dims[1]];xx=local.c+(cc+.5)*STEP;yy=local.f-(rr+.5)*STEP
            rc=np.floor((xx-roof_t.c)/roof_t.a).astype(int);ry=np.floor((roof_t.f-yy)/roof_t.a).astype(int)
            inside=(rc>=0)&(ry>=0)&(rc<roof_veto.shape[1])&(ry<roof_veto.shape[0]);above=np.zeros(dims,bool)
            above[inside]=roof_veto[ry[inside],rc[inside]];blocked|=above
            clean,wide,narrow=connected_parts(hard,blocked,pm)
            counters['eligible_parcels']+=1
            for kind,pixels,target in [('driveway',wide,driveways),('path',narrow,paths)]:
                labels,count=ndi.label(pixels)
                for obj,sl in enumerate(ndi.find_objects(labels),1):
                    if sl is None:continue
                    pixels_n=int(np.sum(labels[sl]==obj));area=pixels_n*STEP*STEP
                    if not (60 if kind=='driveway'else 18)<=area<=(2500 if kind=='driveway'else 650):continue
                    component=labels[sl]==obj;ct=local*Affine.translation(sl[1].start,sl[0].start)
                    parts=[shape(g)for g,v in features.shapes(component.astype('uint8'),mask=component,transform=ct)if v==1]
                    g=shapely.union_all(parts).simplify(.65,preserve_topology=True).intersection(pg).difference(occupied.buffer(.75).union(rp.buffer(.15)).union(wp.buffer(.15)))
                    g=shapely.set_precision(g,grid_size=.1)
                    if g.is_empty or g.area<15:continue
                    if kind=='path':
                        rect=g.minimum_rotated_rectangle;coords=list(rect.exterior.coords)
                        edges=[math.dist(coords[i],coords[i+1])for i in range(4)];width=min(edges);length=max(edges)
                        if width<2.5 or length<9 or length/width<2 or 2*g.area/g.length<1.8:
                            counters['path_withheld_short_or_fragment']+=1;continue
                    if not g.intersects(anchor)or g.distance(bg)>10:
                        counters[kind+'_withheld_disconnected']+=1;continue
                    if kind=='path' and g.area/g.minimum_rotated_rectangle.area>.92 and g.area>350:
                        counters['path_withheld_pad']+=1;continue
                    # Polygon width and area are pixel interpretations, not legal
                    # use, public access, concrete/asphalt, or observed entrances.
                    gs=encode(g)
                    for poly in gs:
                        target.append({'id':f'{METHOD}:{kind}:{parcel["id"]}:{len(target)}','kind':'area','g':poly,
                            'p':{'parcel':parcel['id'],'basis':METHOD,'interpretation':kind+' candidate','area_sqft':round(polygon([poly]).area,1)}})
            if counters['eligible_parcels']%1000==0:print('Residential sites',counters['eligible_parcels'],len(driveways),len(paths),flush=True)
        # A compact, georeferenced bitmask constrains *illustrative* shrub seeds.
        # It never shifts/removes an inventory trunk or interprets grass as a tree.
        sc,sr=cols//3,rows//3;observed=np.zeros((sr,sc),bool);vegetated=np.zeros((sr,sc),bool)
        for y0 in range(0,rows,384):
            h=min(384,rows-y0);rgb=src.read(window=Window(0,y0,cols,h));_,v,valid,_=spectral(rgb)
            dimensions=(h//3,3,sc,3)
            observed[y0//3:(y0+h)//3]=(valid.reshape(dimensions).mean(axis=(1,3))>=.8)
            vegetated[y0//3:(y0+h)//3]=(v.reshape(dimensions).mean(axis=(1,3))>=.45)
        support={'schema':1,'method':METHOD,'west':t.c,'north':t.f,'step':SUPPORT_STEP,'cols':sc,'rows':sr,
                 'observed':base64.b64encode(np.packbits(observed,bitorder='little')).decode(),
                 'vegetated':base64.b64encode(np.packbits(vegetated,bitorder='little')).decode()}
    def write(name,obj,compressed=False):
        raw=json.dumps(obj,separators=(',',':')).encode();(OUT/name).write_bytes(gzip.compress(raw,mtime=0)if compressed else raw)
    for name,fs in [('driveways',driveways),('paths',paths)]:write(name+'.json.gz',{'schema':1,'method':METHOD,'features':fs},True)
    write('support.json.gz',support,True)
    manifest=read(ROOT/CITY.town.out/'walk/manifest.json');start=next(p['point']for p in manifest['places']if p['key']==manifest['start']['place'])
    center=shapely.Point(start[0]/10,start[1]/10)
    # Published examples cover Center and a reproducible distributed sample;
    # the extraction itself has no address-specific exceptions or hand edits.
    for kind,fs in [('driveway',driveways),('path',paths)]:
        nearby=sorted(fs,key=lambda f:polygon([f['g']]).distance(center))
        distributed=sorted(fs,key=lambda f:hashlib.sha256(f['p']['parcel'].encode()).hexdigest())
        for f in nearby[:3]+distributed[:3]:
            g=polygon([f['g']]);c=g.centroid;line=roadlines[int(ltree.nearest(c))];at=line.interpolate(line.project(c));heading=math.degrees(math.atan2(c.x-at.x,c.y-at.y))%360
            examples.append({'kind':kind,'id':f['id'],'parcel':f['p']['parcel'],'area_sqft':round(g.area,1),'view':[round(at.x,1),round(at.y,1),round(heading,1)],'xy':[round(c.x,1),round(c.y,1)]})
    report={'schema':1,'method':METHOD,'imagery_year':2025,'source_tiles':len(receipt['tiles']),'resampled_pixel_ft':STEP,
            'driveway_candidates':len(driveways),'path_candidates':len(paths),'residential_parcels_with_paving':len({f['p']['parcel']for f in driveways+paths}),
            'counters':dict(counters),'vegetated_support_cells':int(vegetated.sum()),'support_step_ft':SUPPORT_STEP,
            'inventory_trunks_retained':len(snap['trees']),'native_buildings_unchanged':len(buildings),
            'roof_veto':{'source':'Cached USGS 2021 class-6 points; exclusion only, no elevation updates','selection_sha256':roof_pin,'step_ft':3,'height_threshold_ft':6},
            'town_structure_exclusions':{'count':len(exclusions),'sha256':CITY.streetscape.sources['town-structure-mask'].sha256,'role':'Additional exclusion only; native rendered buildings unchanged'},
            'examples':examples,'limitations':'Automated low-NDVI neutral paving candidates on residential parcels. Shadows, occlusion, tinted surfaces and narrow paths cause omissions. No surveyed edges, material, legal/public access or entrances. Shrubs remain illustration, allowed only where 2025 vegetation is visible. Leaf-off absence never removes inventory or LiDAR trees.'}
    write('report.json',report)
    write('sources.json',receipt)
    (OUT/'NOTICE.txt').write_text(source_notice())
    manifest_path=ROOT/CITY.town.out/'walk/manifest.json';manifest=read(manifest_path)
    manifest['city']['layers']=[r for r in manifest['city']['layers']if not r['key'].startswith('aerial-')]
    for name in ['driveways','paths']:
        file=OUT/(name+'.json.gz');data=file.read_bytes()
        manifest['city']['layers'].append({'key':'aerial-'+name,'path':str(file.relative_to(ROOT)),
            'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'count':len(driveways if name=='driveways'else paths),
            'kind':'area','label':'2025 aerial-derived '+name+' candidates','group':'Aerial interpretation'})
    file=OUT/'support.json.gz';data=file.read_bytes()
    manifest['aerial']={'support':{'path':str(file.relative_to(ROOT)),'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)},
                       'method':METHOD,'date':CITY.aerial.date,'source':CITY.aerial.metadata}
    manifest_path.write_text(json.dumps(manifest,separators=(',',':')))
    print(json.dumps({k:v for k,v in report.items()if k!='examples'},indent=2))

if __name__=='__main__':main()
