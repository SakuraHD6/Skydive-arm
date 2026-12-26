// Geometry and spawn coordinates belong to the simulator, never the IK.
// Derived from skydive-in-robotics (MIT), copyright 2026 619lyz; see licenses/.
(function () {
  'use strict';
  const K = PandaKinematics,
    T = THREE,
    rad = Math.PI / 180;
  const quat = (q) => new T.Quaternion().fromArray(q);
  const tasks = [
    {
      id: 'spatial03',
      title: '桌面取碗',
      ref: 'LIBERO-Spatial 03',
      instruction: '将桌面中央的黑碗放到白盘上',
      start: [0.448, 0, 0],
      goal: [0.526, 0.205, 0.006],
    },
    {
      id: 'spatial06',
      title: '叠碗分离',
      ref: 'LIBERO-Spatial 06',
      instruction: '将白色烤盅上的黑碗放到白盘上',
      start: [0.398, -0.095, 0.041],
      goal: [0.55, 0.16, 0.006],
    },
    {
      id: 'block',
      title: '积木归位',
      ref: '桌面训练 01',
      instruction: '把红色积木放进红色方框内',
      start: [0.42, -0.085, 0],
      goal: [0.55, 0.15, 0.004],
    },
    {
      id: 'can',
      title: '饮料收纳',
      ref: '桌面训练 02',
      instruction: '将黄色饮料罐放入蓝绿色收纳篮',
      start: [0.46, 0.055, 0],
      goal: [0.395, -0.205, 0.009],
    },
    {
      id: 'ring',
      title: '圆环套柱',
      ref: '桌面训练 03',
      instruction: '将蓝色圆环套到橙色立柱上',
      start: [0.405, 0.09, 0],
      goal: [0.56, -0.115, 0.012],
    },
    { ...TaskKit.selected('panda', 'flip_cup'), ref: 'BiGym2 · FlipCup',
      start: [.50, .13, .1082], goal: [0, 0, 0] },
  ];
  const vector = (a, n) => {
    if (
      !(Array.isArray(a) || ArrayBuffer.isView(a)) ||
      a.length !== n ||
      !Array.from(a).every(Number.isFinite)
    )
      throw new TypeError('需要 ' + n + ' 个有限数值');
    return Array.from(a);
  };
  const rounded = (x) => Math.round(x * 1e6) / 1e6 || 0;
  const mm = (p) => p.map((x) => rounded(x * 1000));
  const rpy = (q) => {
    const r = new T.Euler().setFromQuaternion(quat(q), 'ZYX');
    return [r.x, r.y, r.z].map((x) =>
      Math.abs(x) < 1e-9 ? 0 : Math.abs(Math.abs(x) - Math.PI) < 1e-8 ? 180 : rounded(x / rad),
    );
  };
  // Minimum height of the actual visual vertices in the world frame. Tests
  // the table plane only, not self-collisions or contacts with scenery.
  function penetrates(pose, body) {
    const [x, y, z, w] = pose.q,
      h = pose.p[2] + 0.00005;
    const a = 2 * (x * z - y * w),
      b = 2 * (y * z + x * w),
      c = 1 - 2 * (x * x + y * y);
    for (const part of PandaAssets[body]) {
      const v = part.positions;
      for (let i = 0; i < v.length; i += 3)
        if (v[i] * a + v[i + 1] * b + v[i + 2] * c + h < 0) return true;
    }
    return false;
  }
  function checkPlane(m) {
    if (
      penetrates(m.left, 'finger') ||
      penetrates(m.right, 'finger') ||
      penetrates(m.hand, 'hand') ||
      m.links.some((pose, i) => i > 1 && penetrates(pose, 'link' + i))
    )
      throw new RangeError('动作受限');
  }

  window.createSimulation = function (mj, onState, onInterrupt = () => {}) {
    let config = tasks.find((task) => task.id === 'block'),
      controls = { joint: false, ee: true };
    let successFrames = 0;
    const view = SkyViewport(config);
    let physics = buildPhysics(mj, view.objects());
    const listeners = new Set();
    let serial = 0,
      reported = null,
      lag = 0,
      last = performance.now();

    function feedback() {
      const { joints, width, left, right } = physics.read();
      const model = K.fk(joints, width / 1000);
      // A real contact can make the finger slide coordinates slightly unequal.
      if (Math.abs(left - right) > 1e-7) {
        model.left = K.fk(joints, left * 2).left;
        model.right = K.fk(joints, right * 2).right;
      }
      return { joints, width, model };
    }
    // This console deliberately exposes goal feedback, like its native counterpart.
    // It does not affect the controller, IK or physical contact model.
    function getState() {
      const { model, joints, width } = feedback(),
        tcp = model.tcp;
      return {
        revision: serial,
        jointsDeg: joints.map((x) => rounded(x / rad)),
        tcp: {
          positionMm: mm(tcp.p),
          rpyDeg: rpy(tcp.q),
          quaternion: tcp.q.map((x) => Math.round(x * 1e9) / 1e9 || 0),
        },
        gripperMm: Math.round(width * 100) / 100,
        sceneId: config.id,
        sceneTitle: config.title,
        instruction: config.instruction,
        controls: { ...controls },
        task: taskStatus(width),
      };
    }
    // The existing native controller exposes goal feedback; preserve that
    // interface here rather than importing the reference's hidden-goal policy.
    // Coordinates are never used by the on-screen controls or IK.
    function taskStatus(width) {
      if (config.id === 'flip_cup') return physics.cupStatus();
      const item = physics.objectPosition(config.id.startsWith('spatial') ? 'bowl' : config.id);
      if (!item) return { success: false, goalErrorMm: 0 };
      const distance = Math.hypot(item[0] - config.goal[0], item[1] - config.goal[1]);
      const goalZ = config.id.startsWith('spatial') ? 0.015 : config.goal[2];
      // Ring seating is a vertical relation, not merely planar proximity.
      const aligned = config.id === 'ring'
        ? distance < 0.01 && item[2] > 0.006 && item[2] < 0.022
        : distance <= 0.05 && Math.abs(item[2] - goalZ) < 0.035;
      successFrames = aligned && width > 70 ? successFrames + 1 : 0;
      return { success: successFrames >= 3, goalErrorMm: Math.round(distance * 10000) / 10 };
    }
    function refresh(command = false) {
      const changed = physics.paint();
      const { model, joints, width } = feedback();
      const task = taskStatus(width);
      const completed = task.success;
      const moved =
        !reported ||
        Math.abs(reported.width - width) > 0.004 ||
        joints.some((q, i) => Math.abs(q - reported.joints[i]) > 1e-6) ||
        completed !== reported.completed || task.tiltDeg !== reported.tiltDeg;
      if (changed || moved || command) view.update(model);
      if (!moved && !command) return;
      reported = { joints, width, completed, tiltDeg: task.tiltDeg };
      serial++;
      const state = getState();
      onState(state);
      for (const f of listeners) {
        try {
          f(state);
        } catch (e) {
          console.error(e);
        }
      }
      return state;
    }
    function checkJoints(deg) {
      return vector(deg, 7).map((x, i) => {
        const [lo, hi] = K.limits[i];
        if (x * rad < lo - 1e-8 || x * rad > hi + 1e-8)
          throw new RangeError('J' + (i + 1) + ' 超出关节限位');
        return Math.max(lo, Math.min(hi, x * rad));
      });
    }
    function validateGap(gap) {
      if (!Number.isFinite(gap) || gap < 0 || gap > 80)
        throw new RangeError('夹爪开度应为 0 到 80 mm');
      return gap;
    }
    function execute(q, gap) {
      if (q) checkPlane(K.fk(q, physics.read().width / 1000));
      if (gap !== undefined) validateGap(gap);
      physics.drive(q, gap);
      last = performance.now();
      lag = 0;
      return refresh(true);
    }
    function setJoints(deg) {
      return execute(checkJoints(deg));
    }
    function jogJoint(i, deg) {
      if (!Number.isInteger(i) || i < 1 || i > 7 || !Number.isFinite(deg))
        throw new RangeError('关节编号为 1 至 7，增量单位为度');
      const q = physics.read().joints.map((x) => x / rad);
      q[i - 1] += deg;
      return setJoints(q);
    }
    function moveEE(delta, frame = 'world') {
      return execute(K.solveIncrement(physics.read().joints, delta, frame));
    }
    function step(action) {
      if (
        !action ||
        typeof action !== 'object' ||
        Array.isArray(action) ||
        !['joints', 'ee', 'gripper'].some((k) => Object.hasOwn(action, k)) ||
        Object.keys(action).some((k) => !['joints', 'ee', 'frame', 'gripper'].includes(k))
      )
        throw new TypeError('组合指令需要 joints、ee 或 gripper');
      if ('frame' in action && !['world', 'tool'].includes(action.frame))
        throw new TypeError('坐标系应为 world 或 tool');
      const { joints } = physics.read();
      let q = null,
        gap;
      if ('joints' in action)
        q = checkJoints(vector(action.joints, 7).map((v, i) => v + joints[i] / rad));
      if ('ee' in action) q = K.solveIncrement(q || joints, action.ee, action.frame);
      if ('gripper' in action) {
        if (!Number.isFinite(action.gripper)) throw new TypeError('夹爪增量应为有限数值');
        gap = getState().gripperMm + action.gripper;
      }
      return execute(q, gap);
    }
    // Pointer drags and the gripper run in real time, accumulating short IK
    // references while the physical joints are still following the last one.
    const manual = {
      moveEE(delta, frame) {
        const q = K.solveIncrement(physics.seed(), delta, frame);
        checkPlane(K.fk(q, physics.read().width / 1000));
        physics.track(q);
      },
      setGripper(gap) {
        physics.jaw(validateGap(gap));
      },
      stop() {
        physics.stop();
      },
    };
    function restart() {
      view.resetView();
      lag = 0;
      last = performance.now();
      return refresh(true);
    }
    function reset() {
      onInterrupt();
      physics.reset();
      successFrames = 0;
      return restart();
    }
    function listScenes() {
      return tasks.map(({ id, title, instruction, ref }) => ({ id, title, instruction, ref }));
    }
    function selectScene(id) {
      const next = tasks.find((task) => task.id === id);
      if (!next) throw new RangeError('未知场景');
      if (next === config) return reset();
      onInterrupt();
      view.changeScene(next);
      let fresh;
      try {
        fresh = buildPhysics(mj, view.objects());
      } catch (err) {
        view.changeScene(config);
        throw err;
      }
      physics.dispose();
      physics = fresh;
      config = next;
      successFrames = 0;
      return restart();
    }
    function setControls(flags) {
      if (
        !flags ||
        typeof flags !== 'object' ||
        !Object.keys(flags).length ||
        Object.entries(flags).some(
          ([k, v]) => !['joint', 'ee'].includes(k) || typeof v !== 'boolean',
        )
      )
        throw new TypeError('请用布尔值指定 joint 或 ee 控制区显隐');
      onInterrupt();
      physics.stop();
      controls = { ...controls, ...flags };
      return refresh(true);
    }
    const api = Object.freeze({
      listScenes,
      selectScene,
      setControls,
      step,
      getState,
      setJoints,
      jogJoint,
      moveEE,
      setGripper: (mm) => execute(null, validateGap(mm)),
      reset,
      capture: (camera) => view.capture(camera),
      observe: () => ({ state: getState(), ...view.observe() }),
      subscribe(fn) {
        if (typeof fn !== 'function') throw new TypeError('请传入回调函数');
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    });
    function loop(now) {
      lag += Math.max(0, Math.min((now - last) * 0.001, 0.1));
      last = Math.max(last, now);
      const n = Math.floor(lag / physics.dt);
      if (n) {
        physics.live(n);
        lag -= n * physics.dt;
        refresh();
      }
      view.draw();
      requestAnimationFrame(loop);
    }
    restart();
    requestAnimationFrame(loop);
    return { view, api, manual };
  };
})();
