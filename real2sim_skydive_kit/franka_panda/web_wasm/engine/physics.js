/* Local MuJoCo dynamics, SI units. Loose props use free joints; the only
   equality constraint synchronizes the two real prismatic finger axes.
   Derived from skydive-in-robotics (MIT), copyright 2026 619lyz; see licenses/. */
(function () {
  'use strict';
  const K = PandaKinematics,
    dt = 0.002;
  const fmt = (a) => a.map((x) => Number(x.toPrecision(10))).join(' ');
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const pairs = (xs) => xs.map((x) => x * 0.5);
  const armBase = [
    [
      [0, 0, 0.333],
      [1, 0, 0, 0],
    ],
    [
      [0, 0, 0],
      [1, -1, 0, 0],
    ],
    [
      [0, -0.316, 0],
      [1, 1, 0, 0],
    ],
    [
      [0.0825, 0, 0],
      [1, 1, 0, 0],
    ],
    [
      [-0.0825, 0.384, 0],
      [1, -1, 0, 0],
    ],
    [
      [0, 0, 0],
      [1, 1, 0, 0],
    ],
    [
      [0.088, 0, 0],
      [1, 1, 0, 0],
    ],
  ];
  // Link inertia tensors from MuJoCo Menagerie's Panda. See licenses/panda-*.
  const inertia = [
    [
      4.970684,
      [0.003875, 0.002081, -0.04762],
      [0.70337, 0.70661, 0.009117, -0.000139, 0.006772, 0.019169],
    ],
    [
      0.646926,
      [-0.003141, -0.02872, 0.003495],
      [0.007962, 0.02811, 0.025995, -0.003925, 0.010254, 0.000704],
    ],
    [
      3.228604,
      [0.027518, 0.039252, -0.066502],
      [0.037242, 0.036155, 0.01083, -0.004761, -0.011396, -0.012805],
    ],
    [
      3.587895,
      [-0.05317, 0.104419, 0.027454],
      [0.025853, 0.019552, 0.028323, 0.007796, -0.001332, 0.008641],
    ],
    [
      1.225946,
      [-0.011953, 0.041065, -0.038437],
      [0.035549, 0.029474, 0.008627, -0.002117, -0.004037, 0.000229],
    ],
    [
      1.666555,
      [0.060149, -0.014117, -0.010517],
      [0.001964, 0.004354, 0.005433, 0.000109, -0.001158, 0.000341],
    ],
    [
      0.735522,
      [0.010517, -0.004252, 0.061597],
      [0.012516, 0.010027, 0.004815, -0.000428, -0.001196, -0.000741],
    ],
  ];

  function modelText(props) {
    const meshes = [],
      shapeCache = new Map(),
      drives = [];
    function geom(s, attrs) {
      let desc = 'type="' + s.type + '"';
      if (s.type === 'hull') {
        const points = fmt(s.vertices.flat());
        if (!shapeCache.has(points)) {
          const id = 'part' + meshes.length;
          meshes.push('<mesh name="' + id + '" inertia="convex" vertex="' + points + '"/>');
          shapeCache.set(points, id);
        }
        desc = 'type="mesh" mesh="' + shapeCache.get(points) + '"';
      } else {
        const size = s.size.slice();
        if (s.type === 'cylinder') size[1] *= 0.5;
        desc += ' size="' + fmt(s.type === 'box' ? pairs(size) : size) + '"';
      }
      if (s.fromto) desc += ' fromto="' + fmt(s.fromto) + '"';
      if (s.pos) desc += ' pos="' + fmt(s.pos) + '"';
      if (s.euler) desc += ' euler="' + fmt(s.euler) + '"';
      return '<geom ' + desc + ' ' + attrs + '/>';
    }
    // Type bits: loose objects 1, robot 2, bench/floor 4. The simplified
    // robot hulls overlap at joints, so they do not collide with each other.
    const robot = (name) =>
      robotShapes[name]
        .map((s) =>
          geom(
            s,
            'contype="2" conaffinity="' +
              (name === 'link1' || name === 'link0' ? 1 : 5) +
              '" ' +
              (s.pad
                ? 'priority="2" condim="6" friction="' + fmt(s.friction) + '" solref=".005 1"'
                : 'friction=".48 .002 .00015"'),
          ),
        )
        .join('');
    let arm = '<body name="link0">' + robot('link0');
    for (let i = 0; i < 7; i++) {
      const [p, q] = armBase[i],
        [m, cm, I] = inertia[i],
        name = 'J' + (i + 1);
      const kp = [16000, 20000, 12000, 13500, 5000, 5300, 3600][i];
      const kd = [270, 400, 180, 215, 59, 65, 48][i];
      const limit = i < 4 ? 87 : 12;
      arm +=
        '<body name="link' +
        (i + 1) +
        '" gravcomp="1" pos="' +
        fmt(p) +
        '" quat="' +
        fmt(q) +
        '">' +
        '<inertial mass="' +
        m +
        '" pos="' +
        fmt(cm) +
        '" fullinertia="' +
        fmt(I) +
        '"/>' +
        '<joint name="' +
        name +
        '" axis="0 0 1" armature=".12" range="' +
        fmt(K.limits[i]) +
        '"/>' +
        robot('link' + (i + 1));
      drives.push(
        '<position joint="' +
          name +
          '" kp="' +
          kp +
          '" kv="' +
          kd +
          '" forcerange="-' +
          limit +
          ' ' +
          limit +
          '"/>',
      );
    }
    arm +=
      '<body name="hand" gravcomp="1" pos="0 0 .107" quat=".92387953251 0 0 -.38268343237">' +
      '<inertial mass=".73" pos="-.01 0 .03" diaginertia=".001 .0025 .0017"/>' +
      robot('hand');
    for (const side of ['left', 'right']) {
      arm +=
        '<body name="' +
        side +
        '" gravcomp="1" pos="0 0 .0584" quat="' +
        (side === 'left' ? '1 0 0 0' : '0 0 0 1') +
        '">' +
        '<inertial mass=".015" pos="0 .007 .029" diaginertia=".000004 .000004 .000001"/>' +
        '<joint name="' +
        side +
        '" type="slide" axis="0 1 0" range="0 .04" armature=".045" damping="55"/>' +
        robot('finger') +
        '</body>';
      drives.push('<position joint="' + side + '" kp="3200" forcerange="-7 7" ctrlrange="0 .04"/>');
    }
    arm += '</body>'.repeat(9);
    const ground =
      '<geom type="plane" pos="0 0 -.796" size="4 4 .05" contype="4" conaffinity="1"/>' +
      [
        [0.435, 0, -0.0275, 1.38, 1.04, 0.055],
        [0.435, 0, -0.078, 1.34, 1.005, 0.048],
        [-0.04, 0, -0.001, 0.27, 0.205, 0.011],
        ...[-0.165, 1.033].flatMap((x) =>
          [-0.427, 0.427].map((y) => [x, y, -0.44, 0.066, 0.066, 0.71]),
        ),
      ]
        .map((a) =>
          geom(
            { type: 'box', pos: a.slice(0, 3), size: a.slice(3) },
            'contype="4" conaffinity="1" friction=".58 .003 .0003"',
          ),
        )
        .join('');
    function rigidBody({ id, pos, quat, mass, shapes, friction, rail }) {
      const [x, y, z, w] = quat;
      const total = shapes.reduce((a, b) => a + (b.weight || 1), 0);
      const mount = rail
        ? 'pos="' +
          fmt(rail.pos) +
          '"><joint type="slide" axis="0 -1 0" range="0 ' +
          rail.travel +
          '" frictionloss=".32" damping="2.1"/>'
        : 'pos="' + fmt(pos) + '" quat="' + fmt([w, x, y, z]) + '"><freejoint/>';
      return (
        '<body name="' +
        id +
        '" ' +
        mount +
        shapes
          .map((s) =>
            geom(
              s,
              'mass="' +
                (mass * (s.weight || 1)) / total +
                '" friction="' +
                friction +
                ' .002 .00025"',
            ),
          )
          .join('') +
        props
          .filter((s) => s.rail?.parent === id)
          .map(rigidBody)
          .join('') +
        '</body>'
      );
    }
    const objects = props
      .filter((p) => !p.rail)
      .map(rigidBody)
      .join('');
    return (
      '<mujoco model="skydive"><compiler angle="radian" autolimits="true" alignfree="false"/>' +
      '<option timestep="' +
      dt +
      '" integrator="implicitfast" solver="Newton" cone="elliptic" impratio="12" iterations="25" tolerance="1e-9" gravity="0 0 -9.81"/>' +
      '<default><geom contype="1" conaffinity="7" condim="4" solref=".006 1" solimp=".94 .99 .001"/></default>' +
      '<asset>' +
      meshes.join('') +
      '</asset><worldbody>' +
      ground +
      arm +
      objects +
      '</worldbody>' +
      '<equality><joint joint1="left" joint2="right" polycoef="0 1 0 0 0" solref=".005 1"/></equality>' +
      '<actuator>' +
      drives.join('') +
      '</actuator></mujoco>'
    );
  }

  window.buildPhysics = function (mj, props) {
    const model = mj.MjModel.from_xml_string(modelText(props));
    const data = new mj.MjData(model);
    const objects = props.map((p) => ({
      ...p,
      index: mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, p.id),
    }));
    const step = () => mj.mj_step(model, data);
    const advance = (n) => {
      for (let i = 0; i < n; i++) step();
    };
    let reference = null;
    const velocity = new Float64Array(7);
    const jaw = (gap) => {
      data.ctrl[7] = data.ctrl[8] = gap / 2000;
    };
    // A moving reference is used only for live drags. The measured joints
    // remain the source of the displayed camera, FK and reported telemetry.
    function stop() {
      if (reference) data.ctrl.set(read().joints);
      reference = null;
      velocity.fill(0);
    }
    function live(n) {
      for (let k = 0; k < n; k++) {
        if (reference) {
          const ctrl = data.ctrl,
            q = data.qpos;
          let error = 0,
            lag = 0;
          for (let i = 0; i < 7; i++) {
            error = Math.max(error, Math.abs(reference[i] - ctrl[i]));
            lag = Math.max(lag, Math.abs(ctrl[i] - q[i]));
          }
          if (lag > 0.045) stop();
          else if (error < 1e-6) {
            ctrl.set(reference);
            velocity.fill(0);
            if (lag < 1e-4) reference = null;
          } else {
            const f = Math.min(0.055, (dt * 0.95) / error);
            for (let i = 0; i < 7; i++) {
              velocity[i] = 0.72 * velocity[i] + 0.28 * f * (reference[i] - ctrl[i]);
              ctrl[i] += velocity[i];
            }
          }
        }
        step();
      }
    }
    const objectPosition = (id) => {
      const index = mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, id);
      return index < 0 ? null : Array.from(data.xpos.subarray(index * 3, index * 3 + 3));
    };
    const read = () => {
      const q = data.qpos;
      const joints = K.limits.map(([lo, hi], i) => clamp(q[i], lo, hi));
      if (!joints.every(Number.isFinite)) throw new Error('动力学状态异常，请重置场景');
      const left = clamp(q[7], 0, 0.04),
        right = clamp(q[8], 0, 0.04);
      return { joints, left, right, width: clamp((left + right) * 1000, 0, 80) };
    };
    let settled;
    const cup = objects.find(o => o.id === 'flip_cup')?.index;
    // Start beside the cup, with the wrist axis horizontal and room to roll in both directions.
    const grasp = cup == null ? null : K.ik(K.home, {
      p: [.5, .05, .06], q: [.5,-.5,-.5,-.5],
    });
    if (grasp && !grasp.ok) throw new RangeError('逆运动学未收敛，请减小增量或调整姿态');
    const ready = grasp?.q ?? K.home;
    function cupStatus() {
      const up = Math.min(1, Math.max(-1, data.xmat[9 * cup + 8]));
      const tiltDeg = Math.acos(up) * 180 / Math.PI;
      const base = data.xpos[3 * cup + 2];
      const valid = tiltDeg <= 5 && Math.abs(base) < .002 && read().width > 68 &&
        TaskKit.still(data, model, cup) && TaskKit.touching(data, model, cup, 0) &&
        ['left','right'].every(name => !TaskKit.touching(data, model, cup,
          mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, name)));
      return { success: settled(data.time, valid), tiltDeg: Math.round(tiltDeg * 10) / 10,
        goalErrorMm: Math.round(Math.abs(base) * 10000) / 10 };
    }
    function reset() {
      settled = TaskKit.dwell(.35);
      reference = null;
      velocity.fill(0);
      mj.mj_resetData(model, data);
      const home = [...ready, 0.04, 0.04];
      data.qpos.set(home);
      data.ctrl.set(home);
      mj.mj_forward(model, data);
      advance(125);
    }
    function paint() {
      mj.mj_kinematics(model, data);
      const p = data.xpos,
        q = data.xquat;
      let moved = false;
      for (const { node, index: i } of objects) {
        const v = node.position,
          t = node.quaternion;
        if (
          Math.abs(v.x - p[3 * i]) + Math.abs(v.y - p[3 * i + 1]) + Math.abs(v.z - p[3 * i + 2]) <
            0.000015 &&
          Math.abs(t.x - q[4 * i + 1]) +
            Math.abs(t.y - q[4 * i + 2]) +
            Math.abs(t.z - q[4 * i + 3]) +
            Math.abs(t.w - q[4 * i]) <
            0.00015
        )
          continue;
        moved = true;
        node.position.set(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
        node.quaternion.set(q[4 * i + 1], q[4 * i + 2], q[4 * i + 3], q[4 * i]);
      }
      return moved;
    }
    function drive(goal, gap) {
      // Programmatic actions are synchronous. Ramp the arm and actuate the
      // fingers concurrently in the same bounded-force simulation.
      stop();
      let remaining = 0;
      if (gap !== undefined) {
        remaining = Math.ceil((0.22 + Math.abs(gap - read().width) / 240) / dt);
        jaw(gap);
      }
      if (goal) {
        const a = Array.from(data.ctrl.subarray(0, 7));
        const dist = Math.max(...goal.map((v, i) => Math.abs(v - a[i])));
        const duration = Math.max(0.025, (1.5 * dist) / 0.8, Math.sqrt((6 * dist) / 8));
        const count = Math.ceil(duration / dt);
        for (let k = 1; k <= count; k++) {
          const t = k / count,
            u = t * t * (3 - 2 * t);
          const ctrl = data.ctrl;
          for (let j = 0; j < 7; j++) ctrl[j] = a[j] + (goal[j] - a[j]) * u;
          step();
          remaining--;
          if (a.some((_, j) => Math.abs(ctrl[j] - data.qpos[j]) > 0.045)) {
            ctrl.set(read().joints);
            break;
          }
        }
        remaining = Math.max(remaining, 125);
      }
      advance(remaining);
      return read();
    }
    const dispose = () => {
      data.delete();
      model.delete();
    };
    reset();
    return {
      advance,
      paint,
      read,
      drive,
      reset,
      dispose,
      objectPosition,
      cupStatus,
      dt,
      live,
      stop,
      jaw,
      seed: () => reference || read().joints,
      track: (q) => {
        reference = q;
      },
    };
  };
})();
