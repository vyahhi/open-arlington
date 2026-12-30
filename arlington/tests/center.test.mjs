import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {pilotForRow,decoratePilot,pilotSegments} from '../pilot/profile.mjs';
import {landmarkOrnament} from '../pilot/center/landmarks.mjs';
import {frontsTable,plan} from '../../medford/walk/src/fronts.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {parseHeights,terrain,inRings} from '../../medford/walk/src/geo.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url)),json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const catalog=json('data/arlington/pilot/center/catalogue.json'),atlas=gz('arlington/pipeline/public/data/atlas.json.gz');
const fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz'));
const manifest=json('data/arlington/walk/manifest.json'),heights=parseHeights(read(manifest.city.heights.path).toString());
const ground=terrain(json(manifest.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).height;
const area=r=>Math.abs(r.reduce((s,a,i)=>{const b=r[(i+1)%r.length];return s+a[0]*b[1]-b[0]*a[1]},0)/2);

test('Center corrections retain source identities and distinguish the public library address',()=>{
 assert.equal(catalog.buildings.length,5);assert.equal(new Set(catalog.buildings.map(b=>b.row)).size,5);
 for(const b of catalog.buildings){const raw=atlas.buildings[b.row-1],f=fronts.get(b.row);assert.equal(raw.id,b.structure);assert.deepEqual(raw.rings,b.rings);assert.equal(raw.height_ft,b.height_ft);assert.equal(f.address,b.address);assert.equal(f.stories,b.assessor.stories);assert.equal(pilotForRow(b.row).structure,b.structure);assert.equal(b.measured_roof,null);assert.ok(!atlas.buildings.some(x=>x.rings.some(p=>inRings(b.view[0]*10,b.view[1]*10,p))),'Building evidence link must start outside source buildings');}
 const library=catalog.buildings.find(b=>b.name==='Robbins Library');assert.equal(library.address,'680 MASS AVE');assert.equal(library.public_address,'700 Massachusetts Avenue');assert.ok(library.identity_evidence.footprint_iou>.8);
 const start=json('arlington/views.json')['arlington-center'];assert.deepEqual([start.x,start.y,start.heading],[2874.7,-96.8,100]);
});

test('Center photos retain per-image licences, dates and provider-sized image checksums',()=>{
 assert.equal(catalog.photos.length,6);const photos=new Map(catalog.photos.map(p=>[p.id,p]));
 for(const p of catalog.photos){assert.ok(['CC0-1.0','CC-BY-3.0','CC-BY-SA-4.0'].includes(p.license));assert.match(p.captured,/^\d{4}-\d{2}-\d{2}$/);assert.match(p.license_url,/^https:\/\/creativecommons.org\//);assert.equal(createHash('sha256').update(read('data/arlington/pilot/center/'+p.file)).digest('hex'),p.sha256);}
 for(const b of catalog.buildings)for(const p of b.photos)assert.ok(photos.has(p));
 assert.match(catalog.buildings.find(b=>b.name==='Arlington Town Hall').observations.note,/July 2024.*lantern removed/);
});

test('main roofs stay clipped to source roofprints and the separately measured tower has its own envelope',()=>{
 for(const h of catalog.buildings){
  const raw=atlas.buildings[h.row-1],b=[h.row,h.structure,raw.imagery_date,raw.source,raw.source_type,raw.rings];
  const p=plan(b,boxOf(b,heights,ground),{...fronts.get(h.row),pilot:h},ground),top=p.top;
  decoratePilot(p,b);assert.equal(p.top,top);assert.equal(p.levels,h.observations.full_storeys);
  if(!h.observations.landmark)continue;
  assert.ok(p.landmark);assert.ok(p.walls[p.landmark.front].curated);
  const sourceArea=h.rings.reduce((s,poly)=>s+area(poly[0].reduce((a,v,i,r)=>i%2?a:(a.push([v/10,r[i+1]/10]),a),[])),0);
  assert.ok(Math.abs(p.roof.curated.reduce((s,r)=>s+area(r),0)-sourceArea)<.01);
  for(const r of p.roof.curated){const cx=r.reduce((s,a)=>s+a[0],0)/3,cy=r.reduce((s,a)=>s+a[1],0)/3;assert.ok(inRings(cx*10,cy*10,raw.rings[0]));for(const q of r)assert.ok(q[2]<=top+1e-6&&q[2]>=p.eave-1e-6);}
  const limit=h.tower_component?h.tower_component.ground_navd88_ft+h.tower_component.height_ft:top;
  let geometry=0,maxZ=-Infinity;landmarkOrnament(p,{face:pts=>{geometry++;for(const q of pts){assert.ok(q[2]<=limit+1e-6);maxZ=Math.max(maxZ,q[2]);}},prism:(w,a,b,z0,z1)=>{geometry++;assert.ok(z1<=limit+1e-6);assert.ok(z1>=z0);maxZ=Math.max(maxZ,z1);}});assert.ok(geometry>30);
  if(h.tower_component){assert.equal(h.tower_component.points,146);assert.equal(h.tower_component.peak_support_points,3);assert.equal(h.tower_component.footprint.osm_way,39561105);assert.ok(h.tower_component.height_ft>90&&h.tower_component.height_ft<92);assert.ok(Math.abs(maxZ-limit)<1e-6);assert.ok(limit>top+30);}
 }
});

test('photo-backed shop rows suppress invented material and parapet changes without affecting other plans',()=>{
 const segments=[{u0:0,u1:30,finish:'stucco',wall:'#aaaaaa',parapet:3,crown:2,awning:true}];
 assert.equal(pilotSegments({info:{}},segments),segments);
 const h=catalog.buildings.find(b=>b.address==='713-715 MASS AVE'),look={finish:'brick',wall:'#eedddd',trim:'#ffffff',accent:'#333333',shape:'single'};
 const result=pilotSegments({info:{pilot:h},look},segments);assert.equal(result[0].parapet,0);assert.equal(result[0].crown,0);assert.equal(result[0].awning,false);assert.equal(result[0].finish,'brick');assert.equal(result[0].u1,30);
});
