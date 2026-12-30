import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {normalize,rank} from '../search/matching.mjs';
import {placeSearchRows,atlasPlaceEntries} from '../search/places.mjs';
import {businessSearchRows} from '../businesses/profile.mjs';

const read=p=>readFileSync(new URL('../../'+p,import.meta.url));
const places=JSON.parse(read('data/arlington/search/places.json')).places;
const snapshot=JSON.parse(gunzipSync(read('data/arlington/atlas.json.gz')));
const rows=[...placeSearchRows(),...businessSearchRows(normalize)];

test('landmarks resolve short names, aliases, reordered words and modest spelling errors',()=>{
  for(const [query,name] of [
    ['bishop school','John A. Bishop Elementary School'],
    ['school bishop','John A. Bishop Elementary School'],
    ['BISHOP ELEMENTARY','John A. Bishop Elementary School'],
    ['robbins library','Robbins Library'],['robbins libary','Robbins Library'],
    ['robbins librray','Robbins Library'],
    ['fox branch library','Edith M. Fox Branch Robbins Library'],
    ['stratton school','M. Norcross Stratton School'],
    ['capitol theater','Capitol Theatre'],['cinema','Capitol Theatre'],
    ['russian school of math','Russian School of Mathematics (RSM)'],
    ['russian school of mathematics','Russian School of Mathematics (RSM)'],
    ['rsm','Russian School of Mathematics (RSM)'],
    ['rsm arlington','Russian School of Mathematics (RSM)'],
    ['RSM-Arlington','Russian School of Mathematics (RSM)'],
  ])assert.equal(rank(rows,query,1)[0]?.name,name,query);
  assert.deepEqual(rank(rows,'no-such-street-987654321'),[]);
  assert.deepEqual(rank(rows,'',8),[]);
  assert.deepEqual(rank(rows,'school',0),[]);
});

test('addresses normalize long street names and do not fuzz house numbers',()=>{
  const address={kind:'Address',name:'730 MASS AVE',key:normalize('730 MASS AVE')};
  assert.equal(rank([address],'730 Massachusetts Avenue',1)[0],address);
  assert.deepEqual(rank([address],'731 mass avenue'),[]);
  assert.equal(normalize("St. Agnès’s"),'st agness');
});

test('exact landmark names outrank businesses; duplicate featured places use one result',()=>{
  const main=placeSearchRows().find(r=>r.name==='Robbins Library');
  const duplicate={...main,landmark:undefined};
  assert.equal(rank([...rows,duplicate],'robbins library',8)[0].name,'Robbins Library');
  assert.equal(rank([...rows,duplicate],'robbins library',8).filter(r=>r.name==='Robbins Library').length,1);
});

test('public places have attributed source geometry and stable native parcel links in Atlas',()=>{
  assert.ok(places.length>100);
  assert.equal(new Set(places.map(p=>p.id)).size,places.length);
  const entries=atlasPlaceEntries(snapshot.p);
  for(const name of ['John A. Bishop Elementary School','Robbins Library','Russian School of Mathematics (RSM)']){
    const p=places.find(p=>p.name===name),e=entries.find(e=>e[1]===name);
    assert.ok(e,name);assert.equal(snapshot.p[e[3][1]][0],p.parcel);
  }
  const allowed=['id','name','aliases','category','xy','address','parcel','source'];
  for(const p of places){
    assert.deepEqual(Object.keys(p).sort(),allowed.toSorted());
    assert.ok(p.xy.every(Number.isFinite));
    if(p.source.provider==='OpenStreetMap'){
      assert.equal(p.source.license,'ODbL-1.0');
      assert.equal(p.source.url,'https://www.openstreetmap.org/'+p.id);
      assert.ok(p.source.snapshot);
    }else{
      assert.equal(p.source.provider,'Overture');assert.equal(p.source.release,'2026-12-16.0');
      assert.deepEqual(p.source.licenses,['Apache-2.0','CDLA-Permissive-2.0']);
      assert.equal(p.source.verification.url,'https://www.mathschool.com/locations/arlington');
      assert.equal(p.address,'50 Mill Street');assert.equal(p.parcel,'F_748278_2977764');
      assert.equal(p.source.confidence,.77,'Keep the original confidence; this is an explicit verified exception');
    }
  }
  assert.equal(places.filter(p=>p.source.provider==='Overture').length,1);
});
