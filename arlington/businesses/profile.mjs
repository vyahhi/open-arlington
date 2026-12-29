import catalogue from '../../data/arlington/businesses/catalogue.json' with {type:'json'};
const places=new Map(catalogue.businesses.map(r=>[r.id,r]));
const rows=new Map(catalogue.buildings.map(b=>[b.row,b]));
export const businessCounts=catalogue.counts;
export function businessForRow(row){
 const b=rows.get(row);return b?{...b,listings:b.business_ids.map(id=>places.get(id))}:null;
}
export function businessInfo(row,info){
 const b=businessForRow(row);if(!b||!info)return info;
 const preserve=info.front==='house'||info.front==='apartment';
 const preserveBody=preserve&&!/Comm\. Block|Mixed Old|Theater/.test(info.style||'');
 return {...info,assessor_front:info.front,business:{...b,photo_precedence:!!info.pilot,
  preserve_body:preserveBody},front:info.pilot||preserveBody?info.front:b.render_front};
}
export function businessClass(info,original){return info?.business&&!info.business.photo_precedence?info.front:original;}
export function decorateBusiness(p,b){
 const entry=p?.info?.business;if(!entry)return p;
 if(entry.structure!==b[1])throw Error('Business footprint identity mismatch');
 // Converted house bodies are planned with their original roof/material/floors;
 // only their ground-floor frontage receives the shop treatment afterwards.
 if(!entry.photo_precedence)p.cls=entry.render_front;
 p.business=entry;return p;
}
export function businessRecord(p){return p?.business?{business:p.business}:{};}
export function businessDisplay(sign){
 const tag=sign?.tag||'';
 if(/amenity=(cinema|theatre)/.test(tag))return 5;
 // Do not turn a known bookstore/hardware/electronics shop into seeded flowers
 // or clothing. Existing specialized displays still handle the supported trades.
 if(/^shop=/.test(tag)&&!/florist|greengrocer|supermarket|convenience|deli|food|garden|bakery|pastry|clothes|shoes|boutique|tailor|fashion|department_store|second_hand|dry_cleaning|hairdresser|beauty|massage|tattoo|optician/.test(tag))return 0;
 return null;
}
export function businessSearchRows(norm){
 return catalogue.businesses.map(r=>({kind:'Business',detail:r.category.replaceAll('_',' '),name:r.name,key:norm(r.name+' '+r.category+' '+r.tag),x:r.view[0],y:r.view[1],heading:r.view[2],business:r.id}));
}
export function businessCard(id,esc){
 const r=places.get(id);if(!r)return '';
 return `<h2>${esc(r.name)}</h2><p>${esc(r.category.replaceAll('_',' '))}${r.address?' · '+esc(r.address):''}</p><p class="small"><a href="../atlas.html#struct=${encodeURIComponent(r.structure)}">Matched building outline ↗</a> · Native structure ${esc(r.structure)}. This listing identifies a tenant, not every occupant of the building.</p>`+businessEvidence({business:{listings:[r]}},esc).replace('<details class="fold business-reference">','<details class="fold business-reference" open>');
}
export function businessEvidence(rec,esc){
 const b=rec.business;if(!b)return '';
 return `<details class="fold business-reference"><summary>Mapped businesses and venues · ${b.listings.length}</summary><ul>${b.listings.map(r=>`<li><strong>${esc(r.name)}</strong> · ${esc(r.category.replaceAll('_',' '))}${r.address?' · '+esc(r.address):''}${r.verified?`<br><a href="${esc(r.verified.source)}" target="_blank" rel="noopener">Operator-verified category</a>`:''}<br>${r.sources.map(s=>`<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.provider)}</a>`).join(' · ')}${r.website?` · <a href="${esc(r.website)}" target="_blank" rel="noopener">Website</a>`:''}</li>`).join('')}</ul><p class="small">These listings describe tenants and ground-floor frontage, not the exclusive use of this entire footprint. Sources can be incomplete or stale. Storefront dimensions, exact sign positions, lettering and interiors are illustrative.</p><p class="small">© OpenStreetMap contributors, ODbL · Overture Maps Foundation and its data providers, CDLA Permissive 2.0 / Apache 2.0. <a href="../../data/arlington/businesses/LICENSE.txt">Sources and licences</a> · <a href="../../data/arlington/businesses/catalogue.json">Matching audit</a>.</p></details>`;
}
