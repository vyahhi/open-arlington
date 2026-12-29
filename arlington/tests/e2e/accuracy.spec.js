import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const audit=JSON.parse(readFileSync(new URL('../../../data/arlington/accuracy/report.json',import.meta.url)));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);}
test('automatic fitted roofs work across town and expose evidence without changing source height or paint',async({page},info)=>{
 const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 for(const example of [audit.examples[0],audit.examples[1]]){
  const hash=example.view.join(',');await page.goto('/arlington/walk/?view=roof&pilot=off#'+hash);await ready(page);
  const original=await page.evaluate(()=>arlingtonWalk.modules.buildings.plans().map(p=>({row:p.row,top:p.top,levels:p.levels,finish:p.look.finish,wall:p.look.wall})));
  expect(await page.evaluate(()=>arlingtonWalk.modules.buildings.plans().some(p=>p.roof.measured))).toBe(false);
  await page.goto('/arlington/walk/?view=roof#'+hash);await ready(page);
  await page.waitForFunction(id=>arlingtonWalk.modules.buildings.plans().some(p=>p.record.struct===id&&p.roof.measured),example.structure);
  const changed=await page.evaluate(()=>arlingtonWalk.modules.buildings.plans().map(p=>({row:p.row,top:p.top,levels:p.levels,finish:p.look.finish,wall:p.look.wall,measured:!!p.roof.measured,evidence:!!p.record.roofEvidence})));
  for(const p of original){const a=changed.find(a=>a.row===p.row);if(a){expect(a.top).toBeCloseTo(p.top,5);expect(a.wall).toBe(p.wall);expect(a.finish).toBe(p.finish);if(!a.measured)expect(a.levels).toBe(p.levels);else expect(a.evidence).toBe(true);}}
  await page.screenshot({path:`test-results/${info.project.name}-accuracy-${example.structure}.png`});
 }
 expect(errors).toEqual([]);expect(bad).toEqual([]);
});
test('the town-wide audit exposes coverage, filterable exceptions and rooftop comparisons',async({page})=>{
 const bad=[];page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 await page.goto('/arlington/accuracy/');await expect(page.locator('h1')).toContainText('Better roof geometry');await expect(page.locator('.facts').first()).toContainText('836');await expect(page.locator('article')).toHaveCount(8);
 await page.locator('#filter').fill(audit.records.find(r=>r.status==='withheld').structure);await expect(page.locator('tbody tr:visible')).toHaveCount(1);
 await page.locator('article').first().getByRole('link',{name:'Fitted roof · rooftops'}).click();await ready(page);expect(await page.evaluate(()=>arlingtonWalk.state.view)).toBe('roof');
 expect(bad).toEqual([]);
});
