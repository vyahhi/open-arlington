"""Bind reviewed Center observations to the same versioned GIS snapshot as Freeman."""
from pathlib import Path
import json, gzip, math, hashlib
ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
OUT = ROOT/'data/arlington/pilot/center'
def load(p): return json.loads(p.read_text())
def main():
    atlas = json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
    fronts = json.loads(gzip.decompress((ROOT/'data/arlington/walk/fronts/fronts.json.gz').read_bytes()))
    observed, refs = load(HERE/'observations.json'), load(HERE/'references.json')
    tower = load(OUT/'tower-profile.json')
    structures = {b['id']: (i,b) for i,b in enumerate(atlas['buildings'],1)}
    source_fronts = {r: fronts['parcels'][p] for r,p,_,_ in fronts['structures']}
    roads = [r['xy'] for r in atlas['osm']['roads'] if r['name'] in ['Massachusetts Avenue','Academy Street']]
    buildings = []
    for o in observed['buildings']:
        row,b = structures[o['structure']]; a=source_fronts[row]
        assert a[8] == o['expected_address'], (o['structure'],a[8])
        # A public road viewpoint, facing the source building, without moving the default start.
        x,y=b['xy']; candidates=[]
        for path in roads:
            for i in range(0,len(path)-2,2):
                ax,ay,bx,by=path[i:i+4];dx,dy=bx-ax,by-ay
                t=max(0,min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)))
                qx,qy=ax+t*dx,ay+t*dy
                candidates.append((math.hypot(x-qx,y-qy),qx,qy))
        _,qx,qy=min(candidates)
        buildings.append(dict(pilot_key='center',pilot_title='Arlington Center photo pilot',
            **{k:v for k,v in o.items() if k not in ['expected_address','view']},
            photo=o['photos'][0],address=a[8],parcel=a[0],row=row,point=b['xy'],rings=b['rings'],
            height_ft=b['height_ft'],height_source=b['height_source'],measured_roof=None,
            view=[round(qx,1),round(qy,1),round(math.degrees(math.atan2(x-qx,y-qy)))%360],
            assessor={'style':fronts['styles'][a[2]],'stories':a[3],'year':a[4]},
            photo_dates=sorted({p['captured'] for p in refs['photos'] if p['id'] in o['photos']})))
        if 'view' in o: buildings[-1]['view']=o['view']
        if o['structure']==tower['structure']: buildings[-1]['tower_component']=tower
    for p in refs['photos']:
        assert hashlib.sha256((OUT/p['file']).read_bytes()).hexdigest()==p['sha256']
    assert {p['id'] for p in refs['photos']}=={id for b in buildings for id in b['photos']}
    result=dict(schema=1,title='Arlington Center · opening block',reviewed=observed['reviewed'],
        license_scope='Image-derived observations and appearance data only. Photos retain per-image licences; OSM geometry retains ODbL and USGS measurements retain source provenance.',
        license='CC-BY-SA-4.0',license_url='https://creativecommons.org/licenses/by-sa/4.0/',
        method='Reviewed open photographs bound to native GIS structures; existing Medford shell and storefront generators, with bounded landmark ornament and clipped illustrative roof planes.',
        limits=['Mixed source dates: 2009–2024; not a verification of current conditions.',
            'No accepted fitted LiDAR gable for these five structures. Hip/gable slopes and landmark proportions are illustrative.',
            'Original roofprints, source heights and assessor fields are unchanged. An OSM/LiDAR-supported projecting church tower is a separate component.',
            'Only the observed principal landmark facades are curated. Hidden elevations and exact openings remain illustration.',
            'The 2024 Town Hall photo lacks its lantern; its present restoration status is unverified.'],
        counts={'buildings':len(buildings),'photos':len(refs['photos']),'measured_roofs':0,'measured_components':1},
        start={'x':2874.7,'y':-96.8,'heading':100},buildings=buildings,photos=refs['photos'])
    (OUT/'catalogue.json').write_text(json.dumps(result,indent=2)+'\n')
    (OUT/'LICENSE.txt').write_text('Center image-derived observations and adapted appearance data: CC BY-SA 4.0.\nhttps://creativecommons.org/licenses/by-sa/4.0/\n\nPhotographs retain their individual licences in catalogue.json:\nDaderot / Wikimedia Commons: CC0 1.0.\nTim Pierce / Wikimedia Commons: CC BY 3.0.\nmartinlaird / Mapillary: CC BY-SA 4.0.\nProvider-generated resized downloads, no local image edits. Retain the per-photo credits, capture dates and changes.\nChurch front-projection geometry: OpenStreetMap contributors, ODbL 1.0; https://www.openstreetmap.org/copyright. USGS sampled 2021 component heights retain their separate provenance.\nThe derived appearance data is separate from the MIT application code and underlying GIS/LiDAR terms.\n')
    print(result['counts'])
if __name__=='__main__': main()
