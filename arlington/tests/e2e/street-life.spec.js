import {test,expect} from '@playwright/test';
test('upstream pedestrian changes keep the Arlington simulation finite and continuous without changing its road graph',async({page})=>{
  const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  await page.goto('/arlington/walk/');
  await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);
  await expect(page.locator('#cover')).toBeHidden();
  const result=await page.evaluate(()=>{
    const w=arlingtonWalk,life=w.modules.life,d=w.ctx.data,roads=JSON.stringify(d.streets.paths),ped=JSON.stringify(d.pedPaths);
    const near=()=>life.near(w.state.x,w.state.y,1000).walkers;
    let previous=new Map(near().map(p=>[p.id,p])),checked=0,maxStep=0,invalid=0,maxPeople=previous.size;
    for(let i=0;i<300;i++){
      life.frame(.05,performance.now());const people=near();maxPeople=Math.max(maxPeople,people.length);
      for(const p of people){
        if(![p.x,p.y,p.s,p.len,p.dir,p.side,p.v].every(Number.isFinite))invalid++;
        const old=previous.get(p.id);
        if(old&&p.e===old.e&&!p.road&&!old.road&&!p.blend&&!old.blend&&p.s>=old.s&&p.s-old.s<1){
          maxStep=Math.max(maxStep,Math.hypot(p.x-old.x,p.y-old.y));checked++;
        }
      }
      previous=new Map(people.map(p=>[p.id,p]));
    }
    return {invalid,checked,maxStep,maxPeople,roads:roads===JSON.stringify(d.streets.paths),ped:ped===JSON.stringify(d.pedPaths),trees:d.trees.length};
  });
  expect(result.invalid).toBe(0);expect(result.checked).toBeGreaterThan(100);expect(result.maxPeople).toBeGreaterThan(2);
  expect(result.maxStep).toBeLessThan(3);expect(result.roads).toBe(true);expect(result.ped).toBe(true);expect(result.trees).toBe(10927);
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
