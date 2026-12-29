import pilot from '../../data/arlington/pilot/freeman/pilot.json' with {type:'json'};
import center from '../../data/arlington/pilot/center/catalogue.json' with {type:'json'};
import {measuredPlan} from './geometry.mjs';
import {prepareLandmark} from './center/landmarks.mjs';
const byRow=new Map([...pilot.houses.map(h=>({...h,pilot_key:'freeman',pilot_title:'Freeman Street photo pilot',photo_dates:['2019-12-18']})),...center.buildings].map(h=>[h.row,h]));
const enabled=typeof location==='undefined'||new URLSearchParams(location.search).get('pilot')!=='off';
export function pilotForRow(row){return enabled?byRow.get(row)||null:null;}
export function pilotLook(row){
  const h=pilotForRow(row);if(!h)return{};
  const o=h.observations;
  return {finish:o.finish,wall:o.wall,trim:'#eeeade',kind:o.finish==='boards'?'wood':o.finish==='brick'||o.finish==='tan'?'brick':'stucco',...(h.pilot_key==='center'?{shape:'single',accent:o.accent,roofTint:[.32,.35,.38],style:o.landmark==='church'?'GREEK':'APARTMENT',bayStyle:'APARTMENT'}:{})};
}
export function decoratePilot(p,b){
  const h=pilotForRow(b[0]);if(!h)return p;
  if(h.structure!==b[1])throw Error('Photo pilot identity mismatch');
  measuredPlan(p,b,h.measured_roof);
  if(h.pilot_key==='center'){
    prepareLandmark(p);
    const levels=h.observations.full_storeys,wallH=p.eave-p.floor-(p.roof.form==='flat'?1.6:.4);
    Object.assign(p,{levels,wallH,storey:wallH/levels,ground:wallH/levels});
  }
  return p;
}
export function pilotSegments(p,segments){
  if(!p.info?.pilot?.observations.uniform_shopfront)return segments;
  return segments.map(s=>({...s,finish:p.look.finish,wall:p.look.wall,trim:p.look.trim,accent:p.look.accent,shape:p.look.shape,parapet:0,crown:0,awning:false,cornice:1}));
}
export function pilotRecord(p){
  const h=p.info?.pilot;if(!h)return{};
  const o=h.observations,measured=p.roof.measured;
  if(h.pilot_key==='center')return {pilot:h,landmark:h.name,publicAddress:h.public_address||'',...(h.tower_component?{drawnTop:h.tower_component.ground_navd88_ft+h.tower_component.height_ft}:{}),illustration:`Arlington Center photo pilot (${h.photo_dates.join(', ')}): ${o.note} Native source height and roofprint are unchanged. ${h.tower_component?`A separate OSM/LiDAR-supported front tower reaches about ${h.tower_component.height_ft.toFixed(1)} ft above the retained ground estimate. `:''}No accepted measured gable fit; roof slopes, ornaments and exact openings remain illustrative.`};
  return {pilot:h,illustration:`Freeman photo pilot: ${o.colour} ${o.finish==='boards'?'horizontal siding':'smooth wall finish'}, two full storeys and gable form observed in Mapillary imagery from 18 December 2019. `+
    (measured?'Main roof slopes, ridge orientation and offset use the accepted 2021 USGS LiDAR fit. ':'Roof pitch and detailed shape remain illustrative; no accepted LiDAR gable fit. ')+
    'Paint shades are approximate. Window and door layouts, dormers, rear elevations, and porch dimensions remain illustration; observed porch tier counts steer the existing upstream porch drawing.'};
}
