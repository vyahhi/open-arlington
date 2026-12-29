import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const report=JSON.parse(readFileSync(new URL('../../../data/arlington/streets/report.json',import.meta.url)));
const poles=JSON.parse(gunzipSync(readFileSync(new URL('../../../data/arlington/streets/poles.json.gz',import.meta.url)))).features;
const byPole=new Map(poles.map(f=>[f.id,f]));
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();}
test('walking uses Town widths and recorded poles, with address-oriented building fronts',async({page},info)=>{
  const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  await page.goto('/arlington/walk/');await ready(page);
  const data=await page.evaluate(()=>{
    const w=arlingtonWalk,lamps=w.modules.life.near(w.state.x,w.state.y,1000).lamps;
    const rendered=[];w.scene.traverse(o=>{if(o.userData.inventory)rendered.push(...o.userData.inventory)});
    return {roadCount:w.ctx.data.layers['city:street-profile'].filter(f=>f.tags['arlington:surface_ft']).length,
      fronts:w.modules.buildings.plans().filter(p=>p.streetEvidence).length,lamps,rendered,
      widths:w.ctx.data.streets.fitRoads(w.state.x,w.state.y,100).length};
  });
  expect(data.roadCount).toBe(683);expect(data.fronts).toBeGreaterThan(25);expect(data.lamps.length).toBeGreaterThan(10);expect(data.rendered.length).toBeGreaterThan(10);expect(data.widths).toBeGreaterThan(0);
  for(const p of [...data.lamps,...data.rendered]){const f=byPole.get(p.source??p.id);expect(f).toBeTruthy();expect(p.x).toBe(f.g[0]/10);expect(p.y).toBe(f.g[1]/10);expect(p.kind).toBe(f.p.model);}
  await page.screenshot({path:`test-results/${info.project.name}-street-pass-center.png`});
  const example=report.front_examples.find(e=>e.previous>=0);await page.goto('/arlington/walk/#'+example.view.join(','));
  await page.waitForFunction(e=>Math.abs(arlingtonWalk.state.x-e.view[0])<1&&arlingtonWalk.modules.buildings.plans().some(p=>p.row===e.row),example);await ready(page);
  const p=await page.evaluate(row=>{const p=arlingtonWalk.modules.buildings.plans().find(p=>p.row===row);return p&&{front:p.front,evidence:p.record.streetEvidence,top:p.top,recordTop:p.record.drawnTop};},example.row);
  expect(p.front).toBe(example.chosen);expect(p.evidence.address_street).toBe(example.address_street);expect(p.top).toBe(p.recordTop);
  await page.screenshot({path:`test-results/${info.project.name}-street-pass-house.png`});
  await page.locator('#display > summary').click();await page.locator('#city').uncheck();
  await page.waitForFunction(()=>!arlingtonWalk.state.city&&!arlingtonWalk.ctx.data.layers['city:street-profile']);await ready(page);
  expect(await page.evaluate(()=>arlingtonWalk.modules.life.near(arlingtonWalk.state.x,arlingtonWalk.state.y,1000).lamps.some(p=>p.recorded))).toBe(false);
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
