/* Shared dual console shell. Physics and task semantics remain robot-specific. */
(function (root) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  root.setupDualReference = function ({ robot, title, initial, maxGrip, step, listScenes, selectScene, reset, move, grip, getState, syncMotion, setDepth, onArm }) {
    document.body.classList.add('dual-reference');
    document.querySelector('.visual-column').innerHTML = `
      <section class="panel scene-panel"><div class="scene-header"><strong>${title}</strong><span class="panel-tag">共享工作台 · 浏览器本地物理</span></div>
        <div class="viewport" id="viewport"><canvas id="mainView" aria-label="双臂高清主视角"></canvas><span class="cam-tag">主视角 · 实时 WebGL</span><div class="render-status" id="renderStatus">正在加载模型与本地物理…</div></div></section>
      <div class="lower-deck">
        <section class="panel depth-panel"><canvas id="leftWrist" aria-label="左腕相机"></canvas><span class="cam-tag"><b class="arm-letter left">L</b> 左腕相机</span><div class="camera-mode" role="group" aria-label="左腕图像类型"><button class="active" data-camera-mode="rgb" aria-pressed="true">普通</button><button data-camera-mode="depth" aria-pressed="false">深度</button></div><span class="depth-sub" id="leftCameraMode">普通视角 · 腕部安装</span></section>
        <section class="panel depth-panel"><canvas id="rightWrist" aria-label="右腕相机"></canvas><span class="cam-tag"><b class="arm-letter right">R</b> 右腕相机</span><span class="depth-sub">普通视角 · 腕部安装</span></section>
      </div>`;
    document.querySelector('.control-column').outerHTML = `
      <div class="dual-control-deck">
        <div class="panel dual-toolbar"><div class="frame-selector"><button class="chip-btn active" data-frame="world">世界系</button><button class="chip-btn" data-frame="tool">工具系</button></div>
          <span class="toolbar-label">平移</span><div class="step-selector">${[1, 2, 5, 10, 20, 50].map(v => `<button class="chip-btn ${v === step.mm ? 'active' : ''}" data-mm="${v}">${v}</button>`).join('')}</div><span id="mmValue">${step.mm} mm</span>
          <span class="toolbar-label">旋转</span><div class="step-selector">${[0.1, 0.5, 1, 2, 5, 10].map(v => `<button class="chip-btn ${v === step.deg ? 'active' : ''}" data-deg="${v}">${v}</button>`).join('')}</div><span id="degValue">${step.deg}°</span>
          <span class="toolbar-spacer"></span><button class="chip-btn" id="btnSync" aria-pressed="false">双臂同步</button></div>
        <div class="control-column">${['left', 'right'].map(side => `<section class="panel arms-panel" data-arm-panel="${side}"><div class="arm-head"><h3><span class="arm-letter ${side}">${side === 'left' ? 'L' : 'R'}</span>${side === 'left' ? '左臂' : '右臂'}</h3><span class="panel-tag">六维增量</span></div><div class="arm-panel">
          <div class="dual-gripper"><span id="${side}Grip">${maxGrip.toFixed(1)} mm</span><button class="grip-btn" data-side="${side}" data-gap="0">闭合</button><button class="grip-btn" data-side="${side}" data-gap-delta="-5" aria-label="${side === 'left' ? '左' : '右'}臂夹爪减小">−</button><input type="range" id="${side}Range" min="0" max="${maxGrip}" step="1" value="${maxGrip}" aria-label="${side === 'left' ? '左' : '右'}臂夹爪开度"><button class="grip-btn" data-side="${side}" data-gap-delta="5" aria-label="${side === 'left' ? '左' : '右'}臂夹爪增大">+</button><button class="grip-btn" data-side="${side}" data-gap="${maxGrip}">张开</button></div>
          <div class="axis-controls" id="${side}AxisControls"></div></div></section>`).join('')}</div>
        <div class="panel dual-telemetry"><span>末端 <b id="poseReadout">—</b></span><span id="taskStatus">任务执行中</span><span id="lastAction">加载中</span><span class="warning" id="warning" role="alert"></span></div>
      </div>`;
    for(const side of ['left', 'right']) {
      const panel = document.querySelector(`#${side}Wrist`).parentElement;
      panel.querySelectorAll('.camera-mode, .depth-sub').forEach(el => el.remove());
      panel.insertAdjacentHTML('beforeend', `<div class="camera-mode" role="group" aria-label="${side === 'left' ? '左' : '右'}腕图像类型"><button class="active" data-camera-side="${side}" data-camera-mode="rgb" aria-pressed="true">普通</button><button data-camera-side="${side}" data-camera-mode="depth" aria-pressed="false">深度</button></div><span class="depth-sub" id="${side}CameraMode">普通视角 · 腕部安装</span>`);
    }
    let frame = 'world', linked = false, busy = true, selected = 'left';
    const state = { ...step };
    const buttons = [];
    function setBusy(value) { busy = value; document.querySelectorAll('button, input').forEach(el => { el.disabled = value; }); }
    function cancel() { linked = false; syncButton(); setBusy(false); }
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
    window.addEventListener('blur', cancel);
    async function run(action, label) {
      if (busy) return;
      setBusy(true); $('warning').textContent = '';
      await new Promise(requestAnimationFrame);
      try { await action(); $('lastAction').textContent = label; }
      catch (e) { $('warning').textContent = e.message; $('lastAction').textContent = '动作未执行'; }
      finally { refresh(); setBusy(false); $('sceneSelect').value = getState().sceneId; }
    }
    function refresh() {
      const s = getState();
      for (const side of ['left', 'right']) {
        $(side + 'Grip').textContent = s[side].gripperMm.toFixed(1) + ' mm';
        if (document.activeElement !== $(side + 'Range')) $(side + 'Range').value = s[side].gripperMm;
      }
      const p = s[selected].tcp.positionMm || s[selected].tcp.p.map(v => v * 1000);
      $('poseReadout').textContent = `${selected === 'left' ? '左' : '右'}臂 X ${p[0].toFixed(1)} · Y ${p[1].toFixed(1)} · Z ${p[2].toFixed(1)} mm`;
    }
    function syncButton() { $('btnSync').classList.toggle('active', linked); $('btnSync').setAttribute('aria-pressed', String(linked)); }
    for (const side of ['left', 'right']) {
      ['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz'].forEach((axis, i) => {
        const row = document.createElement('div'); row.className = 'axis-row axis-' + axis[0].toLowerCase();
        for (const sign of [-1, 1]) {
          const b = document.createElement('button'); b.textContent = sign < 0 ? '−' : '+';
          b.setAttribute('aria-label', `${side === 'left' ? '左臂' : '右臂'} ${axis} ${sign < 0 ? '减少' : '增加'}`);
          b.onclick = () => run(() => {
            selected = side; onArm?.(side);
            const delta = [0, 0, 0, 0, 0, 0]; delta[i] = sign * (i < 3 ? state.mm : state.deg);
            return linked ? syncMotion(delta, frame) : move(side, delta, frame);
          }, `${side === 'left' ? '左臂' : '右臂'} ${axis} ${sign < 0 ? '减少' : '增加'}`);
          row.append(b); if (sign < 0) { const span = document.createElement('span'); span.textContent = axis; row.append(span); }
        }
        $(side + 'AxisControls').append(row);
      });
      document.querySelectorAll(`[data-side="${side}"][data-gap]`).forEach(b => b.onclick = () => run(() => grip(side, Number(b.dataset.gap)), `${side === 'left' ? '左' : '右'}臂夹爪`));
      document.querySelectorAll(`[data-side="${side}"][data-gap-delta]`).forEach(b => b.onclick = () => run(() => grip(side, getState()[side].gripperMm + Number(b.dataset.gapDelta)), `${side === 'left' ? '左' : '右'}臂夹爪`));
      $(side + 'Range').onchange = () => run(() => grip(side, Number($(side + 'Range').value)), `${side === 'left' ? '左' : '右'}臂夹爪`);
      $(side + 'Range').oninput = () => { $(side + 'Grip').textContent = Number($(side + 'Range').value).toFixed(1) + ' mm'; };
    }
    document.querySelectorAll('[data-frame]').forEach(b => b.onclick = () => { frame = b.dataset.frame; document.querySelectorAll('[data-frame]').forEach(x => x.classList.toggle('active', x === b)); });
    document.querySelectorAll('[data-mm]').forEach(b => b.onclick = () => { state.mm = Number(b.dataset.mm); $('mmValue').textContent = state.mm + ' mm'; document.querySelectorAll('[data-mm]').forEach(x => x.classList.toggle('active', x === b)); });
    document.querySelectorAll('[data-deg]').forEach(b => b.onclick = () => { state.deg = Number(b.dataset.deg); $('degValue').textContent = state.deg + '°'; document.querySelectorAll('[data-deg]').forEach(x => x.classList.toggle('active', x === b)); });
    $('btnSync').onclick = () => { linked = !linked; syncButton(); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { linked = false; syncButton(); } });
    document.querySelectorAll('[data-camera-mode]').forEach(b => b.onclick = () => {
      const depth = b.dataset.cameraMode === 'depth', side = b.dataset.cameraSide;
      setDepth(side, depth);
      document.querySelectorAll(`[data-camera-side="${side}"]`).forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      $(side + 'CameraMode').textContent = depth ? '深度视角 · 近深远浅' : '普通视角 · 腕部安装';
    });
    $('robotSelect').value = robot;
    $('robotSelect').onchange = () => { const r = $('robotSelect').value; location.assign(r === 'panda' ? '/' : r === 'panda_dual' ? '/panda-dual/' : r === 'piper' ? '/piper-wasm/single/' : '/piper-wasm/dual/?dual=1'); };
    const names = { lift_pot: '双臂抬锅', stack_blocks_two: '积木堆叠', fruit_dual: '双臂水果入篮' };
    const scenes = listScenes();
    for (const option of scenes) { const el = document.createElement('option'); el.value = option.id; el.textContent = option.title || names[option.id] || option.instruction; $('sceneSelect').append(el); }
    if (scenes.length) $('sceneSelect').value = initial;
    $('sceneSelect').onchange = () => run(() => { const id = $('sceneSelect').value; selectScene(id); }, '切换任务');
    $('btnReset').onclick = () => run(reset, '重置场景');
    $('btnFocus').onclick = () => document.body.classList.toggle('focus-mode');
    $('btnHold')?.remove();
    return { refresh, ready() { $('renderStatus').hidden = true; $('lastAction').textContent = '浏览器仿真已就绪'; refresh(); $('sceneSelect').value = getState().sceneId; setBusy(false); }, fail(e) { $('renderStatus').textContent = '加载失败：' + e.message; }, run, setBusy };
  };
})(window);
