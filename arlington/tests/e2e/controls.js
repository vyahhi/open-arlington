// Compact upstream controls live inside the Display sheet; desktop controls
// stay in the toolbar. Exercise the visible user path for either layout.
export async function chooseControl(page,selector){
  if(!await page.locator(selector).isVisible())await page.locator('#display > summary').click();
  await page.locator(selector).click();
}
