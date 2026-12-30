import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pilotForRow,pilotLook,decoratePilot} from '../pilot/profile.mjs';
import {roofZ,roofDistance} from '../pilot/geometry.mjs';
import {frontsTable,plan} from '../../medford/walk/src/fronts.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {parseHeights,terrain,inRings} from '../../medford/walk/src/geo.mjs';
const root=resolve(import.meta.dirname,'../..');const read=p=>readFileSync(resolve(root,p));const json=p=>JSON.parse(read(p));const gz=p=>JSON.parse(gunzipSync(read(p)));
const pilot=json('data/arlington/pilot/freeman/pilot.json'), original=gz('arlington/pipeline/public/data/atlas.json.gz');
const m=json('data/arlington/walk/manifest.json'), heights=parseHeights(read(m.city.heights.path).toString());
const fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz')),ground=terrain(json(m.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).height;
const area=pts=>Math.abs(pts.reduce((s,p,i)=>{const q=pts[(i+1)%pts.length];return s+p[0]*q[1]-q[0]*p[1]},0)/2);

test('Freeman pilot identifies 20 unique main houses and preserves factual GIS/assessor fields',()=>{
 assert.equal(pilot.houses.length,20);assert.equal(new Set(pilot.houses.map(h=>h.structure)).size,20);
 for(const h of pilot.houses){
  const b=original.buildings[h.row-1];assert.equal(b.id,h.structure);assert.deepEqual(b.rings,h.rings);assert.equal(b.height_ft,h.height_ft);
  const f=fronts.get(h.row);assert.equal(f.loc,h.parcel);assert.equal(f.address,h.address);assert.equal(f.stories,h.assessor.stories);assert.equal(f.main,true);assert.match(h.address,/FREEMAN ST/);
  assert.equal(pilotForRow(h.row).structure,h.structure);assert.ok(!original.buildings.some(x=>x.rings.some(p=>inRings(h.view[0]*10,h.view[1]*10,p))),'A shared viewpoint must be outside buildings');
 }
 assert.ok(pilot.houses.some(h=>h.assessor.stories===1&&h.observations.full_storeys===2),'Condo-unit storey fields stay separate from observed building floors');
 assert.equal(pilotForRow(1),null);assert.deepEqual(pilotLook(1),{});
});

test('every image-derived override has a licensed reviewed source and matching original photo checksum',()=>{
 assert.equal(pilot.photos.length,7);assert.equal(pilot.license,'CC-BY-SA-4.0');
 const photos=new Map(pilot.photos.map(p=>[p.id,p]));
 for(const p of photos.values()){
  assert.equal(p.author,'martinlaird');assert.equal(p.captured,'2019-12-18');assert.equal(p.license,'CC-BY-SA-4.0');assert.match(p.url,/^https:\/\/www.mapillary.com\/app\/\?pKey=\d+$/);
  assert.equal(createHash('sha256').update(read('data/arlington/pilot/freeman/'+p.file)).digest('hex'),p.sha256);
 }
 for(const h of pilot.houses){assert.ok(photos.has(h.photo));assert.match(h.observations.note,/.{20}/);assert.equal(h.observations.full_storeys,2);assert.ok(['boards','stucco'].includes(h.observations.finish));}
});

test('accepted Freeman LiDAR slopes and ridge offsets are rendered without stretching source roofprints or changing height',()=>{
 const sourceRoofs=json('arlington/pipeline/public/data/roofs.json');let fitted=0;
 for(const h of pilot.houses.filter(h=>h.measured_roof)){
  const raw=original.buildings[h.row-1],b=[h.row,h.structure,raw.imagery_date,raw.source,raw.source_type,raw.rings];
  const info={...fronts.get(h.row),pilot:h};const bounds=boxOf(b,heights,ground),p=plan(b,bounds,info,ground);assert.ok(p);
  const originalTop=p.top;decoratePilot(p,b);assert.equal(p.top,originalTop);assert.deepEqual(p.roof.measured,sourceRoofs[h.structure]);assert.equal(p.roof.facets.length,2);fitted++;
  const ring=raw.rings[0][0].reduce((a,v,i,r)=>i%2?a:(a.push([v/10,r[i+1]/10]),a),[]);
  assert.ok(Math.abs(p.roof.facets.reduce((s,r)=>s+area(r),0)-area(ring))<.01);
  for(const facet of p.roof.facets){
   assert.ok(facet.some(p=>Math.abs(roofDistance(p,h.measured_roof))<.001));
   for(let i=1;i<facet.length-1;i++){
    const q=[(facet[0][0]+facet[i][0]+facet[i+1][0])/3,(facet[0][1]+facet[i][1]+facet[i+1][1])/3];
    assert.ok(inRings(q[0]*10,q[1]*10,raw.rings[0]));const z=roofZ(q,h.measured_roof,p.top);assert.ok(z<=p.top+1e-5&&z>=p.eave-1e-5);
   }
  }
  for(const w of p.walls){assert.ok(Math.abs(w.z0-roofZ([w.x0,w.y0],h.measured_roof,p.top))<1e-6);assert.ok(Math.abs(w.z1-roofZ([w.x1,w.y1],h.measured_roof,p.top))<1e-6);}
 }
 assert.equal(fitted,2);
});
