/* Browser verification: actual motion, bounds, independent dual arms and contact grasps. */
'use strict';
const assert=require('node:assert/strict');
// Playwright is a regular Node dependency (npm install playwright); PLAYWRIGHT_CHANNEL selects the browser.
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1500,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  for(const dual of[false,true]){
   const base=process.env.PIPER_URL || 'http://127.0.0.1:8772/';
   const url=process.env.PIPER_DUAL_URL && dual ? process.env.PIPER_DUAL_URL : base;
   await page.goto(`${url}${url.includes('?')?'':dual?'?dual=1':''}`);
   await page.waitForFunction(()=>!!window.piper,null,{timeout:60000});
   assert.deepEqual(await page.evaluate(()=>PiperKinematics.limits.map(l=>l.map(x=>Math.round(x*180/Math.PI*100)/100))),[[-150,150],[0,179.91],[-154.53,0],[-104.97,104.97],[-69.9,69.9],[-179.91,179.91]]);
   const fingerCheck=await page.evaluate(()=>{const K=PiperKinematics,f=piper.physics.readArm(location.search?'left':'single').model,h=f.hand,local=(pose)=>K.rotate(K.conj(h.q),pose.p.map((v,i)=>v-h.p[i]));return{left:local(f.left),right:local(f.right),types:[PiperModel.bodies.link7.joints[0].type,PiperModel.bodies.link8.joints[0].type]}});
   assert.deepEqual(fingerCheck.types,['slide','slide']);
   assert(Math.abs(fingerCheck.left[1]+.035)<1e-6,'left finger must translate along local -Y');
   assert(Math.abs(fingerCheck.right[1]-.035)<1e-6,'right finger must translate along local +Y');
   console.log('PASS physical gripper FK symmetry',fingerCheck);
   for(const delta of[[10,0,0,0,0,0],[0,10,0,0,0,0],[0,0,10,0,0,0],[0,0,0,0,0,10],[0,0,0,5,0,0]]){
    const result=await page.evaluate(d=>{const before=piper.getState();try{piper.moveEE(d);return{before,after:piper.getState()}}catch(e){return{error:e.message}}},delta);
    assert(!result.error,`${dual} ${delta} ${result.error}`);
    assert(Math.hypot(...result.after.tcp.p.map((v,i)=>v-result.before.tcp.p[i]))>.0001,'TCP did not move');
    console.log('PASS increment',dual,delta);
   }
   assert(await page.evaluate(()=>{try{piper.setJoints([0,0,0,0,90,0]);return false}catch(e){return e.message.includes('限位')}}));
   if(dual){
    await page.evaluate(()=>piper.reset());await page.waitForTimeout(300);
    const home=await page.evaluate(()=>piper.getState());
    await page.locator('[data-motion="right-X+"]').click();
    await page.waitForFunction(x=>piper.getState().right.tcp.p[0]>x+.001,home.right.tcp.p[0]);
    await page.waitForTimeout(300);
    const moved=await page.evaluate(()=>piper.getState());
    assert(moved.right.tcp.p[0]>home.right.tcp.p[0]+.001,'right arm button did not move right TCP');
    assert(Math.hypot(...moved.left.tcp.p.map((v,i)=>v-home.left.tcp.p[i]))<.001,'right button moved left arm');
    await page.locator('[data-motion="right-close"]').click();
    await page.waitForFunction(()=>piper.getState().right.gripperMm<1);
    assert((await page.evaluate(()=>piper.getState().left.gripperMm))>65,'right gripper button moved left jaw');
    console.log('PASS simultaneous right-arm UI controls and independent grippers');
    const sizes=await page.evaluate(()=>['leftWrist','rightWrist'].map(id=>{const e=document.getElementById(id);return{css:e.clientWidth,pixels:e.width,hidden:!e.parentElement.offsetParent}}));
    assert(sizes.every(s=>s.css>300&&s.pixels>=480&&!s.hidden),'wrist cameras are not usable stacked panels');
    for(const arm of['left','right']){
     const rgb=await page.locator('#'+arm+'Wrist').evaluate(e=>e.toDataURL());
     await page.locator(`[data-camera-side="${arm}"][data-camera-mode="depth"]`).click();
     await page.waitForTimeout(100);
     const depth=await page.locator('#'+arm+'Wrist').evaluate(e=>e.toDataURL());
     assert.notEqual(rgb,depth,`${arm} depth view did not change the rendered image`);
     await page.locator(`[data-camera-side="${arm}"][data-camera-mode="rgb"]`).click();
    }
    console.log('PASS independent RGB/depth for both wrist cameras');
    await page.evaluate(()=>{if(window.piper.getState().left)piper.selectArm('left');piper.reset();});
    const bases=await page.evaluate(()=>['left','right'].map(s=>piper.physics.readArm(s).model.base.p));
    assert(bases.every(p=>Math.abs(p[0]+.17)<1e-8&&Math.abs(p[2])<1e-8),'arms are not fixed at the rear workbench edge');
   }
   await page.evaluate(()=>piper.reset());
   const result=await page.evaluate(()=>{
    const down=[0,0,1,0],transit=[.258819,0,.965926,0],dual=!!piper.getState().left,prefix=dual?'L_':'',fruit=dual?PiperTasks.dual.fruits[0]:PiperTasks.fruits[0],[x,y]=fruit.pos;
    const otherBefore=dual?piper.getState().right.jointsDeg:null;
    piper.moveTo({p:[x,y,.16],q:transit});piper.moveTo({p:[x,y,.055],q:down});piper.setGripper(0);
    const grasp=piper.physics.objectPosition(prefix+'apple');piper.moveTo({p:[x,y,.20],q:transit});const lifted=piper.physics.objectPosition(prefix+'apple');
    const other=dual?piper.selectArm('right'):null;
    if(dual)piper.selectArm('left');
    const release=dual?PiperTasks.dualLayout().release:[.30,.26,.20];
    piper.moveTo({p:release,q:transit});piper.setGripper(70);piper.physics.advance(800);
    return{grasp,lifted,apple:piper.physics.objectPosition(prefix+'apple'),task:piper.getState().task,other,otherBefore};
   });
   assert(result.lifted[2]>.12,'apple not lifted by contact '+JSON.stringify(result));assert(result.task.inBasket===1,'apple not in basket');
   if(dual)assert(result.other.gripperMm>65&&result.other.jointsDeg.every((v,i)=>Math.abs(v-result.otherBefore[i])<.5),'other arm moved');
   console.log('PASS actual apple grasp/lift/drop',dual,result);
   await page.screenshot({path:__dirname+(dual?'/dual-final.png':'/single-final.png')});
  }
  assert.deepEqual(errors,[]);console.log('PASS browser no errors');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
