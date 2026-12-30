// Dated aerial evidence constrains illustration; it never supplies navigation,
// public access, exact vegetation height/species or replacement inventory trunks.
const decoded=new WeakMap();
function bits(doc){
  if(decoded.has(doc))return decoded.get(doc);
  const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const n=Math.ceil(doc.cols*doc.rows/8),observed=decode(doc.observed),vegetated=decode(doc.vegetated);
  if(doc.schema!==1||doc.step<=0||observed.length!==n||vegetated.length!==n)throw Error('Invalid aerial support grid');
  const out={observed,vegetated};decoded.set(doc,out);return out;
}
export function vegetationAt(doc,x,y){
  if(!doc)return null;
  const c=Math.floor((x-doc.west)/doc.step),r=Math.floor((doc.north-y)/doc.step);
  if(c<0||r<0||c>=doc.cols||r>=doc.rows)return null;
  const i=r*doc.cols+c,b=bits(doc),flag=1<<(i&7);
  return b.observed[i>>3]&flag?!!(b.vegetated[i>>3]&flag):null;
}
export function aerialShrubSupported(doc,x,y,r=0){
  if(!doc)return true; // Dataset disabled: retain the upstream illustration.
  const d=Math.min(2.25,r*.5),samples=[[x,y],[x+d,y],[x-d,y],[x,y+d],[x,y-d]];
  return samples.filter(([a,b])=>vegetationAt(doc,a,b)===true).length>=4;
}
