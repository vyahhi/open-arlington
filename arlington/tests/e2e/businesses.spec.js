import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const data=JSON.parse(readFileSync(new URL('../../../data/arlington/businesses/catalogue.json',import.meta.url)));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}
for(const name of ['Capitol Theatre','Regent Theatre'])test(name+' is searchable and has the correct business category and matched facade',async({page},info)=>{
 const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 const e=data.businesses.find(r=>r.name===name);await page.goto('/arlington/walk/');await ready(page);
 await page.locator('#search').fill(name);const result=page.locator('#results button').filter({hasText:name}).first();await expect(result).toContainText('Business');await expect(result).toContainText(e.category);await result.click();await ready(page);
 await expect(page.locator('#info h2')).toHaveText(name);await expect(page.locator('#info .business-reference')).toContainText('Operator-verified category');await expect(page.locator('#info')).toContainText(e.address);
 await page.screenshot({path:`test-results/${info.project.name}-${e.category}-record.png`});await page.locator('#info button[aria-label="Close"]').click();
 expect(await page.evaluate(()=>!!arlingtonWalk.inside(arlingtonWalk.state.x,arlingtonWalk.state.y))).toBe(false);
 expect(await page.evaluate(()=>arlingtonWalk.state.heading)).toBeCloseTo(e.view[2],1);
 const p=await page.evaluate(row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return {cls:p.cls,top:p.top,recordTop:p.record.drawnTop,shops:p.shopWalls.length,listings:p.record.business.listings.map(r=>({name:r.name,category:r.category})),signs:[...p.signs.values()]};},e.row);
 expect(p.cls).toBe('shop');expect(p.shops).toBeGreaterThan(0);expect(p.top).toBe(p.recordTop);expect(p.listings).toContainEqual({name,category:e.category});expect(p.signs.some(s=>s.name===name)).toBe(true);
 const assigned=await page.evaluate(()=>arlingtonWalk.modules.buildings.plans().flatMap(p=>[...(p.signs||new Map()).values()].map(s=>({row:p.row,id:s.osm}))));
 const owners=new Map(data.businesses.map(r=>[r.id,r.row]));for(const sign of assigned)expect(sign.row).toBe(owners.get(sign.id));
 await page.screenshot({path:`test-results/${info.project.name}-${e.category}-business.png`});
 expect(errors).toEqual([]);expect(bad).toEqual([]);
});
