// Deterministic entrance orientation audit on the existing Medford building plans.
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {frontsTable,plan,streetIndex,frontWall,facing} from '../../medford/walk/src/fronts.mjs';
import {streetSection} from '../../medford/walk/src/streets.mjs';
import {parseHeights,terrain} from '../../medford/walk/src/geo.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {businessInfo,decorateBusiness} from '../businesses/profile.mjs';
import {decoratePilot,pilotForRow} from '../pilot/profile.mjs';
import {addressFront} from './profile.mjs';
const root=new URL('../../',import.meta.url),read=p=>readFileSync(new URL(p,root));
const json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const manifest=json('data/arlington/walk/manifest.json'),report=json('data/arlington/streets/report.json');
const layers=Object.fromEntries(manifest.osm.layers.map(r=>['osm:'+r.key,gz(r.path).features]));
const index=streetIndex(streetSection(layers).paths),fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz'));
const heights=parseHeights(read(manifest.city.heights.path).toString()),ground=terrain(json(manifest.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).height;
const counts={planned:0,address_street_matched:0,front_changed:0,previously_no_front:0,photo_front_preserved:0,roof_and_body_preserved:0},examples=[];
for(const tile of manifest.tiles)for(const b of gz('data/arlington/walk/'+tile.file).b){
  const info=businessInfo(b[0],{...fronts.get(b[0]),pilot:pilotForRow(b[0])});
  const p=plan(b,boxOf(b,heights,ground),info,ground,index);if(!p)continue;
  decoratePilot(p,b);decorateBusiness(p,b);counts.planned++;
  const before=JSON.stringify([p.roof,p.floor,p.top,p.eave,p.levels,p.wallH,p.rings]);
  const previous=p.landmark?.front??frontWall(p,index),chosen=addressFront(p,index,frontWall,facing);
  assert.equal(JSON.stringify([p.roof,p.floor,p.top,p.eave,p.levels,p.wallH,p.rings]),before);counts.roof_and_body_preserved++;
  if(info.pilot){assert.equal(chosen,previous);counts.photo_front_preserved++;}
  if(p.streetEvidence)counts.address_street_matched++;
  if(chosen!==previous){
    counts.front_changed++;if(previous<0)counts.previously_no_front++;
    const w=p.walls[chosen],x=(w.x0+w.x1)/2,y=(w.y0+w.y1)/2;
    examples.push({row:b[0],structure:b[1],address:info.address,previous,chosen,...p.streetEvidence,
      view:[+(x+w.nx*(w.streetD||35)).toFixed(1),+(y+w.ny*(w.streetD||35)).toFixed(1),Math.round((Math.atan2(-w.nx,-w.ny)*180/Math.PI+360)%360)]});
  }
}
report.building_fronts=counts;
report.front_examples=examples.filter((_,i)=>i%Math.max(1,Math.floor(examples.length/20))===0).slice(0,20);
writeFileSync(new URL('data/arlington/streets/report.json',root),JSON.stringify(report,null,2)+'\n');
console.log('Street-facing building audit:',counts);
