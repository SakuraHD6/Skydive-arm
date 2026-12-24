// Panda geometric model. Distances in metres, angles in radians, quaternions [x,y,z,w].
// Fixed body transforms and limits follow the Franka Emika Panda in MuJoCo Menagerie:
// https://github.com/google-deepmind/mujoco_menagerie/blob/main/franka_emika_panda/panda.xml
(function (root) {
  'use strict';

  const limits = Object.freeze(
    [
      [-2.8973, 2.8973],
      [-1.7628, 1.7628],
      [-2.8973, 2.8973],
      [-3.0718, -0.0698],
      [-2.8973, 2.8973],
      [-0.0175, 3.7525],
      [-2.8973, 2.8973],
    ].map((pair) => Object.freeze(pair)),
  );
  const home = Object.freeze([0, -8, 0, -145, 0, 137, 45].map((a) => (a * Math.PI) / 180));

  const identity = [0, 0, 0, 1];
  const h = Math.SQRT1_2;
  const rx90 = [h, 0, 0, h],
    rxMinus90 = [-h, 0, 0, h];
  const offsets = [
    [[0, 0, 0.333], identity],
    [[0, 0, 0], rxMinus90],
    [[0, -0.316, 0], rx90],
    [[0.0825, 0, 0], rx90],
    [[-0.0825, 0.384, 0], rxMinus90],
    [[0, 0, 0], rx90],
    [[0.088, 0, 0], rx90],
  ];

  function vector(v, n, name) {
    if (
      !(Array.isArray(v) || ArrayBuffer.isView(v)) ||
      v.length !== n ||
      !Array.from(v).every(Number.isFinite)
    ) {
      throw new TypeError(name + ' must contain ' + n + ' finite numbers');
    }
    return Array.from(v);
  }

  function unit(q) {
    const len = Math.hypot(...q);
    if (!(len > 1e-12) || !Number.isFinite(len)) throw new RangeError('Invalid quaternion');
    return q.map((x) => x / len);
  }

  const difference = (a, b) => a.map((v, i) => v - b[i]);
  const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const rz = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
  const multiply = ([x, y, z, w], [a, b, c, d]) => [
    w * a + x * d + y * c - z * b,
    w * b - x * c + y * d + z * a,
    w * c + x * b - y * a + z * d,
    w * d - x * a - y * b - z * c,
  ];

  function rotate(q, v) {
    const t = cross(q, v),
      s = cross(q, t);
    return v.map((x, i) => x + 2 * (q[3] * t[i] + s[i]));
  }

  function transform(pose, offset, rotation = identity) {
    const p = rotate(pose.q, offset).map((v, i) => v + pose.p[i]);
    return { p, q: unit(multiply(pose.q, rotation)) };
  }

  // Rigid hand-to-TCP extrinsic. A separate integration can supply its
  // measured transform (metres, normalized quaternion in xyzw order).
  const nominalTCP = { p: [0, 0, 0.1034], q: identity };
  function calibration(tcp) {
    if (tcp === undefined) return nominalTCP;
    return { p: vector(tcp.p, 3, 'TCP offset'), q: unit(vector(tcp.q, 4, 'TCP rotation')) };
  }

  function forward(q, width, tool) {
    const links = [{ p: [0, 0, 0], q: identity.slice() }];
    for (let i = 0; i < 7; ++i) {
      const [translation, tilt] = offsets[i];
      links.push(transform(links[i], translation, multiply(tilt, rz(q[i]))));
    }
    const hand = transform(links[7], [0, 0, 0.107], rz(-Math.PI / 4));
    const tcp = transform(hand, tool.p, tool.q);
    const left = transform(hand, [0, width / 2, 0.0584]);
    const right = transform(hand, [0, -width / 2, 0.0584], [0, 0, 1, 0]);
    return { links, hand, left, right, tcp };
  }

  function fk(q, width = 0.08, tcpInHand) {
    if (!Number.isFinite(width) || width < 0 || width > 0.08) {
      throw new RangeError('Gripper width must be in [0, 0.08] m');
    }
    return forward(vector(q, 7, 'Joints'), width, calibration(tcpInHand));
  }

  // Use the shortest orientation residual, expressed in the base frame.
  function orientationError(target, [x, y, z, w]) {
    const r = multiply(target, [-x, -y, -z, w]);
    const s = Math.hypot(r[0], r[1], r[2]);
    const scale = (r[3] < 0 ? -1 : 1) * (s < 1e-10 ? 2 : (2 * Math.atan2(s, Math.abs(r[3]))) / s);
    return r.slice(0, 3).map((a) => scale * a);
  }

  // Scale a radian of rotation to a 20 cm lever arm when combining errors.
  const angularScale = 0.2;
  const combine = (linear, angular) => linear.concat(angular.map((x) => x * angularScale));
  function measure(model, target) {
    const pos = difference(target.p, model.tcp.p);
    const rot = orientationError(target.q, model.tcp.q);
    const e = combine(pos, rot);
    return {
      e,
      cost: dot(e, e),
      positionError: Math.hypot(...pos),
      rotationError: Math.hypot(...rot),
    };
  }

  // Cholesky solve for the positive definite damped normal equations.
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; ++i) {
      for (let j = 0; j <= i; ++j) {
        let v = A[i][j];
        for (let k = 0; k < j; ++k) v -= A[i][k] * A[j][k];
        A[i][j] = i === j ? Math.sqrt(v) : v / A[j][j];
      }
      for (let j = 0; j < i; ++j) b[i] -= A[i][j] * b[j];
      b[i] /= A[i][i];
    }
    for (let i = n - 1; i >= 0; --i) {
      for (let j = i + 1; j < n; ++j) b[i] -= A[j][i] * b[j];
      b[i] /= A[i][i];
    }
    return b;
  }

  // Geometric Jacobian columns use each revolute joint's absolute z-axis.
  // At a stop, pin the constrained joint and solve for the remaining joints.
  function update(model, q, e, damping) {
    const columns = model.links.slice(1).map((link) => {
      const axis = rotate(link.q, [0, 0, 1]);
      return combine(cross(axis, difference(model.tcp.p, link.p)), axis);
    });
    const dq = Array(7).fill(0);
    const free = [0, 1, 2, 3, 4, 5, 6];
    while (free.length) {
      const A = free.map((i) =>
        free.map((j) => dot(columns[i], columns[j]) + (i === j ? damping * damping : 0)),
      );
      const increment = solve(
        A,
        free.map((i) => dot(columns[i], e)),
      );
      const cap = Math.max(1, ...increment.map((v) => Math.abs(v) / 0.18));
      let worst = -1,
        excess = 0;
      for (const [k, i] of free.entries()) {
        const proposed = q[i] + increment[k] / cap;
        const bounded = Math.min(limits[i][1], Math.max(limits[i][0], proposed));
        dq[i] = bounded - q[i];
        if (Math.abs(proposed - bounded) > excess) {
          excess = Math.abs(proposed - bounded);
          worst = k;
        }
      }
      if (worst === -1) break;
      const i = free.splice(worst, 1)[0];
      e = e.map((v, j) => v - columns[i][j] * dq[i]);
    }
    return q.map((v, i) => Math.min(limits[i][1], Math.max(limits[i][0], v + dq[i])));
  }

  function ik(seed, pose, tcpInHand) {
    const tool = calibration(tcpInHand);
    let q = vector(seed, 7, 'Joints');
    if (q.some((a, i) => a < limits[i][0] - 1e-9 || a > limits[i][1] + 1e-9)) {
      throw new RangeError('IK seed lies outside joint limits');
    }
    q = q.map((a, i) => Math.min(limits[i][1], Math.max(limits[i][0], a)));
    const target = { p: vector(pose.p, 3, 'Position'), q: unit(vector(pose.q, 4, 'Quaternion')) };
    let model = forward(q, 0.08, tool);
    let error = measure(model, target);
    let damping = 0.008;
    let iterations = 0;
    // A rejected step raises damping; never propagate it to the caller.
    while (
      (error.positionError > 1e-7 || error.rotationError > 5e-7) &&
      iterations < 80 &&
      damping <= 1 &&
      Number.isFinite(error.cost)
    ) {
      iterations++;
      const next = update(model, q, error.e, damping);
      const nextModel = forward(next, 0.08, tool);
      const nextError = measure(nextModel, target);
      if (nextError.cost < error.cost) {
        q = next;
        model = nextModel;
        error = nextError;
        damping = Math.max(0.0005, damping * 0.6);
      } else {
        damping *= 4;
      }
    }
    const { positionError, rotationError } = error;
    const ok = positionError < 1e-5 && rotationError < 5e-5;
    const limited = q.some((v, i) => limits[i].some((stop) => Math.abs(v - stop) < 1e-7));
    // A failed solve returns the best estimate for diagnostics only.
    return {
      ok,
      q,
      positionError,
      rotationError,
      iterations,
      reason: ok ? null : limited ? 'joint_limit' : 'unreachable',
    };
  }

  function incrementPose({ p, q }, d, frame) {
    if (frame !== 'world' && frame !== 'tool') throw new RangeError('Expected world or tool frame');
    const rot = d.slice(3);
    const theta = Math.hypot(...rot);
    const k = theta < 1e-10 ? 0.5 : Math.sin(theta / 2) / theta;
    const dq = rot.map((v) => v * k).concat(Math.cos(theta / 2));
    const tool = frame === 'tool';
    const dp = tool ? rotate(q, d.slice(0, 3)) : d.slice(0, 3);
    return { p: p.map((v, i) => v + dp[i]), q: tool ? multiply(q, dq) : multiply(dq, q) };
  }

  function step(seed, delta, frame = 'world', tcpInHand) {
    const pose = fk(seed, 0.08, tcpInHand).tcp;
    return ik(seed, incrementPose(pose, vector(delta, 6, 'Delta'), frame), tcpInHand);
  }

  // Scene-free six-DOF command boundary used by every browser EE control.
  // Input is a fresh joint sample (rad), NOT the previous requested goal.
  // Output is an IK candidate only. This is not a timed robot trajectory.
  function solveIncrement(measuredRad, deltaMmDeg, frame = 'world', tcpInHand) {
    const rad = Math.PI / 180;
    let angles = vector(measuredRad, 7, 'Joints');
    const d = vector(deltaMmDeg, 6, 'Delta').map((x, i) => (i < 3 ? x / 1000 : x * rad));
    const distance = Math.hypot(...d.slice(0, 3)),
      angle = Math.hypot(...d.slice(3));
    if (distance > 2 || angle > 2 * Math.PI) throw new RangeError('单次指令过大');
    const origin = fk(angles, 0.08, tcpInHand).tcp;
    // Use the original tool axes throughout a combined translation/rotation.
    // These numerical continuity bounds are not hardware speed limits.
    const count = Math.max(1, Math.ceil(distance / 0.004), Math.ceil(angle / rad));
    for (let i = 1; i <= count; ++i) {
      const target = incrementPose(
        origin,
        d.map((x) => (x * i) / count),
        frame,
      );
      const result = ik(angles, target, tcpInHand);
      if (!result.ok) throw new RangeError('逆运动学未收敛，请减小增量或调整姿态');
      if (result.q.some((q, j) => Math.abs(q - angles[j]) > 5 * rad))
        throw new RangeError('关节变化过大，请减小增量或调整姿态');
      angles = result.q;
    }
    return angles;
  }

  root.PandaKinematics = Object.freeze({ home, limits, fk, ik, step, solveIncrement });
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PandaKinematics;
})(typeof window === 'undefined' ? globalThis : window);
