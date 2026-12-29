import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const report=JSON.parse(readFileSync(new URL('../../../data/arlington/openings/report.json',import.meta.url)));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}
test('window/door/porch improvements preserve roofs and show inference evidence on desktop and phone',async({page},info)=>{
  const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  const e=report.examples.find(e=>e.porch?.recorded_area_sqft>0),hash=e.view.join(',');
  await page.goto('/arlington/walk/?openings=off#'+hash);await ready(page);
  const before=await page.evaluate(row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return {top:p.top,floor:p.floor,roof:JSON.stringify(p.roof),rings:JSON.stringify(p.rings),wall:p.look.wall,shape:p.look.shape};},e.row);
  await page.screenshot({path:`test-results/${info.project.name}-openings-before.png`});
  await page.goto('/arlington/walk/#'+hash);await ready(page);await page.waitForFunction(row=>arlingtonWalk.modules.buildings.plans().some(p=>p.row===row&&p.openings),e.row);
  const after=await page.evaluate(row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return {top:p.top,floor:p.floor,roof:JSON.stringify(p.roof),rings:JSON.stringify(p.rings),wall:p.look.wall,shape:p.look.shape,record:p.record.openings};},e.row);
  for(const key of ['top','floor','roof','rings','wall'])expect(after[key]).toBe(before[key]);expect(after.shape).toBe('arl-'+e.family);
  expect(after.record.porch.drawn_area_sqft).toBeLessThanOrEqual(after.record.porch.recorded_area_sqft);expect(after.record.porch.depth+after.record.porch.steps_run_ft).toBeLessThanOrEqual(after.record.porch.clearance_ft);
  await page.screenshot({path:`test-results/${info.project.name}-openings-after.png`});
  await page.locator('#scene').click({position:{x:Math.round(info.project.use.viewport.width/2),y:Math.round(info.project.use.viewport.height*.52)}});
  await expect(page.locator('#info .openings-reference')).toHaveCount(1);await page.locator('#info .openings-reference summary').click();await expect(page.locator('#info')).toContainText('illustrative');await expect(page.locator('#info')).toContainText('Assessor open-porch total');
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
test('mapped entrance positions survive native-wall projection and do not become random bay centers',async({page})=>{
  const e=report.mapped_buildings.find(e=>e.address==='63 ACTON ST');
  await page.goto('/arlington/walk/#-2100,1500,0');await ready(page);
  const point=JSON.parse(readFileSync(new URL('../../../data/arlington/openings/catalogue.json',import.meta.url))).entrances.find(r=>r.row===e.row).point;
  await page.evaluate(([x,y])=>arlingtonWalk.goTo(x,y-35,0),point);await page.waitForFunction(row=>arlingtonWalk.modules.buildings.plans().some(p=>p.row===row&&p.openings?.mapped.length),e.row);await ready(page);
  const data=await page.evaluate(row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return p.walls.flatMap((w,wi)=>(w.mappedEntrances||[]).map(e=>({u:e.u,wall:wi,id:e.source.id,point:e.point,x0:w.x0,y0:w.y0,x1:w.x1,y1:w.y1,len:w.len})));},e.row);
  expect(data.length).toBeGreaterThan(0);for(const d of data){expect(d.point[0]).toBeCloseTo(d.x0+(d.x1-d.x0)*d.u/d.len,6);expect(d.point[1]).toBeCloseTo(d.y0+(d.y1-d.y0)*d.u/d.len,6);expect(e.entrances).toContain(d.id);}
});
