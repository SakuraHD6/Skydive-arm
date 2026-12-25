/* Browser test: read pot poses from the renderer after stepping the real dual simulation. */
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const [url,proxy]=process.argv.slice(2);
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader'],...(proxy?{proxy:{server:proxy}}:{})});
  try {
    const page=await browser.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{timeout:90000});
    await page.waitForFunction(()=>window.skydive,null,{timeout:60000});
    const result=await page.evaluate(()=>{
      const build=window.buildDualPhysics;
      let pot,world;
      window.buildDualPhysics=(mj,config)=>{
        pot=config.props.find(p=>p.id==='pot').node;
        world=build(mj,config);
        return world;
      };
      try { skydive.selectScene('lift_pot'); } finally { window.buildDualPhysics=build; }
      const state=()=>{
        world.paint();
        const {left,right}=skydive.getState();
        return {z:pot.position.z,tilt:Math.hypot(pot.quaternion.x,pot.quaternion.y),gaps:[left.gripperMm,right.gripperMm],tcp:left.tcp.positionMm};
      };
      const atRest=state();
      const both=fn=>skydive.step(Object.fromEntries(['left','right'].map(side=>[side,fn(skydive.getState()[side],side)])));
      both(({tcp},side)=>({ee:[(side==='left'?-200:200)-tcp.positionMm[0],-tcp.positionMm[1],100-tcp.positionMm[2],0,0,0]}));
      const ready=state();
      both(arm=>({gripper:-arm.gripperMm}));
      const grasp=state();
      both(()=>({ee:[0,0,110,0,0,0]}));
      const lift=state();
      world.advance(Math.round(2/world.dt));
      const held=state();
      both(arm=>({gripper:80-arm.gripperMm}));
      world.advance(Math.round(1/world.dt));
      const released=state();
      skydive.selectScene('stack_blocks_two');
      return {atRest,ready,grasp,lift,held,released,next:skydive.getState().sceneId};
    });
    console.log(result);
    assert(result.grasp.gaps.every(g=>g>30 && g<40));
    assert(result.lift.z-result.atRest.z>.08 && result.held.z-result.atRest.z>.08);
    assert(result.held.tilt<.05);
    assert(Math.abs(result.released.z-result.atRest.z)<.005);
    assert.equal(result.next,'stack_blocks_two');
    assert.deepEqual(errors,[]);
    console.log('PASS Panda dual lift, hold and release');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
