import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {residentialMarks} from '../../viewer/residential-weathering.mjs';
import {weatheredPlan,weatheringBatch} from '../weathering/profile.mjs';

function panes(row=37,base=0) {
  const glass=[];
  for(let x=3;x<32;x+=5)for(const center of [5.4,15.4])
    for(const dy of [2.2,0])glass.push([row,x,.066,base+center+dy,0,1,2.88,2.2]);
  return glass;
}
const foot=[37,16,.04,.875,0,1,30,1.75,.13];
const home={row:29,cls:'house',floor:0,look:{wall:'#bb9988'}};

test('ordinary residential weathering excludes photos, businesses, landmarks and disabled batches',()=>{
  let count=0;
  for(let row=1;row<=1000;row++) {
    const p={...home,row};if(weatheredPlan(p))count++;
    for(const change of [{info:{pilot:{}}},{record:{pilot:{}}},{business:{}},{info:{business:{}}},
      {shopWalls:[0]},{signs:new Map([[0,{}]])},{shed:true},{cls:'civic'},{cls:'shop'},{cls:'apartment'}]) {
      assert.equal(weatheredPlan({...p,...change}),false);
    }
  }
  assert.ok(count>510&&count<610);
  const g=new T.Group(),batch=weatheringBatch([home],false);
  batch.footing(home,foot.slice(1));batch.glaze(home,panes()[0].slice(1));
  assert.equal(batch.finish(g),undefined);assert.equal(g.children.length,0);
});

test('upstream runoff follows rendered sash pairs and deduplicates foundation tint',()=>{
  const g=new T.Group(),glass=panes();
  const mesh=residentialMarks(g,new Set([37]),glass,[foot,foot]);
  const repeat=residentialMarks(new T.Group(),new Set([37]),glass,[foot]);
  assert.deepEqual(mesh.instanceMatrix.array,repeat.instanceMatrix.array);
  assert.deepEqual(mesh.geometry.attributes.weather.array,repeat.geometry.attributes.weather.array);
  assert.equal(g.children.length,1);assert.deepEqual(g.userData.weathered,new Set([37]));
  assert.ok(mesh.count>1&&mesh.count<glass.length/2+1);
  assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
  assert.equal(mesh.material.blending,T.MultiplyBlending);assert.equal(mesh.material.depthWrite,false);
  assert.equal(mesh.material.premultipliedAlpha,true);assert.equal(mesh.castShadow,false);
  const m=mesh.instanceMatrix.array,pattern=mesh.geometry.attributes.weather;
  for(let i=0;i<mesh.count-1;i++) {
    assert.ok(pattern.getY(i)>0);
    assert.ok(glass.some(([,x,,center,,,,h],k)=>k%2 && x===m[16*i+12] &&
      Math.abs(m[16*i+13]+m[16*i+5]/2-center+h/2+.13)<.001));
  }
  assert.ok(pattern.getY(mesh.count-1)<0);
  assert.equal(residentialMarks(new T.Group(),new Set([37]),glass.filter((_,i)=>i%2),[]),undefined);
});

test('absolute elevation adaptation keeps runoff above the retained floor and fits actual foundation bounds',()=>{
  const base=137.25,p={...home,floor:base},batch=weatheringBatch([p]),glass=panes(p.row,base);
  const original=structuredClone(glass);
  for(const q of glass)batch.glaze(p,q.slice(1));
  const footing=[16,.04,base-1.2,0,1,30,3.5,.2];
  batch.footing(p,footing);batch.footing(p,footing);
  const mesh=batch.finish(new T.Group());
  assert.deepEqual(glass,original);assert.equal(p.floor,base);assert.equal(p.look.wall,'#bb9988');
  let courses=0;
  for(let i=0;i<mesh.count;i++) {
    const a=mesh.instanceMatrix.array,j=16*i,pattern=mesh.geometry.attributes.weather.getY(i);
    if(pattern>0)assert.ok(a[j+13]-a[j+5]/2>=base+1.66);
    else {courses++;assert.ok(Math.abs(a[j+13]-(base-1.2))<.0001);assert.equal(a[j+5],3.5);}
  }
  assert.equal(courses,1);
  let disposed=false,instancesFreed=false;
  mesh.material.addEventListener('dispose',()=>disposed=true);
  mesh.addEventListener('dispose',()=>instancesFreed=true);
  mesh.onDispose();assert.ok(disposed);assert.ok(instancesFreed);
});

test('narrow, isolated and ground-level glazing cannot create invented sash runoff',()=>{
  for(const q of [panes().map(a=>a.map((v,i)=>i===6?1:v)),panes().filter((_,i)=>i%2),panes(37,-14)]) {
    assert.equal(residentialMarks(new T.Group(),new Set([37]),q,[]),undefined);
  }
});
