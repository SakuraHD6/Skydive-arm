/* Check the production gallery routes, keyboard-selectable menus and live TaskKit state. */
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const [gallery,proxy]=process.argv.slice(2);
const choices={sawyer:['drawer','button'],so101:['push_t'],so101_dual:['reach_dual'],
  xle_dual:['digits','reach_dual'],piper:['sort'],piper_dual:['sort'],panda:['flip_cup'],panda_dual:['rack_plates']};
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader'],...(proxy?{proxy:{server:proxy}}:{})});
  try {
    const page=await browser.newPage({viewport:{width:1366,height:830}}),errors=[];
    page.setDefaultTimeout(45000);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))errors.push(r.status()+' '+r.url());});
    await page.goto(gallery,{waitUntil:'domcontentloaded',timeout:90000});
    const routes=await page.locator('a.card').evaluateAll(nodes=>nodes.map(a=>a.href));
    assert.equal(routes.length,8);
    const visited=[];
    for(const url of routes){
      await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
      await page.locator('body.ready').waitFor();
      const robot=await page.locator('#robotSelect').inputValue();
      visited.push(robot);
      const select=page.locator('#sceneSelect, select#task').first();
      for(const id of choices[robot]){
        const label=robot+'-'+id;
        assert((await select.locator('option').evaluateAll(opts=>opts.map(o=>o.value))).includes(id),label);
        await select.selectOption(id);
        // A task can navigate to a new document before its body has been parsed.
        await page.waitForFunction(id=>document.body?.classList.contains('ready') &&
          (window.armLab?.sim.challenge?.id || (window.panda||window.skydive||window.piper)?.getState().sceneId)===id,id);
        assert.equal(await select.inputValue(),id);
        assert(await page.locator('#successBadge').isHidden());
        for(const [width,lang] of [[1366,'zh-CN'],[360,'en']]){
          await page.setViewportSize({width,height:830});
          await page.click('.language-switch [lang="'+lang+'"]');
          await page.waitForTimeout(225);
          const state=await page.evaluate(()=>({title:document.querySelector('#taskTitle').textContent,
            hint:document.querySelector('#instruction').textContent,
            overflow:document.documentElement.scrollWidth>innerWidth,
            text:document.body.innerText.replace(/中文/g,'')}));
          assert(state.title && state.hint && !state.overflow, label+' '+JSON.stringify(state));
          if(lang==='en')assert(!/[㐀-鿿]/.test(state.text),state.text);
          if(process.env.TASK_SHOTS)await page.screenshot({path:process.env.TASK_SHOTS+'/'+label+'-'+width+'.png'});
        }
        await page.setViewportSize({width:1366,height:830});
        if(id==='flip_cup'){
          const tilt=await page.evaluate(()=>{
            panda.moveEE([0,80,0,0,0,0]);
            panda.setGripper(0);
            panda.moveEE([0,0,140,0,0,0]);
            for(let i=0;i<6;i++)panda.moveEE([0,0,0,0,0,-30],'tool');
            panda.moveEE([0,0,-140,0,0,0]);
            panda.setGripper(80);
            panda.moveEE([0,-80,0,0,0,0]);
            return panda.getState().task.tiltDeg;
          });
          assert(tilt<5,'cup tilt '+tilt);
        }
        if(id==='rack_plates'){
          const result=await page.evaluate(()=>{
            const pair=(x,y,z)=>skydive.step({left:{ee:[-x,y,z,0,0,0]},right:{ee:[x,y,z,0,0,0]}});
            const grip=g=>skydive.step(Object.fromEntries(['left','right'].map(side=>
              [side,{gripper:g-skydive.getState()[side].gripperMm}])));
            pair(18,-130,0);pair(0,0,-102);grip(0);pair(0,0,116);
            pair(-51,248,0);pair(0,0,-97);grip(80);pair(0,0,100);
            return skydive.getState().task;
          });
          assert.deepEqual(result.seated,[true,true]);
        }
        if(await page.locator('#demo').count()){
          await page.click('#demo');
          await page.evaluate(()=>armLab.sim.advance(26000));
        }
        if(id==='sort'){
          const counts=await page.evaluate(()=>{
            const dual=!!piper.getState().left;
            const release=dual?{banana:[.278,-.21,.14],apple:[.41,-.25,.145],orange:[.41,-.194,.145],peach:[.41,-.14,.145]}:
              {banana:[.285,.265,.140],apple:[.26,-.28,.145],orange:[.319,-.28,.145]};
            const counts=[];
            for(const side of dual?['left','right']:['single']){
              piper.selectArm(side);
              const sign=side==='right'?-1:1;
              const move=(x,y,z,q=[.258819,0,.965926,0])=>piper.moveTo({p:[x,y*sign,z],q});
              for(const [kind,[u,v,h]] of Object.entries(release)){
                const fruit=(dual?PiperTasks.dual:PiperTasks).fruits.find(f=>f.id===kind),[x,y]=fruit.pos;
                move(x,y,.16);move(x,y,fruit.radius+.03,[0,0,1,0]);piper.setGripper(0);
                move(x,y,.20);move(u,v,.18);move(u,v,h);piper.setGripper(100);
                piper.physics.advance(1100);move(u,v,.18);counts.push(piper.getState().task.inBasket);
              }
            }
            return counts;
          });
          assert.deepEqual(counts,robot==='piper'?[1,2,3]:[1,2,3,4,5,6,7,8]);
        }
        await page.locator('#successBadge').waitFor({state:'visible'});
        await page.click('#btnReset');
        await page.locator('#successBadge').waitFor({state:'hidden'});
        await page.click('.language-switch [lang="zh-CN"]');
        assert.deepEqual(errors,[]);
        console.log('PASS',label);
      }
    }
    assert.deepEqual(visited.sort(),Object.keys(choices).sort());
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
