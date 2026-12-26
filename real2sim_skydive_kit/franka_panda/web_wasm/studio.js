/* Shared navigation. Each simulator owns its controller and scene state. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  // Older cached HTML can still load this script without locale.js.
  const ui = window.ArmLocale || {
    mount() {}, refresh() {},
    text(element, value) { if (element.textContent !== value) element.textContent = value; },
    attr(element, name, value) { element.setAttribute(name, value); },
  };
  const icons = {
    arm: '<path d="M4 21h11M7 21v-3h5v3M9.5 18l-4-8m1-3L14 4m2.5 2 2 5M16 15v-3l3-1 2 2v3"/><circle cx="5.5" cy="8" r="2.5"/><circle cx="15.5" cy="4.5" r="2.2"/>',
    scene: '<path d="M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
    reset: '<path d="M3 5v6h6M3.5 11a8.5 8.5 0 1 1 1.6 6"/>',
    focus: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4"/><rect x="8" y="8" width="8" height="8" rx="2"/>',
    fit: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/>',
    hold: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6m4-6v6"/>',
    waves: '<path d="M2 12h4l3-7 5 14 3-7h5"/>',
    move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3"/>',
    turn: '<path d="M17 3h4v4m0-4-5 5M8 16l-5 5m0-4v4h4"/><path d="M5 13a7.5 7.5 0 0 1 8-8m6 6a7.5 7.5 0 0 1-8 8"/>',
    sliders: '<path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.3"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
  };
  const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24">' + icons[name] + '</svg>';
  const studio = new URL('./', document.currentScript.src);
  const localServer = studio.pathname === '/';
  const routes = localServer ? {
    panda: '/', panda_dual: '/panda-dual/',
    piper: '/piper-wasm/single/', piper_dual: '/piper-wasm/dual/?dual=1',
  } : {
    panda: studio, panda_dual: new URL('dual/', studio),
    piper: new URL('../../Piper/web_wasm/', studio),
    piper_dual: new URL('../../Piper/web_wasm/dual.html', studio),
  };
  const additions = {sawyer:'Sawyer · 单臂', so101:'SO-101 · 单臂', so101_dual:'SO-101 · 双臂', xle_dual:'XLeRobot · 双臂'};
  for (const id of Object.keys(additions)) routes[id] = new URL('arms/?robot=' + id, studio);
  function robotPicker(select, robot) {
    const downloads = window.armDownloads;
    const family = id => id.replace(/_dual$/, '');
    let timer, pending;
    const warmed = new Set([family(robot)]);
    function cancel() { clearTimeout(timer); }
    function intent(event) {
      cancel();
      const option = event.target;
      if (option.tagName !== 'OPTION' || !document.body.classList.contains('ready')) return;
      const name = family(option.value);
      const connection = navigator.connection;
      if (!downloads?.models?.[name] || warmed.has(name) || connection?.saveData ||
          ['slow-2g','2g','3g'].includes(connection?.effectiveType)) return;
      // A quick pass across the menu shouldn't fetch a row of unrelated models.
      timer = setTimeout(async () => {
        if (!select.matches(':open') || document.hidden) return;
        pending?.abort();
        const controller = pending = new AbortController();
        const urls = [downloads.models[name]];
        if (name === 'panda') urls.push(downloads.environment);
        try {
          await Promise.all(urls.map(async url => {
            const response = await fetch(url, {cache:'force-cache', priority:'low', signal:controller.signal});
            if (!response.ok) throw Error('prefetch');
            await response.blob();
          }));
          warmed.add(name);
        } catch { controller.abort(); } // Normal navigation retries failed or cancelled forecasts.
      }, 160);
    }
    if (window.CSS?.supports('selector(select:open)') && CSS.supports('appearance: base-select')) {
      select.addEventListener('pointerover', intent);
      select.addEventListener('pointerout', cancel);
      select.addEventListener('focusin', intent);
      select.addEventListener('focusout', cancel);
    }
    select.value = robot;
    select.onchange = () => {
      cancel();
      if (select.value === robot || !Object.hasOwn(routes, select.value)) return;
      select.parentElement.classList.add('switching');
      location.assign(routes[select.value]);
    };
    // Back/forward cache restores the outgoing option along with its old DOM.
    window.addEventListener('pageshow', () => {
      select.value = robot;
      select.parentElement.classList.remove('switching');
    });
    window.addEventListener('pagehide', () => { cancel(); pending?.abort(); });
  }
  function header(robot, task) {
    const dual = robot.endsWith('_dual');
    const brand = '<a class="brand" aria-label="返回仿真首页"><span class="brand-mark">' + icon('arm') + '</span><h1>Skydive</h1></a>';
    const bar = document.createElement('header');
    bar.className = 'topbar';
    bar.innerHTML = '<div class="top-inner">' + brand +
      '<div class="selectors"><label class="robot-picker">' + icon('arm') + '<select id="robotSelect" aria-label="选择机械臂">' +
      '<option value="panda">Franka Panda · 单臂</option><option value="panda_dual">Franka Panda · 双臂</option>' +
      '<option value="piper">Piper · 单臂</option><option value="piper_dual">Piper · 双臂</option></select>' + icon('chevron') + '</label>' +
      '<label class="task-picker">' + icon('scene') + icon('chevron') + '</label></div>' +
      '<span class="mode-badge"><i></i>MuJoCo <span>仿真</span></span>' +
      '<nav aria-label="全局控制"><button id="btnFocus" aria-pressed="false" title="简约模式">' + icon('focus') + '<span>简约模式</span></button>' +
      (dual ? '' : '<button id="btnHold" title="保持当前姿态">' + icon('hold') + '<span>保持姿态</span></button>') +
      '<button id="btnReset" title="重置场景">' + icon('reset') + '<span>重置场景</span></button></nav></div>';
    bar.querySelector('.task-picker').insertBefore(task, bar.querySelector('.task-picker').lastElementChild);
    bar.querySelector('.brand').href = new URL(localServer ? '/gallery/' : '../../../', studio);
    document.body.prepend(bar);
    for (const [id,label] of Object.entries(additions)) $('robotSelect').add(new Option(label,id));
    // The user can leave a scene before its model and physics engine are ready.
    robotPicker($('robotSelect'), robot);
    document.body.classList.add(dual ? 'dual' : 'single', additions[robot] ? 'workbench' : robot.startsWith('piper') ? 'piper' : 'panda');
    document.querySelectorAll('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
    ui.mount(bar.querySelector('nav'));
  }
  function progress(task) {
    const el = $('taskProgress');
    if (!task || !el) return;
    const value = task.inBasket + ' / ' + task.total;
    if (el.textContent !== value) {
      el.textContent = value;
      $('meter').replaceChildren(...Array.from({length: task.total}, (_, i) => {
        const mark = document.createElement('i');
        if (i < task.inBasket) mark.className = 'filled';
        return mark;
      }));
    }
    $('successBadge').hidden = !task.success;
  }
  function toggleLabel(btn, active) {
    btn.setAttribute('aria-pressed', String(active));
    const label = active ? '退出简约' : '简约模式';
    ui.attr(btn, 'title', label);
    ui.text(btn.querySelector('span'), label);
  }
  function jogControls({ready=()=>true,stop=()=>{},interval=110}={}) {
    // One held direction per arm. Do not queue increments faster than physics.
    const held=new Map();
    let frame=0;
    function release(arm) {
      const press=held.get(arm);
      if(!press)return;
      if(press.repeating)stop(arm);
      press.button.classList.remove('held');
      held.delete(arm);
    }
    function releaseAll() {for(const arm of held.keys())release(arm);}
    window.addEventListener('blur',releaseAll);
    window.addEventListener('pagehide',releaseAll);
    document.addEventListener('visibilitychange',releaseAll);
    document.addEventListener('keydown',e=>{if(e.key==='Escape')releaseAll();});
    function bindJog(button,arm,step) {
      button.style.touchAction='none';
      button.style.userSelect='none';
      function start(key) {
        if(button.disabled)return;
        release(arm);
        if(step(false)===false)return;
        button.classList.add('held');
        held.set(arm,{button,step,key,next:performance.now()+300,repeating:false});
        if(!frame)frame=requestAnimationFrame(repeat);
      }
      function end(key) {
        const press=held.get(arm);
        if(press?.button===button && press.key===key)release(arm);
      }
      button.oncontextmenu=e=>e.preventDefault();
      button.onpointerdown=e=>{
        if(e.button!==0)return;
        e.preventDefault();button.setPointerCapture(e.pointerId);start(e.pointerId);
      };
      button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>end(e.pointerId);
      button.onkeydown=e=>{
        if(e.key!==' '&&e.key!=='Enter')return;
        e.preventDefault();if(!e.repeat)start(e.key);
      };
      button.onkeyup=e=>end(e.key);
      button.onblur=()=>{end(' ');end('Enter');};
      button.onclick=e=>{if(e.detail===0)step(false);};
    }
    function repeat(time) {
      frame=0;
      for(const [arm,press] of held) {
        if(press.button.disabled || !press.button.getClientRects().length){release(arm);continue;}
        if(time<press.next || !ready(arm))continue;
        press.repeating=true;
        press.next=time+interval;
        if(press.step(true)===false)release(arm);
      }
      if(held.size)frame=requestAnimationFrame(repeat);
    }
    return {bind:bindJog,release,releaseAll};
  }
  window.ArmStudio = Object.freeze({ ui, header, icon, jogControls, progress, toggleLabel, routes, additions });
})();
