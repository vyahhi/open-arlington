import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {build} from 'esbuild';
import {createMovement} from '../../medford/walk/src/movement.mjs';
import {frontGround,streetIndex} from '../../medford/walk/src/fronts.mjs';
// Use the same empty Cambridge-only survey fixtures as the Arlington build.
const terrainModule=await build({entryPoints:[new URL('../../viewer/terrain.js',import.meta.url).pathname],bundle:true,
  write:false,format:'esm',platform:'node',plugins:[{name:'arlington-terrain-fixtures',setup(api){
    api.onResolve({filter:/walk\/(paving-covers|river-basin|bridge-profiles)\.json$/},args=>({path:args.path,namespace:'city-fixture'}));
    api.onLoad({filter:/.*/,namespace:'city-fixture'},args=>({contents:JSON.stringify(args.path.includes('river-basin')?{path:{from:1e9,y:[0,0,0,0]}}:args.path.includes('bridge-profiles')?{start:0,step:50}:[]),loader:'json'}));
  }}]});
const {drapeDetails,drapeGround,drapeTrees}=await import('data:text/javascript;base64,'+Buffer.from(terrainModule.outputFiles[0].text).toString('base64'));

test('published phone stylesheet is versioned so returning visitors receive the matching layout',()=>{
  const css=readFileSync(new URL('../../medford/walk/walk.css',import.meta.url));
  const hash=createHash('sha256').update(css).digest('hex').slice(0,12);
  assert.ok(readFileSync(new URL('../../dist/arlington/walk/index.html',import.meta.url),'utf8').includes('walk.css?v='+hash));
});

test('held keys move along a narrow corridor and stop before a solid wall',()=>{
  const old=globalThis.addEventListener,listeners=new Map(),events=new Map();
  globalThis.addEventListener=(name,fn)=>listeners.set(name,fn);
  try{
    const rect=(row,x0,y0,x1,y1)=>[row,'fixture-'+row,0,0,0,[[[x0*10,y0*10,x1*10,y0*10,x1*10,y1*10,x0*10,y1*10]]]];
    const tile={data:{b:[rect(1,0,40,45,160),rect(2,55,40,100,160),rect(3,45,150,55,160)]}};
    const el={addEventListener(){}};
    const ctx={camera:new T.PerspectiveCamera(),state:{x:50,y:60,heading:0,mode:'illustrated'},
      renderer:{domElement:el},W:{tiles:new Map([['0_0',tile]])},
      data:{nav:null,terrain:{surface:()=>0}},on:(name,fn)=>events.set(name,fn),
      emit(){},save(){},get(){},phone:()=>false};
    const movement=createMovement(ctx);events.get('tile')('0_0');movement.goTo(50,60,0);
    listeners.get('keydown')({code:'KeyW',target:el,repeat:false,preventDefault(){}});
    for(let i=0;i<500;i++)movement.frame(.1);
    listeners.get('keyup')({code:'KeyW'});
    assert.ok(ctx.state.y>100,'Walk must advance along the narrow corridor: '+ctx.state.y);
    assert.ok(ctx.state.y<150,'Walk must not cross the end wall');
    assert.equal(movement.inside(ctx.state.x,ctx.state.y),false);
  }finally{
    if(old)globalThis.addEventListener=old;else delete globalThis.addEventListener;
  }
});

test('corner storefront floors consider uphill street walls with a three-foot bound',()=>{
  const outline=[[0,0],[40,0],[40,30],[0,30]],ground=(x,y)=>y/5;
  const lower=['Lower Street',[-1000,-200,1000,-200],1];
  assert.equal(frontGround(outline,streetIndex([lower]),ground),0);
  assert.equal(frontGround(outline,streetIndex([lower,['Upper Street',[-1000,500,1000,500],1]]),ground),3);
  assert.equal(frontGround(outline,null,ground),null);
});

function upright(){
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([1,0,-2,1,4,-2,3,4,-5],3));
  return new T.Mesh(geometry);
}
test('Cambridge terrain sample reuse preserves transformed and level-top geometry',()=>{
  const group=new T.Group(),street=upright(),offset=upright(),parent=new T.Group(),samples=[];
  parent.position.set(18,3,-10);parent.scale.set(2,2,1);parent.add(offset);group.add(street,parent);
  drapeDetails(group,{enabled:true,elevationAt(x,y){samples.push([x,y]);return x+y;}});
  assert.deepEqual(samples.slice(0,2),[[1,2],[3,5]]);
  assert.deepEqual([...street.geometry.attributes.position.array],[1,3,-2,1,7,-2,3,12,-5]);
  assert.deepEqual([...offset.geometry.attributes.position.array],[1,16,-2,1,20,-2,3,23.5,-5]);
  const level=upright(),tops=new T.Group();level.userData.levelTop=true;tops.add(level);
  drapeDetails(tops,{enabled:true,elevationAt:(x,y)=>x+y});
  assert.deepEqual([...level.geometry.attributes.position.array],[1,8,-2,1,12,-2,3,12,-5]);
});
test('the actual Medford lamp and tree drapers reuse repeated upright samples',()=>{
  for(const apply of [(g,t)=>drapeGround(g,t,0,0),drapeTrees]){
    const mesh=upright(),group=new T.Group(),samples=[];mesh.name='Street lights';group.add(mesh);
    apply(group,{enabled:true,elevationAt(x,y){samples.push([x,y]);return x+y;}});
    assert.deepEqual(samples,[[1,2],[3,5]],'Two samples rather than three, with unchanged vertex heights');
    assert.deepEqual([...mesh.geometry.attributes.position.array],[1,3,-2,1,7,-2,3,12,-5]);
  }
});
