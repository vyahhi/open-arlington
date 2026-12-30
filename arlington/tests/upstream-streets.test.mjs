import test from 'node:test';
import assert from 'node:assert/strict';
import {createWalls} from '../../viewer/roam.mjs';
import {pointIndex} from '../../viewer/point-index.mjs';
import {measure,along,sidewalkRoom,walkChord} from '../../medford/walk/src/life-streets.mjs';

test('indexed containment preserves courtyard holes and the prior movement clearance without nearest-edge work',()=>{
  const outer=[0,0,1000,0,1000,1000,0,1000],hole=[400,400,600,400,600,600,400,600];
  const f=[1,null,'BLDG',[[outer,hole]]];f.box=[0,0,100,100];
  const wall=createWalls([f]);
  assert.equal(wall.inside(20,20),true);assert.equal(wall.inside(50,50),false);assert.equal(wall.inside(-2,50),false);
  // Frozen results from the pre-update collision kernel; two-foot clearance
  // remains intact for long steps into exterior walls and courtyard walls.
  assert.deepEqual(wall.move(50,50,0,80),[50,58]);assert.deepEqual(wall.move(50,50,60,0),[58,50]);
  assert.deepEqual(wall.move(-10,50,30,0),[-2,50]);assert.deepEqual(wall.move(-10,-10,5,5),[-5,-5]);
  let calls=0;const hypot=Math.hypot;
  try{
    Math.hypot=(...v)=>{calls++;return hypot(...v)};
    for(let x=-10;x<111;x+=.5){
      const expected=x>=0&&x<100&&!(x>=40&&x<60);
      assert.equal(wall.inside(x,50),expected);
    }
  }finally{Math.hypot=hypot;}
  assert.equal(calls,0,'Containment no longer calculates a distance to every nearby edge (previous fixture: 1672 calculations)');
});

test('numeric point bins keep input order, multi-cell bounds and negative Arlington coordinates',()=>{
  const idx=pointIndex(100),a={id:1},b={id:2};
  idx.add(-250,-150,60,60,a);idx.add(-50,-50,150,150,b);
  assert.deepEqual(idx.at(-230,-130),[a]);assert.deepEqual(idx.at(-20,-20),[a,b]);assert.deepEqual(idx.at(140,140),[b]);assert.deepEqual(idx.at(300,300),[]);
});

test('pedestrian capacity counts both walking directions on one physical side and leaves the other sidewalk available',()=>{
  const short={len:90},long={len:600},other={len:600};
  const p=(e,side,dir)=>({e,side,dir});
  const people=[p(short,1,1),p(short,-1,-1),p(other,1,1)];
  assert.equal(sidewalkRoom(people,short,1),false);assert.equal(sidewalkRoom(people,short,-1),true);
  assert.equal(sidewalkRoom(Array.from({length:9},()=>p(long,1,1)),long,1),true);
  assert.equal(sidewalkRoom(Array.from({length:10},()=>p(long,1,1)),long,1),false);
});

test('offset pedestrians round a centerline bend smoothly and short paths keep their original direction',()=>{
  const edge=measure([0,0,0,50,50,50]);
  const pose=s=>{
    const p=along(edge,s),t=walkChord(edge,s,12,1,{});
    return [p.x+t.dy*12,p.y-t.dx*12];
  };
  const a=pose(49.99),b=pose(50.01);
  assert.ok(Math.hypot(b[0]-a[0],b[1]-a[1])<.1,'No large sideways jump at the segment boundary');
  const forward=walkChord(edge,50,12,1,{}),back=walkChord(edge,50,12,-1,{});
  assert.ok(Math.abs(forward.dx+back.dx)<1e-12);assert.ok(Math.abs(forward.dy+back.dy)<1e-12);
  assert.equal(walkChord(measure([0,0,0,.5]),.25,12,1,{}),null);
});
