import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {vegetationAt,aerialShrubSupported} from '../aerial/profile.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url));
const json=p=>JSON.parse(p.endsWith('.gz')?gunzipSync(read(p)):read(p));
test('aerial vegetation uses pixel-center north/down registration and withholds unobserved shrub seeds',()=>{
  const encode=values=>Buffer.from(values).toString('base64');
  const doc={schema:1,west:-5,north:10,step:4.5,cols:4,rows:2,observed:encode([0b01111111]),vegetated:encode([0b11100111])};
  assert.equal(vegetationAt(doc,-2.75,7.75),true);
  assert.equal(vegetationAt(doc,10.75,7.75),false);
  assert.equal(vegetationAt(doc,10.75,3.25),null);
  assert.equal(vegetationAt(doc,-5.01,7.75),null);assert.equal(vegetationAt(doc,-2,10.01),null);
  assert.equal(aerialShrubSupported(doc,-2.75,7.75,1),true);
  assert.equal(aerialShrubSupported(doc,10.75,3.25,1),false);
  assert.equal(aerialShrubSupported(null,1,2,2),true);
  assert.throws(()=>vegetationAt({...doc,vegetated:encode([])},-2,8),/Invalid aerial support grid/);
});
test('aerial references are pinned, privacy-limited and separate from the unchanged public walking graph',()=>{
  const m=json('data/arlington/walk/manifest.json'),report=json('data/arlington/aerial/report.json');
  const refs=m.city.layers.filter(r=>r.key.startsWith('aerial-'));
  assert.equal(refs.length,2);assert.equal(report.source_tiles,14);assert.equal(report.inventory_trunks_retained,10927);
  for(const r of [...refs,m.aerial.support]){
    assert.equal(createHash('sha256').update(read(r.path)).digest('hex'),r.sha256);assert.equal(read(r.path).length,r.bytes);
  }
  const docs=refs.map(r=>json(r.path));
  assert.equal(docs[0].features.length,report.driveway_candidates);assert.equal(docs[1].features.length,report.path_candidates);
  const ids=new Set();
  for(const d of docs)for(const f of d.features){
    assert.equal(f.kind,'area');assert.equal(ids.has(f.id),false);ids.add(f.id);assert.ok(f.g[0].length>=6);
    assert.deepEqual(Object.keys(f.p).sort(),['area_sqft','basis','interpretation','parcel']);
    assert.equal(f.p.basis,report.method);assert.ok(f.p.area_sqft>0);
    assert.ok(!('tags'in f),'Aerial paving never adds foot/access/navigation claims');
  }
  assert.equal(report.imagery_year,2025);assert.match(report.limitations,/No surveyed edges/);
  const sources=json('data/arlington/aerial/sources.json');assert.equal(sources.tiles.length,14);
  for(const t of sources.tiles){assert.match(t.url,/^https:\/\/s3\.dualstack\.us-east-1\.amazonaws\.com\/download\.massgis\.digital\.mass\.gov\/images\/coq2025_jp2\/oq25_19TCG\d+\.zip$/);assert.match(t.image_sha256,/^[a-f0-9]{64}$/);}
  assert.match(read('data/arlington/aerial/NOTICE.txt').toString(),/No data-use restrictions/);
});
