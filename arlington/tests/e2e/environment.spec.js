import {test,expect} from '@playwright/test';
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}

test('sidewalk walking, road cycling and switch back use their own graphs on desktop and phone',async({page},info)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/arlington/walk/');await ready(page);
  const result=await page.evaluate(()=>{
    const w=arlingtonWalk,d=w.ctx.data,m=w.modules.movement;
    const initial=[w.state.x,w.state.y],a=d.pedNav.sample(d.pedNav.nearest(...initial));
    m.goTo(a.x,a.y,100);m.stepBy(500);m.frame(0);
    const walked={x:w.state.x,y:w.state.y,dist:d.pedNav.nearest(w.state.x,w.state.y).dist,camera:Math.hypot(w.camera.position.x-w.state.x,-w.camera.position.z-w.state.y)};
    m.setRiding(true);for(let i=0;i<200;i++)m.frame(.1);
    const bike={on:m.riding(),dist:d.nav.nearest(w.state.x,w.state.y).dist};
    m.toggleWalk();for(let i=0;i<200;i++)m.frame(.1);
    const foot={on:m.riding(),dist:d.pedNav.nearest(w.state.x,w.state.y).dist};m.setWalking(false);
    return {initial,start:a,walked,bike,foot,pedEdges:d.pedPaths.length,roadEdges:d.streets.paths.length};
  });
  expect(result.initial[0]).toBeCloseTo(2874.7,1);expect(result.initial[1]).toBeCloseTo(-96.8,1);
  expect(result.pedEdges).toBeGreaterThan(result.roadEdges);expect(result.walked.x-result.start.x).toBeGreaterThan(450);
  expect(result.walked.dist).toBeLessThan(.2);expect(result.walked.camera).toBeLessThan(.2);
  expect(result.bike.on).toBe(true);expect(result.bike.dist).toBeLessThan(3);
  expect(result.foot.on).toBe(false);expect(result.foot.dist).toBeLessThan(.2);
  await ready(page);await page.screenshot({path:`test-results/${info.project.name}-sidewalk-route.png`});expect(errors).toEqual([]);
});

test('mapped barrier meshes and LiDAR crown profiles reach the retained Medford scene',async({page},info)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/arlington/walk/');await ready(page);
  const input=await page.evaluate(()=>{
    const w=arlingtonWalk,d=w.ctx.data,f=d.layers['city:barriers'].filter(f=>f.kind==='line'&&f.tags.barrier==='fence').sort((a,b)=>Math.hypot(a.g[0]/10-2874.7,a.g[1]/10+96.8)-Math.hypot(b.g[0]/10-2874.7,b.g[1]/10+96.8))[0];
    w.goTo(f.g[0]/10,f.g[1]/10-15,0);return {id:f.id};
  });
  await ready(page);
  const result=await page.evaluate(()=>{
    const w=arlingtonWalk,sources=[];w.scene.traverse(o=>{if(o.userData.barrierSources)sources.push(...o.userData.barrierSources)});
    const cards=Array.from({length:100},(_,i)=>w.modules.green.record(i)).filter(Boolean);
    return {sources,derived:cards.filter(c=>c.crownDerived),trees:w.ctx.data.trees.length};
  });
  expect(result.sources).toContain(input.id);expect(result.trees).toBe(10927);expect(result.derived.length).toBeGreaterThan(20);
  await page.screenshot({path:`test-results/${info.project.name}-mapped-fence.png`});expect(errors).toEqual([]);
});
