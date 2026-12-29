import {test,expect} from '@playwright/test';
import {chooseControl} from './controls.js';
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#hold')).toHaveCount(0);}

test('upstream phone menu fits portrait and landscape and restores the same desktop controls',async({page},info)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/arlington/walk/');await ready(page);
  await page.evaluate(()=>{window.originalRoofControl=document.querySelector('#roof');});
  for(const viewport of [{width:390,height:844},{width:852,height:393}]){
    await page.setViewportSize(viewport);
    await expect(page.locator('#sheetTools #roof')).toHaveCount(1);
    const layout=await page.evaluate(()=>({bar:document.querySelector('.bar').getBoundingClientRect().height,overflow:document.documentElement.scrollWidth-innerWidth}));
    expect(layout.bar).toBeLessThan(65);expect(layout.overflow).toBeLessThanOrEqual(1);
    await page.locator('#display > summary').click();
    await expect(page.locator('#sheetClose')).toBeVisible();await expect(page.locator('#sheetTools #mode')).toBeVisible();
    const box=await page.locator('#displayPanel').boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({path:`test-results/${info.project.name}-menu-${viewport.width}.png`});
    await page.locator('#sheetClose').click();
    await chooseControl(page,'#roof');expect(await page.evaluate(()=>arlingtonWalk.state.view)).toBe('roof');
    await chooseControl(page,'#street');expect(await page.evaluate(()=>arlingtonWalk.state.view)).toBe('street');
  }
  await page.setViewportSize({width:1440,height:900});
  await expect(page.locator('#toolbar #roof')).toBeVisible();await expect(page.locator('#nav #prev')).toBeVisible();
  expect(await page.evaluate(()=>window.originalRoofControl===document.querySelector('#roof'))).toBe(true);
  await expect(page.locator('#roof')).toHaveCount(1);await expect(page.locator('#sfx')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('distant phone search holds the existing view until the destination is drawn',async({page},info)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/arlington/walk/');await ready(page);
  await page.evaluate(()=>{
    window.observedHolds=0;
    new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n.id==='hold')window.observedHolds++;})
      .observe(document.body,{childList:true,subtree:true});
  });
  await page.locator('#search').fill('bishop school');await expect(page.locator('#results button').first()).toContainText('Bishop');
  await page.locator('#results button').first().click();
  await page.waitForFunction(()=>arlingtonWalk.modules.ground.here());await ready(page);
  if(info.project.name==='phone')expect(await page.evaluate(()=>window.observedHolds)).toBeGreaterThan(0);
  expect(await page.evaluate(()=>arlingtonWalk.modules.ground.here())).toBe(true);
  expect(await page.evaluate(()=>!!arlingtonWalk.inside(arlingtonWalk.state.x,arlingtonWalk.state.y))).toBe(false);
  expect(errors).toEqual([]);
});
