import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {addressFront,addressStreet,streetName,streetSegments,inventoryPoles,configureStreets,segmentProfile} from '../streets/profile.mjs';
import {frontWall,facing,streetIndex} from '../../medford/walk/src/fronts.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url)),json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));

test('entrance orientation follows the address street at a corner and keeps photo fronts',()=>{
  const walls=[{x0:0,y0:0,x1:20,y1:0,nx:0,ny:-1,len:20,body:true},
    {x0:20,y0:0,x1:20,y1:40,nx:1,ny:0,len:40,body:true}];
  const index=streetIndex([['Freeman Street',[-1000,-350,1000,-350],0],['Other Road',[350,-1000,350,1000],0]]);
  const p={info:{main:true,address:'12 FREEMAN ST'},walls};
  assert.equal(frontWall(structuredClone(p),index),1);
  assert.equal(addressFront(p,index,frontWall,facing),0);assert.equal(p.streetEvidence.matched_street,'Freeman Street');
  assert.equal(addressFront({...structuredClone(p),info:{...p.info,pilot:{}}},index,frontWall,facing),1);
  assert.equal(addressFront({...structuredClone(p),landmark:{front:0}},index,frontWall,facing),0);
  assert.equal(addressFront({...structuredClone(p),info:{main:true,address:'12 NO SUCH ROAD'}},index,frontWall,facing),1);
  assert.equal(addressStreet('202–218 MASS AVE'),'MASS AVE');assert.equal(streetName('Massachusetts Avenue'),'MASS AVE');
});

test('porch clearance uses the matched address street and preserves photo-supported fronts',()=>{
  const p={info:{main:true,address:'12 FREEMAN ST'},walls:[{x0:0,y0:0,x1:20,y1:0,nx:0,ny:-1,len:20,body:true}]};
  const index={near:()=>[{name:'Freeman Street'}]};
  const recordedFacing=i=>[...i.near()].some(s=>s.name==='Freeman Street')?{name:'Freeman Street',d:35,square:1,surface_ft:40,sidewalk_ft:10}:null;
  assert.equal(addressFront(p,index,()=>-1,recordedFacing),0);assert.equal(p.walls[0].frontClearance,4.5);
  const observed={...structuredClone(p),info:{...p.info,pilot:{}}};delete observed.walls[0].frontClearance;
  addressFront(observed,index,()=>0,recordedFacing);assert.equal(observed.walls[0].frontClearance,undefined);
});

test('Town road enrichment preserves all OSM coordinates, identities and original tags',()=>{
  const before=gz('data/arlington/osm/streets.json.gz').features,after=gz('data/arlington/streets/roads.json.gz').features;
  assert.equal(after.length,before.length);
  after.forEach((r,i)=>{assert.equal(r.id,before[i].id);assert.deepEqual(r.g,before[i].g);for(const [key,value]of Object.entries(before[i].tags))assert.equal(r.tags[key],value);});
  const {profiles,records}=json('data/arlington/streets/profiles.json'),byId=new Map(records.map(r=>[r.OBJECTID,r]));
  assert.equal(profiles.length,683);
  for(const p of profiles){assert.ok(p.matched_fraction>=.8);assert.ok(p.max_offset_ft<=18);for(const id of p.town_ids){const r=byId.get(id);assert.equal(r.Muni_ID,10);assert.equal(p.surface_ft,r.Surface_Wd);assert.ok([r.LT_Sidewalk,r.RT_Sidewalk].includes(p.left_sidewalk_ft));}}
  const withROW=profiles.find(p=>p.town_ids.some(id=>byId.get(id).ROW_Width!==p.surface_ft));assert.ok(withROW,'Pavement width must not silently become right-of-way width');
  configureStreets({'city:street-profile':after});
  const f=after.find(f=>f.tags['arlington:surface_ft']&&f.tags['arlington:left_sidewalk_ft']!==f.tags['arlington:right_sidewalk_ft']);
  const g=f.g.slice(0,4).map(v=>v/10),s=segmentProfile({x0:g[0],y0:g[1],x1:g[2],y1:g[3]}),r=segmentProfile({x0:g[2],y0:g[3],x1:g[0],y1:g[1]});
  assert.equal(s.left_ft,r.right_ft);assert.equal(s.right_ft,r.left_ft);configureStreets({});
});

test('upper facade consistency preserves tenant accents and all roof/parapet settings',()=>{
  const p={look:{finish:'brick',wall:'#ffffff',trim:'#cccccc',shape:'paired'}};
  const segments=[{finish:'stucco',wall:'#123456',trim:'#000000',shape:'single',accent:'#12acdc',u0:0,u1:30,parapet:1,crown:2}];
  const out=streetSegments(p,segments);assert.equal(out[0].finish,'brick');assert.equal(out[0].wall,'#ffffff');
  for(const key of ['accent','u0','u1','parapet','crown'])assert.equal(out[0][key],segments[0][key]);
  assert.equal(streetSegments({...p,info:{pilot:{}}},segments),segments);
});

test('Town poles keep recorded positions and types, and do not duplicate at tile boundaries',()=>{
  const features=gz('data/arlington/streets/poles.json.gz').features,planner=inventoryPoles(features);
  const all=planner.box(-1e5,-1e5,1e5,1e5);assert.equal(all.length,6243);assert.equal(new Set(all.map(p=>p.source)).size,all.length);
  const source=new Map(features.map(f=>[f.id,f]));for(const p of all){const f=source.get(p.source);assert.equal(p.x,f.g[0]/10);assert.equal(p.y,f.g[1]/10);assert.equal(p.kind,f.p.model);assert.equal(p.recorded,true);assert.ok(!/Signal/.test(f.p.use));if(f.p.use==='Utility Pole')assert.equal(p.kind,'utility-bare');}
  const fixture=inventoryPoles([{id:1,g:[10000,0],p:{u:1,v:0,model:'utility-bare'}}]);
  assert.equal(fixture.box(0,-1,1000,1).length,0);assert.equal(fixture.box(1000,-1,2000,1).length,1);
});

test('town-wide building-front audit preserves body, roofs and all photo overrides',()=>{
  const report=json('data/arlington/streets/report.json');assert.equal(report.building_fronts.front_changed,1507);
  assert.equal(report.building_fronts.photo_front_preserved,25);assert.equal(report.building_fronts.roof_and_body_preserved,report.building_fronts.planned);
  assert.ok(report.building_fronts.address_street_matched>10000);
  const m=json('data/arlington/walk/manifest.json');for(const key of ['sidewalks','street-profile','street-poles'])assert.ok(m.city.layers.find(r=>r.key===key&&/^data\/arlington\/(streets|environment)\//.test(r.path)));
});
