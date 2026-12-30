// Ground contact only. Native rings, level floors, body tops and roof geometry
// stay anchored to the previous terrain; added supports/steps are illustration.

/** Exact extrema on a line through the NW-SE terrain triangles. */
export function edgeGround(ground, x0, y0, x1, y1) {
  const ts = [0, 1], g = ground.grid;
  if (g?.diagonal === 'nw-se') {
    for (const [a, b, origin] of [[x0, x1, g.west], [y0, y1, g.north], [x0+y0, x1+y1, g.west+g.north]]) {
      if (Math.abs(b-a) < 1e-9) continue;
      const lo = Math.ceil((Math.min(a,b)-origin)/g.step), hi = Math.floor((Math.max(a,b)-origin)/g.step);
      for (let k = lo; k <= hi; k++) {
        const t = (origin+k*g.step-a)/(b-a);
        if (t>0 && t<1) ts.push(t);
      }
    }
  } else {
    const n = Math.ceil(Math.hypot(x1-x0,y1-y0)/4);
    for(let i=1;i<n;i++) ts.push(i/n);
  }
  let min = Infinity, max = -Infinity;
  for (const t of ts) {
    const z = ground(x0+(x1-x0)*t,y0+(y1-y0)*t);
    min = Math.min(min,z); max = Math.max(max,z);
  }
  return {min,max};
}

export function foundationBase(building, oldBase, ground) {
  let base = oldBase;
  for (const polygon of building[5]) for (const ring of polygon)
    for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2)
      base = Math.min(base,edgeGround(ground,ring[j]/10,ring[j+1]/10,ring[i]/10,ring[i+1]/10).min-.8);
  return base;
}

export function fitFoundation(plan, building, ground) {
  const previous = plan.base;
  plan.base = foundationBase(building,previous,ground);
  plan.groundContact = {basis:'USGS 2021 finer bare earth; support geometry illustrative',
    previousBase:previous,base:plan.base,extension:previous-plan.base};
  return plan;
}

function at(w,u,d) {
  const ex=(w.x1-w.x0)/w.len,ey=(w.y1-w.y0)/w.len;
  return [w.x0+ex*u+w.nx*d,w.y0+ey*u+w.ny*d];
}

/** Resolve the bottom of a flight at its actual foot, rather than four feet
 * from a door regardless of how far its steps project. Count stays bounded;
 * this fits an illustrative flight and does not establish real accessibility. */
export function entryFlight(ground,w,u,floor,landing=3.2,tread=1,side=0) {
  let best=null;
  for(let steps=1;steps<=8;steps++) {
    const end=landing+(steps-1)*tread,pt=at(w,u+side,end);
    const drop=Math.max(0,floor-ground(...pt)),riser=drop/steps;
    const score=Math.abs(riser-.62);
    if(!best||score<best.score)best={steps,drop,riser,end,score};
  }
  return best;
}

/** Extend the support below the lowest ground around this box. Its top and
 * its horizontal dimensions are unchanged, including porch deck positions. */
export function groundedBox(box,ground,w,u,floor,x,top,d,width,depth,color) {
  const corners=[[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]]
    .map(([a,b])=>at(w,u+x+a,d+b));
  let bottom=Infinity;
  corners.forEach((a,i)=>{const b=corners[(i+1)%4];bottom=Math.min(bottom,edgeGround(ground,...a,...b).min);});
  bottom-=.2;
  const absoluteTop=floor+top;
  if(absoluteTop<=bottom)return;
  box(x,(absoluteTop+bottom)/2-floor,d,width,absoluteTop-bottom,depth,color);
}
