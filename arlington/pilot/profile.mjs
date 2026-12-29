import pilot from '../../data/arlington/pilot/freeman/pilot.json' with {type:'json'};
import {measuredPlan} from './geometry.mjs';
const byRow=new Map(pilot.houses.map(h=>[h.row,h]));
const enabled=typeof location==='undefined'||new URLSearchParams(location.search).get('pilot')!=='off';
export function pilotForRow(row){return enabled?byRow.get(row)||null:null;}
export function pilotLook(row){
  const h=pilotForRow(row);if(!h)return{};
  const o=h.observations;
  return {finish:o.finish,wall:o.wall,trim:'#eeeade',kind:o.finish==='boards'?'wood':'stucco'};
}
export function decoratePilot(p,b){
  const h=pilotForRow(b[0]);if(!h)return p;
  if(h.structure!==b[1])throw Error('Freeman pilot identity mismatch');
  return measuredPlan(p,b,h.measured_roof);
}
export function pilotRecord(p){
  const h=p.info?.pilot;if(!h)return{};
  const o=h.observations,measured=p.roof.measured;
  return {pilot:h,illustration:`Freeman photo pilot: ${o.colour} ${o.finish==='boards'?'horizontal siding':'smooth wall finish'}, two full storeys and gable form observed in Mapillary imagery from 18 December 2019. `+
    (measured?'Main roof slopes, ridge orientation and offset use the accepted 2021 USGS LiDAR fit. ':'Roof pitch and detailed shape remain illustrative; no accepted LiDAR gable fit. ')+
    'Paint shades are approximate. Window and door layouts, dormers, rear elevations, and porch dimensions remain illustration; observed porch tier counts steer the existing upstream porch drawing.'};
}
