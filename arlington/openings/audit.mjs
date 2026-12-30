import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {frontsTable,plan,streetIndex,frontWall,facing,streetWalls,COMMERCIAL,porchLevels} from '../../medford/walk/src/fronts.mjs';
import {streetSection} from '../../medford/walk/src/streets.mjs';
import {parseHeights,terrain,inRings} from '../../medford/walk/src/geo.mjs';
import {boxOf} from '../../medford/walk/src/meshes.mjs';
import {businessInfo,decorateBusiness} from '../businesses/profile.mjs';
import {decoratePilot,pilotForRow} from '../pilot/profile.mjs';
import {assessorPorch} from '../assessor/profile.mjs';
import {addressFront,configureStreets,segmentProfile} from '../streets/profile.mjs';
import {decorateOpenings,openingPorchLevels} from './profile.mjs';
const root=new URL('../../',import.meta.url),read=p=>readFileSync(new URL(p,root));
const json=p=>JSON.parse(read(p)),gz=p=>JSON.parse(gunzipSync(read(p)));
const manifest=json('data/arlington/walk/manifest.json'),catalogue=json('data/arlington/openings/catalogue.json');
const layers=Object.fromEntries(manifest.osm.layers.map(r=>['osm:'+r.key,gz(r.path).features]));
for(const r of manifest.city.layers)layers['city:'+r.key]=gz(r.path).features;
configureStreets(layers);
const baseIndex=streetIndex(streetSection(layers).paths);
const index={near:(x,y,r)=>[...baseIndex.near(x,y,r)].map(s=>({...s,...segmentProfile(s)}))};
function profileFacing(index,w,max){
  const hit=facing(index,w,max);if(!hit)return hit;
  // Carry width metadata just as the guarded runtime facing hook does.
  const same={near:(x,y,r)=>[...index.near(x,y,r)].filter(s=>s.name===hit.name)};
  let best=null;
  for(const s of same.near((w.x0+w.x1)/2,(w.y0+w.y1)/2,120)){
    const f=facing({near:()=>[s]},w,max);if(!f||best&&f.d>=best.d)continue;
    const ex=s.x1-s.x0,ey=s.y1-s.y0,mx=(w.x0+w.x1)/2,my=(w.y0+w.y1)/2;
    best={...f,surface_ft:s.surface_ft,sidewalk_ft:ex*(my-s.y0)-ey*(mx-s.x0)>0?s.left_ft:s.right_ft};
  }
  return best||hit;
}
const fronts=frontsTable(gz('data/arlington/walk/fronts/fronts.json.gz'));
const heights=parseHeights(read(manifest.city.heights.path).toString()),ground=terrain(json(manifest.groundContact?.anchor?.path||'data/arlington/layers/terrain.json')).surface;
const counts={planned:0,window_family_plans:0,mapped_entrances_drawable:0,mapped_buildings:0,recorded_porch_budgets:0,porch_area_constrained:0,
  photo_overrides_preserved:0,body_and_roofs_preserved:0,historic_styles_used:0,historic_family_changes:0},families={},examples=[],mapped=[],historicExamples=[];
const buildings=manifest.tiles.flatMap(tile=>gz('data/arlington/walk/'+tile.file).b);
for(const b of buildings){
  const info=businessInfo(b[0],{...fronts.get(b[0]),pilot:pilotForRow(b[0])});
  const p=plan(b,boxOf(b,heights,ground),info,ground,index);if(!p)continue;
  decoratePilot(p,b);decorateBusiness(p,b);p.front=addressFront(p,index,frontWall,profileFacing);
  p.shopWalls=COMMERCIAL.has(p.cls)||p.trade?.front?streetWalls(p,index).filter(wi=>!p.walls[wi].facet&&p.walls[wi].len>=8):[];
  const before=JSON.stringify([p.roof,p.floor,p.top,p.eave,p.levels,p.wallH,p.rings]),look=JSON.stringify(p.look),oldFront=p.front;
  decorateOpenings(p,b,ground);counts.planned++;
  assert.equal(JSON.stringify([p.roof,p.floor,p.top,p.eave,p.levels,p.wallH,p.rings]),before);counts.body_and_roofs_preserved++;
  if(info.pilot){assert.equal(JSON.stringify(p.look),look);assert.equal(p.front,oldFront);assert.ok(!p.openings);counts.photo_overrides_preserved++;}
  if(!p.openings)continue;
  const o=p.openings;if(o.family){counts.window_family_plans++;families[o.family]=(families[o.family]||0)+1;}
  if(o.historic){counts.historic_styles_used++;if(o.family!==o.previousFamily)counts.historic_family_changes++;}
  counts.mapped_entrances_drawable+=o.mapped.length;if(o.mapped.length){counts.mapped_buildings++;mapped.push({row:b[0],structure:b[1],address:info.address,entrances:o.mapped.map(e=>e.source.id)});}
  if(o.porch?.recorded_area_sqft>0)counts.recorded_porch_budgets++;
  const tiers=openingPorchLevels(p,assessorPorch(p)??porchLevels(p));
  if(tiers&&o.porch&&!o.porch.disabled&&o.porch.recorded_area_sqft>0){
    assert.ok(o.porch.drawn_area_sqft<=o.porch.recorded_area_sqft+.01);assert.ok(o.porch.width<=p.walls[p.front].len-1.79);
    counts.porch_area_constrained++;
  }
  const w=p.walls[p.front];if(!w||!w.streetD||w.streetD>100||!o.family)continue;
  const wanted=!examples.some(e=>e.family===o.family)||tiers&&o.porch?.recorded_area_sqft>0&&!examples.some(e=>e.porch?.recorded_area_sqft>0);
  const historicWanted=o.historic&&o.family!==o.previousFamily&&!historicExamples.some(e=>e.family===o.family);
  if(!wanted&&!historicWanted)continue;
  const x=(w.x0+w.x1)/2+w.nx*w.streetD,y=(w.y0+w.y1)/2+w.ny*w.streetD;
  if(buildings.some(b=>b[5].some(poly=>inRings(x*10,y*10,poly))))continue;
  const example={row:b[0],structure:b[1],address:info.address,family:o.family,porch:tiers?o.porch:null,
      view:[+x.toFixed(1),+y.toFixed(1),Math.round((Math.atan2(-w.nx,-w.ny)*180/Math.PI+360)%360)]};
  if(wanted)examples.push(example);
  if(historicWanted)historicExamples.push({...example,previous_family:o.previousFamily,mhc_id:p.historic.mhc_id,style:p.historic.architectural_style});
}
const report={schema:1,counts,families,mapped_buildings:mapped,examples,source_audit:catalogue.source_audit,
  limits:['No measured town-wide window count, dimensions or placement is available. Families and trim are illustration informed by whole-building assessor style or matched MHC historical style.',
    'Only explicitly mapped, unambiguously matched entrances are located from OSM. Photo-supported buildings and commercial shop layouts take precedence.',
    'OFP is an aggregate area budget. Front porch position, proportions, tiers and steps remain inferred; no assessor sketch geometry has been imported.',
    'Source footprint, body/floor geometry, heights and main roofs are unchanged.']};
writeFileSync(new URL('data/arlington/openings/report.json',root),JSON.stringify(report,null,2)+'\n');
writeFileSync(new URL('data/arlington/historic/report.json',root),JSON.stringify({schema:1,styles_used:counts.historic_styles_used,family_changes:counts.historic_family_changes,examples:historicExamples,
  note:'Only illustrative window/door families change; historical styles are not current facade measurements.'},null,2)+'\n');
console.log('Window / door / porch audit:',counts,families);
