/* Browser integration: every task, actual button actions, rendering, and responsive layout. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const out = path.join(__dirname, 'screenshots');
  fs.mkdirSync(out, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(process.env.PANDA_URL || 'http://127.0.0.1:8770/');
    await page.waitForFunction(() => window.panda?.getState().sceneId === 'block', { timeout: 60000 });
    await page.waitForTimeout(500);
    const expected = ['spatial03', 'spatial06', 'block', 'can', 'ring', 'flip_cup'];
    assert.deepEqual(await page.evaluate(() => panda.listScenes().map((t) => t.id)), expected);
    for (const id of expected) {
      await page.click('#taskChoice');
      await page.click(`#taskList button[data-id="${id}"]`);
      await page.waitForFunction((task) => panda.getState().sceneId === task, id, { timeout: 30000 });
      await page.waitForTimeout(500);
      assert.equal(await page.locator('#busyToast').evaluate((el) => el.classList.contains('show')), false);
      assert.match(await page.locator('#lastAction').textContent(), /切换/);
      await page.screenshot({ path: path.join(out, `${id}.png`) });
      console.log('PASS scene', id);
    }
    assert.deepEqual(await page.locator('#sceneSelect option').evaluateAll((nodes) => nodes.map((node) => node.value)), expected);
    await page.selectOption('#sceneSelect', 'can');
    await page.waitForFunction(() => panda.getState().sceneId === 'can', { timeout: 30000 });
    await page.selectOption('#sceneSelect', 'ring');
    await page.waitForFunction(() => panda.getState().sceneId === 'ring', { timeout: 30000 });
    console.log('PASS top-bar scene dropdown');
    await page.locator('[data-grip="0"]').click();
    await page.waitForFunction(() => panda.getState().gripperMm < 10);
    await page.locator('[data-grip="80"]').click();
    await page.waitForFunction(() => panda.getState().gripperMm > 65);
    console.log('PASS gripper buttons and physical feedback');
    await page.locator('[data-mm="10"]').click();
    const before = await page.evaluate(() => panda.getState().tcp.positionMm[2]);
    await page.getByRole('button', { name: 'Z 减少', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('actionCount').textContent === '3' || document.getElementById('warning').textContent, { timeout: 30000 });
    const after = await page.evaluate(() => ({ tcp: panda.getState().tcp, warning: document.getElementById('warning').textContent }));
    console.log('TRANSLATION_RESULT', JSON.stringify({ before, after }));
    assert.equal(after.warning, '');
    assert(after.tcp.positionMm[2] < before - 5, 'Z translation must move at least 5 mm');
    console.log('PASS Cartesian translation button');
    await page.getByRole('button', { name: 'Ry 增加', exact: true }).click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#actionCount').textContent(), '4');
    await page.click('#btnFocus');
    assert.equal(await page.locator('body').evaluate((el) => el.classList.contains('focus-mode')), true);
    await page.click('#exitFocus');
    await page.click('#btnReset');
    await page.waitForFunction(() => document.getElementById('actionCount').textContent === '0');
    await page.click('#taskChoice');
    await page.click('#taskList button[data-id="block"]');
    await page.waitForTimeout(600);
    const dimensions = await page.evaluate(() => ({
      width: mainView.width, height: mainView.height,
      cssWidth: mainView.clientWidth, cssHeight: mainView.clientHeight,
      wristWidth: wristView.width, wristHeight: wristView.height,
      imageRequests: performance.getEntriesByType('resource').filter((r) => /\.jpg|\.jpeg/.test(r.name)).length,
    }));
    assert(dimensions.width >= dimensions.cssWidth && dimensions.height >= dimensions.cssHeight);
    assert(dimensions.wristWidth >= 480 && dimensions.wristHeight > 200);
    assert.equal(dimensions.imageRequests, 0);
    console.log('PASS native-resolution WebGL, no JPEG camera path', dimensions);
    for (const width of [1440, 980, 820, 390]) {
      await page.setViewportSize({ width, height: 950 });
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `overflow ${width}`);
    }
    await page.setViewportSize({ width: 1500, height: 1000 });
    await page.screenshot({ path: path.join(out, 'console.png') });
    assert.deepEqual(errors, []);
    console.log('PASS focus, reset, responsive layout and no browser errors');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
