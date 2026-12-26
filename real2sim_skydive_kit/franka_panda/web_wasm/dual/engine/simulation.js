/* World coordinates are shared. Each IK solve takes place in that robot's
 * unrotated base frame. The controller only reads joint and finger feedback. */
(function (root) {
  'use strict';
  const K = root.PandaKinematics,
    T = root.THREE;
  const sides = ['left', 'right'];
  const bases = {
    left: { pos: [-0.648, 0, 0], yaw: 0 },
    right: { pos: [0.648, 0, 0], yaw: Math.PI },
  };
  const table = [1.68, 1];
  const tasks = {
    lift_pot: '两只夹爪分别夹住两侧锅柄，一起将锅水平抬离桌面。',
    stack_blocks_two: '把红色积木放在桌面标记内，再将绿色积木叠在红色积木上，松开双爪。',
    ...Object.fromEntries(TaskKit.available('panda_dual').map(t => [t.id, t.instruction])),
  };
  const number = (x) => Math.round(x * 1e6) / 1e6 || 0;
  const deg = 180 / Math.PI;
  const quat = (q) => new T.Quaternion().fromArray(q);
  function feedback(side, reading) {
    const { joints, width, left, right } = reading,
      base = bases[side];
    const m = K.fk(joints, width / 1000);
    // A real pair of coupled fingers may deflect by different amounts.
    if (Math.abs(left - right) > 1e-8) {
      m.left = K.fk(joints, 2 * left).left;
      m.right = K.fk(joints, 2 * right).right;
    }
    const rotation = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), base.yaw);
    const p = new T.Vector3(...m.tcp.p).applyQuaternion(rotation).add(new T.Vector3(...base.pos));
    const q = rotation.multiply(quat(m.tcp.q));
    const sensed = {
      jointsDeg: joints.map((v) => number(v * deg)),
      gripperMm: number(width),
      tcp: {
        positionMm: p.toArray().map((v) => number(v * 1000)),
        quaternion: q.toArray().map(number),
      },
    };
    return { model: m, sensed };
  }

  function validateObject(obj, allowed) {
    if (
      !obj ||
      typeof obj !== 'object' ||
      Array.isArray(obj) ||
      !Object.keys(obj).length ||
      Object.keys(obj).some((k) => !allowed.includes(k))
    )
      throw new TypeError('双臂动作格式错误');
  }
  function plan(side, input, measured) {
    validateObject(input, ['frame', 'ee', 'gripper', 'joints']);
    const { ee = [0, 0, 0, 0, 0, 0], frame = 'world', gripper = 0 } = input;
    if (!Object.hasOwn(input, 'ee') && !Object.hasOwn(input, 'gripper') && !Object.hasOwn(input, 'joints'))
      throw new TypeError('缺少末端或夹爪增量');
    if (!['tool', 'world'].includes(frame)) throw new TypeError('坐标系必须为 world 或 tool');
    if (
      !Array.isArray(ee) ||
      ee.length !== 6 ||
      !Array.from(ee).every(Number.isFinite) ||
      !Number.isFinite(gripper)
    )
      throw new TypeError('末端需要 6 个有限数，夹爪需要 1 个有限数');
    if (Math.hypot(...ee.slice(0, 3)) > 300 || Math.hypot(...ee.slice(3)) > 90)
      throw new RangeError('每步合计最多平移 300 mm、旋转 90°');
    const target = {};
    if (Object.hasOwn(input, 'joints')) {
      if (!Array.isArray(input.joints) || input.joints.length !== 7 || !input.joints.every(Number.isFinite))
        throw new TypeError('关节增量需要 7 个有限角度');
      target.q = measured.joints.map((v, i) => {
        const q = v + input.joints[i] * Math.PI / 180;
        if (q < K.limits[i][0] || q > K.limits[i][1]) throw new RangeError('J' + (i + 1) + ' 超出关节限位');
        return q;
      });
    }
    if (gripper !== 0) {
      const width = number(measured.width) + gripper;
      if (width < -1e-6 || width > 80.000001) throw new RangeError('夹爪开度应在 0–80 mm 之间');
      target.gap = Math.min(80, Math.max(0, width));
    }
    if (ee.some(Boolean)) {
      const local = ee.slice();
      if (frame === 'world') {
        // Transform both the translation and the rotation vector by R_base^-1.
        const a = bases[side].yaw,
          c = Math.cos(a),
          s = Math.sin(a);
        for (const i of [0, 3]) {
          local[i] = c * ee[i] + s * ee[i + 1];
          local[i + 1] = -s * ee[i] + c * ee[i + 1];
        }
      }
      target.q = K.solveIncrement(measured.joints, local, frame);
    }
    return target;
  }

  root.createDualSimulation = function (mj, onState, onError) {
    const view = root.createDualView({ bases, table });
    let physics,
      props,
      task,
      last,
      lag = 0,
      serial = 0,
      previous,
      disposed = false;
    const status = () => task === 'rack_plates' ? { task: physics.rackStatus() } : {};
    const getState = () => {
      const result = { revision: serial, sceneId: task, instruction: tasks[task], ...status() };
      for (const side of sides) result[side] = feedback(side, physics.read(side)).sensed;
      return result;
    };
    function sync(force = false) {
      const readings = sides.map((side) => physics.read(side));
      const observed = readings.flatMap((s) => [...s.joints, s.left, s.right]);
      const propMoved = physics.paint();
      const feedbackTask = status();
      if (feedbackTask.task) observed.push(Number(feedbackTask.task.success), ...feedbackTask.task.seated.map(Number));
      if (!force && previous && observed.every((v, i) => Math.abs(v - previous[i]) < 1e-6)) {
        if (propMoved) view.invalidate();
        return;
      }
      previous = observed;
      const models = {},
        state = { revision: serial, sceneId: task, instruction: tasks[task], ...feedbackTask };
      sides.forEach((side, i) => {
        const { model, sensed } = feedback(side, readings[i]);
        models[side] = model;
        state[side] = sensed;
      });
      view.update(models);
      onState(state);
    }
    function commit(home = false) {
      // Count accepted actions and scene changes, never object motion or repaints.
      serial++;
      if (home) view.home();
      sync(true);
      last = performance.now();
      lag = 0;
      return getState();
    }
    function selectScene(name, layout = 0) {
      if (!Object.hasOwn(tasks, name)) throw new RangeError('未知双臂任务');
      const next = root.DualTasks.create(view.scene, name, layout);
      let nextPhysics;
      try {
        nextPhysics = root.buildDualPhysics(mj, { bases, table, props: next.props });
      } catch (e) {
        next.dispose();
        throw e;
      }
      physics?.dispose();
      props?.dispose();
      props = next;
      physics = nextPhysics;
      task = name;
      return commit(true);
    }
    const reset = () => {
      physics.reset();
      return commit(true);
    };
    function step(action) {
      validateObject(action, sides);
      const goals = {};
      // Solve and validate all requested arms before changing either controller.
      for (const side of Object.keys(action)) {
        goals[side] = plan(side, action[side], physics.read(side));
      }
      physics.drive(goals);
      return commit();
    }
    function observe() {
      view.draw();
      return {
        state: getState(),
        main: view.capture('main'),
        leftWrist: view.capture('leftWrist'),
        rightWrist: view.capture('rightWrist'),
      };
    }
    function loop(now) {
      if (disposed) return;
      try {
        lag += Math.min(0.08, Math.max(0, (now - last) / 1000));
        last = Math.max(last, now);
        const n = Math.floor(lag / physics.dt);
        if (n) {
          physics.advance(n);
          lag -= n * physics.dt;
          sync();
        }
        view.draw();
      } catch (e) {
        onError(e);
        return;
      }
      requestAnimationFrame(loop);
    }
    const params = new URLSearchParams(location.search);
    selectScene(Object.hasOwn(tasks, params.get('task')) ? params.get('task') : 'lift_pot');
    view.draw();
    requestAnimationFrame(loop);
    window.addEventListener(
      'pagehide',
      (e) => {
        if (!e.persisted) {
          disposed = true;
          props.dispose();
          physics.dispose();
        }
      },
      { once: true },
    );
    return Object.freeze({
      getState,
      step,
      reset,
      observe,
      capture: view.capture,
      selectScene,
      randomize: () => selectScene(task, crypto.getRandomValues(new Uint32Array(1))[0] || 1),
      listScenes: () => Object.entries(tasks).map(([id, instruction]) => ({ id, instruction })),
      setDepth: view.setDepth,
      captureDepth: view.captureDepth,
      resetView: view.home,
    });
  };
})(window);
