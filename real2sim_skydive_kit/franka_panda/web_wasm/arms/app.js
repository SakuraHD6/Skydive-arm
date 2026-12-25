'use strict';
(async function() {
  const $=id=>document.getElementById(id);
  const requested=new URLSearchParams(location.search).get('robot');
  const key=Object.hasOwn(ArmStudio.additions,requested)?requested:'sawyer';
  const dual=key.endsWith('_dual'), xle=key==='xle_dual';
  ArmStudio.header(key,$('sceneSelect'));
  const title=ArmStudio.additions[key];
  document.title='Skydive · '+title;
  $('instruction').textContent=(xle?'底盘已固定。':'')+(dual?'左右臂分别将积木放到同色标记内。':'夹起积木，放到桌面的绿色标记内。');
  $('loading').textContent='正在加载 '+title+'…';
  const status=text=>{$('lastAction').textContent=text;};
  const feeds=document.querySelector('.feeds');
  for (const side of dual?['left','right']:['left']) {
    feeds.insertAdjacentHTML('beforeend','<div class="feed '+side+'"><canvas aria-label="腕部相机"></canvas>'+
      '<span class="badge"><b></b><span></span></span><button class="swap-btn" title="与主画面交换" aria-label="与主画面交换">'+
      '<svg viewBox="0 0 24 24"><path d="M3 8h18l-4-4M21 16H3l4 4"/></svg></button></div>');
  }
  if(!dual) feeds.insertAdjacentHTML('beforeend','<section class="telemetry panel"><h2>'+ArmStudio.icon('target')+'工作台坐标 <small>mm</small></h2><table><thead><tr><th>位置</th><th>X</th><th>Y</th><th>Z</th></tr></thead><tbody></tbody></table></section>');
  async function resource(path, method) {
    const response=await fetch('models/'+path);
    if (!response.ok) throw Error('模型资源加载失败 '+path);
    return response[method]();
  }
  const base=key.replace('_dual','');
  const [mj,xml,config,library,bytes]=await Promise.all([loadPhysicsEngine(),resource(key+'.xml','text'),
    resource(key+'.scene.json','json'),resource(base+'.json','json'),resource(base+'.bin','arrayBuffer')]);
  const sim=createArmSimulation(mj,xml,config);
  const view=createArmView(sim,library,bytes,[...feeds.querySelectorAll('canvas')]);
  const names={main:'主视角',head:'头部视角',Lwrist:'左腕相机',Rwrist:'右腕相机',wrist:'腕部相机'};
  function labels() {
    feeds.querySelectorAll('.badge').forEach((badge,i)=>{
      const name=view.order[i], side=dual&&name.endsWith('wrist')&&i>0;
      badge.querySelector('b').textContent=side?name[0]:names[name];
      if(i) badge.querySelector('span').textContent=side?names[name]:'';
      badge.closest('.feed').classList.toggle('right',name==='Rwrist');
    });
    $('head').textContent=view.order.includes('head')?'主视角':'头部视角';
  }
  labels();
  document.querySelectorAll('.swap-btn').forEach((b,i)=>b.onclick=()=>{view.swap(i+1);labels();});
  $('wide').hidden=$('head').hidden=!xle;
  $('wide').onclick=()=>{view.wide();labels();};
  $('head').onclick=()=>{view.toggleHead();labels();};
  $('recenter').onclick=()=>{view.recenter();labels();};
  $('fullscreen').onclick=async()=>{
    try { if(document.fullscreenElement) await document.exitFullscreen(); else await $('viewport').requestFullscreen(); }
    catch {status('浏览器未允许全屏');}
  };
  $('btnFocus').onclick=()=>ArmStudio.toggleLabel($('btnFocus'),document.body.classList.toggle('focus-mode'));
  let joints=false, refresh=0, wasPlaying=false, settled=0;
  function wake(text) {status(text);refresh=1300;}
  function stop() {sim.hold();wake('已保持当前姿态');}
  if ($('btnHold')) $('btnHold').onclick=stop;
  $('btnReset').onclick=()=>{sim.reset();settled=0;wake('场景已重置');};
  $('demo').disabled=false;
  $('demo').onclick=()=>{
    if (sim.playing) stop();
    else {sim.demo();settled=0;wake('演示中，随时可接管');}
  };
  const degrees=180/Math.PI;
  const mm=p=>p.map(v=>Math.round(v*1000));
  const increment=id=>Number($(id).querySelector('button.active').textContent);
  function panels() {
    $('panels').replaceChildren();
    for (const arm of sim.arms) {
      const right=arm.side==='R', n=arm.joints.length;
      const labels=joints?arm.joints.map((_,i)=>'J'+(i+1)):['X','Y','Z',...(n===7?['Rx','Ry','Rz']:['俯仰','滚转'])];
      const panel=document.createElement('article');panel.className='panel '+(right?'right':'left');
      const caption=dual?'<b>'+arm.side+'</b>'+(right?'右臂':'左臂'):ArmStudio.icon('sliders')+'单臂控制';
      panel.innerHTML='<header><h2>'+caption+'</h2><small></small><div class="claw"><button>张开</button><button>夹紧</button></div></header><div class="jogs"></div>';
      panel.querySelectorAll('.claw button').forEach((b,i)=>b.onclick=()=>{
        if(sim.playing)sim.hold();sim.grip(arm,!!i);wake(b.textContent+'夹爪');
      });
      const row=panel.querySelector('.jogs');
      labels.forEach((label,i)=>{
        const cell=document.createElement('div');
        cell.innerHTML='<button aria-label="'+label+' 减少">−</button><span>'+label+'</span><button aria-label="'+label+' 增加">+</button>';
        cell.querySelectorAll('button').forEach((b,k)=>b.onclick=()=>{
          if (sim.playing) sim.hold();
          const sign=k?1:-1;
          const step=sign*(joints||i>=3 ? increment('angle')/degrees : increment('distance')*.001);
          if (joints) sim.joint(arm,i,arm.goal[i]+step);
          else if (!sim.jog(arm,i,step)) {wake('超出可达范围，请减小步长或调整姿态');return;}
          wake((arm.side?arm.side+' · ':'')+label+' '+(sign>0?'+':'−')+(joints||i>=3 ? increment('angle')+'°' : increment('distance')+' mm'));
        });
        row.append(cell);
      });
      if(!joints && n===5) row.insertAdjacentHTML('beforeend','<small>5 轴 · 夹爪独立</small>');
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
      if(joints) panel.querySelectorAll('.jogs span').forEach((s,j)=>{s.textContent='J'+(j+1)+'  '+(q[j]*degrees).toFixed(1)+'°';});
      if(!dual) {
        const rows=[['夹爪',...xyz],['积木',...mm(sim.position(arm.block).toArray())],['目标',...mm([...arm.goalPoint.slice(0,2),config.size])]];
        feeds.querySelector('tbody').innerHTML=rows.map(row=>'<tr><td>'+row.join('</td><td>')+'</td></tr>').join('');
      }
    });
  }
  panels();
  let last=performance.now(), redraw=0;
  function frame(time) {
    const dt=Math.min(64,Math.max(0,Math.round(time-last)));last=time;
    sim.advance(dt);
    if (wasPlaying!==sim.playing) {
      $('demo').textContent=sim.playing?'停止演示':'演示抓取';
      if(wasPlaying&&sim.success()) wake('积木已归位');
      wasPlaying=sim.playing;
    }
    settled=sim.success()?settled+dt:0;
    $('successBadge').hidden=settled<240;
    const active=sim.playing||refresh>0||sim.arms.some(a=>a.motion);
    refresh-=dt;redraw+=dt;
    if (active || redraw>450) {readouts();view.render(true);redraw=0;}
    else view.render();
    requestAnimationFrame(frame);
  }
  view.render(true);$('loading').hidden=true;document.body.classList.add('ready');
  window.armLab={sim,view};wake('已就绪');requestAnimationFrame(frame);
})().catch(error=>{
  console.error(error);document.getElementById('loading').textContent='无法启动仿真，请刷新页面或启用 WebGL。';
});
