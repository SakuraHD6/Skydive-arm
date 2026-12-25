/* Browser verification: actual motion, bounds, independent dual arms and contact grasps. */
'use strict';
const assert=require('node:assert/strict');
// Playwright is a regular Node dependency (npm install playwright); PLAYWRIGHT_CHANNEL selects the browser.
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true,...(process.env.TEST_PROXY?{proxy:{server:process.env.TEST_PROXY}}:{}),args:['--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1500,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  for(const dual of[false,true]){
   const base=process.env.PIPER_URL || 'http://127.0.0.1:8772/';
   const url=process.env.PIPER_DUAL_URL && dual ? process.env.PIPER_DUAL_URL : base;
   await page.goto(`${url}${url.includes('?')?'':dual?'?dual=1':''}`);
   await page.waitForFunction(()=>!!window.piper,null,{timeout:60000});
   assert.equal(await page.locator('.task-row .metric, #meter, #taskProgress').count(),0);
   assert.equal(await page.locator('#successBadge').isHidden(),true);
   assert.deepEqual(await page.evaluate(()=>PiperKinematics.limits.map(l=>l.map(x=>Math.round(x*180/Math.PI*100)/100))),[[-150,150],[0,179.91],[-154.53,0],[-104.97,104.97],[-69.9,69.9],[-179.91,179.91]]);
   const fingerCheck=await page.evaluate(()=>{const K=PiperKinematics,f=piper.physics.readArm(piper.getState().left?'left':'single').model,h=f.hand,local=(pose)=>K.rotate(K.conj(h.q),pose.p.map((v,i)=>v-h.p[i]));return{left:local(f.left),right:local(f.right),types:[PiperModel.bodies.link7.joints[0].type,PiperModel.bodies.link8.joints[0].type]}});
   assert.equal(await page.evaluate(()=>PiperModel.maxGap),100);
   assert(await page.evaluate(()=>{try{piper.setGripper(101);return false}catch(e){return e instanceof RangeError}}));
   assert.deepEqual(fingerCheck.types,['slide','slide']);
   assert(Math.abs(fingerCheck.left[1]+.050)<1e-5,'left finger must translate along local -Y');
   assert(Math.abs(fingerCheck.right[1]-.050)<1e-5,'right finger must translate along local +Y');
   console.log('PASS physical gripper FK symmetry',fingerCheck);
   for(const delta of[[10,0,0,0,0,0],[0,10,0,0,0,0],[0,0,10,0,0,0],[0,0,0,0,0,10],[0,0,0,5,0,0]]){
    const result=await page.evaluate(d=>{const before=piper.getState();try{piper.moveEE(d);return{before,after:piper.getState()}}catch(e){return{error:e.message}}},delta);
    assert(!result.error,`${dual} ${delta} ${result.error}`);
    const {before,after}=result;
    const axis=delta.findIndex(v=>v!==0), move=after.tcp.p.map((v,i)=>(v-before.tcp.p[i])*1000);
    if(axis<3)assert(Math.abs(move[axis]-delta[axis])<2,'TCP translation (mm) '+move);
    else {
     const [w,x,y,z]=after.tcp.q,[a,b,c,d]=before.tcp.q;
     const rotation=[x*a-w*b-y*d+z*c,y*a-w*c-z*b+x*d,z*a-w*d-x*c+y*b];
     const angle=2*Math.asin(rotation[axis-3]*Math.sign(w*a+x*b+y*c+z*d))*180/Math.PI;
     assert(Math.abs(angle-delta[axis])<1,'TCP rotation (degrees) '+angle);
    }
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
    assert((await page.evaluate(()=>piper.getState().left.gripperMm))>99,'right gripper button moved left jaw');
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
    const table=await page.evaluate(()=>PiperTasks.dualLayout().table);
    for (const [x,y] of bases) {
     assert(Math.abs(x+.005-table.pos[0])+.09<=table.size[0]/2,'mount overhangs the table');
     assert(Math.abs(y-table.pos[1])+.085<=table.size[1]/2,'mount overhangs the table');
    }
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
    piper.moveTo({p:release,q:transit});piper.setGripper(100);piper.physics.advance(800);
    return{grasp,lifted,apple:piper.physics.objectPosition(prefix+'apple'),task:piper.getState().task,other,otherBefore};
   });
   assert(result.lifted[2]>.12,'apple not lifted by contact '+JSON.stringify(result));assert(result.task.inBasket===1,'apple not in basket');
   if(dual)assert(result.other.gripperMm>99&&result.other.jointsDeg.every((v,i)=>Math.abs(v-result.otherBefore[i])<.5),'other arm moved');
   console.log('PASS actual apple grasp/lift/drop',dual,result);
   await page.screenshot({path:__dirname+(dual?'/dual-final.png':'/single-final.png')});
   // The main view must not be stretched. Project each fruit's bounding sphere with the real main-view camera and
   // compare its horizontal and vertical size in pixels; they are equal only if the camera aspect matches the canvas.
   const shape=await page.evaluate(()=>{
    const T=THREE,c=document.querySelector('#mainView'),cam=piper.view.orbit,W=c.clientWidth,H=c.clientHeight;
    const fruits=piper.getState().left?PiperTasks.dualLayout().fruits:PiperTasks.fruits;
    const px=p=>{const v=p.clone().project(cam);return[(v.x+1)/2*W,(1-v.y)/2*H];};
    const out=[];
    for(const f of fruits){const c0=new T.Vector3(...piper.physics.objectPosition(f.id));
     const dx=new T.Vector3(f.radius,0,0).applyQuaternion(cam.quaternion),dy=new T.Vector3(0,f.radius,0).applyQuaternion(cam.quaternion);
     const a=px(c0.clone().sub(dx)),b2=px(c0.clone().add(dx)),e=px(c0.clone().sub(dy)),g=px(c0.clone().add(dy));
     out.push({id:f.id,w:Math.hypot(b2[0]-a[0],b2[1]-a[1]),h:Math.hypot(g[0]-e[0],g[1]-e[1])});}
    return{aspect:cam.aspect,canvas:W/H,fruits:out};
   });
   assert(Math.abs(shape.aspect-shape.canvas)<1e-3,`main camera aspect ${shape.aspect} != canvas ${shape.canvas}: picture is stretched`);
   for(const f of shape.fruits)assert(Math.abs(f.w-f.h)/Math.max(f.w,f.h)<.02,`${f.id} is not round on screen: ${f.w.toFixed(1)} x ${f.h.toFixed(1)} px`);
   console.log('PASS main view keeps proportions',shape.aspect.toFixed(3),shape.fruits.map(f=>`${f.id} ${f.w.toFixed(0)}x${f.h.toFixed(0)}`).join(', '));
  }
  assert.deepEqual(errors,[]);console.log('PASS browser no errors');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
