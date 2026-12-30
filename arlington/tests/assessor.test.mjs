import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {assessorForRow,recordedColor,recordedFinish,fullStoreys,formStyle,decorateAssessor,assessorPorch,assessorEvidence} from '../assessor/profile.mjs';
import {frontsTable,plan} from '../../medford/walk/src/fronts.mjs';
import {businessInfo} from '../businesses/profile.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {parseHeights,terrain} from '../../medford/walk/src/geo.mjs';
import {pilotForRow,decoratePilot} from '../pilot/profile.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url)),json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const data=json('data/arlington/assessor/catalogue.json'),audit=json('data/arlington/assessor/coverage.json');
const source=gz('arlington/pipeline/public/data/atlas.json.gz'),m=json('data/arlington/walk/manifest.json');
const fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz')),heights=parseHeights(read(m.city.heights.path).toString()),ground=terrain(json(m.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).height;

test('assessor joins target one verified main building and never its detached garage',()=>{
 assert.equal(new Set(data.buildings.map(b=>b[0])).size,data.buildings.length);
 for(const b of data.buildings){const a=assessorForRow(b[0]),native=source.buildings[b[0]-1],f=fronts.get(b[0]);
  assert.equal(a.structure,native.id);assert.equal(a.loc_id,f.loc);assert.equal(f.main,true);assert.ok(native.overlaps[0][1]>=.8);
  if(a.condominium){assert.equal(a.story_code,'');assert.equal(a.form,'');}
 }
 for(const r of data.exteriors){assert.ok(assessorForRow(r.row));assert.ok(r.support.every(s=>/^[a-f0-9]{64}$/.test(s.exterior_sha256)));assert.ok(r.support.every(s=>/^\d{4}-\d{2}-\d{2}$/.test(s.retrieved)));}
 assert.equal(data.exteriors.length,273);assert.equal(data.counts.whole_building_forms,10452);
});
test('materials, paint and house form mappings preserve unknowns and structural distinctions',()=>{
 assert.equal(recordedFinish('Vinyl'),'boards');assert.equal(recordedFinish('Wood Shingle'),'shingle');assert.equal(recordedFinish('Brick Veneer'),'brick');
 assert.equal(recordedFinish('Wood'),null);assert.equal(recordedFinish('N/A'),null);
 assert.equal(recordedColor('blue'),recordedColor('BLUE'));assert.notEqual(recordedColor('LT BLUE'),recordedColor('BLUE'));
 assert.equal(recordedColor('BLUE/WHITE'),null);assert.equal(recordedColor('WHITE W/RED BRICK'),null);assert.equal(recordedColor('N/A'),null);
 assert.equal(fullStoreys('2A'),2);assert.equal(fullStoreys('1T'),1);assert.equal(fullStoreys('2H'),2);assert.equal(fullStoreys('2.5'),2);assert.equal(fullStoreys('0'),null);
 assert.equal(formStyle('Tudor'),'TUDOR');assert.equal(formStyle('Cape'),'CAPE');assert.equal(formStyle('Raised Ranch'),'MODERN');
});
test('town-wide decoration retains every source envelope, photo priority and raw assessor field',()=>{
 let painted=0,materials=0,checked=0;
 for(const tile of m.tiles)for(const b of gz('data/arlington/walk/'+tile.file).b){
  const a=assessorForRow(b[0]);if(!a)continue;
  const rawInfo=fronts.get(b[0]),info=businessInfo(b[0],{...rawInfo,pilot:pilotForRow(b[0])}),p=plan(b,boxOf(b,heights,ground),info,ground);if(!p)continue;
  const before={top:p.top,base:p.base,floor:p.floor,rings:JSON.stringify(p.rings),look:{...p.look},stories:info.stories};
  decorateAssessor(p,b,info.pilot);assert.equal(p.top,before.top);assert.equal(p.base,before.base);assert.equal(p.floor,before.floor);assert.equal(JSON.stringify(p.rings),before.rings);assert.equal(info.stories,before.stories);checked++;
  const applied=p.assessor.applied;if(info.pilot)assert.deepEqual(p.look,before.look);
  if(applied.color){painted++;assert.equal(p.look.wall,recordedColor(a.exterior.facts.color));}
  if(applied.finish){materials++;assert.equal(p.look.finish,recordedFinish(a.exterior.facts.siding));}
  decoratePilot(p,b);assert.equal(p.top,before.top);
 }
 assert.equal(checked,audit.rendered.planned);assert.equal(painted,audit.rendered.color_applied);assert.equal(materials,audit.rendered.siding_applied);
});
test('porch presence does not invent multiple tiers, enclosure or unverified negative evidence',()=>{
 const p={assessor:{applied:{photo_precedence:false},exterior:{open_porch_sqft:500}},front:0,walls:[{len:30,streetD:40}],look:{kind:'wood'},cls:'house'};
 assert.equal(assessorPorch(p),1);p.assessor.exterior.open_porch_sqft=0;assert.equal(assessorPorch(p),0);
 p.assessor.exterior.open_porch_sqft=null;assert.equal(assessorPorch(p),null);
 p.assessor.exterior.open_porch_sqft=500;p.assessor.applied.photo_precedence=true;assert.equal(assessorPorch(p),null);
});
test('published assessor facts exclude ownership, finances, raw graphics and licence inventions',()=>{
 function scan(v){if(!v||typeof v!=='object')return;for(const [k,x] of Object.entries(v)){assert.ok(!/owner|mail|sale|value|permit|comment|photo|image|sketch|staff/i.test(k),k);scan(x);}}
 scan(data.buildings);scan(data.exteriors);
 assert.match(data.terms,/No explicit named open-data licence/);assert.match(data.coverage_note,/403/);
 const h=assessorForRow(audit.examples[0].row);const text=assessorEvidence({assessor:{...h,applied:{}}},s=>String(s).replaceAll('<','&lt;'));
 assert.match(text,/FY2026/);assert.match(text,/not the date paint was observed/);assert.match(text,/location, dimensions and tiers are unverified/);
 assert.ok(!text.includes('<img'));
});
