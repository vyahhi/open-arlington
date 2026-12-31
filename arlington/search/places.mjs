import catalogue from '../../data/arlington/search/index.json' with {type:'json'};
import businesses from '../../data/arlington/businesses/catalogue.json' with {type:'json'};
import {normalize} from './matching.mjs';
let rendered;
function renderIndex(){return rendered??=new Map(businesses.businesses.map(b=>[b.id,b]));}
const byId=new Map(catalogue.places.map((p,i)=>[p.id,i]));
export function placeSearchRows(){
  return catalogue.places.map(p=>{
    const b=renderIndex().get(p.business);
    return {kind:b?'Business':'Place',name:p.name,aliases:p.aliases,
      key:normalize(p.name+' '+p.category+' '+p.address+' Arlington'),placeId:p.id,address:p.address,
      detail:p.category.replaceAll('_',' ')+(p.address?' · '+p.address:''),
      x:b?b.view[0]:p.xy[0],y:b?b.view[1]:p.xy[1],heading:b?.view[2],
      ...(b?{business:b.id}:{landmark:p.id})};
  });
}
export function atlasPlaceEntries(parcels){
  const byParcel=new Map(parcels.map((p,i)=>[p[0],i]));
  return catalogue.places.map((p,i)=>[
    normalize(p.name+' '+p.category+' '+p.address+' Arlington'),p.name,
    p.category.replaceAll('_',' ')+(p.address?' · '+p.address:''),
    byParcel.has(p.parcel)?['p',byParcel.get(p.parcel)]:['l',i],p.aliases]);
}
export function atlasPlace(i){return catalogue.places[i];}
export function atlasPlaceIndex(id){return byId.get(id);}
export function atlasPlaceCard(i,esc){
  const p=atlasPlace(i);if(!p)return '';
  return `<section><small>Mapped place</small><h2>${esc(p.name)}</h2><p>${esc(p.category.replaceAll('_',' '))}${p.address?' · '+esc(p.address):''}</p>`+
    `<p>Map centered on the source location. A unique tax-parcel link is unavailable.</p>`+
    `<p><a href="walk/#to=${p.xy[0]},${p.xy[1]}">Open in the Walk</a></p>`+
    `<p>${p.links.map(v=>`<a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.provider)}</a>`).join(' · ')} · <a href="../data/arlington/search/places.json">Source records</a></p>`+
    `<p class="note">This listing is a navigation aid, not an observed entrance, current opening-status check or permission to enter.</p></section>`;
}
