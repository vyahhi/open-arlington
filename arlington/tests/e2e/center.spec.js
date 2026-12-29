import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const catalog=JSON.parse(readFileSync(new URL('../../../data/arlington/pilot/center/catalogue.json',import.meta.url)));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}
test('Center corrections load by default in the upstream scene, preserve height and leave the start unchanged',async({page},info)=>{
 const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 await page.goto('/arlington/walk/?pilot=off#arlington-center');await ready(page);
 const original=await page.evaluate(()=>({state:{x:arlingtonWalk.state.x,y:arlingtonWalk.state.y,heading:arlingtonWalk.state.heading},plans:arlingtonWalk.modules.buildings.plans().map(p=>({row:p.row,top:p.top,levels:p.levels,finish:p.look.finish,wall:p.look.wall}))}));
 await page.screenshot({path:`test-results/${info.project.name}-center-before.png`});
 await page.goto('/arlington/walk/');await ready(page);
 await page.waitForFunction(()=>arlingtonWalk.modules.buildings.plans().filter(p=>p.info?.pilot?.pilot_key==='center').length===5);
 const after=await page.evaluate(()=>({state:{x:arlingtonWalk.state.x,y:arlingtonWalk.state.y,heading:arlingtonWalk.state.heading},plans:arlingtonWalk.modules.buildings.plans().map(p=>({row:p.row,top:p.top,levels:p.levels,finish:p.look.finish,wall:p.look.wall,pilot:p.info?.pilot?.pilot_key,landmark:p.landmark?.kind,facets:p.roof.curated?.length||0,address:p.record.address,publicAddress:p.record.publicAddress,roof:p.roof.form,measured:!!p.roof.measured}))}));
 expect(after.state).toEqual(original.state);expect(after.state.x).toBe(2874.7);expect(after.state.y).toBe(-96.8);
 for(const h of catalog.buildings){const p=after.plans.find(p=>p.row===h.row);expect(p.pilot).toBe('center');expect(p.levels).toBe(h.observations.full_storeys);expect(p.finish).toBe(h.observations.finish);expect(p.wall).toBe(h.observations.wall);expect(p.address).toBe(h.address);if(h.observations.landmark)expect(p.facets).toBeGreaterThan(30);}
 const library=after.plans.find(p=>p.publicAddress==='700 Massachusetts Avenue');expect(library.address).toBe('680 MASS AVE');
 for(const p of original.plans){const a=after.plans.find(a=>a.row===p.row);if(a){expect(a.top).toBeCloseTo(p.top,5);if(!a.pilot){expect(a.finish).toBe(p.finish);expect(a.wall).toBe(p.wall);if(!a.measured)expect(a.levels).toBe(p.levels);}}}
 await page.screenshot({path:`test-results/${info.project.name}-center-after.png`});
 await page.goto('/arlington/walk/?pilot=center#2880,-185,322');await page.reload();await ready(page);await page.screenshot({path:`test-results/${info.project.name}-center-church.png`});
 await page.goto('/arlington/walk/?pilot=center#2950,-125,190');await page.reload();await ready(page);await page.screenshot({path:`test-results/${info.project.name}-center-landmarks.png`});
 await page.locator('#scene').click({position:{x:Math.round(info.project.use.viewport.width*.45),y:Math.round(info.project.use.viewport.height*.42)}});await expect(page.locator('#info')).toContainText('Arlington Town Hall');await expect(page.locator('#info')).toContainText('Arlington Center photo pilot');await expect(page.locator('#info')).toContainText('2 observed full storeys');
 await page.reload();await ready(page);await expect(page).toHaveURL(/[?&]pilot=center/);
 expect(errors).toEqual([]);expect(bad).toEqual([]);
});

test('Center evidence page loads all licensed photos and keeps native and public addresses separate',async({page},info)=>{
 const bad=[];page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 await page.goto('/arlington/pilot/center/');await expect(page.locator('article')).toHaveCount(5);
 const library=page.locator('article[id="228382_907297"]');await expect(library).toContainText('700 Massachusetts Avenue');await library.locator('summary').click();await expect(library).toContainText('680 MASS AVE');
 for(const image of await page.locator('img').all()){await image.scrollIntoViewIfNeeded();await expect.poll(()=>image.evaluate(e=>e.complete&&e.naturalWidth>0)).toBe(true);}
 await library.scrollIntoViewIfNeeded();await page.screenshot({path:`test-results/${info.project.name}-center-evidence.png`});
 expect(bad).toEqual([]);
});
