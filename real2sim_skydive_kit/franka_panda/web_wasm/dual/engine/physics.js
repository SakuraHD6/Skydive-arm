/* Two Franka arms and all dynamic objects in the same MuJoCo world.
 * Panda dynamics and collision conventions follow Skydive's single-arm model.
 * The only equality constraints pair the two sliding fingers on each hand.
 */
(function () {
  'use strict';
  const K = window.PandaKinematics;
  const sides = ['left', 'right'];
  const dt = 0.002;
  // Arm bodies and drives are emitted in the same order. Each arm contributes
  // seven hinges and two finger slides before the free-body poses.
  const offset = (side) => {
    if (side === 'left') return 0;
    if (side === 'right') return 9;
    throw new RangeError('未知机械臂');
  };
  const fmt = (a) => Array.from(a, (x) => Number(x.toPrecision(10))).join(' ');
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

  function modelText({ bases, table, props }) {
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
    // Objects=1, left arm=2, workbench=4, right arm=8. Adjacent collision
    // proxies on one arm overlap. Only the *opposite* arm is in its arm mask.
    const pairsOfFingers = [];
    function arm(side) {
      const { pos, yaw } = bases[side];
      const bit = side === 'left' ? 2 : 8;
      const other = side === 'left' ? 8 : 2;
      const body = (key) => {
        const mask = 1 | other | (key === 'link0' || key === 'link1' ? 0 : 4);
        return window.robotShapes[key]
          .map((s) => {
            const contact = s.pad
              ? `priority="2" condim="6" friction="${fmt(s.friction)}" solref=".005 1"`
              : 'friction=".48 .002 .00015"';
            return geom(s, `contype="${bit}" conaffinity="${mask}" ${contact}`);
          })
          .join('');
      };
      let xml = `<body name="${side}_base" pos="${fmt(pos)}" euler="0 0 ${yaw}">${body('link0')}`;
      for (let i = 0; i < 7; i++) {
        const [p, q] = armBase[i],
          [m, cm, I] = inertia[i];
        const name = side + '_J' + (i + 1);
        const kp = [16000, 20000, 12000, 13500, 5000, 5300, 3600][i];
        const kd = [270, 400, 180, 215, 59, 65, 48][i];
        const limit = i < 4 ? 87 : 12;
        xml += `<body name="${side}_link${i + 1}" gravcomp="1" pos="${fmt(p)}" quat="${fmt(q)}">
          <inertial mass="${m}" pos="${fmt(cm)}" fullinertia="${fmt(I)}"/>
          <joint name="${name}" axis="0 0 1" armature=".12" range="${fmt(K.limits[i])}"/>
          ${body('link' + (i + 1))}`;
        drives.push(
          `<position joint="${name}" kp="${kp}" kv="${kd}" forcerange="-${limit} ${limit}"/>`,
        );
      }
      xml += `<body name="${side}_hand" gravcomp="1" pos="0 0 .107" quat=".92387953251 0 0 -.38268343237">
        <inertial mass=".73" pos="-.01 0 .03" diaginertia=".001 .0025 .0017"/>${body('hand')}`;
      for (const finger of sides) {
        const name = side + '_' + finger;
        const quat = finger === 'left' ? '1 0 0 0' : '0 0 0 1';
        xml += `<body name="${name}" gravcomp="1" pos="0 0 .0584" quat="${quat}">
          <inertial mass=".015" pos="0 .007 .029" diaginertia=".000004 .000004 .000001"/>
          <joint name="${name}" type="slide" axis="0 1 0" range="0 .04" armature=".045" damping="55"/>
          ${body('finger')}</body>`;
        drives.push(`<position joint="${name}" kp="3200" forcerange="-7 7" ctrlrange="0 .04"/>`);
      }
      pairsOfFingers.push(
        `<joint joint1="${side}_left" joint2="${side}_right" polycoef="0 1 0 0 0" solref=".005 1"/>`,
      );
      return xml + '</body>'.repeat(9);
    }
    const [width, depth] = table;
    const bench = geom(
      { type: 'box', pos: [0, 0, -0.0275], size: [width, depth, 0.055] },
      'contype="4" conaffinity="1" friction=".58 .003 .0003"',
    );
    const arms = sides.map(arm).join('');
    const objects = props
      .map(({ pos, quat, mass, shapes, friction = 0.65 }, i) => {
        const [x, y, z, w] = quat;
        const total = shapes.reduce((a, s) => a + (s.weight || 1), 0);
        const hulls = shapes
          .map((s) => {
            const partMass = (mass * (s.weight || 1)) / total;
            return geom(s, `mass="${partMass}" friction="${friction} .002 .00025"`);
          })
          .join('');
        return `<body name="prop${i}" pos="${fmt(pos)}" quat="${fmt([w, x, y, z])}">${mass === 0 ? '' : '<freejoint/>'}${hulls}</body>`;
      })
      .join('');
    return `<mujoco model="skydive_dual">
      <compiler angle="radian" autolimits="true" alignfree="false"/>
      <option timestep="${dt}" integrator="implicitfast" solver="Newton" cone="elliptic"
              impratio="12" iterations="25" tolerance="1e-9" gravity="0 0 -9.81"/>
      <default><geom contype="1" conaffinity="15" condim="4" solref=".006 1" solimp=".94 .99 .001"/></default>
      <asset>${meshes.join('')}</asset>
      <worldbody>
        <geom type="plane" pos="0 0 -.74" size="4 4 .05" contype="4" conaffinity="1"/>
        ${bench}${arms}${objects}
      </worldbody>
      <equality>${pairsOfFingers.join('')}</equality>
      <actuator>${drives.join('')}</actuator>
    </mujoco>`;
  }

  window.buildDualPhysics = function (mj, config) {
    const model = mj.MjModel.from_xml_string(modelText(config));
    const data = new mj.MjData(model);
    const objects = config.props.map((p, i) => ({
      id: p.id, node: p.node,
      index: mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, 'prop' + i),
    }));
    const advance = (n) => {
      for (let k = 0; k < n; k++) mj.mj_step(model, data);
    };
    function read(side) {
      const j = offset(side),
        q = data.qpos;
      const joints = K.limits.map(([lo, hi], i) => clamp(q[j + i], lo, hi));
      const left = clamp(q[j + 7], 0, 0.04),
        right = clamp(q[j + 8], 0, 0.04);
      if (!joints.every(Number.isFinite) || !Number.isFinite(left + right))
        throw new Error('动力学状态异常，请重置场景');
      return { joints, left, right, width: clamp((left + right) * 1000, 0, 80) };
    }
    const body = name => objects.find(o => o.id === name).index;
    const fingers = sides.flatMap(side => sides.map(f =>
      mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, side + '_' + f)));
    let settled;
    function rackStatus() {
      const seated = sides.map(side => {
        const i = body('plate_' + side), rack = body('rack_' + side);
        const delta = axis => data.xpos[3*i + axis] - data.xpos[3*rack + axis];
        return Math.abs(delta(0)) < .016 && Math.abs(delta(1)) < .007 &&
          Math.abs(delta(2) - .0854) < .003 && Math.abs(data.xmat[9*i + 4]) > Math.cos(Math.PI/30) &&
          TaskKit.still(data, model, i) && TaskKit.touching(data, model, i, rack) &&
          !TaskKit.touching(data, model, i, 0) && fingers.every(f => !TaskKit.touching(data, model, i, f));
      });
      const valid = seated.every(Boolean) && sides.every(side => read(side).width > 24);
      return { success: settled(data.time, valid), seated };
    }
    function reset() {
      settled = TaskKit.dwell(.35);
      mj.mj_resetData(model, data);
      for (const side of sides) {
        const home = [...K.home, 0.04, 0.04];
        data.qpos.set(home, offset(side));
        data.ctrl.set(home, offset(side));
      }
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
    function drive(goals) {
      // Prepare *both* sides before moving any actuator. All requested joints
      // share one smooth ramp and advance together on the same physics ticks.
      const ramps = [],
        jaws = [];
      let distance = 0,
        jawTime = 0;
      for (const side of Object.keys(goals)) {
        const j = offset(side);
        const { q, gap } = goals[side];
        if (gap !== undefined) {
          if (!Number.isFinite(gap) || gap < 0 || gap > 80) throw new RangeError('夹爪开度超限');
          jawTime = Math.max(jawTime, 0.22 + Math.abs(gap - read(side).width) / 240);
          jaws.push({ j, target: gap / 2000 });
        }
        if (q == null) continue;
        if (
          q.length !== 7 ||
          K.limits.some(
            ([lo, hi], i) => !Number.isFinite(q[i]) || q[i] < lo - 1e-8 || q[i] > hi + 1e-8,
          )
        )
          throw new RangeError('关节目标超限');
        const start = Array.from(data.ctrl.subarray(j, j + 7));
        const delta = start.map((v, i) => q[i] - v);
        distance = Math.max(distance, ...delta.map(Math.abs));
        ramps.push({ j, start, delta });
      }
      for (const { j, target } of jaws) data.ctrl[j + 7] = data.ctrl[j + 8] = target;
      const duration = Math.max(0.025, (1.5 * distance) / 0.8, Math.sqrt((6 * distance) / 8));
      const count = ramps.length ? Math.ceil(duration / dt) : 0;
      let elapsed = 0;
      while (elapsed < count) {
        const t = ++elapsed / count,
          u = t * t * (3 - 2 * t);
        const ctrl = data.ctrl;
        for (const { j, start, delta } of ramps) {
          for (let i = 0; i < 7; i++) ctrl[j + i] = start[i] + delta[i] * u;
        }
        mj.mj_step(model, data);
        // Joint tracking errors alone stop a blocked synchronized motion.
        // No object poses, contacts or task IDs enter the controller.
        const q = data.qpos;
        if (
          ramps.some(({ j, start }) =>
            start.some((_, i) => Math.abs(ctrl[j + i] - q[j + i]) > 0.045),
          )
        ) {
          for (const { j } of ramps) ctrl.set(q.subarray(j, j + 7), j);
          break;
        }
      }
      advance(Math.max(count ? 125 : 0, Math.ceil(jawTime / dt) - elapsed));
    }
    function dispose() {
      data.delete();
      model.delete();
    }
    reset();
    return { read, drive, advance, paint, reset, dispose, dt, rackStatus };
  };
})();
