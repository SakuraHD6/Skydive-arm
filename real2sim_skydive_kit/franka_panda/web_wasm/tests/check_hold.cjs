/* Run with a gallery URL and optional HTTP proxy. Check both legacy controllers. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const [url,proxy]=process.argv.slice(2);
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader'],...(proxy?{proxy:{server:proxy}}:{})});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    const routes=await page.locator('a.card').evaluateAll(els=>els.map(a=>a.href));
    assert.equal(routes.length,8);
    async function hold(button){
      await button.hover();await page.mouse.down();await page.waitForTimeout(890);await page.mouse.up();
      await page.waitForTimeout(300);assert.equal(await page.locator('.held').count(),0);
    }
    function read(){return page.evaluate(()=>{
      const state=(window.panda||window.piper||window.skydive).getState();
      const arm=state.left||state;
      return {x:arm.tcp.positionMm?.[0]??arm.tcp.p[0]*1000,angle:arm.jointsDeg[0],other:state.right?.jointsDeg[0],gap:arm.gripperMm,
        count:Number(document.getElementById('actionCount')?.textContent)};
    });}
    for(const path of routes.slice(4)) {
      await page.goto(path,{waitUntil:'domcontentloaded',timeout:90000});
      await page.waitForFunction(()=>window.panda||window.piper||window.skydive,null,{timeout:60000});
      const name=await page.locator('#robotSelect').inputValue(),dual=name.endsWith('_dual');
      await page.waitForTimeout(500);
      if(!dual)await page.locator('[data-mm="5"]').click();
      else await page.locator('[data-step="5"]').first().click();
      const axis=page.locator(dual?'[data-motion="left-X+"]':'[aria-label="X 增加"]');
      const initial=await read();await axis.click();await page.waitForTimeout(330);const once=await read();
      const unit=once.x-initial.x;
      console.log(name,'tap',unit);
      if(!dual)assert.equal(once.count-initial.count,1,name+' single command');
      // Piper reports the loaded actuator pose and can undershoot the IK target.
      assert(name.startsWith('piper') ? unit>1 && unit<6 : Math.abs(unit-5)<1,name+' single tap');
      await hold(axis);const moved=await read();
      assert(moved.x-once.x>unit*1.5,name+' held X');
      await page.locator('#jointEye').click();
      await hold(page.locator('.joint-row button').first());
      const joint=await read();await page.waitForTimeout(400);const settled=await read();
      console.log(name,'held X',moved.x-once.x,'held J1',joint.angle-moved.angle);
      assert(joint.angle-moved.angle < -1.5,name+' held joint');
      assert(Math.abs(settled.angle-joint.angle)<.15,name+' release');
      if(dual)assert(Math.abs(joint.other-initial.other)<.2,name+' independent');
      await page.locator('#jointEye').click();
      await hold(page.locator(dual?'[data-motion="left-gap-"]':'[data-grip-delta="-5"]'));
      assert((await read()).gap<joint.gap-1.5,name+' held gripper');
      await page.locator('#btnReset').click();
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
