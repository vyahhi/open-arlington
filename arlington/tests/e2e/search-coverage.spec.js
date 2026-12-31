import {test,expect} from '@playwright/test';

async function ready(page){
  await page.waitForFunction(()=>window.arlingtonWalk?.ready&&arlingtonWalk.stats().settled&&!arlingtonWalk.covered);
  await expect(page.locator('#cover')).toBeHidden();await expect(page.locator('#hold')).toHaveCount(0);
}

test('broader education, health, fitness and business names work in Walk and Atlas',async({page},info)=>{
  const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
  const queries=[['kumon arlington','Kumon Math and Reading Center of Arlington'],
    ['morningside music arlington','Morningside Music Studio'],['crossfit accolade arlington','CrossFit Accolade'],
    ['minasian becker arlington','Minasian Becker Llc'],['japanese language school','Japanese Language School of Greater Boston'],
    ['arlington heights nursery school','Arlington Heights Nursery School'],['rsm arlington','Russian School of Mathematics (RSM)']];
  await page.goto('/arlington/walk/');await ready(page);
  for(const [query,name]of queries){
    await page.locator('#search').fill(query);await expect(page.locator('#results button').first()).toContainText(name);
  }
  await page.locator('#search').fill('kumon arlington');
  await expect(page.locator('#results button').first()).toContainText('1351 Massachusetts Avenue');
  await page.locator('#results button').first().click();await ready(page);
  expect(await page.evaluate(()=>!!arlingtonWalk.inside(arlingtonWalk.state.x,arlingtonWalk.state.y))).toBe(false);
  await page.screenshot({path:`test-results/${info.project.name}-coverage-kumon.png`});
  await page.goto('/arlington/atlas.html');await expect(page.locator('#loading')).toBeHidden();
  for(const [query,name]of queries){
    await page.locator('#q').fill(query);await expect(page.locator('#list button').first()).toContainText(name);
  }
  await page.locator('#q').fill('menotomy preschool');
  await expect(page.locator('#list button').first()).toContainText('12 Mill Brook Drive');
  await page.locator('#list button').first().click();
  await expect(page.locator('#details')).toContainText('Menotomy Preschool');
  await expect(page.locator('#details')).toContainText('unique tax-parcel link is unavailable');
  await expect(page.locator('#details a').filter({hasText:'Open in the Walk'})).toHaveAttribute('href',/walk\/#to=/);
  await expect(page).toHaveURL(/#place=school%2F00100038/);
  await page.reload();await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#details')).toContainText('Menotomy Preschool');
  await page.screenshot({path:`test-results/${info.project.name}-coverage-point-only.png`});
  expect(errors).toEqual([]);expect(bad).toEqual([]);
});
