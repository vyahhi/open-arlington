import roofs from '../pipeline/public/data/roofs.json' with {type:'json'};
export function fittedRoof(structure){return roofs[structure]||null;}
export function measuredRoofRecord(p){
  const r=p.roof?.measured;if(!r)return{};
  return {roofEvidence:{kind:r.kind,source_year:r.source_year,points:r.points,held_out_p90_ft:r.held_out_p90_ft,
    scope:'main gable planes; original footprint and source height retained',floor_model:p.floorModel||null}};
}
