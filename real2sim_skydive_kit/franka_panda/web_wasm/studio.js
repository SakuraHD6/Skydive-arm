/* Shared navigation. Each simulator owns its controller and scene state. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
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
  const routes = {
    panda: studio, panda_dual: new URL('dual/', studio),
    piper: new URL('../../Piper/web_wasm/', studio),
    piper_dual: new URL('../../Piper/web_wasm/dual.html', studio),
  };
  const additions = {sawyer:'Sawyer · 单臂', so101:'SO-101 · 单臂', so101_dual:'SO-101 · 双臂', xle_dual:'XLeRobot · 双臂'};
  for (const id of Object.keys(additions)) routes[id] = new URL('arms/?robot=' + id, studio);
  function header(robot, task) {
    const dual = robot.endsWith('_dual');
    const brand = '<a class="brand" aria-label="返回仿真首页"><span class="brand-mark">' + icon('arm') + '</span><h1>Skydive</h1></a>';
    const bar = document.createElement('header');
    bar.className = 'topbar';
    bar.innerHTML = '<div class="top-inner">' + brand +
      '<div class="selectors"><label>' + icon('arm') + '<select id="robotSelect" aria-label="选择机械臂">' +
      '<option value="panda">Franka Panda · 单臂</option><option value="panda_dual">Franka Panda · 双臂</option>' +
      '<option value="piper">Piper · 单臂</option><option value="piper_dual">Piper · 双臂</option></select>' + icon('chevron') + '</label>' +
      '<label class="task-picker">' + icon('scene') + icon('chevron') + '</label></div>' +
      '<span class="mode-badge"><i></i>MuJoCo <span>仿真</span></span>' +
      '<nav aria-label="全局控制"><button id="btnFocus" aria-pressed="false" title="简约模式">' + icon('focus') + '<span>简约模式</span></button>' +
      (dual ? '' : '<button id="btnHold" title="保持当前姿态">' + icon('hold') + '<span>保持姿态</span></button>') +
      '<button id="btnReset" title="重置场景">' + icon('reset') + '<span>重置场景</span></button></nav></div>';
    bar.querySelector('.task-picker').insertBefore(task, bar.querySelector('.task-picker').lastElementChild);
    bar.querySelector('.brand').href = new URL('../../../', studio);
    document.body.prepend(bar);
    for (const [id,label] of Object.entries(additions)) $('robotSelect').add(new Option(label,id));
    $('robotSelect').value = robot;
    if (robot !== 'panda') $('robotSelect').onchange = e => location.assign(routes[e.target.value]);
    document.body.classList.add(dual ? 'dual' : 'single', additions[robot] ? 'workbench' : robot.startsWith('piper') ? 'piper' : 'panda');
    document.querySelectorAll('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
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
    btn.title = btn.querySelector('span').textContent = active ? '退出简约' : '简约模式';
  }
  window.ArmStudio = Object.freeze({ header, icon, progress, toggleLabel, routes, additions });
})();
