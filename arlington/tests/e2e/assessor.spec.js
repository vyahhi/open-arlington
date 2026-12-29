import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const audit=JSON.parse(readFileSync(new URL('../../../data/arlington/assessor/coverage.json',import.meta.url)));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}
test('assessor colors and materials render on desktop and phone with evidence in existing cards',async({page},info)=>{
 const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 const e=audit.examples[0],hash=e.view.join(',');
 await page.goto('/arlington/walk/?pilot=off&assessor=off#'+hash);await ready(page);
 const before=await page.evaluate(row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return {top:p.top,wall:p.look.wall,finish:p.look.finish};},e.row);
 await page.goto('/arlington/walk/?pilot=off#'+hash);await ready(page);
 const after=await page.evaluate(row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return {top:p.top,wall:p.look.wall,finish:p.look.finish,facts:p.record.assessor.exterior.facts,applied:p.assessor.applied};},e.row);
 expect(after.top).toBeCloseTo(before.top,5);expect(after.wall).toBe(e.after.wall);expect(after.finish).toBe(e.after.finish);expect(after.facts.color).toBe(e.color);expect(after.applied.color).toBe(true);
 await page.screenshot({path:`test-results/${info.project.name}-assessor-after.png`});
 await page.locator('#scene').click({position:{x:Math.round(info.project.use.viewport.width/2),y:Math.round(info.project.use.viewport.height*.52)}});
 await expect(page.locator('#info')).toContainText('Assessor building details');
 await page.locator('#info .assessor-reference summary').click();await expect(page.locator('#info')).toContainText('FY2026');await expect(page.locator('#info')).toContainText(e.color);await expect(page.locator('#info')).toContainText('location, dimensions and tiers are unverified');
 await page.screenshot({path:`test-results/${info.project.name}-assessor-record.png`});
 expect(errors).toEqual([]);expect(bad).toEqual([]);
});
