import catalogue from '../../data/arlington/search/places.json' with {type:'json'};
import {normalize} from './matching.mjs';
export function placeSearchRows(){
  return catalogue.places.map(p=>({kind:'Place',name:p.name,aliases:p.aliases,key:normalize(p.name+' '+p.category+' '+p.address),
    detail:p.category.replaceAll('_',' ')+(p.address?' · '+p.address:''),x:p.xy[0],y:p.xy[1],landmark:p.id}));
}
export function atlasPlaceEntries(parcels){
  const byId=new Map(parcels.map((p,i)=>[p[0],i]));
  return catalogue.places.filter(p=>byId.has(p.parcel)).map(p=>[
    normalize(p.name),p.name,p.category.replaceAll('_',' ')+(p.address?' · '+p.address:''),['p',byId.get(p.parcel)],p.aliases]);
}
