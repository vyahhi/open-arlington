// Adapt an accepted LiDAR profile to the existing Medford plan. No scene or renderer.
import {fittedStoreys} from '../accuracy/floors.mjs';
export function roofDistance(point, roof) {
  return (point[0]-roof.origin[0])*roof.normal[0]+(point[1]-roof.origin[1])*roof.normal[1]-roof.ridge;
}
export function roofZ(point, roof, top) {
  const d=roofDistance(point,roof);
  return top-(d<0?-d*roof.left:d*roof.right);
}
export function splitRing(pts,roof) {
  const ring=[];
  for(let i=0;i<pts.length;i++){
    const a=pts[i],b=pts[(i+1)%pts.length],da=roofDistance(a,roof),db=roofDistance(b,roof);ring.push(a);
    if(da*db < -1e-8){const t=da/(da-db);ring.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
  }
  return ring;
}
export function measuredPlan(p,b,roof) {
  if(!p||!roof||p.drawnFrom||p.shed||b[5].length!==1||b[5][0].length!==1)return p;
  let pts=[];const r=b[5][0][0];for(let i=0;i<r.length;i+=2)pts.push([r[i]/10,r[i+1]/10]);
  if(pts.length>2&&Math.hypot(pts[0][0]-pts.at(-1)[0],pts[0][1]-pts.at(-1)[1])<1e-7)pts.pop();
  const signed=pts.reduce((s,a,i)=>{const b=pts[(i+1)%pts.length];return s+a[0]*b[1]-b[0]*a[1]},0);if(signed<0)pts.reverse();
  pts=splitRing(pts,roof);
  const facets=[-1,1].map(side=>pts.filter(q=>side*roofDistance(q,roof)>=-1e-5)).filter(q=>q.length>=3);
  if(facets.length!==2)return p;
  const tops=pts.map(q=>roofZ(q,roof,p.top));const eave=Math.min(...tops);
  if(eave-p.floor<8)return p; // Do not force an incompatible height/terrain into a fitted roof.
  const wallH=eave-p.floor-.4,observed=p.info?.pilot?.observations.full_storeys;
  const floorModel=observed?null:fittedStoreys(wallH,p.info,p.levels),levels=observed||floorModel.levels;
  const walls=[];
  pts.forEach((a,i)=>{const j=(i+1)%pts.length,b=pts[j],len=Math.hypot(b[0]-a[0],b[1]-a[1]);if(len<.05)return;
    // Retain the upstream ground sampling and wall contract for its windows and relief.
    const ground=p.walls.reduce((best,w)=>{const d=Math.hypot((w.x0+w.x1)/2-(a[0]+b[0])/2,(w.y0+w.y1)/2-(a[1]+b[1])/2);return !best||d<best.d?{d,g:w.g}:best},null)?.g??p.base;
    walls.push({x0:a[0],y0:a[1],x1:b[0],y1:b[1],len,nx:(b[1]-a[1])/len,ny:-(b[0]-a[0])/len,z0:tops[i],z1:tops[j],body:len>=5.5&&wallH>=6.5,g:ground,ring:0});});
  Object.assign(p,{eave,wallH,levels,floorModel,storey:wallH/levels,ground:wallH/levels,walls,rings:[{pts,tops,main:true}],roof:{...p.roof,form:'gable',measured:roof,facets,rise:p.top-eave}});
  return p;
}
