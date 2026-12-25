/* Run with node check_locale.cjs <gallery URL> [HTTP proxy]. */
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const [gallery, proxy] = process.argv.slice(2);
const english = '.language-switch button[lang=en]';
const chinese = '.language-switch button[lang=zh-CN]';
const viewport = {width:1440, height:900};

async function checkEnglish(page) {
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.locator(english).getAttribute('aria-pressed'), 'true');
  const leftover = await page.evaluate(() => {
    const found = new Set();
    for (const el of document.querySelectorAll('*')) {
      if (el.closest('script, style, svg, .language-switch')) continue;
      const labels = ['title','alt','aria-label','content','placeholder'].map(key => el.getAttribute(key));
      for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE) labels.push(node.data);
      if (el.id === 'shuffleTask') labels.push(getComputedStyle(el,'::after').content);
      for (const label of labels) if (label && /[\u3400-\u9fff]/.test(label)) found.add(label.trim());
    }
    return [...found];
  });
  assert.deepEqual(leftover, [], page.url() + ' untranslated ' + leftover.join(', '));
}

async function checkLayout(page) {
  for (const width of [320,360,390,768,900,960,1080,1280,1440]) {
    await page.setViewportSize({width, height:viewport.height});
    const issues = await page.evaluate(() => {
      const problems = [];
      if (document.documentElement.scrollWidth > innerWidth) problems.push('page');
      for (const el of document.querySelectorAll('nav, .top-inner, .filters, .axis-row, #bar, .language-switch, .language-track button')) {
        if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) problems.push(el.className || el.tagName);
      }
      const switchBox = document.querySelector('.language-switch').getBoundingClientRect();
      const reset = document.getElementById('btnReset');
      if (switchBox.right > innerWidth || (reset && reset.getBoundingClientRect().right > switchBox.left)) problems.push('language switch');
      return problems;
    });
    assert.deepEqual(issues, [], page.url() + ' width ' + width + ' ' + issues.join(', '));
  }
}

async function checkContinuity(page) {
  // Compare on the same JS turn so natural motion in the next frame is allowed.
  const unchanged = await page.evaluate(() => {
    const api = () => window.armLab || window.panda || window.piper || window.skydive;
    const instance = api(), canvas = document.querySelector('canvas');
    function state() {
      const lab = window.armLab;
      const physical = lab ? {order:lab.view.order, playing:lab.sim.playing,
        arms:lab.sim.arms.map(arm => [lab.sim.values(arm),lab.sim.gap(arm),arm.goal])} : api().getState();
      const inputs = [...document.querySelectorAll('select, input')].map(el => el.value);
      const pressed = [...document.querySelectorAll('main button[aria-pressed=true], main button.active')]
        .map(el => [el.id,el.dataset.cameraMode,el.dataset.frame,el.dataset.step]);
      return JSON.stringify([physical,inputs,pressed,document.body.className,document.querySelector('#actionCount')?.textContent]);
    }
    const before = state();
    for (const lang of ['zh-CN','en']) {
      document.querySelector('.language-switch [lang="'+lang+'"]').click();
      if (document.documentElement.lang !== lang || api() !== instance || canvas !== document.querySelector('canvas') || state() !== before) return false;
      if (lang === 'zh-CN' && !/[\u3400-\u9fff]/.test(document.querySelector('#instruction').textContent)) return false;
    }
    return true;
  });
  assert(unchanged, 'Simulation state changed at ' + page.url());
  await checkEnglish(page);
}

async function exercise(page, robot) {
  if (await page.locator('#demo').count()) {
    await page.locator('.claw button').first().click();
    assert.equal(await page.locator('#lastAction').textContent(), 'Close gripper');
    await page.locator('#mode button').last().click();
    await page.locator('.jogs button').first().click();
    if (robot === 'xle_dual') await page.click('#head');
    else await page.locator('.swap-btn').first().click();
    await checkContinuity(page);
    await page.click('#demo');
    await page.waitForFunction(() => document.getElementById('demo').textContent === 'Stop demo');
    await checkContinuity(page);
    await page.click('#demo');
  } else {
    if (robot === 'panda' || robot === 'panda_dual') {
      const select = robot === 'panda' ? '#sceneSelect' : '#task';
      const tasks = await page.locator(select + ' option').evaluateAll(options => options.map(o => o.value));
      for (const id of tasks) {
        await page.selectOption(select, id);
        await page.waitForFunction(id => (window.panda || window.skydive).getState().sceneId === id, id);
        await checkEnglish(page);
      }
    }
    if (robot.endsWith('_dual')) {
      await page.click('#sync');
      await page.click('[data-camera-side=left][data-camera-mode=depth]');
      await page.click('[data-motion=left-gap-]');
      await page.fill('#mm','999');
      await page.press('#mm','Tab');
      await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Step range'));
    } else {
      await page.click('[data-grip="0"]');
      await page.waitForFunction(() => document.querySelector('#lastAction').textContent === 'Close');
      await page.click('#btnSwap');
      if (robot === 'panda') await page.click('#modeDrag');
    }
    await page.click('#jointEye');
    await checkContinuity(page);
    await page.click('#jointEye');
    if (!robot.endsWith('_dual')) assert.equal(await page.locator('#mainLabel').textContent(), 'Wrist camera');
  }
  await page.click('#btnFocus');
  await checkContinuity(page);
  await page.click('#btnFocus');
  await page.click(chinese);
  assert.equal(await page.locator('#btnReset').getAttribute('title'), '重置场景');
  await page.click(english);
  await checkEnglish(page);
}

(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader'],
    ...(proxy ? {proxy:{server:proxy}} : {})});
  try {
    const page = await browser.newPage({viewport});
    page.setDefaultTimeout(45000);
    const errors = [], downloads = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('requestfailed', r => {
      const reason = r.failure()?.errorText;
      if (reason !== 'net::ERR_ABORTED') errors.push(reason + ' ' + r.url());
    });
    page.on('request', r => {if (/[-](pack|wasm)[.]bin/.test(r.url())) downloads.push(r.url());});
    page.on('response', r => {if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(r.status() + ' ' + r.url());});
    await page.goto(gallery);
    assert.equal(await page.title(), 'Skydive · 机械臂仿真');
    const routes = await page.locator('a.card').evaluateAll(cards => cards.map(c => c.href));
    assert.equal(routes.length,8);
    await page.click('.filters [value=dual]');
    await page.locator(english).press('Enter');
    await checkEnglish(page);
    assert.equal(await page.locator('a.card:visible').count(),4);
    await page.click('a[href="#controls"]');
    assert(await page.locator('#controls dd').first().isVisible());
    await checkLayout(page);
    await page.reload();
    await checkEnglish(page);
    console.log('PASS gallery, filters, keyboard, persistence and guide');
    await page.click(chinese);
    await page.locator('a.card').first().click();
    await page.click(english);
    await page.goBack();
    await checkEnglish(page);
    await page.locator('a.card').first().click();
    for (const [i, route] of routes.entries()) {
      if (i) await page.goto(route, {waitUntil:'domcontentloaded'});
      await page.locator('body.ready').waitFor().catch(async error => {
        const status = await page.locator('#loading, #busy, #renderStatus, #warning').allTextContents();
        throw new Error([route, ...errors, ...status, error.message].join(' | '));
      });
      const robot = await page.locator('#robotSelect').inputValue();
      const count = downloads.length;
      await checkEnglish(page);
      await checkLayout(page);
      await exercise(page,robot);
      assert.equal(downloads.length,count,'Language change reloaded binaries');
      console.log('PASS', robot, 'layout, labels, cameras and state');
    }
    await page.selectOption('#robotSelect','sawyer');
    await page.waitForURL(routes[0]);
    await page.locator('body.ready').waitFor();
    await page.selectOption('#mount','2');
    await page.waitForURL(/slot=2/);
    await page.locator('body.ready').waitFor();
    assert.match(await page.locator('#instruction').textContent(),/Slot 2/);
    await checkContinuity(page);
    await page.click('a.brand');
    await page.waitForURL(gallery);
    await checkEnglish(page);
    assert.deepEqual(errors,[]);
    // Delay one model with a local route and then synthesize a download error.
    const loading = await browser.newPage();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await loading.route('**/panda-pack.bin*', async route => {
      await gate;
      await route.fulfill({status:503,body:''});
    });
    try {
      await loading.goto(routes[4],{waitUntil:'domcontentloaded'});
      await loading.click(english);
      assert.equal(await loading.locator('#renderStatus').textContent(), 'Loading Franka Panda…');
      assert.equal(await loading.locator('#btnReset').isDisabled(), true);
      await checkEnglish(loading);
    } finally { release(); }
    await loading.waitForFunction(() => document.getElementById('renderStatus').textContent.includes('Could not load'));
    await checkEnglish(loading);
    await loading.click(chinese);
    assert.match(await loading.locator('#renderStatus').textContent(), /^加载失败/);
    console.log('PASS language switch while loading and after a simulated failure');
    const blocked = await browser.newPage({reducedMotion:'reduce'});
    await blocked.addInitScript(() => Object.defineProperty(window,'localStorage',{get(){throw Error('blocked');}}));
    await blocked.goto(gallery);
    await blocked.click(english);
    await checkEnglish(blocked);
    assert.equal(await blocked.locator('.language-track').evaluate(el => getComputedStyle(el,'::before').transitionDuration),'0s');
    await blocked.click(chinese);
    assert.equal(await blocked.title(),'Skydive · 机械臂仿真');
    console.log('PASS robot navigation, slot 2, storage disabled and reduced motion');
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
