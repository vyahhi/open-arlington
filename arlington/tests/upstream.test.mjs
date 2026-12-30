import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {parseHeights,terrain,readState,writeState,treeRecords,blocked,step} from '../../medford/walk/src/geo.mjs';
import {frontsTable,plan,outlines} from '../../medford/walk/src/fronts.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {streetSection} from '../../medford/walk/src/streets.mjs';
const root=resolve(import.meta.dirname,'../..');
const json=p=>JSON.parse(readFileSync(resolve(root,p),'utf8'));
const gz=p=>JSON.parse(gunzipSync(readFileSync(resolve(root,p))));
const m=json('data/arlington/walk/manifest.json');
const heights=parseHeights(readFileSync(resolve(root,m.city.heights.path),'utf8'));
const fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz'));

test('all audited Arlington records survive the upstream tiled data contract',()=>{
  const tiles=m.tiles.map(t=>gz('data/arlington/walk/'+t.file));const b=tiles.flatMap(t=>t.b);
  assert.equal(b.length,18380);assert.equal(new Set(b.map(b=>b[1])).size,b.length);assert.equal(new Set(b.map(b=>b[0])).size,b.length);
  assert.equal(heights.size,17671);assert.equal(new Set(tiles.flatMap(t=>t.p.map(p=>p[0]))).size,12592);
  assert.equal(treeRecords(gz(m.city.trees.path)).length,10927);
  assert.ok(m.height_basis_by_row.slice(1).filter(x=>x===2).length===4180);
});

test('upstream facade and roof planner fits illustrations inside retained heights',()=>{
  const ground=terrain(json(m.groundContact?.anchor?.path||'data/arlington/layers/terrain.json'));
  let checked=0;
  for(const tile of m.tiles){
    const data=gz('data/arlington/walk/'+tile.file);
    for(const b of data.b.filter((_,i)=>i%15===0)){
      const h=heights.get(b[0]);if(!h)continue;
      const info=fronts.get(b[0]);if(!info)continue;
      const bounds=boxOf(b,heights,ground.height);
      const p=plan(b,bounds,info,ground.height);
      if(!p)continue; // Tiny/low/complex masses use upstream's plain measured-box fallback.
      assert.ok(outlines(b).length>0);checked++;
      assert.ok(p.top<=bounds.top+.001);assert.ok(p.eave<=p.top+.001);
    }
  }
  assert.ok(checked>900);
});

test('upstream terrain remains in feet and registered after square-post resampling',()=>{
  const g=terrain(json('data/arlington/layers/terrain.json'));
  const fixture=json('arlington/pipeline/tests/fixtures/terrain-reference.json');
  const errors=fixture.points.map(([x,y,h])=>Math.abs(g.height(x,y)-h)).sort((a,b)=>a-b);
  assert.ok(errors[Math.floor(errors.length/2)]<3);assert.ok(errors.at(-1)<15);
});

test('upstream street section and navigation receive only Arlington geometry',()=>{
  const layers={};for(const ref of m.osm.layers)layers['osm:'+ref.key]=gz(ref.path).features;
  for(const ref of m.city.layers)layers['city:'+ref.key]=gz(ref.path).features;
  const s=streetSection(layers,treeRecords(gz(m.city.trees.path)));
  assert.ok(s.paths.some(p=>p[0]==='Massachusetts Avenue'));assert.ok(s.walks.length>100);assert.ok(s.water.length>0);
  const state=readState('','#arlington-center',m.places,m.start);assert.ok(state.x>2000&&state.x<4000);
  const encoded=writeState({...state,heading:100}),at=encoded.indexOf('#');
  const decoded=readState(encoded.slice(0,at),encoded.slice(at),m.places,m.start);
  assert.ok(Math.abs(decoded.x-state.x)<.11);assert.equal(decoded.heading,100);
});

test('the built application uses upstream modules and ships no audio or prototype renderer',()=>{
  const provenance=json('dist/build-provenance.json');assert.equal(provenance.entry,'medford/walk/src/app.mjs');
  assert.ok(provenance.inputs.filter(p=>p.startsWith('viewer/')).length>30);
  assert.ok(provenance.inputs.includes('medford/walk/src/buildings.mjs'));
  assert.ok(!provenance.inputs.some(p=>/sound|audio|music|src\/scene\.js/.test(p)));
  function scan(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const p=resolve(dir,entry.name);if(entry.isDirectory())scan(p);else assert.ok(!/\.(mp3|ogg|wav|m4a|midi?)$/i.test(p));}}
  scan(resolve(root,'dist'));
  const html=readFileSync(resolve(root,'dist/arlington/walk/index.html'),'utf8');assert.ok(!html.includes('id="sfx"'));
});
