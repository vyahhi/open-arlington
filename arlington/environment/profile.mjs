// Arlington adapters for the retained Medford renderer. Source positions are
// never shifted. Unrecorded barrier dimensions and fence construction are illustration.
export function pedestrianPaths(features=[]){
  return features.map(f=>[f.tags?.name||'Footpath',f.g,0,`ped:${f.g[0]},${f.g[1]}`,`ped:${f.g.at(-2)},${f.g.at(-1)}`]);
}
export function pedestrianNavigator(features,createNavigator){
  if(!features?.length)return null;
  const paths=pedestrianPaths(features),nav=createNavigator(paths),ids=features.map((f,i)=>['mapped-sidewalk','inferred-sidewalk','sidewalk-join'].includes(f.tags.basis)?i:-1).filter(i=>i>=0);
  if(!ids.length)return nav;
  const sides=createNavigator(ids.map(i=>paths[i])),nearest=nav.nearest;
  nav.nearest=(x,y,opt={})=>{
    const p=nearest(x,y,opt);
    // An opening view in the road should rejoin a sidewalk rather than turn
    // into a nearby crossing. Once on a crossing, keep the actual route.
    if(p&&p.dist>6&&features[p.i].tags.basis==='mapped-crossing'){
      const s=sides.nearest(x,y,opt);
      if(s&&s.dist<=p.dist+20)return {...s,i:ids[s.i]};
    }
    return p;
  };
  return nav;
}
export const movementNav=(data,riding)=>riding?data.nav:(data.pedNav||data.nav);
export function inventoryHabit(name,fallback=''){
  const s=String(name||'').toLowerCase();
  if(/pine|spruce|hemlock|arborvitae|cedar|juniper|\bfir\b/.test(s))return 'cone';
  if(/\boak\b|beech|walnut|hickory|willow|catalpa|hackberry/.test(s))return 'spreading';
  if(/\belm\b|zelkova/.test(s))return 'vase';
  if(/birch|locust|\bash\b|coffeetree/.test(s))return 'airy';
  if(/pear|poplar|hornbeam/.test(s))return 'spire';
  return fallback;
}
export function applyTreeProfiles(table,doc){
  const byId=new Map((doc?.inventory_profiles||[]).map(p=>[p.id,p]));
  for(const t of table){
    t.form=inventoryHabit(t.name,t.form);const p=byId.get(t.id);
    if(p){t.w=p.width_ft;t.crownDerived=true;}
  }
}
export function heightFeet(value,fallback=4){
  const s=String(value??'').trim().toLowerCase(),n=parseFloat(s);
  const h=/ft|feet|'/.test(s)?n:n*3937/1200;
  return Number.isFinite(h)&&h>=.5&&h<=30?h:fallback;
}
const SOLID=new Set(['fence','wall','retaining_wall','hedge','guard_rail','chain']);
const cache=new WeakMap();
export function barrierSegments(features=[]){
  if(cache.has(features))return cache.get(features);
  const gates=features.filter(f=>f.kind==='point'&&['gate','lift_gate'].includes(f.tags.barrier)&&!['private','no'].includes(f.tags.access)&&f.tags.foot!=='no').map(f=>f.g.map(v=>v/10));
  const out=[];
  for(const f of features){
    if(f.kind!=='line'||!SOLID.has(f.tags.barrier))continue;
    for(let i=2;i<f.g.length;i+=2){
      const a=f.g.slice(i-2,i).map(v=>v/10),b=f.g.slice(i,i+2).map(v=>v/10),dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
      if(len<.1)continue;
      let intervals=[[0,1]];
      for(const [gx,gy]of gates){
        const t=((gx-a[0])*dx+(gy-a[1])*dy)/(len*len),d=Math.hypot(gx-a[0]-t*dx,gy-a[1]-t*dy);
        if(d>=5)continue;
        const dt=Math.sqrt(25-d*d)/len,lo=t-dt,hi=t+dt;
        intervals=intervals.flatMap(([u,v])=>hi<=u||lo>=v?[[u,v]]:[[u,Math.min(v,lo)],[Math.max(u,hi),v]].filter(([x,y])=>y>x));
      }
      for(const [u,v]of intervals)if((v-u)*len>.1)out.push({a:[a[0]+dx*u,a[1]+dy*u],b:[a[0]+dx*v,a[1]+dy*v],id:f.id,tags:f.tags});
    }
  }
  cache.set(features,out);return out;
}
export function barrierFootprints(features,x,y,r=90){
  const out=[];
  for(const s of barrierSegments(features)){
    const [a,b]=[s.a,s.b],box=[Math.min(a[0],b[0])-.6,Math.min(a[1],b[1])-.6,Math.max(a[0],b[0])+.6,Math.max(a[1],b[1])+.6];
    if(x<box[0]-r||x>box[2]+r||y<box[1]-r||y>box[3]+r)continue;
    const len=Math.hypot(b[0]-a[0],b[1]-a[1]),nx=-(b[1]-a[1])/len*.6,ny=(b[0]-a[0])/len*.6;
    const ring=[a[0]+nx,a[1]+ny,b[0]+nx,b[1]+ny,b[0]-nx,b[1]-ny,a[0]-nx,a[1]-ny].map(v=>Math.round(v*10));
    const f=[s.id,null,'BLDG',[[ring]]];f.box=box;out.push(f);
  }
  return out;
}
// Clip a source segment at tile boundaries, so long fences render once.
export function clipSegment(a,b,x0,y0,x1,y1){
  const dx=b[0]-a[0],dy=b[1]-a[1];let lo=0,hi=1;
  for(const [p,q]of [[-dx,a[0]-x0],[dx,x1-a[0]],[-dy,a[1]-y0],[dy,y1-a[1]]]){
    if(p===0){if(q<0)return null;continue;}
    const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>=hi)return null;
  }
  return [[a[0]+dx*lo,a[1]+dy*lo],[a[0]+dx*hi,a[1]+dy*hi]];
}
export function createEnvironment(ctx){
  const {THREE,data}=ctx;
  return {tile(t){
    if(ctx.state.mode!=='illustrated')return null;
    const group=new THREE.Group(),boxes=[],sources=[];
    const add=(x,y,z,w,h,d,angle,color)=>boxes.push({x,y,z,w,h,d,angle,color});
    for(const s of barrierSegments(data.layers['city:barriers']||[])){
      const clipped=clipSegment(s.a,s.b,t.i*1000,t.j*1000,(t.i+1)*1000,(t.j+1)*1000);if(!clipped)continue;
      sources.push(s.id);const [a,b]=clipped,dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),angle=Math.atan2(dy,dx),kind=s.tags.barrier;
      const wall=['wall','retaining_wall','hedge'].includes(kind),wood=s.tags.material==='wood'||s.tags.fence_type==='wood';
      const h=heightFeet(s.tags.height,kind==='retaining_wall'?2.5:kind==='hedge'?5:4),color=kind==='hedge'?0x49633e:wood?0x8b7964:wall?0x8e8c80:0x646d68;
      const n=Math.max(1,Math.ceil(len/(wall?8:6)));
      for(let k=0;k<n;k++){
        const u=(k+.5)/n,x=a[0]+dx*u,y=a[1]+dy*u,z=data.terrain.surface(x,y),l=len/n;
        if(wall)add(x,y,z+h/2,l,h,kind==='hedge'?2:.8,angle,color);
        else{
          for(const level of [.32,.86])add(x,y,z+h*level,l,.12,.12,angle,color);
          const px=a[0]+dx*k/n,py=a[1]+dy*k/n;
          add(px,py,data.terrain.surface(px,py)+h/2,.22,h+.15,.22,0,color);
          if(wood)for(let q=.4;q<l;q+=.65){const f=(k+q/l)/n,xx=a[0]+dx*f,yy=a[1]+dy*f;add(xx,yy,data.terrain.surface(xx,yy)+h/2,.4,h,.12,angle,color);}
        }
      }
    }
    if(!boxes.length)return null;
    const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({roughness:.95}),boxes.length),dummy=new THREE.Object3D(),color=new THREE.Color();
    boxes.forEach((b,i)=>{dummy.position.set(b.x,b.z,-b.y);dummy.rotation.set(0,b.angle,0);dummy.scale.set(b.w,b.h,b.d);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,color.setHex(b.color));});
    mesh.name='Mapped Arlington barriers';mesh.castShadow=true;mesh.receiveShadow=true;
    mesh.userData={barrierSources:[...new Set(sources)],illustration:'OSM barrier positions; construction and untagged dimensions illustrative. Accessible mapped gates left open.'};mesh.raycast=()=>{};
    group.add(mesh);return group;
  }};
}
