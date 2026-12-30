// Fast, repeatable coverage audit. Reads versioned data; no photos, network or raw cloud required.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {frontsTable,plan} from '../../medford/walk/src/fronts.mjs';
import {businessInfo} from '../businesses/profile.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {parseHeights,terrain} from '../../medford/walk/src/geo.mjs';
import {decoratePilot,pilotForRow} from '../pilot/profile.mjs';
import {fittedRoof} from './roofs.mjs';
import {decorateAssessor} from '../assessor/profile.mjs';
const root=new URL('../../',import.meta.url),read=p=>readFileSync(new URL(p,root));
const json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const m=json('data/arlington/walk/manifest.json'),fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz'));
const heights=parseHeights(read(m.city.heights.path).toString()),ground=terrain(json(m.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).height;
const roofs=json('arlington/pipeline/public/data/roofs.json'),records=[];
for(const tile of m.tiles)for(const b of gz('data/arlington/walk/'+tile.file).b){
  const r=fittedRoof(b[1]);if(!r)continue;
  const info=businessInfo(b[0],{...fronts.get(b[0]),pilot:pilotForRow(b[0])}),bounds=boxOf(b,heights,ground);
  const p=plan(b,bounds,info,ground);decorateAssessor(p,b,info.pilot);
  const previous=p?.levels;decoratePilot(p,b);
  const applied=!!p?.roof.measured;
  records.push({row:b[0],structure:b[1],address:info.address||'',point:r.origin,
    status:applied?'applied':'withheld',reason:applied?null:!p?'no-compatible-building-plan':'fitted-eave-too-low-for-current-terrain-and-floor',
    source_height_ft:heights.get(b[0])?.ft??null,points:r.points,held_out_p90_ft:r.held_out_p90_ft,
    floor_model:p?.floorModel||null,floors_changed:applied&&previous!==p.levels,
    observed_floor_count:applied&&!!info.pilot?.observations.full_storeys});
}
if(records.length!==Object.keys(roofs).length)throw Error('A fitted roof lost its source identity');
const applied=records.filter(r=>r.status==='applied'),withheld=records.filter(r=>r.status==='withheld');
const pool=applied.filter(r=>!r.observed_floor_count),examples=[];
examples.push(pool.reduce((a,b)=>b.point[0]<a.point[0]?b:a));
while(examples.length<8){
  let best=null,d=-1;
  for(const r of pool){const near=Math.min(...examples.map(e=>Math.hypot(r.point[0]-e.point[0],r.point[1]-e.point[1])));if(near>d){d=near;best=r;}}
  examples.push(best);
}
const roads=gz('arlington/pipeline/public/data/atlas.json.gz').osm.roads.filter(r=>r.name).map(r=>r.xy);
for(const e of examples){
  const [x,y]=e.point;let best=null;
  for(const path of roads)for(let i=0;i<path.length-2;i+=2){const ax=path[i],ay=path[i+1],dx=path[i+2]-ax,dy=path[i+3]-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1))),qx=ax+t*dx,qy=ay+t*dy,d=Math.hypot(x-qx,y-qy);if(!best||d<best[0])best=[d,qx,qy];}
  e.view=[+best[1].toFixed(1),+best[2].toFixed(1),Math.round(Math.atan2(x-best[1],y-best[2])*180/Math.PI+360)%360];
}
const report={schema:1,method:'Accepted sampled 2021 USGS gable fits applied through the existing Medford shell, with source-height/footprint and minimum usable wall-height guards.',
  counts:{town_structures:m.counts.buildings,accepted_source_fits:records.length,applied:applied.length,additional_to_freeman:applied.length-applied.filter(r=>r.observed_floor_count).length,
    withheld:withheld.length,floor_counts_adjusted:applied.filter(r=>r.floors_changed&&!r.observed_floor_count).length,
    floor_conflicts_flagged:applied.filter(r=>r.floor_model?.conflict).length},
  limits:['Main gable planes only; no automatic dormers, hips, paint or facade reconstruction.',
    'Fit residuals use the same sampled 2021 acquisition, not independent field accuracy.',
    'Floor counts are inferred or assessor-compatible, not observed in photos, except the existing photo pilots.',
    'Original source height, geometry and assessor fields are unchanged. Withheld profiles retain upstream illustration.'],
  examples:examples.map(e=>({...e})),records};
mkdirSync(new URL('data/arlington/accuracy/',root),{recursive:true});
writeFileSync(new URL('data/arlington/accuracy/report.json',root),JSON.stringify(report,null,2)+'\n');
console.log('Town-wide roof audit:',report.counts);
