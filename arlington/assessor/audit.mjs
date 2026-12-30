// Offline render coverage, not merely the number of source records downloaded.
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {frontsTable,plan} from '../../medford/walk/src/fronts.mjs';
import {businessInfo} from '../businesses/profile.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {parseHeights,terrain} from '../../medford/walk/src/geo.mjs';
import {decorateAssessor,assessorCounts} from './profile.mjs';
import {pilotForRow,decoratePilot} from '../pilot/profile.mjs';
const root=new URL('../../',import.meta.url),read=p=>readFileSync(new URL(p,root));
const json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const m=json('data/arlington/walk/manifest.json'),fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz'));
const heights=parseHeights(read(m.city.heights.path).toString()),ground=terrain(json(m.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).height;
const counts={planned:0,form_steered:0,floor_count_changed:0,siding_applied:0,color_applied:0,open_porch_records:0,no_open_porch_code:0,photo_precedence:0},examples=[];
for(const tile of m.tiles)for(const b of gz('data/arlington/walk/'+tile.file).b){
 const info=businessInfo(b[0],{...fronts.get(b[0]),pilot:pilotForRow(b[0])}),p=plan(b,boxOf(b,heights,ground),info,ground);
 if(!p)continue;
 const before={top:p.top,floor:p.floor,levels:p.levels,wall:p.look.wall,finish:p.look.finish,rings:JSON.stringify(p.rings)};
 decorateAssessor(p,b,info.pilot);if(!p.assessor)continue;
 if(p.top!==before.top||p.floor!==before.floor||JSON.stringify(p.rings)!==before.rings)throw Error('Assessor decoration changed a measured envelope');
 const a=p.assessor,ap=a.applied;counts.planned++;counts.form_steered+=+ap.form;counts.floor_count_changed+=+(p.levels!==before.levels);
 counts.siding_applied+=+ap.finish;counts.color_applied+=+ap.color;counts.photo_precedence+=+ap.photo_precedence;
 counts.open_porch_records+=+(a.exterior?.open_porch_sqft>0&&!ap.photo_precedence);
 counts.no_open_porch_code+=+(a.exterior?.open_porch_sqft===0&&!ap.photo_precedence);
 if(ap.color&&ap.finish&&p.look.kind==='wood'&&!info.pilot&&a.exterior.open_porch_sqft>=30&&examples.length<3){
  examples.push({row:p.row,structure:b[1],address:info.address,point:[p.roof.box.cx,p.roof.box.cy],
   before:{wall:before.wall,finish:before.finish},after:{wall:p.look.wall,finish:p.look.finish},
   color:a.exterior.facts.color,siding:a.exterior.facts.siding,open_porch_sqft:a.exterior.open_porch_sqft});
 }
 decoratePilot(p,b);if(p.top!==before.top)throw Error('A source height changed');
}
const roads=gz('arlington/pipeline/public/data/atlas.json.gz').osm.roads.filter(r=>r.name).map(r=>r.xy);
for(const e of examples){let best=null;const [x,y]=e.point;
 for(const path of roads)for(let i=0;i<path.length-2;i+=2){const ax=path[i],ay=path[i+1],dx=path[i+2]-ax,dy=path[i+3]-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1))),qx=ax+t*dx,qy=ay+t*dy,d=Math.hypot(x-qx,y-qy);if(!best||d<best[0])best=[d,qx,qy];}
 e.view=[+best[1].toFixed(1),+best[2].toFixed(1),Math.round(Math.atan2(x-best[1],y-best[2])*180/Math.PI+360)%360];
}
writeFileSync(new URL('data/arlington/assessor/coverage.json',root),JSON.stringify({schema:1,source:assessorCounts,rendered:counts,examples},null,2)+'\n');
console.log('Assessor render audit:',counts);
