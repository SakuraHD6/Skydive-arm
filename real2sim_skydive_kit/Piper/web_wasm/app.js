/* Piper single-arm and reference-style dual-arm browser controls. */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const dual = new URLSearchParams(location.search).get('dual') === '1';
  let sim, side = dual ? 'left' : 'single', busy = true, frame = 'world', mm = 20, deg = 5, swapped = false;
  const pose = [], jointRows = [];
  const axes = [['X', '前后'], ['Y', '左右'], ['Z', '上下'], ['Rx', '滚转'], ['Ry', '俯仰'], ['Rz', '偏航']];
  let shell;
  if (dual) $('armName').textContent = '双臂';
  function busySet(v) { busy = v; document.querySelectorAll('button,input').forEach(b => { b.disabled = v; }); $('busyToast').classList.toggle('show', v); }
  async function run(fn, label) {
    if (busy || !sim) return;
    busySet(true); $('warning').textContent = ''; await new Promise(requestAnimationFrame);
    try { await fn(); $('lastAction').textContent = label; }
    catch (e) { $('warning').textContent = e.message; $('lastAction').textContent = '动作未执行'; }
    finally { render(); busySet(false); }
  }
  function render() {
    if (!sim) return;
    if (dual) { shell?.refresh(); return; }
    const s = sim.getState(), rpy = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...s.tcp.q), 'ZYX');
    [...s.tcp.p.map(v => v * 1000), rpy.x, rpy.y, rpy.z].forEach((v, i) => { pose[i].textContent = (i < 3 ? v : v * 180 / Math.PI).toFixed(1); });
    jointRows.forEach((row, i) => { row.out.textContent = s.jointsDeg[i].toFixed(1) + '°'; if (row.input !== document.activeElement) row.input.value = s.jointsDeg[i]; });
    $('gripperWidth').textContent = s.gripperMm.toFixed(1) + ' mm'; $('gripperRange').value = s.gripperMm;
    $('taskProgress').textContent = `${s.task.inBasket} / 3${s.task.success ? ' · 已完成' : ''}`; $('successBadge').hidden = !s.task.success;
  }
  if (dual) {
    shell = setupDualReference({
      robot: 'piper_dual', title: 'Piper 双臂 · 桌沿工作台', initial: 'fruit_dual', maxGrip: 70,
      step: { mm: 5, deg: 1 }, listScenes: () => [{ id: 'fruit_dual', title: '双臂水果入篮' }],
      selectScene: () => sim.reset(), reset: () => sim.reset(),
      move: (arm, delta, coordinates) => sim.moveEE(arm, delta, coordinates),
      grip: (arm, value) => sim.setGripper(arm, value), getState: () => sim.getState(),
      syncMotion: (delta, coordinates) => { sim.moveEE('left', delta, coordinates); sim.moveEE('right', delta, coordinates); },
      setDepth: (arm, enabled) => sim.view.setDepth(arm, enabled),
      onArm: (arm) => { side = arm; sim.selectArm(arm); },
    });
  } else {
    $('robotSelect').value = 'piper'; $('sceneSelect').options[0].value = 'fruit'; $('sceneSelect').value = 'fruit';
    $('sceneSelect').onchange = () => run(() => sim.reset(), '重置水果场景');
    $('robotSelect').onchange = () => { const r = $('robotSelect').value; location.assign(r === 'panda' ? '../../franka_panda/web_wasm/' : r === 'panda_dual' ? '../../franka_panda/web_wasm/dual/' : r === 'piper' ? './' : './dual.html'); };
    $('wristLabel').textContent = '腕部相机';
    document.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
      const steps = { fine: [10, 5], medium: [20, 10], large: [40, 20] };
      [mm, deg] = steps[b.dataset.step];
      document.querySelectorAll('[data-step]').forEach(x => x.classList.toggle('active', x === b));
    });
  }
  if (!dual) axes.forEach(([name, desc], i) => {
    const row = document.createElement('div'); row.className = 'axis-row axis-' + name[0].toLowerCase();
    for (const sign of [-1, 1]) {
      const b = document.createElement('button'); b.textContent = sign < 0 ? '−' : '+';
      b.setAttribute('aria-label', `${name} ${sign < 0 ? '减少' : '增加'}`);
      b.onclick = () => run(() => { const d = [0, 0, 0, 0, 0, 0]; d[i] = sign * (i < 3 ? mm : deg); sim.moveEE(side, d, frame); }, `${name} ${sign < 0 ? '减少' : '增加'}`);
      row.append(b); if (sign < 0) { const span = document.createElement('span'); span.innerHTML = `${name}<small>${desc}</small>`; row.append(span); }
    }
    $('axisControls').append(row);
    const reading = document.createElement('div'); reading.className = 'reading'; reading.innerHTML = `<label>${name} / ${i < 3 ? 'mm' : '°'}</label><strong>—</strong>`;
    $('poseReadings').append(reading); pose.push(reading.querySelector('strong'));
  });
  if (!dual) for (let i = 0; i < 6; i++) {
    const [l, h] = PiperKinematics.limits[i].map(v => v * 180 / Math.PI), row = document.createElement('div');
    row.className = 'joint-row'; row.innerHTML = `<label>J${i + 1}</label><input type="range" min="${l}" max="${h}" step=".1"><output>—</output>`;
    const input = row.querySelector('input'), out = row.querySelector('output');
    for (const sign of [-1, 1]) { const b = document.createElement('button'); b.textContent = sign < 0 ? '−' : '+'; b.onclick = () => run(() => { const q = sim.getState().jointsDeg; q[i] += sign; sim.setJoints(side, q); }, `J${i + 1}`); row.append(b); }
    input.onchange = () => run(() => { const q = sim.getState().jointsDeg; q[i] = Number(input.value); sim.setJoints(side, q); }, `设定 J${i + 1}`);
    $('jointControls').append(row); jointRows.push({ input, out });
  }
  function syncJointEye(open) {
    $('jointEye').setAttribute('aria-expanded', String(open));
    $('jointEye').setAttribute('aria-label', open ? '收起关节角控制' : '展开关节角控制');
    $('jointEye').title = open ? '收起关节角控制' : '展开关节角控制';
    document.querySelector('#jointPanel .closed-hint').textContent = open ? '已展开' : '已收起';
  }
  if (!dual) {
    document.querySelectorAll('[data-frame]').forEach(b => b.onclick = () => { frame = b.dataset.frame; document.querySelectorAll('[data-frame]').forEach(x => x.classList.toggle('active', x === b)); });
    document.querySelectorAll('[data-grip-delta]').forEach(b => b.onclick = () => run(() => sim.setGripper(side, Math.max(0, Math.min(70, sim.getState().gripperMm + Number(b.dataset.gripDelta)))), b.textContent));
    document.querySelectorAll('[data-grip]').forEach(b => b.onclick = () => run(() => sim.setGripper(side, Number(b.dataset.grip)), b.textContent));
    $('gripperRange').onchange = () => run(() => sim.setGripper(side, Number($('gripperRange').value)), '调整夹爪');
    $('btnReset').onclick = () => run(() => sim.reset(), '重置场景'); $('btnHold').onclick = () => run(() => sim.hold(), '保持当前姿态');
    $('btnFocus').onclick = () => { document.body.classList.toggle('focus-mode'); $('exitFocus').hidden = !document.body.classList.contains('focus-mode'); };
    $('exitFocus').onclick = () => { document.body.classList.remove('focus-mode'); $('exitFocus').hidden = true; };
    $('btnSwap').onclick = () => { swapped = !swapped; sim.view.setCameras(swapped); $('mainLabel').textContent = swapped ? '腕部相机 · 实时 WebGL' : '主视角 · 实时 WebGL'; };
    $('btnRecenter').onclick = () => sim.view.resetView();
    $('btnFullscreen').onclick = async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await $('viewport').requestFullscreen(); };
    $('jointEye').onclick = () => { const closed = $('jointPanel').classList.toggle('closed'); $('controlColumn').classList.toggle('body-hidden', closed); syncJointEye(!closed); };
  }
  syncJointEye(false);
  try {
    await PiperGeometryReady;
    sim = createPiperSimulation(await loadPhysicsEngine(), dual);
    window.piper = Object.freeze({ getState: () => sim.getState(), setJoints: q => sim.setJoints(side, q), moveEE: (d, f) => sim.moveEE(side, d, f), moveTo: p => sim.moveTo(side, p), setGripper: g => sim.setGripper(side, g), reset: () => sim.reset(), selectArm: s => { side = s; return sim.selectArm(s); }, physics: sim.physics, view: sim.view });
    render(); dual ? shell.ready() : ($('renderStatus').hidden = true, $('lastAction').textContent = 'Piper Wasm 已就绪', busySet(false));
  } catch (e) { console.error(e); dual ? shell.fail(e) : ($('renderStatus').textContent = '加载失败：' + e.message, $('busyToast').classList.remove('show')); }
})();
