import {test,expect} from '@playwright/test';
async function ready(page) {
  await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);
  await expect(page.locator('#cover')).toBeHidden();
  await expect(page.locator('#hold')).toHaveCount(0);
}
async function snapshot(page) {
  return page.evaluate(async()=>{
    const w=arlingtonWalk,d=w.ctx.data;
    const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(v=>v.toString(16).padStart(2,'0')).join('');
    const plans=w.modules.buildings.plans().map(p=>({row:p.row,top:p.top,floor:p.floor,eave:p.eave,levels:p.levels,roof:p.roof,rings:p.rings,look:p.look})).sort((a,b)=>a.row-b.row);
    const relief=w.scene.getObjectByName('front relief'),meshes=[];let weather=null;
    for(const o of relief.children) {
      if(o.name==='Illustrated residential weathering') {
        const owners=[...new Set(o.userData.instances)],patterns=o.geometry.attributes.weather.array;
        weather={count:o.count,owners,finite:o.instanceMatrix.array.every(Number.isFinite),
          runoff:Array.from(patterns).filter((v,i)=>i%2&&v>0).length,
          splash:Array.from(patterns).filter((v,i)=>i%2&&v<0).length,
          excluded:owners.filter(row=>{const p=w.modules.buildings.plans().find(p=>p.row===row);return !p||p.info?.pilot||p.record?.pilot||p.business||p.info?.business||p.shopWalls?.length||p.signs?.size||!['house','threedecker'].includes(p.cls);}),
          depthWrite:o.material.depthWrite,shadow:o.castShadow,raycast:[]};
        o.raycast({},weather.raycast);
      } else meshes.push({name:o.name,count:o.count,matrix:o.instanceMatrix?await hash([...o.instanceMatrix.array]):null,colors:o.instanceColor?await hash([...o.instanceColor.array]):null});
    }
    return {bodies:await hash(plans),trees:await hash(d.trees),roads:await hash(d.streets.paths),ped:await hash(d.pedPaths),meshes,counts:relief.userData.counts,weather};
  });
}

test('connected road labels fit the desktop and phone controls',async({page},info)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/arlington/walk/');await ready(page);
  await expect(page.locator('#mapStreet')).toHaveText('Massachusetts Avenue');
  await expect(page.locator('#mapJunction')).toHaveText('Near Central Street');
  await expect(page.locator('#overview')).toHaveAttribute('aria-label',/Massachusetts Avenue.*Central Street/);
  for(const viewport of [info.project.use.viewport,{width:800,height:900},{width:852,height:393}]) {
    await page.setViewportSize(viewport);
    const label=await page.locator('#mapLocation').boundingBox();
    expect(label.x).toBeGreaterThanOrEqual(0);expect(label.y).toBeGreaterThanOrEqual(0);
    expect(label.x+label.width).toBeLessThanOrEqual(viewport.width);expect(label.y+label.height).toBeLessThanOrEqual(viewport.height);
    const nav=await page.locator('#nav').boundingBox();
    expect(Math.min(label.x+label.width,nav.x+nav.width)<=Math.max(label.x,nav.x) ||
      Math.min(label.y+label.height,nav.y+nav.height)<=Math.max(label.y,nav.y)).toBe(true);
    await page.screenshot({path:`test-results/${info.project.name}-junction-${viewport.width}.png`});
  }
  expect(errors).toEqual([]);
});

test('residential marks compile and preserve bodies, routes, trees, trim and photo overrides',async({page},info)=>{
  const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  for(const [name,hash] of [['center','arlington-center'],['hill','-3523.4,1726.3,23.7'],['photos','freeman-pilot']]) {
    await page.goto('/arlington/walk/?weathering=off#'+hash);await ready(page);
    const before=await snapshot(page);expect(before.weather).toBeNull();
    await page.reload();await ready(page);await expect(page).toHaveURL(/weathering=off/);
    await page.goto('/arlington/walk/#'+hash);await ready(page);
    const after=await snapshot(page);
    for(const key of ['bodies','trees','roads','ped','meshes','counts'])expect(after[key],name+' '+key).toEqual(before[key]);
    expect(after.weather.count).toBeGreaterThan(0);expect(after.weather.count).toBeLessThan(1500);
    expect(after.weather.splash).toBeGreaterThan(0);expect(after.weather.finite).toBe(true);
    expect(after.weather.excluded).toEqual([]);expect(after.weather.depthWrite).toBe(false);
    expect(after.weather.shadow).toBe(false);expect(after.weather.raycast).toEqual([]);
    await page.screenshot({path:`test-results/${info.project.name}-weathering-${name}.png`});
  }
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
