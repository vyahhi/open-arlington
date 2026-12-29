import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {createNavigator} from '../../viewer/navigation.mjs';
import {createWalls} from '../../viewer/roam.mjs';
import {pedestrianPaths,pedestrianNavigator,movementNav,barrierSegments,barrierFootprints,heightFeet,clipSegment,applyTreeProfiles,inventoryHabit} from '../environment/profile.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url));
const json=p=>JSON.parse(p.endsWith('.gz')?gunzipSync(read(p)):read(p));

test('pedestrian graph preserves noded endpoints, follows the Center sidewalk, and remains separate from roads',()=>{
  const doc=json('data/arlington/environment/walking.json.gz'),paths=pedestrianPaths(doc.features);
  assert.deepEqual(paths,doc.paths);assert.ok(paths.length>5000);
  const n=pedestrianNavigator(doc.features,createNavigator),start=n.nearest(2874.7,-96.8,{dx:.98,dy:-.17}),a=n.sample(start),b=n.sample(n.advance(start,500));
  assert.ok(start.dist<60);assert.equal(a.name,'Massachusetts Avenue');assert.ok(b.x-a.x>450);assert.ok(b.y<a.y);
  assert.equal(doc.features[start.i].tags.basis,'mapped-sidewalk','The authored road opening must rejoin the mapped sidewalk, not a nearby crossing or duplicate inferred strip');
  const data={nav:{road:true},pedNav:n};assert.equal(movementNav(data,false),n);assert.equal(movementNav(data,true),data.nav);assert.equal(movementNav({nav:data.nav},false),data.nav);
  for(const p of paths){assert.equal(p[3],`ped:${p[1][0]},${p[1][1]}`);assert.equal(p[4],`ped:${p[1].at(-2)},${p[1].at(-1)}`);}
});

test('real barrier geometry blocks free walking while mapped accessible gates remain open',()=>{
  const f=[{id:'way/1',kind:'line',g:[0,0,400,0],tags:{barrier:'fence'}},{id:'node/1',kind:'point',g:[200,0],tags:{barrier:'gate'}}];
  const parts=barrierSegments(f);assert.equal(parts.length,2);assert.deepEqual(parts.map(s=>[s.a[0],s.b[0]]),[[0,15],[25,40]]);
  const walls=createWalls(barrierFootprints(f,20,0));assert.ok(walls.inside(10,0));assert.equal(walls.inside(20,0),false);
  assert.equal(heightFeet('2'),2*3937/1200);assert.equal(heightFeet('6 ft'),6);assert.equal(heightFeet('unknown'),4);
  assert.deepEqual(clipSegment([-5,2],[15,2],0,0,10,10),[[0,2],[10,2]]);
  assert.equal(clipSegment([-5,-2],[15,-2],0,0,10,10),null);
});

test('imported crossings and barriers retain OSM IDs and explicit terms with verifiable manifest references',()=>{
  const m=json('data/arlington/walk/manifest.json');
  for(const r of [...m.city.layers,...m.osm.layers].filter(r=>r.path.includes('/environment/'))){assert.equal(createHash('sha256').update(read(r.path)).digest('hex'),r.sha256);assert.equal(read(r.path).length,r.bytes);assert.equal(json(r.path).features.length,r.count);}
  const crossings=json('data/arlington/environment/crossings.json.gz').features;
  assert.ok(crossings.filter(f=>f.id.startsWith('node/')).length>=965);assert.ok(crossings.some(f=>f.tags['crossing:markings']));
  const barriers=json('data/arlington/environment/barriers.json.gz').features;assert.ok(barriers.some(f=>f.tags.barrier==='fence'));assert.ok(barrierSegments(barriers).length>30);
  const road=json('data/arlington/environment/roads.json.gz').features.find(f=>f.id===1099493381);
  assert.equal(road.tags['arlington:surface_ft'],32);assert.ok(road.tags['arlington:draw_surface_ft']>70);assert.match(road.tags['arlington:draw_width_basis'],/corroborated/);
  assert.match(read('data/arlington/environment/NOTICE.txt').toString(),/ODbL/);
});

test('crown estimates preserve inventory trunks, raw height and species and correct named conifer habits',()=>{
  const table=[{id:1,x:12,y:34,h:61.6,w:25,dbh:14,name:'Eastern White Pine',form:''}];
  applyTreeProfiles(table,{inventory_profiles:[{id:1,width_ft:22.3}]});
  assert.deepEqual(table[0],{id:1,x:12,y:34,h:61.6,w:22.3,dbh:14,name:'Eastern White Pine',form:'cone',crownDerived:true});
  assert.equal(inventoryHabit('Northern Red Oak'),'spreading');assert.equal(inventoryHabit('American Elm'),'vase');
  const profiles=json('data/arlington/environment/tree-profiles.json'),canopy=json('data/arlington/environment/canopy.json.gz'),report=json('data/arlington/environment/trees-report.json');
  assert.deepEqual(canopy.inventory_profiles,profiles.profiles);assert.ok(profiles.profiles.length>7000);assert.equal(report.inventory_trunks_retained,10927);assert.ok(report.withheld.sidewalk>0);assert.ok(report.withheld.carriageway>0);
  assert.equal(report.background_source_peaks,report.background_peaks_retained+Object.values(report.withheld).reduce((a,b)=>a+b,0));assert.equal(canopy.rows.length,report.background_peaks_retained);
  assert.match(profiles.basis,/overlapping crowns unresolved/);assert.equal(report.mapillary,'paused');
});
