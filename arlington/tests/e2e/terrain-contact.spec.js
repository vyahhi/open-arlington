import {test,expect} from '@playwright/test';
import {readFileSync,writeFileSync} from 'node:fs';

const report=JSON.parse(readFileSync(new URL('../../../data/arlington/terrain/report.json',import.meta.url)));
async function ready(page){
  await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);
  await expect(page.locator('#cover')).toBeHidden();
  await expect(page.locator('#hold')).toHaveCount(0);
}

async function snapshot(page){
  return page.evaluate(()=>{
    const w=arlingtonWalk,d=w.ctx.data;
    const plans=w.modules.buildings.plans().filter(p=>Math.hypot(p.roof.box.cx-w.state.x,p.roof.box.cy-w.state.y)<350);
    const bodies=plans.map(p=>({row:p.row,top:p.top,floor:p.floor,eave:p.eave,levels:p.levels,
      roof:p.roof,rings:p.rings,look:p.look})).sort((a,b)=>a.row-b.row);
    let foundationGap=-Infinity,extended=0;
    for(const p of plans){
      if(p.groundContact?.extension>.01)extended++;
      for(const ring of p.rings)for(let i=0;i<ring.pts.length;i++){
        const a=ring.pts[i],b=ring.pts[(i+1)%ring.pts.length],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/2));
        for(let j=0;j<=n;j++)foundationGap=Math.max(foundationGap,p.base-d.terrain.surface(a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n));
      }
    }
    const geometries=new Set();let bytes=0;
    w.scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry)});
    for(const g of geometries){for(const a of Object.values(g.attributes))bytes+=a.array.byteLength;bytes+=g.index?.array.byteLength||0;}
    const times=[],gl=w.ctx.renderer.getContext();
    for(let i=0;i<8;i++){w.ctx.renderer.info.reset();const start=performance.now();w.ctx.renderer.render(w.scene,w.camera);gl.finish();times.push(performance.now()-start);}
    times.sort((a,b)=>a-b);
    return {bodies,foundationGap,extended,trees:d.trees,roads:d.streets.paths,ped:d.pedPaths,step:d.terrain.step,
      triangles:w.ctx.renderer.info.render.triangles,geometryBytes:bytes,medianRenderMs:times[4]};
  });
}

test('finer ground seats foundations and paths on slopes without moving house bodies or routes',async({page},info)=>{
  const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  const metrics=[];
  for(const [i,example] of report.examples.entries()){
    const hash=[...example.point,example.heading].join(',');
    await page.goto('/arlington/walk/?terrain=coarse#'+hash);await ready(page);
    const before=await snapshot(page);
    await page.screenshot({path:`test-results/${info.project.name}-ground-${i}-coarse.png`});
    await page.goto('/arlington/walk/#'+hash);await ready(page);
    const after=await snapshot(page);
    expect(before.step).toBe(50);expect(after.step).toBe(25);
    expect(after.bodies.length).toBeGreaterThan(2);
    expect(after.bodies).toEqual(before.bodies);
    expect(after.trees).toEqual(before.trees);expect(after.roads).toEqual(before.roads);expect(after.ped).toEqual(before.ped);
    expect(after.foundationGap).toBeLessThan(-.25);
    expect(after.triangles).toBeLessThan(before.triangles*2.5);
    expect(after.geometryBytes).toBeLessThan(before.geometryBytes*2.5);
    await page.screenshot({path:`test-results/${info.project.name}-ground-${i}-fine.png`});
    const walk=await page.evaluate(()=>{
      const w=arlingtonWalk,m=w.modules.movement,t=w.ctx.data.terrain;
      const start=w.ctx.data.pedNav.sample(w.ctx.data.pedNav.nearest(w.state.x,w.state.y));
      m.goTo(start.x,start.y,w.state.heading);
      let eyeError=0,maxRise=0,previous=null;
      for(let i=0;i<80;i++){
        m.stepBy(.75);m.frame(0);
        const c=w.camera.position,z=t.surface(c.x,-c.z);
        eyeError=Math.max(eyeError,Math.abs(c.y-z-5.5));
        if(previous!==null)maxRise=Math.max(maxRise,Math.abs(z-previous));previous=z;
      }
      return {eyeError,maxRise,distance:Math.hypot(w.camera.position.x-start.x,-w.camera.position.z-start.y)};
    });
    expect(walk.eyeError).toBeLessThan(.001);expect(walk.maxRise).toBeLessThan(1.5);expect(walk.distance).toBeGreaterThan(20);
    await ready(page);
    metrics.push({name:example.name,before:{triangles:before.triangles,geometryBytes:before.geometryBytes,medianRenderMs:before.medianRenderMs},
      after:{triangles:after.triangles,geometryBytes:after.geometryBytes,medianRenderMs:after.medianRenderMs,extended:after.extended},walk});
  }
  const metricPath=info.outputPath('ground-performance.json');
  writeFileSync(metricPath,JSON.stringify(metrics,null,2));
  await info.attach('ground-performance.json',{path:metricPath,contentType:'application/json'});
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
