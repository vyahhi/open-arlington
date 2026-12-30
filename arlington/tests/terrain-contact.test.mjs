import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {terrain} from '../../medford/walk/src/geo.mjs';
import {groundMesh} from '../../medford/walk/src/meshes.mjs';
import {drapeTile} from '../../medford/walk/src/drape.mjs';
import {viewerTerrain} from '../../medford/walk/src/data.mjs';
import {build} from 'esbuild';
const terrainModule=await build({entryPoints:[new URL('../../viewer/terrain.js',import.meta.url).pathname],bundle:true,
  write:false,format:'esm',platform:'node',plugins:[{name:'arlington-terrain-fixtures',setup(api){
    api.onResolve({filter:/walk\/(paving-covers|river-basin|bridge-profiles)\.json$/},args=>({path:args.path,namespace:'city-fixture'}));
    api.onLoad({filter:/.*/,namespace:'city-fixture'},args=>({contents:JSON.stringify(args.path.includes('river-basin')?{path:{from:1e9,y:[0,0,0,0]}}:args.path.includes('bridge-profiles')?{start:0,step:50}:[]),loader:'json'}));
  }}]});
const {drapeGeometry}=await import('data:text/javascript;base64,'+Buffer.from(terrainModule.outputFiles[0].text).toString('base64'));
import {edgeGround,foundationBase,fitFoundation,entryFlight,groundedBox} from '../terrain/contact.mjs';

const json=p=>JSON.parse(readFileSync(new URL('../../'+p,import.meta.url)));

test('fine ground is pixel-registered, aligned to tiles, and agrees with independent endpoint checks',()=>{
  const data=json('data/arlington/layers/terrain.json'),g=data.grid,t=terrain(data);
  assert.equal(g.step,25);assert.equal(g.diagonal,'nw-se');
  assert.equal(Math.abs(g.west%25),0);assert.equal(g.north%25,0);
  assert.equal(data.values.length*g.cols,501621);
  assert.equal(data.basis.raster_sha256,'9637522533d707048f0893fc52b28a15f31ab92141cf90f3da06d674cf9baed7');
  const ref=json('arlington/pipeline/tests/fixtures/terrain-reference.json');
  const errors=ref.points.map(([x,y,h])=>Math.abs(t.surface(x,y)-h)).sort((a,b)=>a-b);
  assert.ok(errors[Math.floor(errors.length/2)]<.3);assert.ok(errors.at(-1)<1.1);
  const anchor=json('data/arlington/layers/terrain-anchor.json');
  assert.equal(createHash('sha256').update(JSON.stringify(anchor)).digest('hex'),
    '5ad23a99be534cabc176123ba1b50926a1dbb5e980544d4a4e127d450ae31cf2',
    'Building anchor must equal the pre-change terrain file, excluding its trailing newline');
});

function fixture(){
  return terrain({grid:{west:0,north:1000,step:25,cols:41,rows:41,diagonal:'nw-se'},
    values:Array.from({length:41},(_,r)=>Array.from({length:41},(_,c)=>Math.round(60*Math.sin(c*.4)*Math.cos(r*.7))))});
}

function assertOnSurface(g,t,lift=0){
  const p=g.attributes.position,ix=g.index?.array||Array.from({length:p.count},(_,i)=>i);
  for(let i=0;i<ix.length;i+=3){
    let x=0,y=0,z=0;
    for(let j=0;j<3;j++){const k=ix[i+j];x+=p.getX(k)/3;y-=p.getZ(k)/3;z+=p.getY(k)/3;}
    assert.ok(Math.abs(z-t.surface(x,y)-lift)<.00015,`Triangle ${i/3} misses ground by ${z-t.surface(x,y)-lift} ft`);
  }
}

test('terrain mesh and shared draped path triangles occupy the same plane between vertices',()=>{
  const t=fixture(),mesh=groundMesh(T,0,0,t.height,25,null,{ground:'#777'},t.diagonal);
  assertOnSurface(mesh.geometry,t);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([8,.1,-17,140,.1,-33,27,.1,-149],3));
  const draped=drapeGeometry(g,viewerTerrain(t,()=>new T.Vector3()));
  assertOnSurface(draped,t,.1);
  const vector=drapeTile(0,0,[{layer:'test:path',f:{g:[80,170,1400,330,270,1490]}}],[],
    {passes:[{layer:'test:path',kind:'fill',color:'#777'}]},t,(outer,holes)=>T.ShapeUtils.triangulateShape(outer.map(p=>new T.Vector2(p.x,p.y)),holes.map(h=>h.map(p=>new T.Vector2(p.x,p.y)))),()=>[1,1,1,1]);
  assert.ok(vector.position.length>9);
  const path=new T.BufferGeometry();path.setAttribute('position',new T.Float32BufferAttribute(vector.position,3));
  assertOnSurface(path,t,.04);
  mesh.geometry.dispose();mesh.material.dispose();draped.dispose();
});

test('foundation support catches an interior terrain trough and leaves floors, roofs and native rings intact',()=>{
  const t=terrain({grid:{west:0,north:25,step:25,cols:3,rows:2,diagonal:'nw-se'},values:[[0,-100,0],[0,-100,0]]});
  const building=[1,'native',null,null,null,[[[0,0,500,0,500,250,0,250]]]];
  const p={base:-.3,floor:2,eave:22,top:29,roof:{form:'gable',rise:7},rings:building[5]};
  const before=structuredClone(p);fitFoundation(p,building,t.surface);
  assert.equal(edgeGround(t.surface,0,12,50,12).min,-10);
  assert.equal(foundationBase(building,-.3,t.surface),-10.8);
  assert.equal(p.base,-10.8);
  for(const key of ['floor','eave','top','roof','rings'])assert.deepEqual(p[key],before[key]);
});

test('entrance flight samples its actual end on a slope and each support reaches the ground',()=>{
  const ground=(x,y)=>-y*.12;
  const w={x0:0,y0:0,x1:30,y1:0,len:30,nx:0,ny:1};
  const flight=entryFlight(ground,w,15,2.5);
  assert.ok(flight.steps>1&&flight.steps<=8);
  assert.ok(Math.abs(flight.drop-(2.5-ground(15,flight.end)))<1e-9);
  assert.ok(Math.abs(flight.riser-.62)<.1);
  const drawn=[];
  groundedBox((...v)=>drawn.push(v),ground,w,15,2.5,0,-flight.riser,5.5,4,1,'stone');
  const [x,y,d,width,height,depth]=drawn[0];
  assert.ok(Math.abs(2.5+y+height/2-(2.5-flight.riser))<1e-9,'Top is unchanged');
  assert.ok(2.5+y-height/2<ground(15,6),'Support reaches below downhill edge');
  assert.equal(width,4);assert.equal(depth,1);
});
