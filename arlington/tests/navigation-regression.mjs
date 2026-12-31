import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {streetGraph} from '../../medford/walk/src/streets.mjs';
import {pedestrianPaths} from '../environment/profile.mjs';
const load=p=>JSON.parse(gunzipSync(readFileSync(new URL('../../'+p,import.meta.url))));
export function navigationRegression(createNavigator) {
  const graphs={
    roads:streetGraph(load('data/arlington/environment/roads.json.gz').features),
    pedestrians:pedestrianPaths(load('data/arlington/environment/walking.json.gz').features),
  };
  const result={};
  for(const [name,paths] of Object.entries(graphs)) {
    const nav=createNavigator(paths),hash=createHash('sha256');let samples=0;
    for(let i=0;i<paths.length;i+=17) {
      const q=paths[i][1];let length=0;
      for(let k=2;k<q.length;k+=2)length+=Math.hypot(q[k]-q[k-2],q[k+1]-q[k-1])/10;
      for(const dir of [-1,1]) {
        const pos={i,d:dir===1?0:length,dir};
        // Explicit path positions, and actual spatial queries on both networks.
        const a=nav.sample(pos),near=nav.nearest(a.x+3,a.y-4,{dx:a.dx,dy:a.dy});
        hash.update(JSON.stringify([a,near,...[10,100,500].map(d=>nav.advance(pos,d)),
          nav.turns(pos),nav.junctions(pos,{maxAhead:800})]));samples++;
      }
    }
    result[name]={paths:paths.length,samples,sha256:hash.digest('hex')};
  }
  return result;
}
