import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const places=JSON.parse(readFileSync(new URL('../../../data/arlington/search/places.json',import.meta.url))).places;
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);}

test('Walk finds landmarks by everyday name and navigates onto the pedestrian network',async({page},info)=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/arlington/walk/');await ready(page);
  for(const [query,name] of [['bishop school','John A. Bishop Elementary School'],['robbins library','Robbins Library'],['rsm arlington','Russian School of Mathematics (RSM)']]){
    await page.locator('#search').fill(query);
    const first=page.locator('#results button').first();await expect(first).toContainText(name);
    await expect(first).toContainText('Place');
    if(query==='rsm arlington')await expect(first).toContainText('50 Mill Street');
    await page.locator('#search').press('Enter');await ready(page);
    const state=await page.evaluate(()=>({x:arlingtonWalk.state.x,y:arlingtonWalk.state.y,inside:!!arlingtonWalk.inside(arlingtonWalk.state.x,arlingtonWalk.state.y)}));
    const p=places.find(p=>p.name===name);
    expect(Math.hypot(state.x-p.xy[0],state.y-p.xy[1])).toBeLessThan(300);
    expect(state.inside).toBe(false);
  }
  for(const [query,name] of [['robbins libary','Robbins Library'],['fox branch library','Edith M. Fox Branch Robbins Library'],['730 Massachusetts Avenue','730 MASS AVE'],['russian school of math','Russian School of Mathematics (RSM)'],['RSM','Russian School of Mathematics (RSM)']]){
    await page.locator('#search').fill(query);await expect(page.locator('#results button').first()).toContainText(name);
  }
  await page.locator('#search').fill('no-such-place-987654321');await expect(page.locator('#results')).toContainText('No Arlington');
  await page.screenshot({path:`test-results/${info.project.name}-landmark-search.png`});
  expect(errors).toEqual([]);
});

test('Atlas finds school and library names and opens their native parcel',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/arlington/atlas.html');await expect(page.locator('#loading')).toBeHidden();
  for(const [query,name] of [['bishop school','John A. Bishop Elementary School'],['robbins libary','Robbins Library'],['rsm arlington','Russian School of Mathematics (RSM)'],['russian school of math','Russian School of Mathematics (RSM)']]){
    await page.locator('#q').fill(query);
    const first=page.locator('#list button').first();await expect(first).toContainText(name);await first.click();
    await expect(page.locator('#details')).toContainText(places.find(p=>p.name===name).parcel);
    await expect(page.locator('#details')).toContainText('Open in the Walk');
  }
  expect(errors).toEqual([]);
});
