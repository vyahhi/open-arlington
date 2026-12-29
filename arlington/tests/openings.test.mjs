import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {detailBay,period} from '../../viewer/details.js';
import {windowFamily,openingArgs,openingDetail,openingMask,porchGeometry,projectEntrance,decorateOpenings,openingsEvidence,mappedDoorReplacesInferred} from '../openings/profile.mjs';
const json=p=>JSON.parse(readFileSync(new URL('../../'+p,import.meta.url)));

test('recorded traditional styles override the rendering era without changing source year',()=>{
  assert.equal(windowFamily('Colonial',1998),'colonial');assert.equal(windowFamily('Cape',1970),'cape');
  const q={style:'COLONIAL',year:1998,width:8.1,height:10.5,seed:777,arlingtonOpening:'colonial'};
  assert.equal(period(q.style,'wood',q.year),'modern');
  const args=openingArgs(q);assert.equal(period(args.style,'wood',args.year),'colonial');assert.equal(q.year,1998);
  assert.equal(openingArgs({width:8,height:10}).arlingtonOpening,undefined);
});

test('far masks and near windows use matching single-sash proportions and stable patterns',()=>{
  function draw(q){const boxes=[],panes=[];openingDetail(q,(...b)=>boxes.push(b),(...p)=>panes.push(p),detailBay);return {boxes,panes};}
  const q={width:8.1,height:10.5,kind:'wood',style:'COLONIAL',quality:1,trim:'#ffffff',accent:'#000000',front:true,arlingtonOpening:'colonial'};
  const a=draw({...q,seed:7}),b=draw({...q,seed:12345});assert.deepEqual(a,b);
  const far=draw({...q,...openingMask('arl-colonial'),quality:0});
  for(let i=0;i<a.panes.length;i++){
    assert.equal(far.panes[i][0],a.panes[i][0]);assert.equal(far.panes[i][1],a.panes[i][1]);
    assert.ok(Math.abs(far.panes[i][3]-a.panes[i][3])<=.31);assert.ok(Math.abs(far.panes[i][4]-a.panes[i][4])<=.21);
  }
  const left=Math.min(...a.panes.map(p=>p[0]-p[3]/2)),right=Math.max(...a.panes.map(p=>p[0]+p[3]/2));
  assert.ok(right-left<3.4,'Traditional single windows must not become six-foot twin openings');
  assert.ok(a.panes.every(p=>p[1]+p[4]/2<8.6));
});

test('porch dimensions obey area, wall and step clearance, distinguishing unknown from zero',()=>{
  const p={openings:{family:'colonial'},assessor:{exterior:{open_porch_sqft:100}},floor:2},w={len:30,streetD:45,frontClearance:15,g:0,x0:0,y0:0,x1:30,y1:0,nx:0,ny:-1};
  const a=porchGeometry(p,w,()=>0);assert.ok(a.drawn_area_sqft<=100);assert.ok(a.width<=28.2);assert.ok(a.depth+a.steps_run_ft<=15);
  assert.equal(porchGeometry(p,{...w,frontClearance:3},()=>0).disabled,true);
  p.assessor.exterior.open_porch_sqft=0;assert.equal(porchGeometry(p,w).disabled,true);
  p.assessor.exterior.open_porch_sqft=null;assert.equal(porchGeometry(p,w).recorded_area_sqft,null);
});

test('mapped entrances are projected to native walls and unsafe corners/offsets are withheld',()=>{
  const p={walls:[{x0:0,y0:0,x1:30,y1:0,len:30,body:true,nx:0,ny:-1}]};
  const a=projectEntrance(p,{point:[12,-3]});assert.equal(a.wi,0);assert.equal(a.u,12);assert.deepEqual(a.point,[12,0]);assert.equal(a.d,3);
  assert.equal(projectEntrance(p,{point:[1,-1]}),null);assert.equal(projectEntrance(p,{point:[15,-11]}),null);
  assert.equal(mappedDoorReplacesInferred({mappedEntrances:[{source:{tags:{entrance:'service'}}}]}),false);
  assert.equal(mappedDoorReplacesInferred({mappedEntrances:[{source:{tags:{entrance:'main'}}}]}),true);
  assert.equal(mappedDoorReplacesInferred({}),false,'A mapped secondary wall must not remove an inferred main entry on another wall');
});

test('photo appearances and condominium-unit forms retain precedence',()=>{
  const p={info:{main:true,pilot:{},style:'Colonial'},look:{shape:'paired',year:1990},walls:[],front:-1};
  const before=JSON.stringify(p);decorateOpenings(p,[1,'none']);assert.equal(JSON.stringify(p),before);
  const condo={info:{main:true,style:'Colonial'},assessor:{condominium:true,form:''},cls:'house',look:{shape:'paired',year:1990},walls:[],front:-1};
  decorateOpenings(condo,[1,'none']);assert.equal(condo.openings,undefined);
});

test('published audit separates observed locations from inferred openings and preserves all roofs/bodies',()=>{
  const r=json('data/arlington/openings/report.json'),c=json('data/arlington/openings/catalogue.json');
  assert.equal(r.counts.window_family_plans,8155);assert.equal(r.counts.photo_overrides_preserved,25);
  assert.equal(r.counts.body_and_roofs_preserved,r.counts.planned);assert.equal(r.counts.mapped_entrances_drawable,18);
  assert.equal(c.source_audit.mapped_window_records,0);assert.equal(c.source_audit.mapped_porch_records,0);
  const allowed=new Set(['entrance','door','automatic_door','wheelchair','access','level','height','width']);
  for(const e of c.entrances){assert.ok(e.wall_offset_ft<=10);assert.equal(e.license,'ODbL-1.0');assert.ok(Object.keys(e.tags).every(k=>allowed.has(k)));assert.match(e.source,/^https:\/\/www.openstreetmap.org\/node\/\d+$/);}
  const text=openingsEvidence({openings:{family:'colonial',form:'Colonial',entrances:[],note:'Dimensions remain illustrative.'}},String);
  assert.match(text,/illustrative/);assert.ok(!text.includes('<img'));
});
