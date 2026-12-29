"""Prepare a bounded, source-attributed data overlay for the existing Medford renderer."""
from pathlib import Path
import json,gzip,re,math,hashlib
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'data/arlington/pilot/freeman'
def load(p):return json.loads(p.read_text())
d=json.loads(gzip.decompress((ROOT/'arlington/pipeline/public/data/atlas.json.gz').read_bytes()))
roofs=load(ROOT/'arlington/pipeline/public/data/roofs.json')
obs=load(Path(__file__).with_name('observations.json'))
refs=load(Path(__file__).with_name('references.json'))
fronts=json.loads(gzip.decompress((ROOT/'data/arlington/walk/fronts/fronts.json.gz').read_bytes()))
by_loc={p[0]:p for p in fronts['parcels']}
roads=[r['xy'] for r in d['osm']['roads'] if r['name'].lower()=='freeman street']
assert roads,'Freeman Street is absent'
def viewpoint(b):
 x,y=b['xy'];best=None
 for flat in roads:
  for i in range(0,len(flat)-2,2):
   ax,ay,bx,by=flat[i:i+4];dx,dy=bx-ax,by-ay;t=max(0,min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)))
   qx,qy=ax+t*dx,ay+t*dy;dist=math.hypot(x-qx,y-qy)
   if best is None or dist<best[0]:best=(dist,qx,qy)
 _,qx,qy=best
 return [round(qx,1),round(qy,1),round(math.degrees(math.atan2(x-qx,y-qy)))%360]
rows=[]
for o in sorted(obs['houses'],key=lambda o:o['number']):
 matches=[(i,p) for i,p in enumerate(d['parcels']) if re.match(r'^'+str(o['number'])+r'(?:\D|$)',p['address']) and 'FREEMAN ST' in p['address']]
 assert len(matches)==1,(o['number'],len(matches))
 i,p=matches[0];row,b=max(((row,b) for row,b in enumerate(d['buildings'],1) if b['overlaps'] and b['overlaps'][0][0]==i),key=lambda pair:pair[1]['area_sqft'])
 a=by_loc[p['id']]; observation={k:v for k,v in o.items() if k not in ['number','photo']}
 rows.append(dict(number=o['number'],address=p['address'],parcel=p['id'],structure=b['id'],row=row,point=b['xy'],rings=b['rings'],view=viewpoint(b),
  height_ft=b['height_ft'],height_source=b['height_source'],assessor={'style':fronts['styles'][a[2]],'stories':a[3],'year':a[4]},
  photo=o['photo'],observations=observation,measured_roof=roofs.get(b['id'])))
assert len(rows)==20 and len({r['structure'] for r in rows})==20
photos={p['id']:p for p in refs['photos']}
for r in rows:assert r['photo'] in photos
for p in photos.values():assert hashlib.sha256((DATA/p['file']).read_bytes()).hexdigest()==p['sha256']
result=dict(schema=1,title='Freeman Street · 20-house pilot',reviewed=obs['reviewed'],photo_date=obs['capture_date'],
 method=obs['method'],license=obs['license'],license_url='https://creativecommons.org/licenses/by-sa/4.0/',
 limits=['2019 appearance, not verified current conditions.','Main roof fits are 2021 LiDAR estimates, not an independent survey.','Photo gables without accepted fits retain illustrative pitch and dimensions.','Window placement, porch widths/depths, rear elevations and unmodelled dormers remain illustration.','GIS roofprints and source heights are unchanged.','Condominium assessor storey fields describe units and are not treated as whole-building floor counts.'],
 counts={'houses':len(rows),'photos':len(photos),'measured_roofs':sum(r['measured_roof'] is not None for r in rows)},street_paths=roads,houses=rows,photos=list(photos.values()))
DATA.mkdir(parents=True,exist_ok=True);(DATA/'pilot.json').write_text(json.dumps(result,indent=2)+'\n')
(DATA/'LICENSE.txt').write_text('Freeman Street photo observations and adapted appearance data: CC BY-SA 4.0.\nhttps://creativecommons.org/licenses/by-sa/4.0/\n\nOriginal photographs: martinlaird for Mapillary, captured 2019-12-18.\nOriginal photographs are unchanged; observations and approximate render colours are adaptations.\nEvery image has a source URL and checksum in pilot.json. Preserve attribution and share-alike for these image-derived assets.\n\nUSGS LiDAR-derived profiles and municipal/MassGIS source records retain their separate source provenance and terms. This licence does not relicense source GIS or the MIT application code.\n')
print(result['counts'])
