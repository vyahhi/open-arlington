import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {historicForRow,historicEvidence} from '../historic/profile.mjs';
import {decorateOpenings,openingsRecord,openingArgs} from '../openings/profile.mjs';
import {period} from '../../viewer/details.js';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url));
const catalogue=JSON.parse(read('data/arlington/historic/catalogue.json'));
const snapshot=JSON.parse(gunzipSync(read('arlington/pipeline/public/data/atlas.json.gz')));
const report=JSON.parse(read('data/arlington/historic/report.json'));
test('MHC records retain native identity and publish only allowlisted architectural facts',()=>{
  assert.equal(catalogue.native_snapshot,snapshot.meta.snapshot);
  assert.ok(catalogue.records.length>500);assert.equal(new Set(catalogue.records.map(r=>r.structure)).size,catalogue.records.length);
  const allowed=['row','structure','loc_id','mhc_id','address','architectural_style','family','construction_text','source_point','building_offset_ft','assessor_form','source','identity_method'];
  for(const r of catalogue.records){
    assert.equal(snapshot.buildings[r.row-1].id,r.structure);assert.ok(r.building_offset_ft<=30);
    assert.deepEqual(Object.keys(r).sort(),allowed.toSorted());assert.deepEqual(historicForRow(r.row,r.structure),r);
    assert.ok(!/Not researched|No style|Altered beyond recognition/.test(r.architectural_style));
  }
  assert.ok(catalogue.withheld['marked-demolished']>0);
  assert.ok(catalogue.withheld['unsupported-unknown-or-conflicting-styles']>0);
});
test('a matched historic style refines existing details without changing the building envelope or porch budget',()=>{
  for(const family of ['greek','italianate']){
    const r=catalogue.records.find(r=>r.family===family),roof={form:'gable',pitch:.4};
    const p={cls:'house',info:{main:true,style:'Old Style'},look:{year:1900,shape:'single',wall:'#abcdef',finish:'boards'},
      front:-1,walls:[],roof,top:30,floor:1,levels:2,rings:[1,2,3]};
    const before=JSON.stringify([p.roof,p.top,p.floor,p.levels,p.rings,p.look.year,p.look.wall,p.look.finish]);
    decorateOpenings(p,[r.row,r.structure]);
    assert.equal(p.openings.family,family);assert.equal(p.openings.previousFamily,'victorian');
    assert.equal(JSON.stringify([p.roof,p.top,p.floor,p.levels,p.rings,p.look.year,p.look.wall,p.look.finish]),before);
    assert.equal(p.openings.porch,null);assert.equal(openingsRecord(p).historicStyleApplied,true);
    const q=openingArgs({arlingtonOpening:family,width:8,height:10,kind:'wood'});
    assert.equal(period(q.style,q.kind,q.year),family);
  }
});
test('photos and unknown family templates retain precedence; wrong structure IDs fail closed',()=>{
  const r=catalogue.records[0];
  const photo={info:{main:true,pilot:{observed:true}},look:{shape:'single'},walls:[]};
  decorateOpenings(photo,[r.row,r.structure]);assert.equal(photo.openings,undefined);assert.equal(photo.look.shape,'single');
  assert.equal(openingsRecord(photo).historicStyleApplied,false);
  const unknown={cls:'house',info:{main:true,style:'unknown'},look:{shape:'single',year:1900},walls:[],front:-1};
  decorateOpenings(unknown,[r.row,r.structure]);assert.equal(!!unknown.openings?.historic,false);assert.equal(unknown.look.shape,'single');
  assert.throws(()=>historicForRow(r.row,'wrong-structure'),/identity mismatch/);
  const text=historicEvidence({...openingsRecord(photo)},s=>String(s).replaceAll('<','&lt;'));
  assert.match(text,/Individual façade dimensions, layouts and present-day condition are unverified/);assert.ok(!text.includes('<img'));
});
test('the published audit records useful changes and source-linked examples',()=>{
  assert.ok(report.styles_used>300);assert.ok(report.family_changes>100);
  assert.ok(report.examples.some(e=>e.family==='greek'));assert.ok(report.examples.some(e=>e.family==='italianate'));
});
