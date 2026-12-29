"""Conservative crown support from cached, public-domain 2021 class-5 LiDAR.

Not individual-tree segmentation. Town trunk coordinates/species/heights stay
unchanged; crowns overlap and the 2021 leaf-off sample can miss small trees.
"""
import gzip,hashlib,json,math,sys
from collections import Counter
from pathlib import Path
import laspy
import numpy as np
from scipy.ndimage import label
from scipy.spatial import cKDTree
import pyproj,shapely
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT))
from cities import load
from arlington.environment.assemble import read,polygon,feature_lines,width_ft,DEFAULTS,OUT
CITY=load('arlington');STEP=5
CACHE=Path.home()/'Library/Caches/open-arlington/street-source-audit'

def main():
    snap=read(ROOT/CITY.streetscape.snapshot);terrain=snap['terrain']
    west,south,east,north=[terrain[k]for k in ['west','south','east','north']]
    cols,rows=math.ceil((east-west)/STEP)+1,math.ceil((north-south)/STEP)+1
    source=ROOT/'arlington/pipeline/sources/ept';selection=(source/'selection.json').read_bytes();pin=hashlib.sha256(selection).hexdigest()
    cached=CACHE/f'canopy-support-5ft-{pin[:12]}.npz'
    if cached.exists():top=np.load(cached)['top']
    else:
        top=np.full((rows,cols),-np.inf,np.float32);t=pyproj.Transformer.from_crs(3857,CITY.grid.crs,always_xy=True)
        nodes=json.loads(selection)['nodes']
        for i,key in enumerate(nodes):
            data=laspy.read(source/'data'/f'{key}.laz');use=np.asarray(data.classification)==5
            if use.any():
                x,y=t.transform(np.asarray(data.x)[use],np.asarray(data.y)[use]);x-=CITY.grid.origin[0];y-=CITY.grid.origin[1]
                z=np.asarray(data.z)[use]*3937/1200;c=np.floor((x-west)/STEP).astype(int);r=np.floor((y-south)/STEP).astype(int)
                keep=(c>=0)&(c<cols)&(r>=0)&(r<rows);np.maximum.at(top,(r[keep],c[keep]),z[keep])
            if i%400==0:print(f'Class-5 support {i}/{len(nodes)}',flush=True)
        CACHE.mkdir(parents=True,exist_ok=True);np.savez_compressed(cached,top=top)
    size=terrain['size'];dem=np.asarray(terrain['values']).reshape(size,size)
    def ground(x,y):
        c=np.clip((x-west)/(east-west)*(size-1),0,size-1.000001);r=np.clip((north-y)/(north-south)*(size-1),0,size-1.000001)
        i,j=c.astype(int),r.astype(int);u,v=c-i,r-j
        return dem[j,i]*(1-u)*(1-v)+dem[j,i+1]*u*(1-v)+dem[j+1,i]*(1-u)*v+dem[j+1,i+1]*u*v
    def support(x,y,h,limit):
        c,r=int((x-west)/STEP),int((y-south)/STEP);n=math.ceil(limit/STEP)
        r0,r1=max(0,r-n),min(rows,r+n+1);c0,c1=max(0,c-n),min(cols,c+n+1)
        rr,cc=np.mgrid[r0:r1,c0:c1];xx=west+(cc+.5)*STEP;yy=south+(rr+.5)*STEP
        distance=np.hypot(xx-x,yy-y);height=top[r0:r1,c0:c1]-ground(xx,yy)
        mask=(distance<=limit)&(height>=max(8,h*.35))&(height<=160)
        # Use the nearest supported component, not an unrelated neighboring crown.
        groups,count=label(mask,np.ones((3,3)))
        candidates=np.where(mask,distance,np.inf)
        if not count or candidates.min()>10:return None
        nearest=np.unravel_index(candidates.argmin(),candidates.shape);use=groups==groups[nearest]
        if use.sum()<3:return None
        # Equivalent occupied area, bounded by the search radius. This is a local
        # foliage envelope, not a surveyed crown diameter or an exact tree match.
        width=min(2*limit,max(6,2*math.sqrt(int(use.sum())*STEP*STEP/math.pi)))
        return round(width,1),int(use.sum())
    trees=snap['trees'];profiles=[]
    assert hashlib.sha256((ROOT/'arlington/pipeline/public/data/town-trees.json').read_bytes()).hexdigest()==CITY.streetscape.sources['town-trees'].sha256
    for tree in trees:
        x,y=tree['xy'];h=tree['height_ft']or 35;dbh=tree['dbh_inches']or 10
        result=support(x,y,h,max(10,min(30,h*.35,dbh*.65+8)))
        if result:profiles.append({'id':tree['object_id'],'width_ft':result[0],'support_cells':result[1]})
    byid={r['id']:r for r in profiles};townxy=np.array([t['xy']for t in trees]);town=cKDTree(townxy)
    walks=shapely.union_all([polygon([f['g']])for f in read(OUT/'sidewalks.json.gz')['features']]);shapely.prepare(walks)
    roads=shapely.union_all([g.buffer((f['tags'].get('arlington:draw_surface_ft')or f['tags'].get('arlington:surface_ft')or width_ft(f['tags'].get('width'),DEFAULTS.get(f['tags'].get('highway','').replace('_link',''),24),120))/2)for f in read(OUT/'roads.json.gz')['features']for g in feature_lines(f)]);shapely.prepare(roads)
    buildings=shapely.union_all([polygon(b['rings'])for b in snap['buildings']]).buffer(2);shapely.prepare(buildings)
    baseline=read(ROOT/CITY.town.out/'walk/green/canopy.json.gz');kept=[];reasons=Counter();sized=0
    for row in baseline['rows']:
        x,y,h=row[0]/10,row[1]/10,row[2]/10;p=shapely.Point(x,y)
        d,i=town.query([x,y]);tree=trees[int(i)];width=byid.get(tree['object_id'],{}).get('width_ft',min(40,max(8,(tree['height_ft']or 35)*.42)))
        reason='near_inventory_trunk'if d<=max(10,min(24,width*.45))else 'building'if buildings.contains(p)else 'sidewalk'if walks.contains(p)else 'carriageway'if roads.contains(p)else None
        if reason:reasons[reason]+=1;continue
        result=support(x,y,h,min(30,max(10,h*.35)))
        updated=row.copy()
        if result:updated[3]=round(result[0]*10);sized+=1
        kept.append(updated)
    def write(name,obj,compressed=False):
        b=json.dumps(obj,separators=(',',':')).encode();(OUT/name).write_bytes(gzip.compress(b,mtime=0)if compressed else b)
    basis='2021 USGS class-5 local foliage support on 5-ft cells; bounded equivalent-area envelope, overlapping crowns unresolved; not surveyed crown diameter'
    write('tree-profiles.json',{'profiles':profiles,'basis':basis,'year':2021,'selection_sha256':pin,'support_raster_sha256':hashlib.sha256(cached.read_bytes()).hexdigest()})
    write('canopy.json.gz',{**baseline,'rows':kept,'basis':basis,'inventory_profiles':profiles,'flown':['2021-03-20 / 2021-04-24']},True)
    report={'inventory_trunks_retained':len(trees),'inventory_heights_and_species_unchanged':True,'inventory_crowns_with_lidar_support':len(profiles),'background_source_peaks':len(baseline['rows']),'background_peaks_retained':len(kept),'background_crowns_with_lidar_support':sized,'withheld':dict(reasons),'basis':basis,'mapillary':'paused'}
    write('trees-report.json',report);print(json.dumps(report,indent=2))

if __name__=='__main__':main()
