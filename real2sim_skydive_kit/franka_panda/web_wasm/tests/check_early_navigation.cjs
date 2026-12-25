/* Switch robots while the first scene's geometry is still downloading. */
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const [gallery, proxy] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true,
    args:['--enable-unsafe-swiftshader'], ...(proxy ? {proxy:{server:proxy}} : {})});
  try {
    const page = await browser.newPage();
    await page.goto(gallery);
    const [panda, sawyer] = await page.locator('a.card').evaluateAll(cards =>
      [cards[4].href, cards[0].href]);
    let release;
    const paused = new Promise(resolve => { release = resolve; });
    let pending = false;
    await page.route('**/panda-pack.bin*', async route => {
      pending = true;
      await paused;
      await route.abort().catch(() => {});
    });
    try {
      await page.goto(panda,{waitUntil:'domcontentloaded'});
      assert(pending && !await page.evaluate(() => !!window.panda), 'Panda must still be loading');
      await page.selectOption('#robotSelect','sawyer');
      await page.waitForURL(sawyer,{waitUntil:'commit',timeout:8000});
    } finally { release(); }
    await page.waitForFunction(() => !!window.armLab, null, {timeout:45000});
    assert.equal(await page.locator('#robotSelect').inputValue(), 'sawyer');
    console.log('PASS switched to Sawyer while Panda geometry was pending');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
