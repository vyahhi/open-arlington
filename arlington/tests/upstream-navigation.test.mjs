import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNavigator} from '../../viewer/navigation.mjs';
import {nearbyJunction} from '../../viewer/walk-map-location.mjs';
import {mapLocation} from '../navigation/minimap.mjs';
import {navigationRegression} from './navigation-regression.mjs';

test('map-only branch queries preserve frozen road and pedestrian navigation behavior',()=>{
  const fixture=JSON.parse(readFileSync(new URL('./navigation-before.json',import.meta.url)));
  assert.deepEqual(navigationRegression(createNavigator),fixture.behavior);
});

test('connected sharp branches label both directions without suggesting turns or geometric overpasses',()=>{
  const nav=createNavigator([
    ['Main St',[-800,0,0,0],false,'west','junction'],
    ['Main St',[0,0,800,0],false,'junction','east'],
    ['Side St',[0,0,-600,120],false,'junction','side'],
    ['Overpass',[0,0,0,1000],true,'different-level','north'],
  ]);
  const west=nav.nearest(-10,0),east=nav.nearest(10,0);
  assert.deepEqual(nav.turns({...west,dir:1}),[]);
  for(const pos of [west,east])for(const dir of [-1,1]) {
    assert.deepEqual(nearbyJunction(nav,{...pos,dir},'Main St',10),{name:'Side St',x:0,y:0});
    assert.equal(nearbyJunction(nav,{...pos,dir},'Main St',9),null);
  }
  assert.deepEqual(mapLocation(nav,{x:10,y:0}),{street:'Main St',junction:{name:'Side St',x:0,y:0}});
  assert.equal(mapLocation(nav,{x:300,y:300}),null);
  assert.equal(mapLocation(null,{x:0,y:0}),null);
});

test('junction labels update to the nearest connected cross street and respect the map reach',()=>{
  const nav=createNavigator([
    ['Main',[0,0,1000,0]],['Main',[1000,0,2000,0]],['Main',[2000,0,3000,0]],
    ['Third',[1000,0,1000,1000]],['Fourth',[2000,0,2000,-1000]],
    ['Disconnected',[1500,-1000,1500,1000]],
  ]);
  assert.equal(nearbyJunction(nav,nav.nearest(110,0),'Main',90).name,'Third');
  assert.equal(nearbyJunction(nav,nav.nearest(190,0),'Main',90).name,'Fourth');
  assert.equal(nearbyJunction(nav,nav.nearest(150,0),'Main',49),null);
});
