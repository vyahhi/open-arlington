// Shared Arlington ranking; the upstream renderer and search UI remain in use.
const ABBR={street:'st',avenue:'av',ave:'av',road:'rd',place:'pl',court:'ct',terrace:'ter',parkway:'py',pkwy:'py',
  drive:'dr',lane:'ln',square:'sq',boulevard:'blvd',highway:'hwy',circle:'cir',north:'n',south:'s',east:'e',west:'w',
  mathematics:'math',saint:'st',mount:'mt',massachusetts:'mass',theater:'theatre'};
export const normalize=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/['’]/g,'').replace(/[^a-z0-9 ]+/g,' ').split(/\s+/).filter(Boolean).map(w=>ABBR[w]||w).join(' ');

// One edit, including a transposition. Never fuzz numbers or very short words.
function oneEdit(a,b){
  if(a.length<4||b.length<4||/\d/.test(a+b)||Math.abs(a.length-b.length)>1)return false;
  let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;
  if(i===Math.min(a.length,b.length))return true;
  if(a.length===b.length)return a.slice(i+1)===b.slice(i+1)||
    (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
  return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
}
function score(key,q,fuzzy){
  if(key===q)return 100;
  if(key.startsWith(q))return 85;
  const tokens=key.split(' '),words=q.split(' ');
  if(words.every(w=>tokens.some(t=>t.startsWith(w))))return 70;
  if(key.includes(q))return 60;
  if(fuzzy&&words.every(w=>tokens.some(t=>t.startsWith(w)||oneEdit(w,t))))return 30;
  return 0;
}
export function rank(items,query,limit=8){
  const q=normalize(query);if(!q||limit<=0)return [];
  const fuzzy=!/^\d/.test(q);
  const hits=[];
  for(const item of items){
    const names=[item.name,...(item.aliases||[])].map(normalize);
    const best=Math.max(...names.map(k=>score(k,q,fuzzy)),score(item.key||'',q,false)-5);
    if(best>0)hits.push({score:best,item});
  }
  hits.sort((a,b)=>b.score-a.score||a.item.name.length-b.item.name.length||a.item.name.localeCompare(b.item.name));
  const seen=new Set(),out=[];
  for(const {item} of hits){
    // Deduplicate featured-place and public-place entries for the same location.
    const name=normalize(item.name),address=normalize(item.address);
    if([...seen].some(s=>(item.placeId&&s.placeId===item.placeId)||(s.name===name&&Math.hypot(s.x-item.x,s.y-item.y)<200&&(!s.address||!address||s.address===address))))continue;
    seen.add({name,x:item.x,y:item.y,address,placeId:item.placeId});out.push(item);if(out.length>=limit)break;
  }
  return out;
}
