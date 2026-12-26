/* Panda browser console. Physics and both camera images stay on this device. */
(async () => {
  'use strict';
  const ui = ArmStudio.ui;
  const $ = (id) => document.getElementById(id);
  const rad = Math.PI / 180;
  const limits = PandaKinematics.limits.map((pair) => pair.map((v) => v / rad));
  const axes = [
    ['X', '前后', [1, 0, 0, 0, 0, 0]], ['Y', '左右', [0, 1, 0, 0, 0, 0]], ['Z', '上下', [0, 0, 1, 0, 0, 0]],
    ['Rx', '滚转', [0, 0, 0, 1, 0, 0]], ['Ry', '俯仰', [0, 0, 0, 0, 1, 0]], ['Rz', '偏航', [0, 0, 0, 0, 0, 1]],
  ];
  const poseRows = [];
  const jointRows = [];
  const actionButtons = [];
  let api, view, manual;
  let state;
  let mm = 5, deg = 1, dragMode = false, dragCleanup = null;
  let frame = 'world';
  let busy = true;
  let swapped = false;
  let count = 0;
  let lastAction = '正在加载本地仿真';
  let grid = false;
  const jog = ArmStudio.jogControls();
  function bindJog(el, action, label) {
    jog.bind(el, 'single', () => !busy && !!api && execute(action, label));
  }

  function button(label, action, text = label) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = text;
    el.setAttribute('aria-label', label);
    bindJog(el, action, label);
    actionButtons.push(el);
    return el;
  }
  function setBusy(value, label = '') {
    busy = value;
    document.querySelectorAll('button:not(.language-switch button)').forEach((el) => { el.disabled = value; });
    $('gripperRange').disabled = value;
    document.querySelectorAll('.joint-row input').forEach((el) => { el.disabled = value; });
    ui.text($('busyToast'), label ? `正在执行：${label}` : '执行浏览器 MuJoCo 仿真中…');
    $('busyToast').classList.toggle('show', value);
  }
  async function run(fn, label = '') {
    if (busy || !api) return;
    jog.releaseAll(); setBusy(true, label);
    await new Promise(requestAnimationFrame);
    try { execute(fn, label); } finally { setBusy(false); }
  }
  function execute(fn, label) {
    ui.text($('warning'), '');
    try {
      const result = fn();
      count += 1;
      lastAction = label || '已完成';
      render(result || api.getState());
      view.draw();
      return true;
    } catch (error) {
      ui.text($('warning'), `⚠ ${error.message}`);
      lastAction = '动作未执行，请调整目标';
      return false;
    } finally {
      $('actionCount').textContent = String(count);
      ui.text($('lastAction'), lastAction);
    }
  }
  function render(s) {
    if (!s) return;
    state = s;
    ui.text($('taskTitle'), s.sceneTitle);
    ui.text($('instruction'), s.instruction);
    for (const option of $('taskList').children) option.setAttribute('aria-pressed', String(option.dataset.id === s.sceneId));
    [...s.tcp.positionMm, ...s.tcp.rpyDeg].forEach((value, i) => { poseRows[i].textContent = value.toFixed(1); });
    jointRows.forEach((row, i) => {
      const degrees = s.jointsDeg[i];
      row.output.textContent = `${degrees.toFixed(1)}°`;
      if (row.slider !== document.activeElement) row.slider.value = degrees;
    });
    $('gripperWidth').textContent = `${s.gripperMm.toFixed(1)} mm`;
    if (document.activeElement !== $('gripperRange')) $('gripperRange').value = s.gripperMm;
    ui.text($('goalError'), s.task?.tiltDeg != null ? s.task.tiltDeg.toFixed(1) + '°' : s.task ? `${s.task.goalErrorMm.toFixed(1)} mm` : '观察两路画面');
    $('successBadge').hidden = !s.task?.success;
    $('taskChoice').classList.toggle('task-done', !!s.task?.success);
    $('sceneSelect').value = s.sceneId;
  }

  for (let i = 0; i < 7; i++) {
    const row = document.createElement('div');
    row.className = 'joint-row';
    const [lo, hi] = limits[i];
    row.innerHTML = `<label>J${i + 1}</label><input type="range" min="${lo}" max="${hi}" step="0.1" aria-label="J${i + 1} 关节角"><output>—</output>`;
    const slider = row.querySelector('input');
    const output = row.querySelector('output');
    row.append(button(`J${i + 1} 减小`, () => {
      const q = state.jointsDeg.slice();
      q[i] -= 1;
      api.setJoints(q);
    }, '−'));
    row.append(button(`J${i + 1} 增大`, () => {
      const q = state.jointsDeg.slice();
      q[i] += 1;
      api.setJoints(q);
    }, '+'));
    slider.addEventListener('change', () => run(() => {
      const q = state.jointsDeg.slice();
      q[i] = Number(slider.value);
      api.setJoints(q);
    }, `设定 J${i + 1}`));
    $('jointControls').append(row);
    jointRows.push({ slider, output });
  }
  axes.forEach(([name, description, delta], i) => {
    const row = document.createElement('div');
    row.className = `axis-row axis-${name[0].toLowerCase()} ${i >= 3 ? 'rotation-row' : ''}`;
    const move = (sign) => {
      const d = delta.map((v, j) => v * sign * (j < 3 ? mm : deg));
      api.moveEE(d, frame);
    };
    row.append(button(`${name} 减少`, () => move(-1), '−'));
    const label = document.createElement('span');
    label.innerHTML = `${name}<small>${description}</small>`;
    row.append(label);
    row.append(button(`${name} 增加`, () => move(1), '+'));
    $(i < 3 ? 'translationControls' : 'rotationControls').append(row);
    const reading = document.createElement('div');
    reading.className = 'reading';
    reading.innerHTML = `<label>${name} / ${i < 3 ? 'mm' : '°'}</label><strong>—</strong>`;
    $('poseReadings').append(reading);
    poseRows.push(reading.querySelector('strong'));
  });
  document.querySelectorAll('[data-mm]').forEach((el) => el.addEventListener('click', () => {
    mm = Number(el.dataset.mm); $('mmValue').textContent = mm + ' mm';
    document.querySelectorAll('[data-mm]').forEach(b => b.classList.toggle('active', b === el));
  }));
  document.querySelectorAll('[data-deg]').forEach((el) => el.addEventListener('click', () => {
    deg = Number(el.dataset.deg); $('degValue').textContent = deg + '°';
    document.querySelectorAll('[data-deg]').forEach(b => b.classList.toggle('active', b === el));
  }));
  document.querySelectorAll('[data-frame]').forEach((el) => el.addEventListener('click', () => {
    frame = el.dataset.frame;
    document.querySelectorAll('[data-frame]').forEach((b) => b.classList.toggle('active', b === el));
  }));
  document.querySelectorAll('[data-grip]').forEach((el) => el.addEventListener('click', () => run(() => api.setGripper(Number(el.dataset.grip)), el.dataset.grip === '0' ? '闭合' : '张开')));
  document.querySelectorAll('[data-grip-delta]').forEach((el) => bindJog(el,
    () => api.setGripper(Math.max(0, Math.min(80, state.gripperMm + Number(el.dataset.gripDelta)))), el.dataset.gripDelta === '-5' ? '减小 5 mm' : '增大 5 mm'));
  $('gripperRange').addEventListener('change', () => run(() => api.setGripper(Number($('gripperRange').value)), '调整夹爪开度'));
  $('jointEye').addEventListener('click', () => {
    const open = $('jointPanel').classList.contains('closed');
    $('jointPanel').classList.toggle('closed', !open);
    $('controlColumn').classList.toggle('body-hidden', !open);
    syncJointEye(open);
  });
  function syncJointEye(open) {
    $('jointEye').setAttribute('aria-expanded', String(open));
    ui.attr($('jointEye'), 'aria-label', open ? '收起关节角控制' : '展开关节角控制');
    ui.attr($('jointEye'), 'title', open ? '收起关节角控制' : '展开关节角控制');
  }
  function focus(enabled) {
    document.body.classList.toggle('focus-mode', enabled);
    $('exitFocus').hidden = !enabled;
    ArmStudio.toggleLabel($('btnFocus'), enabled);
    if (enabled) {
      $('jointPanel').classList.add('closed');
      $('controlColumn').classList.add('body-hidden');
      syncJointEye(false);
    }
  }
  $('btnFocus').addEventListener('click', () => focus(!document.body.classList.contains('focus-mode')));
  $('exitFocus').addEventListener('click', () => focus(false));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.body.classList.contains('focus-mode')) focus(false);
    else if (!$('taskList').hidden) taskMenu(false);
    manual?.stop();
  });
  $('btnHold').addEventListener('click', () => { jog.releaseAll(); manual?.stop(); lastAction = '保持当前关节与夹爪'; ui.text($('lastAction'), lastAction); });
  $('btnReset').addEventListener('click', () => run(() => { count = -1; return api.reset(); }, '重置当前任务'));
  $('btnRecenter').addEventListener('click', () => { view?.resetView(); view?.draw(); });
  $('btnGrid').addEventListener('click', () => {
    grid = !grid;
    view?.grid(grid);
    $('btnGrid').setAttribute('aria-pressed', String(grid));
  });
  $('btnSwap').addEventListener('click', () => {
    swapped = !swapped;
    view?.setCameras(swapped, !swapped);
    ui.text($('mainLabel'), swapped ? '腕部相机' : '主视角');
    ui.text($('wristLabel'), swapped ? '主视角' : '腕部相机');
  });
  $('btnFullscreen').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $('viewport').requestFullscreen();
    } catch (error) { ui.text($('warning'), `⚠ ${error.message}`); }
  });
  function taskMenu(open) {
    $('taskList').hidden = !open;
    $('taskChoice').setAttribute('aria-expanded', String(open));
  }
  $('taskChoice').addEventListener('click', () => taskMenu($('taskList').hidden));
  document.addEventListener('pointerdown', (event) => {
    if (!$('taskList').hidden && !event.target.closest('.scene-selector')) taskMenu(false);
  });

  function setControlMode(enabled) {
    dragMode = enabled;
    dragCleanup?.(); dragCleanup = null; manual?.stop();
    $('modeDrag').classList.toggle('active', enabled); $('modeButtons').classList.toggle('active', !enabled);
    $('modeDrag').setAttribute('aria-pressed', String(enabled)); $('modeButtons').setAttribute('aria-pressed', String(!enabled));
    document.body.classList.toggle('drag-control', enabled);
    view?.setCameras(swapped, !swapped && !enabled);
    if (enabled) {
      dragCleanup = view.dragTCP((delta, coordinates) => {
        try { manual.moveEE(delta, coordinates); ui.text($('warning'), ''); }
        catch (e) { ui.text($('warning'), '⚠ ' + e.message); }
      }, () => state.tcp.positionMm, () => busy);
      ui.text($('lastAction'), '拖动夹爪平移，按住 Shift 调高度');
    } else { ui.text($('lastAction'), '按钮控制'); manual?.stop(); }
  }
  $('modeDrag').addEventListener('click', () => setControlMode(true));
  $('modeButtons').addEventListener('click', () => setControlMode(false));
  try {
    ui.refresh(document.querySelector('main'));
    setBusy(true, '加载本地物理引擎');
    const mj = await loadPhysicsEngine();
    ({ api, view, manual } = createSimulation(mj, render));
    const requested = new URLSearchParams(location.search).get('task');
    if (requested && requested !== state.sceneId) api.selectScene(requested);
    for (const task of api.listScenes()) {
      const option = document.createElement('button');
      option.dataset.id = task.id;
      option.setAttribute('aria-pressed', String(task.id === state.sceneId));
      option.setAttribute('aria-label', `切换至${task.title}`);
      const title = document.createElement('span');
      title.textContent = task.title;
      title.style.color = '#405069';
      const ref = document.createElement('small');
      ref.textContent = task.ref;
      option.append(title, ref);
      option.addEventListener('click', () => {
        taskMenu(false);
        if (task.id !== state.sceneId) run(() => { count = -1; swapped = false; view.setCameras(false, !dragMode); ui.text($('mainLabel'), '主视角'); ui.text($('wristLabel'), '腕部相机'); return api.selectScene(task.id); }, `切换至${task.title}`);
      });
      $('taskList').append(option);
    }
    window.SkydiveRobots.initPanda({
      scenes: api.listScenes(),
      currentScene: () => state.sceneId,
      onSceneChange: (id) => {
        if (id !== state.sceneId && !busy) run(() => { count = -1; swapped = false; view.setCameras(false, !dragMode); ui.text($('mainLabel'), '主视角'); ui.text($('wristLabel'), '腕部相机'); return api.selectScene(id); }, `切换至${api.listScenes().find((task) => task.id === id)?.title || id}`);
      },
    });
    ui.refresh($('taskList'));
    ui.refresh($('sceneSelect'));
    window.panda = Object.freeze({
      getState: () => api.getState(), listScenes: api.listScenes, selectScene: api.selectScene,
      moveEE: api.moveEE, setGripper: api.setGripper, reset: api.reset,
      captureDepth: view.captureDepth, capture: api.capture, observe: api.observe, projectTCP: () => view.projectTCP(),
    });
    render(api.getState());
    $('renderStatus').hidden = true;
    document.body.classList.add('ready');
    lastAction = '仿真已就绪';
    ui.text($('lastAction'), lastAction);
    setBusy(false);
    syncJointEye(false);
    view.draw(true);
  } catch (error) {
    console.error(error);
    ui.text($('renderStatus'), '加载失败：请使用支持 WebGL 2 与 WebAssembly 的现代浏览器，并完整保留本目录。');
    ui.text($('warning'), `⚠ ${error.message}`);
    $('busyToast').classList.remove('show');
  }
})();
