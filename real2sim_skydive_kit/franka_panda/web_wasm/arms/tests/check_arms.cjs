/* node check_arms.cjs <arms directory URL> [optional HTTP proxy] */
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.argv[2];
const proxy = process.argv[3];
const ids = ['sawyer','so101','so101_dual','xle_dual'];
async function controls(page,id,count) {
  const reset=()=>page.locator('#btnReset').click();
  const finish=()=>page.evaluate(()=>armLab.sim.advance(850));
  const snaps=()=>page.evaluate(()=>{
    const {sim}=armLab;
    return sim.arms.map(a=>({gap:sim.gap(a),x:sim.tcp(a).x,q:sim.values(a)[0],goal:a.goal}));
  });
  const panels=page.locator('#panels article');
  const original=await snaps();
  const minimum=await page.evaluate(()=>armLab.sim.config.slot===2?.0155:0);
  for(let i=0;i<count;i++) {
    const panel=panels.nth(i);
    await panel.getByRole('button',{name:'夹紧'}).click();await finish();
    const closed=await snaps();
    assert(Math.abs(closed[i].gap-minimum)<.0001,'empty finger gap '+id);
    if(count===2)assert(Math.abs(original[1-i].gap-closed[1-i].gap)<.0001);
    const slider=panel.locator('input');
    await slider.press('ArrowRight');await finish();
    assert((await snaps())[i].gap>minimum+.0003);
    await panel.getByRole('button',{name:'张开'}).click();await finish();
    assert(Math.abs((await snaps())[i].gap-original[i].gap)<.0001);
  }
  const minus=panels.first().locator('.jogs button').first();
  await minus.click();await finish();
  assert(Math.abs(original[0].x-(await snaps())[0].x-.005)<.0003,'one step per tap');
  await reset();await minus.hover();await page.mouse.down();
  await page.waitForFunction(x=>armLab.sim.tcp(armLab.sim.arms[0]).x<x-.010,original[0].x,{timeout:8000});
  await page.mouse.move(1,1);await page.mouse.up();
  const stopped=await snaps();await finish();await page.waitForTimeout(420);
  const after=await snaps();
  assert.deepEqual(stopped[0].goal,after[0].goal,'queued motion after pointerup');
  if(count===2)assert.deepEqual(after[1].goal,original[1].goal);
  await reset();await page.locator('#mode button').last().click();
  await minus.focus();await page.keyboard.down('Space');
  await page.waitForFunction(q=>armLab.sim.values(armLab.sim.arms[0])[0]<q-.13,original[0].q,{timeout:8000});
  await page.keyboard.up('Space');
  assert.equal(await page.locator('.held').count(),0);
  await minus.hover();await page.mouse.down();
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await page.mouse.up();assert.equal(await page.locator('.held').count(),0);
  await minus.hover();await page.mouse.down();
  await page.locator('#mode button').first().evaluate(button=>button.click());
  await page.mouse.up();assert.equal(await page.locator('.held').count(),0);
  await reset();await page.locator('#mode button').first().click();
  const touch=await page.context().newCDPSession(page);
  try {
    const {x,y,width,height}=await minus.boundingBox();
    const point={x:x+width/2,y:y+height/2};
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await page.waitForFunction(x=>armLab.sim.tcp(armLab.sim.arms[0]).x<x-.008,original[0].x,{timeout:8000});
    await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    assert.equal(await page.locator('.held').count(),0);
  } finally {await touch.detach();}
  await reset();
  // Use only the visible motion and gripper controls for the manual lift.
  await page.locator('#distance button').last().click();
  const down=panels.first().getByRole('button',{name:'Z 减少',exact:true});
  const up=panels.first().getByRole('button',{name:'Z 增加',exact:true});
  const steps=id==='sawyer'?7:4;
  for(let j=0;j<steps;j++){await down.click();await finish();}
  await panels.first().getByRole('button',{name:'夹紧'}).click();await finish();
  for(let j=0;j<steps;j++){await up.click();await finish();}
  const lifted=await page.evaluate(()=>{const {sim}=armLab;return sim.position(sim.arms[0].block).z;});
  assert(lifted>.08,id+' button grasp '+lifted);
  await panels.first().getByRole('button',{name:'张开'}).click();await finish();
  assert(await page.evaluate(()=>{const {sim}=armLab;return Math.abs(sim.position(sim.arms[0].block).z-sim.config.size)<.002;}));
  await reset();console.log(id,'button lift',lifted,'held travel mm',1000*(original[0].x-after[0].x));
}
async function verify(page,id,slot=1) {
  await page.setViewportSize({width:1440,height:900});
  if (slot===2) {
    await Promise.all([page.waitForURL(/slot=2/),page.selectOption('#mount','2')]);
  } else await page.goto(base+'?robot='+id,{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>window.armLab,null,{timeout:60000});
  if(id==='sawyer') {
    assert.equal(await page.locator('#mount').inputValue(),String(slot));
    const gap=await page.evaluate(()=>armLab.sim.gap(armLab.sim.arms[0]));
    assert(Math.abs(gap-(slot===2?.057166:.038166))<.00001);
  }
  const count=id.endsWith('_dual')?2:1;
  assert.equal(await page.locator('#robotSelect').inputValue(),id);
  assert.equal(await page.locator('#robotSelect option').count(),8);
  assert.equal(await page.locator('canvas').count(),1+count);
  assert.equal(await page.locator('#meter,#taskProgress').count(),0);
  const results=await page.evaluate(()=>{
    const {sim}=armLab;
    const report={jogs:[],lift:[],error:[],independent:true,placed:[],touch:[]};
    for(const a of sim.arms) {
      const axes=a.joints.length===7?6:5;
      for(let i=0;i<axes;i++) {
        sim.reset();const before=sim.tcp(a);
        const allowed=sim.jog(a,i,i<3?.005:Math.PI/180);
        sim.advance(520);
        const dx=sim.tcp(a).sub(before).toArray();
        report.jogs.push(allowed && (i>=3 ? Math.hypot(...dx)<.001 : Math.abs(dx[i]-.005)<.0005));
        for(const other of sim.arms) if(a!==other) {
          const q=sim.values(other);
          if(other.poses.ready.some((v,j)=>Math.abs(v-q[j])>.0001)) report.independent=false;
        }
      }
      sim.reset();sim.joint(a,0,a.limits[0][1]+.1);
      if(a.goal[0]!==a.limits[0][1]) throw Error('joint clamp');
      sim.reset();sim.grip(a,true);sim.advance(600);
      if(Math.abs(sim.values(a).at(-1)-a.closed.at(-1))>.003) throw Error('gripper');
      if(Math.abs(sim.gap(a)-(sim.config.slot===2?.0155:0))>.0001)throw Error('empty gap');
      // Independent manual motion also needs to lift a free block without playback.
      sim.reset();
      const travel=sim.config.robot==='sawyer' ? .14 : .083;
      if(!sim.jog(a,2,-travel)) throw Error('approach');
      sim.advance(900);sim.grip(a,true);sim.advance(500);
      if(!sim.jog(a,2,travel)) throw Error('retract');
      sim.advance(950);
      if(sim.position(a.block).z<.08) throw Error('manual grasp');
    }
    for(let pass=0;pass<2;pass++) {
      sim.demo();sim.advance(2800);
      for(const a of sim.arms) {
        report.lift.push(sim.position(a.block).z);
        if(Math.abs(sim.gap(a)-2*sim.config.size)>.001)throw Error('loaded gap');
      }
      report.touch.push(sim.contacts);
      sim.advance(5400);
      report.placed.push(sim.success()&&!sim.playing);
      for(const a of sim.arms) {
        const p=sim.position(a.block);
        report.error.push(Math.hypot(p.x-a.goalPoint[0],p.y-a.goalPoint[1]));
        if(!sim.values(a).every(Number.isFinite)) throw Error('invalid state');
      }
    }
    sim.reset();return report;
  });
  console.log(id, JSON.stringify(results));
  assert(results.jogs.every(Boolean)&&results.independent);
  assert(results.placed.every(Boolean)&&results.lift.every(x=>x>.08)&&results.error.every(x=>x<.003));
  assert(results.touch.every(x=>x>=count*2));
  await controls(page,id,count);
  await page.locator('#mode button').last().click();
  assert.equal(await page.locator('.jogs span').count(),(id==='sawyer'?7:5)*count);
  await page.locator('.jogs button').first().click();
  await page.locator('#btnReset').click();
  await page.locator('#mode button').first().click();
  await page.locator('#demo').click();
  await page.waitForFunction(()=>armLab.sim.playing);
  await page.locator('#btnReset').click();
  assert(!await page.evaluate(()=>armLab.sim.playing));
  for(const button of await page.locator('.swap-btn').all()) {
    await button.click();assert((await page.evaluate(()=>armLab.view.order[0])).endsWith('wrist'));await button.click();
  }
  await page.locator('#overhead').click();
  if(count===1)await page.locator('#sideView').click();
  await page.locator('#recenter').click();
  if(id==='xle_dual') {
    await page.locator('#head').click();assert.equal(await page.evaluate(()=>armLab.view.order[0]),'head');
    await page.locator('#wide').click();assert.equal(await page.evaluate(()=>armLab.view.order[0]),'main');
    await page.locator('#recenter').click();
  }
  for(const width of [1280,768,390,360]) {
    await page.setViewportSize({width,height:820});
    await page.waitForTimeout(120);
    const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('canvas')].every(c=>c.clientWidth>100&&c.clientHeight>80));
    assert(fits,id+' width '+width);
  }
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true,
    args:['--enable-unsafe-swiftshader'],...(proxy?{proxy:{server:proxy}}:{})});
  try {
    const page=await browser.newPage({hasTouch:true});const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))errors.push(r.status()+' '+r.url());});
    for(const id of ids) {
      await verify(page,id);
      if(id==='sawyer')await verify(page,id,2);
    }
    assert.deepEqual(errors,[]);
    console.log('All four arm scenes passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
