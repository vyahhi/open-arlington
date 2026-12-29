"""Audit the church's omitted front projection using cached, sampled 2021 USGS EPT.

No new downloads or raw cloud output. Heights are estimates, not a field survey.
The original whole-building p99 and roofprint remain intact.
"""
from pathlib import Path
import json,gzip,hashlib
import numpy as np
import laspy,shapely
from shapely.geometry import Polygon
from pyproj import Transformer
ROOT=Path(__file__).resolve().parents[3]
HERE=Path(__file__).resolve().parent
def main():
    outline=json.loads((HERE/'church-outline.json').read_text())
    atlas=json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    source=next(b for b in atlas['buildings'] if b['id']=='228229_907407')
    poly=Polygon(np.array(outline['front_extension_xy'])+[746000,2977000])
    cache=ROOT/'arlington/pipeline/sources/ept'
    metadata=json.loads((cache/'ept.json').read_text());selection=json.loads((cache/'selection.json').read_text());B=metadata['bounds']
    to=Transformer.from_crs(2249,3857,always_xy=True);back=Transformer.from_crs(3857,2249,always_xy=True)
    a,b,c,d=poly.bounds;xx,yy=to.transform([a,c],[b,d]);bounds=[min(xx)-3,min(yy)-3,-20,max(xx)+3,max(yy)+3,150]
    def intersects(key):
        depth,x,y,z=map(int,key.split('-'))
        for axis,index in enumerate([x,y,z]):
            step=(B[axis+3]-B[axis])/2**depth;lo=B[axis]+step*index
            if lo+step<bounds[axis] or lo>bounds[axis+3]:return False
        return True
    points=[];nodes=[]
    for key in sorted(k for k in selection['nodes'] if intersects(k)):
        path=cache/'data'/f'{key}.laz';data=laspy.read(path);use=np.asarray(data.classification)==6
        x,y=back.transform(np.asarray(data.x)[use],np.asarray(data.y)[use]);z=np.asarray(data.z)[use]*3937/1200
        keep=shapely.contains_xy(poly,x,y)
        if not keep.any():continue
        points.extend(np.column_stack([x[keep]-746000,y[keep]-2977000,z[keep]]).tolist())
        nodes.append({'key':key,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
    points=np.array(points);assert len(points)>=80
    heights=points[:,2]-source['ground_ft'];upper=points[heights>55]
    peak=float(np.percentile(heights,99));support=int(np.count_nonzero(heights>=peak-.25))
    assert len(upper)>=25 and support>=3
    result=dict(schema=1,structure=source['id'],source_year=2021,source=selection['base'],
        method='Class-6 returns inside the OSM front projection; p99 minus the retained class-2 ground-ring median.',
        ground_navd88_ft=source['ground_ft'],height_ft=round(peak,2),roof_p95_height_ft=round(float(np.percentile(heights,95)),2),
        max_height_ft=round(float(heights.max()),2),points=len(points),peak_support_points=support,upper_points=len(upper),
        upper_return_center_xy=np.round(np.median(upper[:,:2],axis=0),2).tolist(),
        footprint=outline,cache_nodes=nodes,ept_max_depth=selection['max_depth'],
        limits=['Sampled EPT ancestors through depth 10, not full-density data or independent survey accuracy.',
            'Three near-peak returns support a narrow tower/cross; roof-part heights and exact ornament dimensions are not individually surveyed.',
            '2021 LiDAR, 2021 OSM geometry and 2020 appearance may differ from current conditions.',
            'Source building height remains the 46.8-ft nave estimate. The 90-ft tower is a separate component.'])
    target=ROOT/'data/arlington/pilot/center/tower-profile.json';target.write_text(json.dumps(result,indent=2)+'\n')
    print({k:result[k] for k in ['height_ft','points','peak_support_points','upper_points']})
if __name__=='__main__':main()
