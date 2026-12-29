// City-only additions to the Medford planner. All entrance/edge placement is inferred.
export function streetName(value){
  const words={MASSACHUSETTS:'MASS',AVENUE:'AVE',STREET:'ST',ROAD:'RD',PLACE:'PL',COURT:'CT',DRIVE:'DR',LANE:'LN',TERRACE:'TER',PARKWAY:'PKWY',BOULEVARD:'BLVD',CIRCLE:'CIR',SQUARE:'SQ'};
  return String(value||'').toUpperCase().replace(/[^A-Z0-9 ]/g,' ').trim().split(/\s+/).map(w=>words[w]||w).join(' ');
}
export function addressStreet(address){return streetName(String(address||'').split('#')[0].replace(/^\s*\d+[A-Z]?(?:\s*[-–]\s*\d+[A-Z]?)?\s+/,''));}
const segmentProfiles=new Map();
const key=(x0,y0,x1,y1)=>[x0,y0,x1,y1].map(v=>Math.round(v*10)).join(',');
export function configureStreets(layers){
  segmentProfiles.clear();
  for(const f of layers['city:street-profile']||[]){
    const width=f.tags['arlington:draw_surface_ft']||f.tags['arlington:surface_ft'];if(!width)continue;
    const parts=typeof f.g[0]==='number'?[f.g]:f.g;
    for(const line of parts)for(let k=0;k+3<line.length;k+=2){
      const [x0,y0,x1,y1]=line.slice(k,k+4).map(v=>v/10),left=f.tags['arlington:left_sidewalk_ft'],right=f.tags['arlington:right_sidewalk_ft'];
      segmentProfiles.set(key(x0,y0,x1,y1),{surface_ft:width,left_ft:left,right_ft:right});
      segmentProfiles.set(key(x1,y1,x0,y0),{surface_ft:width,left_ft:right,right_ft:left});
    }
  }
}
export function segmentProfile(s){return segmentProfiles.get(key(s.x0,s.y0,s.x1,s.y1))||{};}

/** Choose an entrance wall facing the assessor address street; never relocate the building. */
export function addressFront(p,index,fallback,facing){
  if(p.landmark?.front!=null)return p.landmark.front;
  const finish=(i,hit=null)=>{
    if(i<0||p.info?.pilot||!index)return i;
    const w=p.walls[i],f=hit||facing(index,w,110);
    if(f?.surface_ft)w.frontClearance=f.d-f.surface_ft/2-(f.sidewalk_ft||0)-.5;
    return i;
  };
  const old=()=>finish(fallback(p,index)),name=addressStreet(p.info?.address);
  if(!index||!name||!p.info?.main||p.info?.pilot)return old();
  const filtered={near:(x,y,r)=>[...index.near(x,y,r)].filter(s=>streetName(s.name)===name)};
  let best=-1,score=-Infinity,hit=null;
  p.walls.forEach((w,i)=>{
    if(!w.body||w.facet||w.len<7.5)return;
    const f=facing(filtered,w,110);if(!f)return;
    const s=Math.min(w.len,40)*.6-f.d*.5+f.square*8;
    if(s>score){best=i;score=s;hit=f;}
  });
  if(best<0)return old();
  const w=p.walls[best];w.street=true;w.streetD=hit.d;
  p.streetEvidence={address_street:name,matched_street:hit.name,wall:best,setback_to_centerline_ft:+hit.d.toFixed(2),
    basis:'Entrance side inferred from assessor address street and OSM centerline; exact door and porch positions are illustrative.'};
  return finish(best,hit);
}

/** A single native building keeps one upper facade; tenant accents stay separate. */
export function streetSegments(p,segments){
  if(p.info?.pilot)return segments;
  return segments.map(s=>({...s,finish:p.look.finish,wall:p.look.wall,trim:p.look.trim,shape:p.look.shape}));
}

/** Recorded positions replace procedural spacing. Half-open tile bounds prevent duplicates. */
export function inventoryPoles(features){
  const size=500,grid=new Map();
  for(const f of features){
    const p=f.p,l={x:f.g[0]/10,y:f.g[1]/10,u:p.u,v:p.v,kind:p.model,recorded:true,source:f.id};
    const key=Math.floor(l.x/size)+','+Math.floor(l.y/size);
    if(!grid.has(key))grid.set(key,[]);grid.get(key).push(l);
  }
  return {box(x0,y0,x1,y1){
    const out=[];
    for(let i=Math.floor(x0/size);i<=Math.floor(x1/size);i++)for(let j=Math.floor(y0/size);j<=Math.floor(y1/size);j++)
      for(const l of grid.get(i+','+j)||[])if(l.x>=x0&&l.x<x1&&l.y>=y0&&l.y<y1)out.push(l);
    return out;
  }};
}
