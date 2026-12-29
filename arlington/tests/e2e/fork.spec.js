import {test,expect} from '@playwright/test';
import {chooseControl} from './controls.js';
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&window.arlingtonWalk.stats().settled&&!window.arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}

test('upstream street renderer loads Arlington, walks, restores a view and switches drawing modes',async({page},info)=>{
  const errors=[],bad=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:5182/'))external.push(r.url())});
  await page.goto('/');await ready(page);await expect(page).toHaveURL(/arlington\/walk/);
  const before=await page.evaluate(()=>({x:arlingtonWalk.state.x,y:arlingtonWalk.state.y,inside:!!arlingtonWalk.inside(arlingtonWalk.state.x,arlingtonWalk.state.y),count:arlingtonWalk.manifest.counts.buildings,trees:arlingtonWalk.ctx.data.trees.length}));
  expect(before.inside).toBe(false);expect(before.count).toBe(18380);expect(before.trees).toBe(10927);
  await page.locator('#scene').focus();await page.keyboard.down('w');await page.waitForTimeout(1300);await page.keyboard.up('w');
  const after=await page.evaluate(()=>({x:arlingtonWalk.state.x,y:arlingtonWalk.state.y}));expect(Math.hypot(after.x-before.x,after.y-before.y)).toBeGreaterThan(.2);
  await page.waitForTimeout(250);await expect(page).toHaveURL(/#[\d.-]+,[\d.-]+,\d+/);await page.reload();await ready(page);
  expect(await page.evaluate(()=>Math.hypot(arlingtonWalk.state.x,arlingtonWalk.state.y))).toBeGreaterThan(1000);
  await chooseControl(page,'#roof');expect(await page.evaluate(()=>arlingtonWalk.state.view)).toBe('roof');
  await chooseControl(page,'#street');await chooseControl(page,'#mode');await page.waitForFunction(()=>arlingtonWalk.stats().settled);
  expect(await page.evaluate(()=>arlingtonWalk.state.mode)).toBe('geometry');await chooseControl(page,'#art');await ready(page);
  await page.screenshot({path:`test-results/${info.project.name}-upstream-walk.png`});
  expect(errors).toEqual([]);expect(bad).toEqual([]);expect(external).toEqual([]);
});

test('upstream address search and Arlington height/tree layer set work',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/arlington/walk/');await ready(page);
  await page.locator('#search').fill('730 mass');await expect(page.locator('#results')).toContainText('730 MASS AVE',{ignoreCase:true});
  await page.locator('#results button').first().click();await ready(page);
  expect(await page.evaluate(()=>!!arlingtonWalk.inside(arlingtonWalk.state.x,arlingtonWalk.state.y))).toBe(false);
  await page.locator('#display > summary').click();await page.locator('#city').uncheck();await page.waitForFunction(()=>arlingtonWalk.ready&&!arlingtonWalk.state.city);
  expect(await page.evaluate(()=>arlingtonWalk.ctx.data.trees.length)).toBe(0);await page.locator('#city').check();await page.waitForFunction(()=>arlingtonWalk.ready&&arlingtonWalk.state.city);
  expect(await page.evaluate(()=>arlingtonWalk.ctx.data.heights.size)).toBe(17671);expect(errors).toEqual([]);
});

test('upstream atlas inspects existing IDs and links to Walk; legacy prototype record links survive',async({page},info)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.goto('/#parcel=F_748735_2976607');await expect(page).toHaveURL(/arlington\/atlas\.html/);
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#lede')).toContainText('18,380');await page.locator('#q').fill('730 mass');
  await expect(page.locator('#list')).toContainText('730 MASS AVE',{ignoreCase:true});await page.locator('#list button').first().click();
  await expect(page.locator('#details')).toContainText('730 MASS AVE');await expect(page.locator('#details')).toContainText('Open in the Walk');
  await page.screenshot({path:`test-results/${info.project.name}-upstream-atlas.png`});
  await page.locator('#details a').filter({hasText:'Open in the Walk'}).click();await ready(page);expect(errors).toEqual([]);
});
