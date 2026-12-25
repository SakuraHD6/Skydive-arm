/* Reference dual-arm UI (skydive-in-robotics web/dual/ui.js, MIT) adapted to an
 * adapter so Panda and Piper share one layout. Physics stays robot-specific. */
(function (root) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const sides = ['left', 'right'], names = { left: '左臂', right: '右臂' };
  const axes = ['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz'];
  const icon = (name) => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
  root.mountDualReference = function (adapter) {
    const { robot, maxGrip, scenes } = adapter;
    let api, linked = false, frame = 'world', timer;
    const main = document.querySelector('main');
    main.classList.add('studio');
    ArmStudio.header(robot, $('task'));
    main.querySelector('.scene-tools .task').remove();
    const tools = main.querySelector('.scene-tools');
    main.insertAdjacentHTML('afterbegin',
      '<section class="task-row" aria-label="任务说明"><h2 class="scene-choice">' + ArmStudio.icon('target') + '<span id="taskTitle"></span></h2>' +
      '<p id="instruction"></p><span class="task-complete" id="successBadge" role="status" hidden>已完成</span></section>');
    main.querySelector('.task-row').append(tools);
    $('reset').hidden = true;
    $('task').setAttribute('aria-label','选择场景');
    function focus(enabled) {
      stop();
      document.body.classList.toggle('focus-mode', enabled);
      ArmStudio.toggleLabel($('btnFocus'), enabled);
    }
    $('btnFocus').onclick = () => focus(!document.body.classList.contains('focus-mode'));
    $('btnReset').onclick = () => change(() => adapter.reset(api));
    const primary = main.querySelector('.primary');
    primary.insertAdjacentHTML('beforeend', '<div class="viewport-toolbar">' +
      '<button class="icon-btn" id="btnRecenter" title="恢复默认视角" aria-label="恢复默认视角">' + ArmStudio.icon('target') + '</button>' +
      '<button class="icon-btn" id="btnFullscreen" title="全屏查看" aria-label="全屏查看">' + ArmStudio.icon('fit') + '</button></div>');
    $('btnRecenter').onclick = () => adapter.resetView(api);
    $('btnFullscreen').onclick = async () => {
      try { if (document.fullscreenElement) await document.exitFullscreen(); else await primary.requestFullscreen(); }
      catch (error) { warn(error); }
    };
    $('bar').insertAdjacentHTML('beforeend', '<button type="button" id="jointEye" aria-expanded="false" aria-controls="jointPanels" aria-label="展开关节角控制">' + ArmStudio.icon('sliders') + '关节角' + ArmStudio.icon('chevron') + '</button>');
    $('bar').insertAdjacentHTML('afterend', '<section class="joint-panels" id="jointPanels" aria-label="关节角控制" hidden></section>');
    $('jointEye').onclick = () => {
      const open = $('jointPanels').hidden;
      $('jointPanels').hidden = !open;
      $('jointEye').setAttribute('aria-expanded', String(open));
      $('jointEye').setAttribute('aria-label', open ? '收起关节角控制' : '展开关节角控制');
    };
    const jointRows = [], jointJog = ArmStudio.jogControls();
    for (const side of sides) {
      const panel = document.createElement('section');
      panel.className = 'panel joint-panel ' + side;
      panel.innerHTML = '<h3>' + names[side] + ' · ' + adapter.jointLimits.length + ' 轴</h3>';
      adapter.jointLimits.forEach(([lo, hi], i) => {
        const row = document.createElement('div'); row.className = 'joint-row';
        row.innerHTML = `<label>J${i + 1}</label><input type="range" min="${lo}" max="${hi}" step="0.1" aria-label="${names[side]} J${i + 1} 关节角"><output>—</output>`;
        const slider = row.querySelector('input'), out = row.querySelector('output');
        for (const sign of [-1, 1]) {
          const b = document.createElement('button'); b.type = 'button'; b.textContent = sign < 0 ? '−' : '+';
          b.setAttribute('aria-label', `${names[side]} J${i + 1} ${sign < 0 ? '减小' : '增大'} 1 度`);
          jointJog.bind(b, side, () => run(() => {
            const q = adapter.getState(api)[side].jointsDeg.slice(); q[i] += sign;
            adapter.setJoints(api, side, q); render(adapter.getState(api));
            return true;
          }) === true);
          row.append(b);
        }
        slider.onchange = () => run(() => {
          const q = adapter.getState(api)[side].jointsDeg.slice(); q[i] = Number(slider.value);
          adapter.setJoints(api, side, q); render(adapter.getState(api));
        });
        panel.append(row); jointRows.push({ side, i, slider, out });
      });
      $('jointPanels').append(panel);
    }
    for (const side of sides) {
      document.querySelector('.feed.' + side).insertAdjacentHTML('beforeend',
        `<div class="camera-mode" role="group" aria-label="${side === 'left' ? '左' : '右'}腕图像类型">` +
        `<button type="button" data-camera-side="${side}" data-camera-mode="rgb" aria-pressed="true">彩色</button>` +
        `<button type="button" data-camera-side="${side}" data-camera-mode="depth" aria-pressed="false">深度</button></div>`);
    }
    document.querySelectorAll('[data-camera-mode]').forEach((b) => b.onclick = () => {
      const side = b.dataset.cameraSide, depth = b.dataset.cameraMode === 'depth';
      adapter.setDepth(api, side, depth);
      document.querySelectorAll(`[data-camera-side="${side}"]`).forEach((x) => pressed(x, x === b));
    });
    $('task').innerHTML = scenes.map((s) => `<option value="${s.id}">${s.title}</option>`).join('');
    if (adapter.hideShuffle) $('shuffleTask').hidden = true;
    function warn(error) {
      clearTimeout(timer);
      $('message').textContent = error.message || String(error);
      $('message').hidden = false;
      timer = setTimeout(() => { $('message').hidden = true; }, 2200);
    }
    function run(fn) { try { return fn(); } catch (e) { stop(); warn(e); } }
    function pressed(el, value) { el.setAttribute('aria-pressed', String(value)); }
    function stepPicker(id, units, values, limit) {
      const input = $(id), label = input.parentElement;
      let current = +input.value;
      const choices = values.map((n) => {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.dataset.step = n; btn.textContent = n;
        btn.setAttribute('aria-label', (id === 'mm' ? '平移 ' : '旋转 ') + n + units);
        label.before(btn); btn.onclick = () => set(n);
        return btn;
      });
      function set(v) {
        if (!Number.isFinite(v) || v < 0.01 || v > limit) { warn(new Error('步长范围 0.01–' + limit + ' ' + units)); v = current; }
        current = v; input.value = v;
        for (const c of choices) pressed(c, +c.dataset.step === v);
        label.classList.toggle('custom', !values.includes(v));
      }
      input.onfocus = () => input.select();
      input.onblur = () => set(Number(input.value.trim()));
      input.onkeydown = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); input.value = current; input.blur(); }
        if (e.key === 'Enter') input.blur();
      };
      set(current);
      return () => current;
    }
    const mm = stepPicker('mm', 'mm', [1, 2, 5, 10, 20, 50], 100);
    const deg = stepPicker('deg', '°', [0.1, 0.5, 1, 2, 5, 10], 45);
    const active = new Map();
    let pending = [], request = 0;
    function stop() {
      jointJog.releaseAll();
      for (const press of active.values()) press.el.classList.remove('held');
      active.clear(); pending = []; cancelAnimationFrame(request); request = 0;
    }
    function send(batch) {
      const state = adapter.getState(api), commands = {}, seen = new Set();
      for (const part of batch) {
        for (const side of linked ? sides : [part.side]) {
          const key = side + ':' + part.code;
          if (seen.has(key)) continue;
          seen.add(key);
          const cmd = (commands[side] ??= { frame, ee: [0, 0, 0, 0, 0, 0] });
          if (part.axis !== undefined) cmd.ee[part.axis] += part.value * (part.axis < 3 ? mm() : deg());
          else {
            const opening = state[side].gripperMm;
            const target = part.gap ?? Math.min(maxGrip, Math.max(0, opening + (cmd.gripper || 0) + part.value));
            cmd.gripper = target - opening;
          }
        }
      }
      if (Object.keys(commands).length) { adapter.step(api, commands); render(adapter.getState(api)); }
    }
    function pump(now) {
      request = 0;
      const batch = pending; pending = [];
      for (const press of active.values()) if (now >= press.next) { batch.push(press.part); press.next = now + 105; }
      if (batch.length) run(() => send(batch));
      if (active.size && !request) request = requestAnimationFrame(pump);
    }
    function enqueue(part) { pending.push(part); if (!request) request = requestAnimationFrame(pump); }
    function release(e) {
      const press = active.get(e.pointerId);
      if (press) { press.el.classList.remove('held'); active.delete(e.pointerId); }
    }
    function bind(el, part) {
      el.dataset.motion = part.side + '-' + part.code;
      el.oncontextmenu = (e) => e.preventDefault();
      el.onpointerdown = (e) => {
        if (e.button !== 0) return;
        if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
        e.preventDefault();
        if (e.isTrusted) el.setPointerCapture(e.pointerId);
        enqueue(part);
        if (part.gap === undefined) { active.set(e.pointerId, { el, part, next: performance.now() + 350 }); el.classList.add('held'); }
      };
      el.onclick = (e) => { if (e.detail === 0) enqueue(part); };
      el.onlostpointercapture = release;
    }
    for (const event of ['pointerup', 'pointercancel']) window.addEventListener(event, release, true);
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    function button(parent, aria, content, part, cls = '') {
      const el = document.createElement('button');
      el.className = cls; el.type = 'button'; el.innerHTML = content;
      el.setAttribute('aria-label', aria); parent.append(el); bind(el, part);
    }
    const indicators = {};
    const readouts = { left: [], right: [] };
    for (const side of sides) {
      const name = names[side], panel = document.createElement('section');
      panel.className = 'panel ' + side;
      panel.setAttribute('aria-label', name + '末端增量');
      panel.innerHTML = '<header><h2><b>' + (side === 'left' ? 'L' : 'R') + '</b>' + name + '</h2>' +
        '<div class="grip"><div class="arm-value">' + icon('hand') + '<output></output>mm</div></div></header>';
      const grip = panel.querySelector('.grip'), slider = document.createElement('input');
      slider.type = 'range'; slider.min = 0; slider.max = maxGrip; slider.step = 1;
      slider.setAttribute('aria-label', name + '夹爪开度，毫米');
      button(grip, name + '闭合夹爪', '闭合', { side, code: 'close', gap: 0 });
      button(grip, name + '开度减小 1 mm', icon('minus'), { side, code: 'gap-', value: -1 }, 'nudge');
      grip.append(slider);
      button(grip, name + '开度增加 1 mm', icon('plus'), { side, code: 'gap+', value: 1 }, 'nudge');
      button(grip, name + '张开夹爪', '张开', { side, code: 'open', gap: maxGrip });
      let sliding = false;
      slider.oninput = () => { sliding = true; slider.style.setProperty('--fill', slider.value / maxGrip * 100 + '%'); };
      slider.onchange = () => { sliding = false; run(() => send([{ side, code: 'slider', gap: +slider.value }])); };
      slider.onpointercancel = () => { sliding = false; render(adapter.getState(api)); };
      indicators[side] = { slider, out: grip.querySelector('output'), sliding: () => sliding };
      for (let row = 0; row < 2; row++) {
        const axesRow = document.createElement('div');
        axesRow.className = 'axes';
        axesRow.setAttribute('aria-label', row ? '旋转' : '平移');
        for (let i = 3 * row; i < 3 * row + 3; i++) {
          const pair = document.createElement('div'), label = document.createElement('b');
          pair.className = 'pair';
          label.innerHTML = '<span>' + axes[i] + '</span><output title="世界坐标系 · ' + (row ? '角度 (°)' : '位置 (mm)') + '"></output>';
          readouts[side].push(label.querySelector('output'));
          for (const value of [-1, 1]) {
            const code = axes[i] + (value < 0 ? '-' : '+');
            if (value === 1) pair.append(label);
            button(pair, name + ' ' + code, icon(value < 0 ? 'minus' : 'plus'), { side, code, axis: i, value });
          }
          axesRow.append(pair);
        }
        panel.append(axesRow);
      }
      $('panels').append(panel);
    }
    function render(state) {
      if (!state) return;
      for (const row of jointRows) {
        const value = state[row.side].jointsDeg[row.i];
        row.out.textContent = value.toFixed(1) + '°';
        if (document.activeElement !== row.slider) row.slider.value = value;
      }
      $('task').value = state.sceneId;
      const title = scenes.find(s => s.id === state.sceneId)?.title || '';
      const instruction = state.instruction || state.task?.instruction || '';
      if ($('taskTitle').textContent !== title) $('taskTitle').textContent = title;
      if ($('instruction').textContent !== instruction) $('instruction').textContent = instruction;
      if (robot === 'piper_dual') $('successBadge').hidden = !state.task?.success;
      for (const side of sides) {
        const { gripperMm: width, tcp } = state[side], { slider, out, sliding } = indicators[side];
        // Both adapters expose millimetres and xyzw in the world frame for this display.
        const rotation = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...tcp.quaternion), 'ZYX');
        const values = [...tcp.positionMm, ...[rotation.x, rotation.y, rotation.z].map(a => a * 180 / Math.PI)];
        readouts[side].forEach((el, i) => {
          const value = Math.abs(values[i]) < 0.05 ? 0 : values[i];
          const label = value.toFixed(1) + (i < 3 ? ' mm' : '°');
          if (el.value !== label) el.value = label;
        });
        if (!sliding()) { slider.value = width; slider.style.setProperty('--fill', width / maxGrip * 100 + '%'); }
        if (out.value !== width.toFixed(1)) out.value = width.toFixed(1);
      }
    }
    function sync(on) { stop(); linked = on; pressed($('sync'), on); document.body.classList.toggle('linked', on); }
    function change(fn) { sync(false); $('message').hidden = true; run(fn); render(adapter.getState(api)); }
    $('sync').onclick = () => sync(!linked);
    for (const key of ['world', 'tool']) $(key).onclick = () => {
      stop(); frame = key;
      for (const k of ['world', 'tool']) pressed($(k), k === key);
    };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { sync(false); if (document.body.classList.contains('focus-mode')) focus(false); } });
    $('task').onchange = () => change(() => adapter.selectScene(api, $('task').value));
    $('reset').onclick = () => change(() => adapter.reset(api));
    $('shuffleTask').onclick = () => change(() => adapter.randomize(api));
    function fatal(e) {
      stop(); main.inert = true;
      $('busy').textContent = '仿真无法运行，建议用最新版 Chrome 打开。' + e.message;
      $('busy').hidden = false; console.error(e);
    }
    main.inert = true;
    (async () => {
      api = await adapter.create(render, fatal);
      adapter.expose?.(api);
      render(adapter.getState(api));
      $('busy').hidden = true;
      document.body.classList.add('ready');
      main.inert = false;
    })().catch(fatal);
  };
})(window);
