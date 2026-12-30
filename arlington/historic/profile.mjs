import catalogue from '../../data/arlington/historic/catalogue.json' with {type:'json'};
const rows=new Map(catalogue.records.map(r=>[r.row,r]));
const enabled=typeof location==='undefined'||new URLSearchParams(location.search).get('historic')!=='off';
export function historicForRow(row,structure){
  const r=rows.get(row);if(r&&r.structure!==structure)throw Error('Historic/native building identity mismatch');
  return r||null;
}
export function historicOpening(p){
  return enabled&&p?.historic&&!p.info?.pilot&&!p.assessor?.condominium&&p.info?.main?p.historic:null;
}
export function historicEvidence(rec,esc){
  const h=rec.historic;if(!h)return '';
  return `<details class="fold historic-reference"><summary>Historic architectural style · MHC</summary><p class="small"><strong>${esc(h.architectural_style)}</strong> · ${esc(h.mhc_id)}. ${rec.historicStyleApplied?'This style guides the illustrative window and door family. ':'The existing photo or drawing settings take precedence. '}Individual façade dimensions, layouts and present-day condition are unverified.</p><p class="small">${h.construction_text?'Historical construction-date text: '+esc(h.construction_text)+'. ':''}Inventory release June 2026; individual observation date unavailable. This record does not replace assessor dates, paint, siding, floors, porches, footprints or measured roofs.</p><p class="small"><a href="${catalogue.source.url}" target="_blank" rel="noopener">MHC / MassGIS inventory ↗</a> · <a href="../../data/arlington/historic/NOTICE.txt">Source and matching limits</a></p></details>`;
}
