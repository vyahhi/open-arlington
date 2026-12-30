import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const report=JSON.parse(readFileSync(new URL('../../../data/arlington/historic/report.json',import.meta.url)));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}
for(const family of ['greek','italianate'])test('MHC '+family+' details improve a matched house and retain geometry, materials and provenance',async({page},info)=>{
  const e=report.examples.find(e=>e.family===family),errors=[],bad=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  const plan=row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return {top:p.top,floor:p.floor,levels:p.levels,roof:p.roof,rings:p.rings,year:p.look.year,finish:p.look.finish,wall:p.look.wall,porch:p.openings?.porch,family:p.openings?.family,record:p.record};};
  await page.goto('/arlington/walk/?historic=off#'+e.view.join(','));await ready(page);
  await page.waitForFunction(row=>arlingtonWalk.modules.buildings.plans().some(p=>p.row===row),e.row);
  const before=await page.evaluate(plan,e.row);expect(before.family).toBe(e.previous_family);
  await page.screenshot({path:`test-results/${info.project.name}-historic-${family}-before.png`});
  await page.reload();await ready(page);await expect(page).toHaveURL(/historic=off/);
  await page.goto('/arlington/walk/#'+e.view.join(','));await ready(page);
  await page.waitForFunction(row=>arlingtonWalk.modules.buildings.plans().some(p=>p.row===row&&p.openings?.historic),e.row);
  const after=await page.evaluate(plan,e.row);expect(after.family).toBe(family);
  for(const key of ['top','floor','levels','roof','rings','year','finish','wall','porch'])expect(after[key]).toEqual(before[key]);
  expect(after.record.historic.mhc_id).toBe(e.mhc_id);expect(after.record.historicStyleApplied).toBe(true);
  await page.screenshot({path:`test-results/${info.project.name}-historic-${family}-after.png`});
  const at=await page.evaluate(row=>{
    const w=arlingtonWalk,p=w.modules.buildings.plans().find(p=>p.row===row),f=p.walls[p.front];
    const v=w.camera.position.clone().set((f.x0+f.x1)/2,p.floor+7,-(f.y0+f.y1)/2).project(w.camera);
    return {x:(v.x+1)*innerWidth/2,y:(1-v.y)*innerHeight/2};
  },e.row);
  await page.locator('#scene').click({position:at});
  await expect(page.locator('#info .historic-reference')).toContainText(e.mhc_id);
  await page.locator('#info .historic-reference summary').click();
  await expect(page.locator('#info .historic-reference')).toContainText(e.style);
  await expect(page.locator('#info .historic-reference')).toContainText('Individual façade dimensions, layouts and present-day condition are unverified');
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
