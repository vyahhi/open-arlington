// City-only facade detail policy; the Medford shell, glass and detail meshes still render it.
import catalogue from '../../data/arlington/openings/catalogue.json' with {type:'json'};
import {historicForRow,historicOpening} from '../historic/profile.mjs';
const enabled=typeof location==='undefined'||new URLSearchParams(location.search).get('openings')!=='off';
const byRow=new Map();for(const r of catalogue.entrances){if(!byRow.has(r.row))byRow.set(r.row,[]);byRow.get(r.row).push(r);}
const TYPES={
  colonial:{style:'COLONIAL',year:1900,seed:11,width:6.7,height:8.4},
  federal:{style:'FEDERAL',year:1800,seed:11,width:6.7,height:8.8},
  greek:{style:'GREEK',year:1840,seed:11,width:6.7,height:8.8},
  italianate:{style:'ITALIANATE',year:1870,seed:7,width:6.7,height:9.1},
  cape:{style:'CAPE',year:1930,seed:11,width:6.7,height:8.1},
  tudor:{style:'TUDOR',year:1930,seed:7,width:6.7,height:8.4},
  victorian:{style:'VICTORIAN',year:1890,seed:7,width:6.7,height:8.8},
  conventional:{style:'TWO-FAMILY',year:1920,seed:11,width:6.7,height:8.5},
  ranch:{style:'MODERN',year:1965,seed:7,width:8.1,height:8.1},
  modern:{style:'MODERN',year:1980,seed:7,width:7.2,height:8.5},
  apartment:{style:'APARTMENT',year:1920,seed:11,width:6.7,height:8.8},
};
export function windowFamily(form,year=0){
  const s=String(form||'').toUpperCase();
  if(/COLONIAL|GARRISON|GEORGIAN|FEDERAL/.test(s))return year&&year<1830?'federal':'colonial';
  if(/CAPE/.test(s))return 'cape';
  if(/TUDOR/.test(s))return 'tudor';
  if(/VICTORIAN|QUEEN|SHINGLE|STICK/.test(s))return 'victorian';
  if(/RANCH|SPLIT/.test(s))return 'ranch';
  if(/CONTEMP|MODERN/.test(s))return 'modern';
  if(/APT|APART/.test(s))return year&&year>=1960?'modern':'apartment';
  if(/FAMILY|CONVENT|OLD STYLE|MIXED OLD|BUNGALOW|DUPLEX|ROW HOUSE/.test(s))return year&&year<1912?'victorian':'conventional';
  return null;
}
export function openingMask(shape){const family=shape?.startsWith('arl-')?shape.slice(4):null;return TYPES[family]?{arlingtonOpening:family,style:TYPES[family].style}:null;}
export function openingArgs(q){
  const spec=TYPES[q.arlingtonOpening];if(!spec)return q;
  return {...q,style:spec.style,year:spec.year,seed:spec.seed,front:false,width:Math.min(q.width,spec.width),height:Math.min(q.height,spec.height)};
}
export function openingDetail(q,box,pane,upstream){return upstream(openingArgs(q),box,pane);}

/** Project a mapped point to an unambiguous native body wall; never stretch the footprint. */
export function projectEntrance(p,r){
  const [x,y]=r.point,candidates=[];
  p.walls.forEach((w,wi)=>{
    if(!w.body||w.facet||w.len<5)return;
    const ex=(w.x1-w.x0)/w.len,ey=(w.y1-w.y0)/w.len,u=(x-w.x0)*ex+(y-w.y0)*ey;
    if(u<2.3||u>w.len-2.3)return;
    const px=w.x0+ex*u,py=w.y0+ey*u,d=Math.hypot(x-px,y-py);
    if(d<=10)candidates.push({wi,u,d,point:[px,py],source:r});
  });
  candidates.sort((a,b)=>a.d-b.d||a.wi-b.wi);
  if(!candidates.length||candidates[1]&&candidates[1].d-candidates[0].d<.75)return null;
  return candidates[0];
}
export function decorateOpenings(p,b,ground=null){
  if(p){const h=historicForRow(b[0],b[1]);if(h)p.historic=h;}
  if(!enabled||!p||p.info?.pilot)return p;
  const home=['house','threedecker','apartment'].includes(p.cls)||p.info?.business?.preserve_body;
  const previousForm=p.assessor?.condominium?'':p.assessor?.form||p.info?.style||'';
  const previousFamily=home&&p.info?.main?windowFamily(previousForm,p.look.year):null;
  const historic=home&&previousFamily?historicOpening(p):null,form=historic?.architectural_style||previousForm;
  const family=historic?.family||previousFamily;
  const candidates=(byRow.get(b[0])||[]).filter(r=>r.structure===b[1]);
  const mapped=candidates.map(r=>projectEntrance(p,r)).filter(Boolean);
  if(!family&&!mapped.length)return p;
  const usable=mapped.filter(r=>!p.shopWalls?.includes(r.wi)&&!p.shed);
  p.openings={family,form,previousFamily,historic:!!historic,source:historic?'MHC historical architectural style; dimensions and opening pattern illustrative':'assessor form/year; dimensions and opening pattern illustrative',
    mapped:[],withheld:0,suppress_seeded_side_entry:true,porch:null};
  if(family)p.look.shape='arl-'+family;
  for(const e of usable){
    const w=p.walls[e.wi];w.mappedEntrances??=[];
    if(!w.mappedEntrances.some(a=>Math.abs(a.u-e.u)<4.7)){w.mappedEntrances.push(e);p.openings.mapped.push(e);}
  }
  p.openings.withheld=candidates.length-p.openings.mapped.length;
  const primary=p.openings.mapped.filter(e=>e.source.tags.entrance==='main');
  if(primary.length===1){p.front=primary[0].wi;p.streetEvidence=undefined;}
  const w=p.walls[p.front];
  if(w&&home)p.openings.porch=porchGeometry(p,w,ground);
  return p;
}

/** Recorded aggregate porch area is a budget, not a front-elevation measurement. */
export function porchGeometry(p,w,ground=null){
  if(!p.openings?.family||!w)return null;
  const area=p.assessor?.exterior?.open_porch_sqft;
  const clearance=w.frontClearance??Math.max(0,(w.streetD||0)-19);
  const groundMin=ground?Math.min(...[0,.5,1].map(t=>ground(w.x0+(w.x1-w.x0)*t+w.nx*clearance,w.y0+(w.y1-w.y0)*t+w.ny*clearance))):w.g??p.floor;
  const drop=Math.max(.6,p.floor-groundMin),steps=Math.min(8,Math.max(1,Math.ceil(drop/.62)));
  const stepsRun=Math.max(2,(steps-1)*.95+.75);
  const targetDepth=area>0?Math.min(8,Math.max(3.5,Math.sqrt(area/2.5))):6.5;
  const depth=Math.min(targetDepth,clearance-stepsRun);
  if(area===0||area!=null&&area<30||depth<3.5||w.len<9)return {disabled:true,recorded_area_sqft:area??null};
  const width=Math.min(w.len-1.8,area>0?Math.min(30,area/depth):17);
  if(width<5)return {disabled:true,recorded_area_sqft:area??null};
  return {width,depth,steps_run_ft:stepsRun,clearance_ft:clearance,recorded_area_sqft:area??null,drawn_area_sqft:+(width*depth).toFixed(2),
    basis:area>0?'Front portion constrained by recorded aggregate OFP area; placement/dimensions inferred':'Illustrative porch dimensions constrained by wall and sidewalk clearance'};
}
export function openingPorchLevels(p,fallback){return p.openings?.porch?.disabled?0:fallback;}
export function mappedDoorReplacesInferred(w){return !!w.mappedEntrances?.some(e=>['main','yes'].includes(e.source.tags.entrance));}
export function openingPorchWidth(p,w,fallback){return p.openings?.porch?.width??fallback;}
export function porchCenter(p,w,current,width){
  if(!p.openings?.porch)return current;
  return Math.max(width/2+.5,Math.min(w.len-width/2-.5,current));
}
export function entrySidelights(p,width,fallback){return p.openings?.family?width>=7.4&&['colonial','federal','greek'].includes(p.openings.family):fallback;}
export function entryTransom(p){return !p.openings?.family||['federal','victorian','apartment','greek','italianate'].includes(p.openings.family);}
export function entryPortico(p,fallback){return p.openings?.family?false:fallback;}
export function openingsRecord(p){
  const historic=p?.historic?{historic:p.historic,historicStyleApplied:!!p.openings?.historic}:{};
  if(!p.openings)return historic;
  return {...historic,openings:{family:p.openings.family,form:p.openings.form,porch:p.openings.porch,
    entrances:p.openings.mapped.map(e=>({id:e.source.id,point:e.source.point,projected:e.point,offset_ft:+e.d.toFixed(2),wall:e.wi,u:+e.u.toFixed(2),kind:e.source.tags.entrance,source:e.source.source})),
    note:'Window proportions, sash patterns, door style and porch dimensions are illustrative; mapped entrance locations and assessor porch areas are identified separately.'}};
}
export function openingsEvidence(rec,esc){
  const o=rec.openings;if(!o)return '';
  return `<details class="fold openings-reference"><summary>Windows, doors & porches</summary><p class="small">${o.family?`Window details follow the recorded ${esc(o.form)} house style. `:''}${esc(o.note)}</p>${o.entrances.length?`<p class="small">${o.entrances.map(e=>`<a href="${e.source}" target="_blank" rel="noopener">Mapped ${esc(e.kind)} entrance ↗</a> (projected ${e.offset_ft} ft to the native wall)`).join(' · ')}</p>`:''}${o.porch?.recorded_area_sqft>0?`<p class="small">Assessor open-porch total: ${o.porch.recorded_area_sqft} sq ft. The inferred front portion uses at most this budget; rear/stacked components and exact placement are unknown.</p>`:''}<p class="small"><a href="../../data/arlington/openings/NOTICE.txt">Sources, coverage and inference limits</a></p></details>`;
}
