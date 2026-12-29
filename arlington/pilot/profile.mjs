import pilot from '../../data/arlington/pilot/freeman/pilot.json' with {type:'json'};
import center from '../../data/arlington/pilot/center/catalogue.json' with {type:'json'};
import {measuredPlan} from './geometry.mjs';
import {prepareLandmark} from './center/landmarks.mjs';
import {fittedRoof,measuredRoofRecord} from '../accuracy/roofs.mjs';
import {decorateAssessor,assessorRecord} from '../assessor/profile.mjs';
const photos=new Map(pilot.photos.map(p=>[p.id,p]));
const byRow=new Map([...pilot.houses.map(h=>({...h,pilot_key:'freeman',pilot_title:'Freeman Street photo reference',photo_dates:['2019-12-18'],photo_reference:photos.get(h.photo)})),...center.buildings].map(h=>[h.row,h]));
const enabled=typeof location==='undefined'||new URLSearchParams(location.search).get('pilot')!=='off';
export function pilotForRow(row){return enabled?byRow.get(row)||null:null;}
export function pilotLook(row){
  const h=pilotForRow(row);if(!h)return{};
  const o=h.observations;
  return {finish:o.finish,wall:o.wall,trim:'#eeeade',kind:o.finish==='boards'?'wood':o.finish==='brick'||o.finish==='tan'?'brick':'stucco',...(h.pilot_key==='center'?{shape:'single',accent:o.accent,roofTint:[.32,.35,.38],style:o.landmark==='church'?'GREEK':'APARTMENT',bayStyle:'APARTMENT'}:{})};
}
export function decoratePilot(p,b){
  const h=pilotForRow(b[0]);
  decorateAssessor(p,b,h);
  if(!enabled)return p;
  if(h&&h.structure!==b[1])throw Error('Photo pilot identity mismatch');
  measuredPlan(p,b,h?.measured_roof||fittedRoof(b[1]));
  if(h?.pilot_key==='center'){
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
  const evidence={...measuredRoofRecord(p),...assessorRecord(p)},h=p.info?.pilot;
  if(!h)return p.roof.measured?{...evidence,illustration:'Main roof slopes, ridge orientation and offset use an accepted fit to sampled 2021 USGS LiDAR returns, clipped to the native footprint with source height retained. Fit residuals are not independent survey accuracy. Floor lines are inferred from fitted wall height and compatible whole-building assessor counts; raw assessor fields are unchanged. Supported assessor facade attributes are identified separately; missing finishes, paint, windows, doors, porch placement and hidden roof details remain illustration.'}:p.assessor?{...evidence,illustration:'Recorded house form, compatible whole-building floor lines and available exterior attributes steer the Medford illustration. Native footprint and source height are retained. Roof form and pitch, missing paint/materials, exact windows, doors, secondary-material placement and porch position/dimensions remain illustrative.'}:evidence;
  const o=h.observations,measured=p.roof.measured;
  if(h.pilot_key==='center')return {...evidence,pilot:h,landmark:h.name,publicAddress:h.public_address||'',...(h.tower_component?{drawnTop:h.tower_component.ground_navd88_ft+h.tower_component.height_ft}:{}),illustration:`Arlington Center photo pilot (${h.photo_dates.join(', ')}): ${o.note} Native source height and roofprint are unchanged. ${h.tower_component?`A separate OSM/LiDAR-supported front tower reaches about ${h.tower_component.height_ft.toFixed(1)} ft above the retained ground estimate. `:''}No accepted measured gable fit; roof slopes, ornaments and exact openings remain illustrative.`};
  return {...evidence,pilot:h,illustration:`Freeman photo pilot: ${o.colour} ${o.finish==='boards'?'horizontal siding':'smooth wall finish'}, two full storeys and gable form observed in Mapillary imagery from 18 December 2019. `+
    (measured?'Main roof slopes, ridge orientation and offset use the accepted 2021 USGS LiDAR fit. ':'Roof pitch and detailed shape remain illustrative; no accepted LiDAR gable fit. ')+
    'Paint shades are approximate. Window and door layouts, dormers, rear elevations, and porch dimensions remain illustration; observed porch tier counts steer the existing upstream porch drawing.'};
}
