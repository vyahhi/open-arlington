import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import earcut from 'earcut';
import {frontsTable,plan} from '../../medford/walk/src/fronts.mjs';
import {businessInfo} from '../businesses/profile.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {parseHeights,terrain,inRings} from '../../medford/walk/src/geo.mjs';
import {decoratePilot,pilotForRow,pilotRecord} from '../pilot/profile.mjs';
import {fittedRoof} from '../accuracy/roofs.mjs';
import {fittedStoreys} from '../accuracy/floors.mjs';
import {decorateAssessor} from '../assessor/profile.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url)),json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const m=json('data/arlington/walk/manifest.json'),report=json('data/arlington/accuracy/report.json'),roofs=json('arlington/pipeline/public/data/roofs.json');
const fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz')),heights=parseHeights(read(m.city.heights.path).toString()),ground=terrain(json(m.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).height;
const area=r=>Math.abs(r.reduce((s,a,i)=>{const b=r[(i+1)%r.length];return s+a[0]*b[1]-b[0]*a[1]},0)/2);

test('all town-wide roof candidates retain identity, height and footprint; withheld fits stay out of the scene',()=>{
 let checked=0,applied=0,changed=0;const audit=new Map(report.records.map(r=>[r.structure,r]));
 for(const tile of m.tiles)for(const b of gz('data/arlington/walk/'+tile.file).b){
  if(!fittedRoof(b[1]))continue;checked++;
  const rawInfo=fronts.get(b[0]),info=businessInfo(b[0],{...rawInfo,pilot:pilotForRow(b[0])}),bounds=boxOf(b,heights,ground),p=plan(b,bounds,info,ground);
  if(!p){assert.equal(audit.get(b[1]).status,'withheld');continue;}
  decorateAssessor(p,b,info.pilot);
  const before={top:p.top,levels:p.levels,finish:p.look.finish,wall:p.look.wall};decoratePilot(p,b);
  assert.equal(p.top,before.top);assert.equal(p.look.finish,before.finish);assert.equal(p.look.wall,before.wall);assert.equal(p.info.stories,rawInfo.stories);
  if(!p.roof.measured){assert.equal(audit.get(b[1]).status,'withheld');assert.equal(p.levels,before.levels);continue;}
  applied++;assert.equal(audit.get(b[1]).status,'applied');assert.deepEqual(p.roof.measured,roofs[b[1]]);changed+=!info.pilot&&p.levels!==before.levels;
  const original=b[5][0][0].reduce((a,v,i,r)=>i%2?a:(a.push([v/10,r[i+1]/10]),a),[]);
  assert.ok(Math.abs(p.roof.facets.reduce((s,r)=>s+area(r),0)-area(original))<.02);
  for(const facet of p.roof.facets){const ids=earcut(facet.flat());for(let i=0;i<ids.length;i+=3){const tri=ids.slice(i,i+3).map(i=>facet[i]),x=tri.reduce((s,q)=>s+q[0],0)/3,y=tri.reduce((s,q)=>s+q[1],0)/3;assert.ok(inRings(x*10,y*10,b[5][0]),b[1]+' roof must stay inside its native footprint');}}
  const rec=pilotRecord(p);assert.equal(rec.roofEvidence.source_year,2021);assert.equal(rec.roofEvidence.points,p.roof.measured.points);
  if(p.floorModel){assert.ok(p.storey>=7.2&&p.storey<=15);assert.equal(rec.roofEvidence.floor_model.levels,p.levels);}
 }
 assert.equal(checked,1004);assert.equal(applied,836);assert.equal(changed,175);assert.equal(report.counts.withheld,168);assert.equal(report.counts.additional_to_freeman,834);
});

test('floor-line inference distinguishes whole-building counts from condo unit fields',()=>{
 const whole=fittedStoreys(14.89,{main:true,use:'101',stories:2,style:'Colonial'},1);assert.equal(whole.levels,2);assert.equal(whole.method,'assessor-count-compatible-with-fitted-eaves');
 const condo=fittedStoreys(23,{main:true,use:'102',stories:1,style:'Condo TnHs'},1);assert.equal(condo.levels,2);assert.equal(condo.unit_field_ignored,true);assert.equal(condo.assessor_storeys,1);
 const conflict=fittedStoreys(9,{main:true,use:'101',stories:2},2);assert.equal(conflict.levels,1);assert.equal(conflict.conflict,'assessor-count-incompatible-with-fitted-eaves');
});

test('a measured roof is withheld when a source height is disabled and the body is only an assessor illustration',()=>{
 const e=report.examples[0],tile=m.tiles.map(t=>gz('data/arlington/walk/'+t.file)).find(t=>t.b.some(b=>b[1]===e.structure));
 const b=tile.b.find(b=>b[1]===e.structure),p=plan(b,boxOf(b,new Map(),ground),fronts.get(b[0]),ground);assert.ok(p.drawnFrom>0);decoratePilot(p,b);assert.ok(!p.roof.measured);
});
