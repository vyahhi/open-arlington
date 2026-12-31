// Adapter for Cambridge's existing residential mark generator. No field here
// describes an observed building condition; recorded facade colours stay intact.
import {residentialMarks} from '../../viewer/residential-weathering.mjs';

export function weatheredPlan(p) {
  return !!(Number.isInteger(p.row) && ['house','threedecker'].includes(p.cls) &&
    !p.info?.pilot && !p.record?.pilot && !p.business && !p.info?.business &&
    !p.shopWalls?.length && !p.signs?.size && !p.shed &&
    (Math.imul(p.row ^ 0x7a9b, 0x27d4eb2d) >>> 0) % 100 < 56);
}

export function weatheringBatch(plans, enabled = true) {
  const homes = enabled ? plans.filter(weatheredPlan) : [];
  const eligible = new Set(homes.map(p=>p.row));
  const floorByRow = new Map(homes.map(p=>[p.row,p.floor]));
  const glass = [], footings = [];
  return {
    glaze(p, a) {
      if (!eligible.has(p.row)) return;
      const [x,y,z,u,v,w,h] = a;
      glass.push([p.row,x,y,z,u,v,w,h]);
    },
    footing(p, a) {
      if (!eligible.has(p.row)) return;
      const [x,y,z,u,v,w,h,d] = a;
      footings.push([p.row,x,y,z,u,v,w,h,d,z-h/2]);
    },
    finish(group) {
      const mesh = residentialMarks(group,eligible,glass,footings,{floorByRow});
      if (!mesh) return;
      mesh.userData.illustration = 'Generic faint sill runoff and foundation splash; present-day condition unverified';
      // Relief batches already dispose geometries and call each onDispose hook.
      mesh.onDispose = () => {mesh.material.dispose();mesh.dispose();};
      return mesh;
    },
  };
}
