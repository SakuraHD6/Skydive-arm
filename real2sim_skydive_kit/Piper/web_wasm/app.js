/* Piper single-arm and reference-style dual-arm browser controls. */
(async () => {
  'use strict';
  const ui = ArmStudio.ui;
  const $ = (id) => document.getElementById(id);
  let count = 0;
  let sim, side = 'single', busy = true, frame = 'world', mm = 20, deg = 5, swapped = false;
  const pose = [], jointRows = [];
  const axes = [['X', '前后'], ['Y', '左右'], ['Z', '上下'], ['Rx', '滚转'], ['Ry', '俯仰'], ['Rz', '偏航']];
  function busySet(v) { busy = v; document.querySelectorAll('button:not(.language-switch button),input').forEach(b => { b.disabled = v; }); $('busyToast').classList.toggle('show', v); }
  const jog = ArmStudio.jogControls();
  function bindJog(el, action, label) {
    jog.bind(el, 'single', () => !busy && !!sim && execute(action, label));
  }
  async function run(fn, label) {
    if (busy || !sim) return;
    jog.releaseAll(); busySet(true); await new Promise(requestAnimationFrame);
    try { execute(fn, label); } finally { busySet(false); }
  }
  function execute(fn, label) {
    ui.text($('warning'), '');
    try {
      fn(); ui.text($('lastAction'), label);
      $('actionCount').textContent = String(label === '重置场景' ? (count = 0) : ++count);
      return true;
    }
    catch (e) { ui.text($('warning'), e.message); ui.text($('lastAction'), '动作未执行'); return false; }
    finally { render(); }
  }
  function render() {
    if (!sim) return;
    const s = sim.getState(), [w, x, y, z] = s.tcp.q;
    const rpy = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(x, y, z, w), 'ZYX');
    const values = [...s.tcp.p.map(v => v * 1000), ...[rpy.x, rpy.y, rpy.z].map(a => a * 180 / Math.PI)];
    values.forEach((value, i) => { pose[i].textContent = (Math.abs(value) < .05 ? 0 : value).toFixed(1); });
    jointRows.forEach(({input, out}, i) => {
      out.textContent = s.jointsDeg[i].toFixed(1) + '°';
      if (document.activeElement !== input) input.value = s.jointsDeg[i];
    });
    $('gripperWidth').textContent = s.gripperMm.toFixed(1) + ' mm';
    if (document.activeElement !== $('gripperRange')) $('gripperRange').value = s.gripperMm;
    $('successBadge').hidden = !s.task.success;
  }
  for(const task of TaskKit.available('piper'))$('sceneSelect').add(new Option(task.title,task.id));
  $('sceneSelect').value=PiperTasks.task?.id||'fruit';
  if(PiperTasks.task){
    ui.text($('taskTitle'),PiperTasks.task.title);
    ui.text($('instruction'),PiperTasks.task.instruction);
  }
  ui.refresh($('sceneSelect'));
  $('sceneSelect').onchange=()=>TaskKit.switchTo($('sceneSelect').value);
  for (const key of ['mm', 'deg']) {
    const steps = document.querySelectorAll('[data-' + key + ']');
    for (const step of steps) step.onclick = () => {
      if (key === 'mm') mm = Number(step.dataset.mm); else deg = Number(step.dataset.deg);
      $(key + 'Value').textContent = key === 'mm' ? mm + ' mm' : deg + '°';
      for (const item of steps) item.classList.toggle('active', step === item);
    };
  }
  axes.forEach(([name, desc], i) => {
    const row = document.createElement('div'); row.className = 'axis-row axis-' + name[0].toLowerCase();
    for (const sign of [-1, 1]) {
      const b = document.createElement('button'); b.textContent = sign < 0 ? '−' : '+';
      b.setAttribute('aria-label', `${name} ${sign < 0 ? '减少' : '增加'}`);
      bindJog(b, () => { const d = [0, 0, 0, 0, 0, 0]; d[i] = sign * (i < 3 ? mm : deg); sim.moveEE(side, d, frame); }, b.getAttribute('aria-label'));
      row.append(b); if (sign < 0) { const span = document.createElement('span'); span.innerHTML = `${name}<small>${desc}</small>`; row.append(span); }
    }
    $(i < 3 ? 'translationControls' : 'rotationControls').append(row);
    const reading = document.createElement('div'); reading.className = 'reading'; reading.innerHTML = `<label>${name} / ${i < 3 ? 'mm' : '°'}</label><strong>—</strong>`;
    $('poseReadings').append(reading); pose.push(reading.querySelector('strong'));
  });
  for (let i = 0; i < 6; i++) {
    const [l, h] = PiperKinematics.limits[i].map(v => v * 180 / Math.PI), row = document.createElement('div');
    row.className = 'joint-row'; row.innerHTML = `<label>J${i + 1}</label><input type="range" min="${l}" max="${h}" step=".1" aria-label="J${i+1} 关节角"><output>—</output>`;
    const input = row.querySelector('input'), out = row.querySelector('output');
    for (const sign of [-1, 1]) {
      const b = document.createElement('button'); b.textContent = sign < 0 ? '−' : '+';
      b.setAttribute('aria-label', 'J' + (i + 1) + (sign < 0 ? ' 减少' : ' 增加'));
      bindJog(b, () => { const q = sim.getState().jointsDeg; q[i] += sign; sim.setJoints(side, q); }, 'J' + (i + 1));
      row.append(b);
    }
    input.onchange = () => run(() => { const q = sim.getState().jointsDeg; q[i] = Number(input.value); sim.setJoints(side, q); }, `设定 J${i + 1}`);
    $('jointControls').append(row); jointRows.push({ input, out });
  }
  function syncJointEye(open) {
    $('jointEye').setAttribute('aria-expanded', String(open));
    ui.attr($('jointEye'), 'aria-label', open ? '收起关节角控制' : '展开关节角控制');
    ui.attr($('jointEye'), 'title', open ? '收起关节角控制' : '展开关节角控制');
  }
  {
    document.querySelectorAll('[data-frame]').forEach(b => b.onclick = () => { frame = b.dataset.frame; document.querySelectorAll('[data-frame]').forEach(x => x.classList.toggle('active', x === b)); });
    document.querySelectorAll('[data-grip-delta]').forEach(b => bindJog(b, () => sim.setGripper(side, Math.max(0, Math.min(PiperModel.maxGap, sim.getState().gripperMm + Number(b.dataset.gripDelta)))), b.dataset.gripDelta === '-5' ? '减小 5 mm' : '增大 5 mm'));
    document.querySelectorAll('[data-grip]').forEach(b => b.onclick = () => run(() => sim.setGripper(side, Number(b.dataset.grip)), b.dataset.grip === '0' ? '闭合' : '张开'));
    $('gripperRange').onchange = () => run(() => sim.setGripper(side, Number($('gripperRange').value)), '调整夹爪');
    $('btnReset').onclick = () => run(() => sim.reset(), '重置场景'); $('btnHold').onclick = () => run(() => sim.hold(), '保持当前姿态');
    $('btnFocus').onclick = () => { document.body.classList.toggle('focus-mode'); $('exitFocus').hidden = !document.body.classList.contains('focus-mode'); ArmStudio.toggleLabel($('btnFocus'), !$('exitFocus').hidden); };
    $('exitFocus').onclick = () => { document.body.classList.remove('focus-mode'); $('exitFocus').hidden = true; ArmStudio.toggleLabel($('btnFocus'), false); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $('exitFocus').click(); });
    $('btnSwap').onclick = () => { swapped = !swapped; sim.view.setCameras(swapped); ui.text($('mainLabel'), swapped ? '腕部相机' : '主视角'); ui.text($('wristLabel'), swapped ? '主视角' : '腕部相机'); };
    $('btnRecenter').onclick = () => sim.view.resetView();
    $('btnFullscreen').onclick = async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await $('viewport').requestFullscreen(); };
    $('jointEye').onclick = () => { const closed = $('jointPanel').classList.toggle('closed'); $('controlColumn').classList.toggle('body-hidden', closed); syncJointEye(!closed); };
  }
  syncJointEye(false);
  try {
    ui.refresh(document.querySelector('main'));
    await PiperGeometryReady;
    sim = createPiperSimulation(await loadPhysicsEngine(), false, render);
    window.piper = Object.freeze({ getState: () => sim.getState(), setJoints: q => sim.setJoints(side, q), moveEE: (d, f) => sim.moveEE(side, d, f), moveTo: p => sim.moveTo(side, p), setGripper: g => sim.setGripper(side, g), reset: () => sim.reset(), selectArm: s => { side = s; return sim.selectArm(s); }, captureDepth: sim.captureDepth, physics: sim.physics, view: sim.view });
    render(); $('renderStatus').hidden = true; ui.text($('lastAction'), '仿真已就绪'); busySet(false);
    document.body.classList.add('ready');
  } catch (e) { console.error(e); ui.text($('renderStatus'), '加载失败：' + e.message); $('busyToast').classList.remove('show'); }
})();
