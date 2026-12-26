'use strict';
(async function() {
  const ui=ArmStudio.ui;
  const $=id=>document.getElementById(id);
  const requested=new URLSearchParams(location.search).get('robot');
  const key=Object.hasOwn(ArmStudio.additions,requested)?requested:'sawyer';
  const dual=key.endsWith('_dual'), xle=key==='xle_dual';
  if (!$('robotSelect')) ArmStudio.header(key,$('sceneSelect'));
  const task=TaskKit.selected(key);
  const picker=$('sceneSelect');
  for(const t of TaskKit.available(key))picker.add(new Option(t.title,t.id));
  picker.value=task?.id||'block';
  picker.onchange=()=>TaskKit.switchTo(picker.value);
  ui.refresh(picker);
  const title=ArmStudio.additions[key];
  ui.text(document.querySelector('title'), 'Skydive · '+title);
  ui.text($('instruction'), (xle?'底盘已固定。':'')+(dual?'左右臂分别将积木放到同色标记内。':'夹起积木，放到桌面的绿色标记内。'));
  ui.text($('loading'), '正在加载 '+title+'…');
  const status=text=>{ui.text($('lastAction'), text);};
  const feeds=document.querySelector('.feeds');
  const slot2=!task && key==='sawyer' && new URLSearchParams(location.search).get('slot')==='2';
  const modelKey=slot2?'sawyer_slot2':key;
  const version=new URL(document.currentScript.src).search;
  for (const side of dual?['left','right']:['left']) {
    feeds.insertAdjacentHTML('beforeend','<div class="feed '+side+'"><canvas aria-label="腕部相机"></canvas>'+
      '<span class="badge"><b></b><span></span></span><button class="swap-btn" title="与主画面交换" aria-label="与主画面交换">'+
      '<svg viewBox="0 0 24 24"><path d="M3 8h18l-4-4M21 16H3l4 4"/></svg></button></div>');
  }
  if(!dual) {
    const rows=['夹爪',({button:'按钮',drawer:'把手',push_t:'方块'})[task?.id]||'积木','目标'].map(name=>'<tr><td>'+name+'</td><td></td><td></td><td></td></tr>');
    feeds.insertAdjacentHTML('beforeend','<section class="telemetry panel"><h2>'+ArmStudio.icon('target')+
      '工作台坐标 <small>mm</small></h2><table><thead><tr><th>位置</th><th>X</th><th>Y</th><th>Z</th></tr></thead>'+
      '<tbody>'+rows.join('')+'</tbody></table></section>');
  }
  const positions=feeds.querySelectorAll('tbody td:not(:first-child)');
  ui.refresh(feeds);
  async function resource(path, method) {
    const response=await fetch('models/'+path+version);
    if (!response.ok) throw Error('模型资源加载失败 '+path);
    return response[method]();
  }
  // Cached HTML from the previous release still uses separate model files.
  async function loadScene() {
    if (window.armDownloads) {
      const mj=await loadPhysicsEngine();
      const {library,buffer,scenes}=window.armModels;
      return [mj,scenes[modelKey].xml,scenes[modelKey].config,library,buffer];
    }
    const base=key.replace('_dual','');
    return Promise.all([loadPhysicsEngine(),resource(modelKey+'.xml','text'),
      resource(modelKey+'.scene.json','json'),resource(base+'.json','json'),resource(base+'.bin','arrayBuffer')]);
  }
  const [mj,xml,config,library,bytes]=await loadScene();
  if (config.slot && !task) {
    const selector=$('mount');
    selector.hidden=false;
    selector.value=String(config.slot);
    selector.onchange=()=>{
      const url=new URL(location.href);
      url.searchParams.set('slot',selector.value);
      location.assign(url);
    };
    ui.text($('instruction'), slot2?'第二槽最小间距 15.5 mm，抓取 48 mm 积木。':'第一槽可完全闭合，抓取 32 mm 积木。');
  }
  if(task){
    ui.text($('taskTitle'),task.title);
    ui.text($('instruction'),task.instruction);
    ui.text($('demo'),'演示任务');
    ui.attr($('demo'),'title','从初始位置演示当前任务');
  }
  const sim=createArmSimulation(mj,xml,config,task);
  const view=createArmView(sim,library,bytes,[...feeds.querySelectorAll('canvas')]);
  const names={main:'主视角',head:'头部视角',Lwrist:'左腕相机',Rwrist:'右腕相机',wrist:'腕部相机'};
  function labels() {
    feeds.querySelectorAll('.badge').forEach((badge,i)=>{
      const name=view.order[i], side=dual&&name.endsWith('wrist')&&i>0;
      ui.text(badge.querySelector('b'),side?name[0]:names[name]);
      if(i) ui.text(badge.querySelector('span'),side?names[name]:'');
      badge.closest('.feed').classList.toggle('right',name==='Rwrist');
    });
    ui.text($('head'), view.order.includes('head')?'主视角':'头部视角');
  }
  labels();
  document.querySelectorAll('.swap-btn').forEach((b,i)=>b.onclick=()=>{view.swap(i+1);labels();});
  $('wide').hidden=$('head').hidden=!xle;
  $('sideView').hidden=dual;
  $('overhead').onclick=()=>{view.overhead();labels();};
  $('sideView').onclick=()=>{view.sideView();labels();};
  $('wide').onclick=()=>{view.wide();labels();};
  $('head').onclick=()=>{view.toggleHead();labels();};
  $('recenter').onclick=()=>{view.recenter();labels();};
  $('fullscreen').onclick=async()=>{
    try { if(document.fullscreenElement) await document.exitFullscreen(); else await $('viewport').requestFullscreen(); }
    catch {status('浏览器未允许全屏');}
  };
  $('btnFocus').onclick=()=>{releaseAll();ArmStudio.toggleLabel($('btnFocus'),document.body.classList.toggle('focus-mode'));};
  let joints=false, refresh=0, wasPlaying=false, settled=0;
  function wake(text) {status(text);refresh=1300;}
  function stop() {releaseAll();sim.hold();wake('已保持当前姿态');}
  if ($('btnHold')) $('btnHold').onclick=stop;
  $('btnReset').onclick=()=>{releaseAll();sim.reset();settled=0;wake('场景已重置');};
  $('demo').disabled=false;
  $('demo').onclick=()=>{
    releaseAll();
    if (sim.playing) stop();
    else {sim.demo();settled=0;wake('演示中，随时可接管');}
  };
  const degrees=180/Math.PI;
  const mm=p=>p.map(v=>Math.round(v*1000));
  const increment=id=>Number($(id).querySelector('button.active').textContent);
  const {bind:bindJog,release,releaseAll}=ArmStudio.jogControls({
    ready:arm=>!arm.motion,interval:0,
    stop:arm=>{sim.stopJog(arm);wake('已停止移动');}
  });
  function panels() {
    releaseAll();
    $('panels').replaceChildren();
    for (const arm of sim.arms) {
      const right=arm.side==='R', n=arm.joints.length;
      const labels=joints?arm.joints.map((_,i)=>'J'+(i+1)):['X','Y','Z',...(n===7?['Rx','Ry','Rz']:['俯仰','滚转'])];
      const panel=document.createElement('article');panel.className='panel '+(right?'right':'left');
      const caption=dual?'<b>'+arm.side+'</b>'+(right?'右臂':'左臂'):ArmStudio.icon('sliders')+'单臂控制';
      panel.innerHTML='<header><h2>'+caption+'</h2><small></small><div class="claw"><output title="指垫实际间距"></output><button>夹紧</button>'+
        '<input type="range" min="0" max="100" aria-label="'+(dual?(right?'右臂':'左臂'):'')+'夹爪目标开度百分比"><button>张开</button></div></header><div class="jogs"></div>';
      const slider=panel.querySelector('input');
      slider.oninput=()=>{
        release(arm);if(sim.playing)sim.hold();
        sim.setOpening(arm,slider.valueAsNumber/100);wake('目标开度 '+slider.value+'%');
      };
      panel.querySelectorAll('.claw button').forEach((b,i)=>b.onclick=()=>{
        release(arm);
        if(sim.playing)sim.hold();sim.grip(arm,i===0);wake(i===0?'夹紧夹爪':'张开夹爪');
      });
      const row=panel.querySelector('.jogs');
      labels.forEach((label,i)=>{
        const cell=document.createElement('div');
        cell.innerHTML='<button aria-label="'+label+' 减少">−</button><span>'+label+'</span><button aria-label="'+label+' 增加">+</button>';
        cell.querySelectorAll('button').forEach((b,k)=>bindJog(b,arm,repeating=>{
          if (sim.playing) sim.hold();
          const sign=k?1:-1, angle=joints||i>=3;
          const amount=increment(angle?'angle':'distance');
          const step=sign*amount*(angle?1/degrees:.001)*(repeating ? .5 : 1);
          const ms=repeating?65:130;
          const ok=joints?sim.joint(arm,i,arm.goal[i]+step,ms):sim.jog(arm,i,step,ms);
          if(!ok){wake(joints?'已到关节限位':'超出可达范围，请减小步长或调整姿态');return false;}
          wake((arm.side?arm.side+' · ':'')+label+' '+(sign>0?'+':'−')+(repeating?' 连续':amount+(angle?'°':' mm')));
          return true;
        }));
        row.append(cell);
      });
      if(!joints && n===5) row.insertAdjacentHTML('beforeend','<small>5 轴 · 夹爪独立</small>');
      ui.refresh(panel);
      $('panels').append(panel);
    }
    readouts();
  }
  for (const id of ['mode','distance','angle']) {
    const list=$(id).querySelectorAll('button');
    list.forEach((button,i)=>button.onclick=()=>{
      list.forEach(b=>b.classList.toggle('active',b===button));
      if (id==='mode') {joints=!!i;$('distance').hidden=joints;panels();}
    });
  }
  function readouts() {
    sim.arms.forEach((arm,i)=>{
      const panel=$('panels').children[i], q=sim.values(arm);
      const xyz=mm(sim.tcp(arm).toArray());
      panel.querySelector('small').textContent='XYZ  '+xyz.join('   ')+' mm';
      panel.querySelector('output').textContent=Number(Math.max(0,sim.gap(arm)*1000).toFixed(1))+' mm';
      const target=arm.goal[arm.joints.length];
      panel.querySelector('input').value=Math.round(100*(target-arm.closed[0])/(arm.opened[0]-arm.closed[0]));
      if(joints) panel.querySelectorAll('.jogs span').forEach((s,j)=>{s.textContent='J'+(j+1)+'  '+(q[j]*degrees).toFixed(1)+'°';});
      if(!dual) {
        const points=sim.challenge ? sim.challenge.readings() : [sim.position(arm.block).toArray(),[...arm.goalPoint.slice(0,2),config.size]];
        const values=[...xyz,...mm(points.flat())];
        positions.forEach((cell,j)=>{
          const value=String(values[j]);
          if(cell.textContent!==value)cell.textContent=value;
        });
      }
    });
  }
  panels();
  let last=performance.now(), redraw=0;
  function frame(time) {
    const dt=Math.min(64,Math.max(0,Math.round(time-last)));last=time;
    sim.advance(dt);
    if (wasPlaying!==sim.playing) {
      ui.text($('demo'), sim.playing?'停止演示':task?'演示任务':'演示抓取');
      if(wasPlaying&&sim.success()) wake(task?'已完成':'积木已归位');
      wasPlaying=sim.playing;
    }
    if(task)ui.text($('instruction'),sim.success()?task.instruction:sim.challenge.hint());
    settled=sim.success()?settled+dt:0;
    $('successBadge').hidden=task?!sim.success():settled<240;
    const active=sim.playing||refresh>0||sim.arms.some(a=>a.motion);
    refresh-=dt;redraw+=dt;
    if (active || redraw>450) {readouts();view.render(true);redraw=0;}
    else view.render();
    requestAnimationFrame(frame);
  }
  view.render(true);$('loading').hidden=true;document.body.classList.add('ready');
  window.armLab={sim,view};status('点按微调，长按连续移动');requestAnimationFrame(frame);
})().catch(error=>{
  console.error(error);ArmStudio.ui.text(document.getElementById('loading'),'无法启动仿真，请刷新页面或启用 WebGL。');
});
