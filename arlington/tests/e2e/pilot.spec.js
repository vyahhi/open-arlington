import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const pilot=JSON.parse(readFileSync(new URL('../../../data/arlington/pilot/freeman/pilot.json',import.meta.url)));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&window.arlingtonWalk.stats().settled&&!window.arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();}

test('Freeman photo appearances stay scoped while town-wide fitted roofs share the upstream scene',async({page},info)=>{
 const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 await page.goto('/arlington/walk/?pilot=off#freeman-pilot');await ready(page);
 await expect(page).toHaveURL(/[?&]pilot=off/);await page.reload();await ready(page);
 expect(await page.evaluate(()=>arlingtonWalk.modules.buildings.plans().filter(p=>p.info?.pilot).length)).toBe(0);
 await page.screenshot({path:`test-results/${info.project.name}-freeman-before.png`});
 const original=await page.evaluate(()=>arlingtonWalk.modules.buildings.plans().map(p=>({row:p.row,wall:p.look.wall,finish:p.look.finish,top:p.top,levels:p.levels})));
 await page.goto('/arlington/walk/?pilot=freeman#freeman-pilot');await ready(page);
 await page.waitForFunction(()=>arlingtonWalk.modules.buildings.plans().filter(p=>p.info?.pilot).length===20);
 const changed=await page.evaluate(()=>arlingtonWalk.modules.buildings.plans().map(p=>({row:p.row,wall:p.look.wall,finish:p.look.finish,top:p.top,levels:p.levels,pilot:!!p.info?.pilot,measured:!!p.roof.measured,recordPilot:!!p.record.pilot,roof:p.roof.form})));
 expect(changed.filter(p=>p.measured&&p.pilot)).toHaveLength(2);expect(changed.filter(p=>p.measured&&!p.pilot).length).toBeGreaterThan(0);expect(changed.filter(p=>p.pilot)).toHaveLength(20);
 for(const p of changed.filter(p=>p.pilot)){const h=pilot.houses.find(h=>h.row===p.row);expect(p.wall).toBe(h.observations.wall);expect(p.finish).toBe(h.observations.finish);expect(p.levels).toBe(2);expect(p.recordPilot).toBe(true);expect(p.roof).toBe('gable');}
 for(const p of original){const after=changed.find(x=>x.row===p.row);if(after&&!after.pilot){expect(after.wall).toBe(p.wall);expect(after.finish).toBe(p.finish);if(!after.measured)expect(after.levels).toBe(p.levels);}if(after)expect(after.top).toBeCloseTo(p.top,5);}
 await page.screenshot({path:`test-results/${info.project.name}-freeman-after.png`});
 await page.locator('#roof').click();await ready(page);await page.screenshot({path:`test-results/${info.project.name}-freeman-roofs.png`});
 expect(errors).toEqual([]);expect(bad).toEqual([]);
});

test('pilot evidence page attributes all photos, filters measured roofs and opens the matching house in Walk',async({page},info)=>{
 const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 await page.goto('/arlington/pilot/freeman/');await expect(page.locator('article')).toHaveCount(20);
 await expect(page.locator('h1')).toContainText('Freeman Street');await expect(page.getByText('Photos were captured on 18 December 2019;', {exact:false})).toBeVisible();
 const images=page.locator('article img');expect(await images.count()).toBe(20);
 await page.locator('[data-filter="measured"]').click();await expect(page.locator('article:visible')).toHaveCount(2);
 const h=pilot.houses.find(h=>h.number===61),article=page.locator(`article[id="${h.structure}"]`);
 await expect(article).toContainText('LiDAR gable fit');await article.locator('img').scrollIntoViewIfNeeded();
 await expect.poll(()=>article.locator('img').evaluate(e=>e.complete&&e.naturalWidth>0)).toBe(true);
 await page.screenshot({path:`test-results/${info.project.name}-freeman-evidence.png`});
 await article.getByRole('link',{name:'Walk · pilot corrections',exact:true}).click();await ready(page);
 expect(await page.evaluate(()=>!!arlingtonWalk.inside(arlingtonWalk.state.x,arlingtonWalk.state.y))).toBe(false);
 await page.locator('#scene').click({position:{x:Math.round(info.project.use.viewport.width/2),y:Math.round(info.project.use.viewport.height*.52)}});
 await expect(page.locator('#info')).toContainText('Freeman Street photo pilot');await expect(page.locator('#info')).toContainText('2019');await expect(page.locator('#info')).toContainText('LiDAR');
 await page.screenshot({path:`test-results/${info.project.name}-freeman-record.png`});
 expect(errors).toEqual([]);expect(bad).toEqual([]);
});
