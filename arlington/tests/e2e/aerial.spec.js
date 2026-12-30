import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {aerialShrubSupported} from '../../aerial/profile.mjs';
const report=JSON.parse(readFileSync(new URL('../../../data/arlington/aerial/report.json',import.meta.url)));
const drives=JSON.parse(gunzipSync(readFileSync(new URL('../../../data/arlington/aerial/driveways.json.gz',import.meta.url)))).features;
async function ready(page){await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);await expect(page.locator('#cover')).toBeHidden();}
test('2025 aerial paving reaches the Medford ground without changing buildings, trees or walking routes',async({page},info)=>{
  const e=report.examples.find(e=>e.kind==='driveway'),errors=[],bad=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  const snapshot=()=>{
    const w=arlingtonWalk,d=w.ctx.data;
    return {roads:d.streets.paths,ped:d.pedPaths,trees:d.trees,
      buildings:w.modules.buildings.plans().map(p=>({row:p.row,rings:p.rings,top:p.top,floor:p.floor,roof:p.roof})).sort((a,b)=>a.row-b.row),
      drives:d.streets.drives,paths:d.streets.footpaths,shrubs:w.modules.green.stats()?.shrubs};
  };
  await page.goto('/arlington/walk/?aerial=off#'+e.view.join(','));await ready(page);
  const before=await page.evaluate(snapshot);expect(before.drives.length).toBe(0);
  await page.screenshot({path:`test-results/${info.project.name}-aerial-before.png`});
  await page.reload();await ready(page);await expect(page).toHaveURL(/aerial=off/);
  await page.goto('/arlington/walk/#'+e.view.join(','));await ready(page);
  const after=await page.evaluate(snapshot);
  expect(after.drives.length).toBe(report.driveway_candidates);expect(after.paths.length-before.paths.length).toBe(report.path_candidates);
  expect(after.drives).toEqual(drives.map(f=>f.g));
  for(const key of ['roads','ped','trees','buildings'])expect(after[key]).toEqual(before[key]);
  const audit=await page.evaluate(()=>{
    const w=arlingtonWalk,d=w.ctx.data,shrubs=[],labels=[];
    w.scene.traverse(o=>{if(o.userData.aerialShrubs)shrubs.push(...o.userData.aerialShrubs);if(o.name==='Roads and driveways')labels.push(o.userData.illustration)});
    return {support:d.aerialSupport,shrubs,labels};
  });
  expect(audit.support.method).toBe(report.method);expect(audit.labels.join(' ')).toContain('2025 MassGIS RGB-IR');
  for(const s of audit.shrubs)expect(aerialShrubSupported(audit.support,s.x,s.y,s.radius)).toBe(true);
  expect(after.shrubs).toBeLessThanOrEqual(before.shrubs);
  await page.screenshot({path:`test-results/${info.project.name}-aerial-after.png`});
  await expect(page.locator('#sources')).toContainText('2025 aerial ground / vegetation');
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
