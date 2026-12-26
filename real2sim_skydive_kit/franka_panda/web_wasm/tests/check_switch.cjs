/* Exercise the actual picker, cache and history. Run with a gallery URL and optional proxy. */
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const [gallery, proxy] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true,
    args:['--enable-unsafe-swiftshader'], ...(proxy ? {proxy:{server:proxy}} : {})});
  try {
    const page = await browser.newPage({viewport:{width:1366, height:830}});
    page.setDefaultTimeout(45000);
    const errors = [], packs = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.url().includes('-pack.bin?')) packs.push(r.url()); });
    await page.goto(gallery, {waitUntil:'domcontentloaded'});
    const routes = await page.locator('a.card').evaluateAll(els => els.map(el => el.href));
    const picker = page.locator('#robotSelect');
    // The browser may classify a slow proxy as 3G. Exercise each policy
    // explicitly without intercepting requests or disabling the HTTP cache.
    async function connection(effectiveType, saveData) {
      await page.evaluate(value => {
        Object.defineProperty(navigator, 'connection', {value, configurable:true});
      }, {effectiveType, saveData});
    }
    async function ready(robot) {
      await page.locator('body.ready').waitFor();
      assert.equal(await picker.inputValue(), robot);
      assert.deepEqual(errors, []);
    }
    await page.goto(routes[6], {waitUntil:'domcontentloaded'});
    await ready('piper');
    const enhanced = await picker.evaluate(el => getComputedStyle(el).appearance === 'base-select');
    if (enhanced) {
      await connection('4g', false);
      await picker.click();
      const option = id => picker.locator('option[value="'+id+'"]');
      await option('piper_dual').hover();
      await page.waitForTimeout(270);
      assert.equal(packs.length, 1, 'No download for a different layout of the same arm');
      const warmed = page.waitForResponse(r => r.url().includes('so101-pack.bin?'));
      await option('so101').hover();
      const response = await warmed;
      assert(response.ok());
      await response.finished();
      assert.equal(packs.length, 2, 'Only the targeted model is fetched');
      if (process.env.SWITCH_SHOT) await page.screenshot({path:process.env.SWITCH_SHOT});
      await option('so101').click();
      await page.waitForURL(routes[2]);
      await ready('so101');
      const bytes = await page.evaluate(() => performance.getEntriesByType('resource')
        .find(e => e.name.includes('so101-pack.bin?')).transferSize);
      assert.equal(bytes, 0, 'Re-use prefetched geometry');
      console.log('PASS targeted prefetch and cached switch');
      await page.goBack();
      await ready('piper');
    }
    await picker.selectOption('panda_dual');
    await page.waitForURL(routes[5]);
    await ready('panda_dual');
    await page.goBack();
    await ready('piper');
    assert.equal(await page.locator('.robot-picker.switching').count(), 0);
    console.log('PASS switch and back, restored correct model');
    if (enhanced) for (const [type, save] of [['4g', true], ['3g', false]]) {
      const count = packs.length;
      await connection(type, save);
      await picker.click();
      await picker.locator('option[value=xle_dual]').hover();
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
      assert.equal(packs.length, count);
      console.log('PASS no prefetch on', save ? 'data saver' : type);
    }
    await picker.selectOption('xle_dual');
    await page.waitForURL(routes[1]);
    await ready('xle_dual');
    console.log('PASS direct selection with prefetch disabled');
  } finally {await browser.close();}
})().catch(e => {console.error(e);process.exitCode=1;});
