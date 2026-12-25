/* node check_arms.cjs <arms directory URL> [optional HTTP proxy] */
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.argv[2];
const proxy = process.argv[3];
const ids = ['sawyer','so101','so101_dual','xle_dual'];
async function verify(page,id) {
  await page.setViewportSize({width:1440,height:900});
  await page.goto(base+'?robot='+id,{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>window.armLab,null,{timeout:60000});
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
      for(const a of sim.arms) report.lift.push(sim.position(a.block).z);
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
    const page=await browser.newPage();const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))errors.push(r.status()+' '+r.url());});
    for(const id of ids) await verify(page,id);
    assert.deepEqual(errors,[]);
    console.log('All four arm scenes passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
