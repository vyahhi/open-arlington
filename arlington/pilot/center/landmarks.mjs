// Bounded photo-guided plans and ornaments for Medford's existing merged shell.
// Main roofs retain height. The church's omitted tower has a separate OSM/LiDAR envelope.
import earcut from 'earcut';

const segmentDistance=(q,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((q[0]-a[0])*dx+(q[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(q[0]-a[0]-dx*t,q[1]-a[1]-dy*t);};
const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];

/** Triangulate first, then subdivide within each triangle: no rectangle over concave roofprints. */
export function clippedRoof(pts,zAt,depth=2){
  const idx=earcut(pts.flat()),out=[];
  function split(a,b,c,n){
    if(!n){out.push([a,b,c].map(q=>[...q,zAt(q)]));return;}
    const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
    split(a,ab,ca,n-1);split(ab,b,bc,n-1);split(ca,bc,c,n-1);split(ab,bc,ca,n-1);
  }
  for(let i=0;i<idx.length;i+=3)split(pts[idx[i]],pts[idx[i+1]],pts[idx[i+2]],depth);
  return out;
}

export function prepareLandmark(p){
  const o=p.info?.pilot?.observations;if(!o?.landmark)return p;
  const H=p.top-p.floor,church=o.landmark==='church';
  const eave=church?p.top-Math.min(14,H*.27):p.top-Math.min(8,H*.18);
  const ridge=p.top;
  let front=-1,score=-Infinity;
  p.walls.forEach((w,i)=>{const dot=w.nx*o.front_normal[0]+w.ny*o.front_normal[1];const s=dot>.94?w.len:-Infinity;if(s>score)[score,front]=[s,i];});
  if(front<0)throw Error('No supported landmark facade for '+p.row);
  const ring=p.rings.find(r=>r.main),box=p.roof.box;
  const zAt=church?q=>ridge-Math.min(ridge-eave,Math.abs(-(q[0]-box.cx)*box.ay+(q[1]-box.cy)*box.ax)/box.W*(ridge-eave)):
    q=>eave+Math.min(ridge-eave,Math.min(...ring.pts.map((a,i)=>segmentDistance(q,a,ring.pts[(i+1)%ring.pts.length])))*.42);
  const facets=p.rings.flatMap(r=>clippedRoof(r.pts,zAt));
  for(const w of p.walls){w.z0=zAt([w.x0,w.y0]);w.z1=zAt([w.x1,w.y1]);}
  for(const r of p.rings)r.tops=r.pts.map(zAt);
  p.walls[front].body=false;p.walls[front].curated=true;
  Object.assign(p,{eave,wallH:eave-p.floor-.4,landmark:{kind:o.landmark,front,ridge,tower:p.info.pilot.tower_component||null},roof:{...p.roof,form:o.roof_form,curated:facets,rise:ridge-eave}});
  return p;
}

/** Draw via shell.mjs callbacks, sharing its materials, picking records, lights and shadows. */
export function landmarkOrnament(p,{face,prism}){
  if(!p.landmark)return;
  const sourceWall=p.walls[p.landmark.front],tower=p.landmark.tower;
  const extension=tower?.footprint.front_extension_xy;
  const wallFrom=(a,b)=>{const len=Math.hypot(b[0]-a[0],b[1]-a[1]);return {x0:a[0],y0:a[1],x1:b[0],y1:b[1],len,nx:(b[1]-a[1])/len,ny:-(b[0]-a[0])/len};};
  const w=extension?wallFrom(extension[0],extension[1]):sourceWall,L=p.look,H=p.eave-p.floor,base=p.floor;
  const ex=(w.x1-w.x0)/w.len,ey=(w.y1-w.y0)/w.len;
  const world=(u,z,d=.10)=>[w.x0+ex*u+w.nx*d,w.y0+ey*u+w.ny*d,z];
  const panel=(u0,u1,z0,z1,c,d=.12)=>face([world(u0,z0,d),world(u1,z0,d),world(u1,z1,d),world(u0,z1,d)],c);
  const band=(z,thick=.5,d=.6)=>prism(w,0,w.len,z,z+thick,d,L.trim);
  const arch=(u,width,bottom,spring,c)=>{
    const r=width/2,points=[[u-r,bottom],[u+r,bottom],[u+r,spring]];
    for(let i=1;i<=16;i++){const a=i*Math.PI/16;points.push([u+Math.cos(a)*r,spring+Math.sin(a)*r]);}
    face(points.map(([u,z])=>world(u,z,.16)),c);
    // A stone surround, discretized along the observed semicircular head.
    for(let i=0;i<16;i++){
      const a=i*Math.PI/16,b=(i+1)*Math.PI/16,t=.42;
      face([[u+r*Math.cos(a),spring+r*Math.sin(a)],[u+(r+t)*Math.cos(a),spring+(r+t)*Math.sin(a)],[u+(r+t)*Math.cos(b),spring+(r+t)*Math.sin(b)],[u+r*Math.cos(b),spring+r*Math.sin(b)]].map(([u,z])=>world(u,z,.20)),L.trim);
    }
    for(const x of [u-r-.4,u+r])prism(w,x,x+.4,bottom,spring,.23,L.trim);
  };
  const window=(u,width,bottom,top)=>{
    panel(u-width/2-.35,u+width/2+.35,bottom-.3,top+.3,L.trim);
    panel(u-width/2,u+width/2,bottom,top,'#53666a',.18);
    for(const x of [u-width/6,u+width/6])prism(w,x-.06,x+.06,bottom,top,.23,L.trim);
    for(let z=bottom+(top-bottom)/3;z<top-.1;z+=(top-bottom)/3)prism(w,u-width/2,u+width/2,z-.06,z+.06,.23,L.trim);
  };
  const pediment=(u,width,z,rise)=>{
    face([world(u-width/2,z,.4),world(u+width/2,z,.4),world(u,z+rise,.4)],L.trim);
    face([world(u-width/2+1.2,z+.5,.43),world(u+width/2-1.2,z+.5,.43),world(u,z+rise-.8,.43)],L.wall);
  };
  if(extension){
    // Separately sourced projecting portico, outside the native nave roofprint.
    for(let i=0;i<4;i++){
      const a=extension[i],b=extension[(i+1)%4];
      face([[...a,base],[...b,base],[...b,p.eave],[...a,p.eave]],L.wall);
    }
    const midA=midpoint(extension[0],extension[1]),midB=midpoint(extension[3],extension[2]);
    for(const side of [0,1]){
      const a=extension[side],b=extension[3-side];
      face([[...a,p.eave],[...b,p.eave],[...midB,p.landmark.ridge],[...midA,p.landmark.ridge]],'#51575b');
    }
  }
  band(p.eave-.8,.7,.9);band(base+H*.08,.55,.3);
  if(p.landmark.kind==='library'){
    // Six observed arched bays, each with two rectangular levels below a lunette.
    for(const t of [.10,.225,.35,.65,.775,.90]){
      const u=w.len*t,bw=w.len*.074,spring=base+H*.73;
      arch(u,bw,base+H*.13,spring,'#60736f');
      panel(u-bw/2,u+bw/2,base+H*.36,base+H*.43,L.wall,.25);
      for(const z of [base+H*.26,base+H*.56,spring])prism(w,u-bw/2,u+bw/2,z,z+.22,.28,L.trim);
      prism(w,u-.12,u+.12,base+H*.13,spring,.30,L.trim);
    }
    const u=w.len*.5,bw=w.len*.105;
    window(u,bw,base+H*.04,base+H*.69);
    for(const x of [u-bw/2-1.4,u+bw/2+.5])prism(w,x,x+.9,base,base+H*.75,.8,L.trim);
    pediment(u,bw+5,base+H*.76,H*.12);
    for(let u=1;u<w.len;u+=2)prism(w,u,u+.6,p.eave-1.8,p.eave-.8,.6,L.trim);
  }else if(p.landmark.kind==='town-hall'){
    for(const t of [.22,.5,.78]){
      const u=w.len*t,bw=w.len*.19,spring=base+H*.32;
      arch(u,bw,base+H*.04,spring,'#3e4c4c');
      panel(u-bw*.46,u+bw*.46,base+H*.04,spring-.6,'#544033',.25);
      for(const x of [u-bw*.41,u+.15]){
        panel(x,x+bw*.36,base+H*.09,spring-1.2,'#44372e',.29);
        prism(w,x+.16,x+.26,base+H*.21,base+H*.25,.32,'#b6a076');
      }
      prism(w,u-.12,u+.12,base+H*.04,spring,.35,L.trim);
      prism(w,u-bw/2,u+bw/2,spring-.4,spring-.15,.35,L.trim);
    }
    band(base+H*.53,.8,1.15);
    for(let u=w.len*.08;u<w.len*.93;u+=1.6)prism(w,u,u+.28,base+H*.55,base+H*.60,1,L.trim);
    band(base+H*.60,.35,1.2);
    for(const t of [.14,.32,.5,.68,.86])window(w.len*t,w.len*.105,base+H*.59,base+H*.88);
    band(p.eave-2,.5,1.1);
    for(let u=1;u<w.len;u+=2.2)prism(w,u,u+.6,p.eave-1.5,p.eave-.6,.65,L.trim);
  }else{
    const u=w.len/2,bw=w.len*.24;
    arch(u,bw,base+1,base+H*.58,'#526170');
    panel(u-bw/2,u+bw/2,base+1,base+H*.53,L.accent,.3);
    for(const x of [w.len*.10,w.len*.31,w.len*.66,w.len*.87]){
      prism(w,x-.7,x+.7,base,base+H-.6,.6,L.trim);
      prism(w,x-1.2,x+1.2,base,base+.8,1,L.trim);
      prism(w,x-1.1,x+1.1,p.eave-1,p.eave-.2,1,L.trim);
    }
    pediment(u,w.len,p.eave,p.landmark.ridge-p.eave);
    // Distinct component: class-6 p99 supports its peak; exact tiers remain photo-guided.
    const tw=Math.min(18,w.len*.58),center=tower.upper_return_center_xy;
    const peak=tower.ground_navd88_ft+tower.height_ft,cap=tower.ground_navd88_ft+tower.roof_p95_height_ft;
    const z0=p.landmark.ridge-.5,z1=cap-9,halfDepth=5.5;
    const corners=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,b])=>[center[0]+ex*a*tw/2+w.nx*b*halfDepth,center[1]+ey*a*tw/2+w.ny*b*halfDepth]);
    for(let i=0;i<4;i++){
      const a=corners[i],b=corners[(i+1)%4],side=wallFrom(a,b),len=side.len,split=z0+(z1-z0)*.55;
      // The lower pedestal intersects the nave/portico roof; no floating bell chamber.
      prism(side,0,len,p.eave-.5,z0+.6,.02,L.wall);
      prism(side,0,len,z0,z1,.02,L.wall);
      for(const z of [z0+.2,split,z1-.5])prism(side,-.6,len+.6,z,z+.5,.5,L.trim);
      for(const [a,b] of [[z0+1.5,split-1],[split+1.5,z1-1]]){
        prism(side,len*.22,len*.78,a,b,.08,'#667675');
        for(let z=a+.4;z<b;z+=.8)prism(side,len*.22,len*.78,z,Math.min(z+.18,b),.15,L.trim);
      }
    }
    const radius=tw*.43,zt=cap;
    const capRings=[[z1,radius],[z1+3,radius*.90],[z1+6,radius*.60],[zt,radius*.08]];
    for(let level=0;level<capRings.length-1;level++)for(let i=0;i<12;i++){
      const a=i*Math.PI/6,b=(i+1)*Math.PI/6,[za,ra]=capRings[level],[zb,rb]=capRings[level+1];
      face([[center[0]+ra*Math.cos(a),center[1]+ra*Math.sin(a),za],[center[0]+ra*Math.cos(b),center[1]+ra*Math.sin(b),za],[center[0]+rb*Math.cos(b),center[1]+rb*Math.sin(b),zb],[center[0]+rb*Math.cos(a),center[1]+rb*Math.sin(a),zb]],L.accent);
    }
    const cross={x0:center[0]-ex*.9,y0:center[1]-ey*.9,x1:center[0]+ex*.9,y1:center[1]+ey*.9,len:1.8,nx:w.nx,ny:w.ny};
    prism(cross,.7,1.1,zt,peak,.18,'#b8a677');prism(cross,-1,2.8,peak-2.5,peak-2.1,.18,'#b8a677');
  }
}
