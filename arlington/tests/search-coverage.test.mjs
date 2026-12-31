import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {rank} from '../search/matching.mjs';
import {placeSearchRows,atlasPlaceEntries,atlasPlaceCard,atlasPlaceIndex} from '../search/places.mjs';
const json=p=>JSON.parse(readFileSync(new URL('../../'+p,import.meta.url)));
const directory=json('data/arlington/search/places.json').places,coverage=json('data/arlington/search/coverage.json');
const businesses=json('data/arlington/businesses/catalogue.json').businesses;
const rows=placeSearchRows();

test('all state-listed Arlington schools have a single searchable current identity',()=>{
  const schools=directory.filter(p=>p.quality==='authoritative-school');
  assert.equal(schools.length,16);assert.equal(schools.filter(p=>['ELE','MID','SEC'].includes(p.source.school_type)).length,11);
  for(const p of schools){
    const hits=rank(rows,p.source.original.name,8);
    assert.ok(hits.some(h=>h.placeId===p.id),p.name);
    assert.equal(directory.filter(q=>q.id===p.id).length,1);
  }
  assert.equal(directory.some(p=>/new covenant|^covenant school$|international school of boston/i.test(p.name)),false);
  assert.equal(directory.filter(p=>/^kumon/i.test(p.name)).length,1);
  assert.equal(directory.find(p=>/^kumon/i.test(p.name)).address,'1351 Massachusetts Avenue');
  const menotomy=schools.find(p=>p.id==='school/00100038');
  assert.equal(menotomy.address,'12 Mill Brook Drive');assert.equal(menotomy.source.original.address,'17 Irving Street');
  assert.ok(menotomy.source.physical_location.url.startsWith('https://menotomy.arlington.k12.ma.us/'));
  assert.equal(directory.filter(p=>/hardy elementary/i.test(p.name)).length,1);
  assert.equal(directory.find(p=>/hardy elementary/i.test(p.name)).address,'52 Lake Street');
});

test('new education, fitness, health and professional names resolve with the town suffix',()=>{
  for(const [query,expected]of [
    ['kumon arlington','Kumon Math and Reading Center of Arlington'],
    ['morningside music arlington','Morningside Music Studio'],
    ['minasian becker arlington','Minasian Becker Llc'],
    ['crossfit accolade arlington','CrossFit Accolade'],
    ['japanese language school','Japanese Language School of Greater Boston'],
  ])assert.equal(rank(rows,query,1)[0]?.name,expected,query);
});

test('all existing facade bindings survive, without inventing bindings for added destinations',()=>{
  assert.deepEqual(new Set(directory.filter(p=>p.business).map(p=>p.business)),new Set(businesses.map(b=>b.id)));
  for(const p of directory.filter(p=>p.quality==='address-corroborated')){
    assert.equal(p.business,null);assert.ok(p.source.confidence>=.75);
  }
  assert.ok(directory.length>1000);assert.ok(coverage.after.new_names>500);
  assert.equal(coverage.accounting.Overture,3540);assert.equal(coverage.accounting.OpenStreetMap,957);
  for(const d of coverage.input_accounting.filter(d=>['personal-or-non-place','residential-location','private-access'].includes(d.reason)))assert.equal(d.id,null);
});

test('Atlas includes destinations without a guessed parcel and gives them a usable Walk link',()=>{
  const parcels=JSON.parse(gunzipSync(readFileSync(new URL('../../data/arlington/atlas.json.gz',import.meta.url)))).p;
  const entries=atlasPlaceEntries(parcels);
  assert.equal(entries.length,directory.length);
  const p=directory.find(p=>p.id==='school/00100038'),i=atlasPlaceIndex(p.id),entry=entries.find(e=>e[1]===p.name);
  assert.equal(entry[3][0],'l');assert.equal(entry[3][1],i);
  assert.match(atlasPlaceCard(i,s=>String(s)),/Open in the Walk/);
  assert.match(atlasPlaceCard(i,s=>String(s)),/unique tax-parcel link is unavailable/);
});

test('short-distance branches with different addresses remain separate results',()=>{
  const branches=[{name:'Example Cafe',address:'10 Mass Ave',x:0,y:0},{name:'Example Cafe',address:'12 Mass Ave',x:30,y:0}];
  assert.equal(rank(branches,'example cafe',8).length,2);
});
