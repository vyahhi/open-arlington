import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {businessInfo,businessForRow,businessClass,businessSearchRows,businessEvidence,businessDisplay} from '../businesses/profile.mjs';
import {frontsTable} from '../../medford/walk/src/fronts.mjs';
import {norm,rank} from '../../medford/walk/src/search.mjs';
import {pilotForRow} from '../pilot/profile.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url)),json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const d=json('data/arlington/businesses/catalogue.json'),snapshot=gz('arlington/pipeline/public/data/atlas.json.gz');
const fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz'));
test('public business listings map to exact native structures and signs cannot drift to another building',()=>{
 assert.equal(d.businesses.length,d.counts.matched_businesses);assert.ok(d.businesses.length>400);
 assert.equal(new Set(d.businesses.map(r=>r.id)).size,d.businesses.length);
 const byId=new Map(d.businesses.map(r=>[r.id,r]));
 for(const b of d.buildings){assert.equal(b.structure,snapshot.buildings[b.row-1].id);for(const id of b.business_ids)assert.equal(byId.get(id).row,b.row);}
 const signs=gz('data/arlington/walk/fronts/signs.json.gz').signs;assert.ok(signs.length>300);
 for(const s of signs){const r=byId.get(s[4]);assert.ok(r);assert.equal(s[5],r.row);assert.equal(s[2],r.name);}
});
test('Capitol is a cinema in a mixed-use building; Regent is a performance venue within a multi-parcel footprint',()=>{
 const capitol=d.businesses.find(r=>r.name==='Capitol Theatre'),regent=d.businesses.find(r=>r.name==='Regent Theatre');
 assert.equal(capitol.category,'cinema');assert.equal(capitol.row,7031);assert.equal(capitol.structure,'229375_906216');
 const original=fronts.get(capitol.row),info=businessInfo(capitol.row,original);assert.equal(original.front,'house');assert.equal(info.front,'shop');assert.equal(info.stories,original.stories);assert.equal(info.style,'Comm. Block');
 assert.equal(regent.category,'theatre');assert.equal(regent.row,7430);assert.equal(regent.structure,'228768_907195');assert.ok(regent.match.not_exclusive_building_use);
 assert.equal(regent.sources.find(s=>s.provider==='OpenStreetMap').source_tag,'amenity=cinema');assert.match(regent.verified.source,/regenttheatre.com/);
 assert.ok(businessForRow(regent.row).listings.some(r=>r.category==='shop'));
});
test('closed/low-confidence places are withheld and source licences, IDs and dates survive merging',()=>{
 assert.ok(d.counts['low-confidence-overture']>1000);assert.ok(d.counts['closed-or-disused']>100);
 for(const r of d.businesses)for(const s of r.sources){assert.ok(s.id);if(s.provider==='Overture'){assert.ok(s.confidence>=.9);assert.notEqual(s.operating_status,'permanently_closed');assert.ok(s.licenses.every(l=>['CDLA-Permissive-2.0','Apache-2.0','CC0-1.0'].includes(l)));}else{assert.equal(s.license,'ODbL-1.0');assert.ok(s.snapshot);}}
 for(const file of ['LICENSE.txt','APACHE-2.0.txt','CDLA-PERMISSIVE-2.0.txt','FOURSQUARE-NOTICE.txt'])assert.ok(read('data/arlington/businesses/'+file).length>1000);
});
test('photo precedence and pitched bodies of converted houses remain explicit',()=>{
 for(const b of d.buildings){const raw={...fronts.get(b.row),pilot:pilotForRow(b.row)},i=businessInfo(b.row,raw);if(raw.pilot){assert.equal(i.front,raw.front);assert.equal(businessClass(i,'house'),'house');}if(i.business.preserve_body)assert.ok(['house','apartment'].includes(i.assessor_front));}
});
test('business search resolves both venues and evidence distinguishes tenants from whole-building use',()=>{
 const rows=businessSearchRows(norm);for(const name of ['Capitol Theatre','Regent Theatre']){const r=rank(rows,norm(name),1)[0];assert.equal(r.name,name);assert.equal(r.kind,'Business');assert.ok(Number.isFinite(r.heading));}
 const html=businessEvidence({business:businessForRow(7430)},s=>String(s).replaceAll('<','&lt;'));assert.match(html,/Operator-verified category/);assert.match(html,/not the exclusive use/);assert.match(html,/Overture/);
});
test('known cinema and retail types do not receive a seeded unrelated trade display',()=>{
 assert.equal(businessDisplay({tag:'amenity=cinema'}),5);assert.equal(businessDisplay({tag:'amenity=theatre'}),5);
 assert.equal(businessDisplay({tag:'shop=books'}),0);assert.equal(businessDisplay({tag:'shop=electronics'}),0);
 assert.equal(businessDisplay({tag:'shop=bakery'}),null);assert.equal(businessDisplay(null),null);
 assert.equal(rank(businessSearchRows(norm),'cinema',1)[0].name,'Capitol Theatre');
});
test('public business data contains no personal contacts, ownership or financial fields',()=>{
 function scan(v){if(!v||typeof v!=='object')return;for(const [key,value] of Object.entries(v)){assert.ok(!/email|phone|social|owner|mailing|valuation|sale_price/i.test(key),key);scan(value);}}
 scan(d);assert.ok(!JSON.stringify(d).includes('jamie@feitheatres.com'));
});
