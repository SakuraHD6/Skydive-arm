/*
 * Browser port of RoboTwin 2.0 task layouts, MIT (see ../licenses/RoboTwin-LICENSE.txt).
 * https://github.com/RoboTwin-Platform/RoboTwin/tree/11702113eb0ef07d57222e2de88770d020b925c5/envs
 * Sources: lift_pot.py, stack_blocks_two.py, utils/rand_create_actor.py.
 * Geometry and dynamics are local. The table is z = 0 instead of z = 0.74 m.
 */
(function () {
  'use strict';
  const T = window.THREE;
  const mm = (...a) => a.map((n) => n * 0.001);
  const up = new T.Vector3(0, 0, 1);

  // Seed 0 is a fixed practice layout. Other seeds reproduce a local sample
  // from RoboTwin's ranges and rejection tests, not NumPy's random sequence.
  function sample(seed) {
    let state = seed >>> 0;
    return (lo, hi) => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return lo + (hi - lo) * (state / 4294967296);
    };
  }
  function blockPoses(random) {
    if (!random)
      return [
        [-0.2, 0, 0],
        [0.2, 0, 0],
      ];
    const poses = [];
    while (poses.length < 2) {
      const x = random(-0.28, 0.28);
      let y = random(-0.08, 0.05);
      if (Math.abs(x) < 0.15 && y > 0) y = random(-0.08, 0);
      if (Math.abs(x) < 0.05 || x * x + (y + 0.1) ** 2 < 0.0225) continue;
      if (poses.some(([a, b]) => (a - x) ** 2 + (b - y) ** 2 < 0.01)) continue;
      poses.push([x, y, random(-0.75, 0.75)]);
    }
    return poses;
  }

  // Round the corners while preserving the box faces and outer dimensions.
  function roundedBox(w, d, h, r) {
    const geom = new T.BoxGeometry(w, d, h, 8, 8, 8);
    const { position, normal } = geom.attributes;
    const v = new T.Vector3(),
      p = new T.Vector3();
    const limit = new T.Vector3(w / 2 - r, d / 2 - r, h / 2 - r);
    const min = limit.clone().negate();
    for (let i = 0; i < position.count; ++i) {
      v.fromBufferAttribute(position, i);
      // Place four segments per edge bevel and one large flat face in the middle.
      for (const axis of ['x', 'y', 'z']) {
        const s = Math.sign(v[axis]);
        if (s)
          v[axis] = s * (limit[axis] + (r * ((4 * Math.abs(v[axis])) / (limit[axis] + r) - 1)) / 3);
      }
      p.copy(v).clamp(min, limit);
      v.sub(p).normalize();
      normal.setXYZ(i, v.x, v.y, v.z);
      p.addScaledVector(v, r);
      position.setXYZ(i, p.x, p.y, p.z);
    }
    return geom;
  }

  function create(scene, id, seed = 0) {
    if (!['lift_pot', 'stack_blocks_two', 'rack_plates'].includes(id)) throw new RangeError('未知双臂任务');
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
      throw new RangeError('布局编号须为无符号 32 位整数');
    const random = seed ? sample(seed) : null;
    const root = new T.Group(),
      props = [];
    scene.add(root);
    const material = (color, roughness, metalness = 0) =>
      new T.MeshStandardMaterial({ color, roughness, metalness });
    function mesh(parent, geometry, mat, x = 0, y = 0, z = 0) {
      const m = new T.Mesh(geometry, mat);
      m.position.set(...mm(x, y, z));
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    }
    const box = (g, mat, x, y, z, w, d, h, r) =>
      mesh(g, roundedBox(...mm(w, d, h, r)), mat, x, y, z);
    const cylinder = (g, mat, x, y, z, r, h) => {
      const m = mesh(g, new T.CylinderGeometry(r / 1000, r / 1000, h / 1000, 48), mat, x, y, z);
      m.rotation.x = Math.PI / 2;
      return m;
    };
    const ring = (g, mat, z, radius, tube) =>
      mesh(g, new T.TorusGeometry(radius / 1000, tube / 1000, 10, 80), mat, 0, 0, z);
    const lathe = (g, mat, profile) => {
      const points = profile.map(([r, z]) => new T.Vector2(r / 1000, z / 1000));
      mesh(g, new T.LatheGeometry(points, 80), mat).rotation.x = Math.PI / 2;
    };
    const slab = (x, y, z, w, d, h, weight = 1) => ({
      type: 'box',
      pos: mm(x, y, z),
      size: mm(w, d, h),
      weight,
    });
    const drum = (z, r, h, weight) => ({
      type: 'cylinder',
      pos: mm(0, 0, z),
      size: mm(r, h),
      weight,
    });
    function rigid(id, pos, yaw, mass, shapes) {
      const node = new T.Group();
      node.position.fromArray(pos);
      node.quaternion.setFromAxisAngle(up, yaw);
      root.add(node);
      props.push({ id, pos, quat: node.quaternion.toArray(), mass, friction: 0.72, shapes, node });
      return node;
    }

    if (id === 'rack_plates') {
      // Two vertical plates. A flat chord at each end keeps the plates stable on the bench.
      const enamel = material(0xfff9ea, .26), frame = material(0x344659, .42, .15);
      const y = random ? random(-.168, -.104) : -.13;
      for (const sign of [-1, 1]) {
        const side = sign < 0 ? 'left' : 'right';
        const accent = material(sign < 0 ? 0x008c92 : 0xeb7034, .32);
        const x = sign * (random ? random(.186,.246) : .218);
        const vertices = [];
        for (let i = 0; i < 24; ++i) {
          const a = (i + .5) * Math.PI / 12;
          for (const v of [-.007, .007]) vertices.push([.070*Math.sin(a), v, .070*Math.cos(a)]);
        }
        const plate = rigid('plate_' + side, [x,y,.06955], 0, .138, [{ type: 'hull', vertices }]);
        const face = new T.Group();
        plate.add(face);
        face.rotation.x = Math.PI / 2;
        lathe(face, enamel, [[0,-5],[39,-5],[57,-6],[68,-7],[70,-5],[70,5],[68,7],
          [61,7],[46,1],[42,0],[0,0]]);
        ring(face, accent, 6.8, 65, 1.1);
        ring(face, accent, -6.6, 65, 1.1);
        const parts = [slab(0,0,8,192,100,16)];
        const rack = rigid('rack_' + side, [sign*.167,.118,0], 0, 0, parts);
        box(rack, frame, 0,0,8,192,100,16,4);
        for (const k of [-1,1]) {
          parts.push(slab(k*80,0,34,10,90,36));
          box(rack, frame, k*80,0,34,10,90,36,3);
          for (const j of [-1,1]) {
            parts.push(slab(k*38,j*17,42,24,12,52));
            box(rack, accent, k*38,j*17,42,24,12,52,4);
          }
        }
      }
    } else if (id === 'lift_pot') {
      // The original 060_kitchenpot meshes are replaced by one closed enamel
      // pot. Its handle axis is X by construction (no asset-frame yaw offset).
      const x = random ? random(-0.05, 0.05) : 0;
      const y = random ? random(-0.05, 0.05) : 0;
      const yaw = random ? random(-Math.PI / 8, Math.PI / 8) : 0;
      const shapes = [
        drum(5, 117, 10, 5),
        drum(60, 134, 100, 14),
        drum(115, 139, 10, 2),
        drum(125, 121, 10, 2),
        drum(133, 87, 6, 2),
        drum(138, 55, 4, 1),
        slab(0, 0, 165, 75, 18, 12, 0.5),
      ];
      const pot = rigid('pot', [x, y, 0.001], yaw, 0.33, shapes);
      const teal = material(0x097e80, 0.26, 0.14);
      const lid = material(0x149496, 0.23, 0.12);
      const steel = material(0xdbe6eb, 0.26, 0.6);
      const brass = material(0xf9be65, 0.31, 0.45);
      const dark = material(0x192b39, 0.42);
      const grip = material(0x24384a, 0.53);
      lathe(pot, dark, [
        [0, 0],
        [113, 0],
        [117, 1],
        [118, 4],
        [118, 6],
        [0, 6],
      ]);
      lathe(pot, teal, [
        [0, 4],
        [115, 4],
        [121, 5],
        [126, 7],
        [129, 10],
        [131, 14],
        [132, 19],
        [134, 101],
        [135, 105],
        [138, 108],
        [139, 110],
        [139, 113],
        [0, 113],
      ]);
      ring(pot, steel, 111.5, 138.5, 2);
      ring(pot, dark, 114.5, 137, 1.5);
      lathe(pot, lid, [
        [0, 114],
        [137, 114],
        [139, 116],
        [138.5, 118],
        [135, 120],
        [130, 121],
        [125, 122],
        [112, 129],
        [104, 132],
        [84, 135],
        [55, 138],
        [32, 139],
        [0, 139],
      ]);
      ring(pot, steel, 117, 138.6, 1.4);
      ring(pot, lid, 128, 112, 1.8);
      ring(pot, lid, 133.6, 91, 1.7);
      ring(pot, lid, 136.8, 70, 1.6);
      cylinder(pot, steel, 0, -57, 139.1, 5, 2);
      cylinder(pot, dark, 0, -57, 140.2, 2.6, 0.4);
      box(pot, brass, 0, 0, 165, 76, 18, 12, 5);
      for (const sign of [-1, 1]) {
        box(pot, brass, sign * 31, 0, 151, 13, 18, 31, 5);
        cylinder(pot, steel, sign * 31, 0, 139, 13, 4);
        shapes.push(slab(sign * 31, 0, 151, 13, 18, 31, 0.2));
        // Both handles are real open loops with straight 36 mm-wide grips.
        // The two rails leave a slot between them, with no invisible collider.
        box(pot, teal, sign * 144, 0, 98, 36, 42, 25, 6);
        box(pot, steel, sign * 158, 0, 100, 10, 39, 24, 4);
        box(pot, grip, sign * 166, 0, 100, 17, 36, 24, 4);
        box(pot, grip, sign * 233, 0, 100, 14, 36, 24, 5);
        shapes.push(
          slab(sign * 150, 0, 99, 42, 40, 24, 0.75),
          slab(sign * 233, 0, 100, 14, 36, 24, 0.3),
        );
        for (const side of [-1, 1]) {
          box(pot, grip, sign * 200, side * 13, 100, 70, 10, 24, 2);
          shapes.push(slab(sign * 200, side * 13, 100, 70, 10, 24, 0.5));
          for (const i of [-1, 0, 1])
            box(pot, brass, sign * (200 + i * 4), side * 13, 112, 1.5, 6, 0.6, 0.25);
        }
      }
    } else {
      const white = material(0xfff8df, 0.62);
      const poses = blockPoses(random);
      poses.forEach(([x, y, yaw], i) => {
        const block = rigid(i ? 'green' : 'red', [x, y, 0.026], yaw, 0.082, [
          slab(0, 0, 0, 50, 50, 50),
        ]);
        box(block, material(i ? 0x12ab6c : 0xe64438, 0.41), 0, 0, 0, 50, 50, 50, 2);
        // Printed pips distinguish the red base from the green top by shape.
        for (const axis of [
          new T.Vector3(0, 0, 1),
          new T.Vector3(0, -1, 0),
          new T.Vector3(0, 1, 0),
          new T.Vector3(1, 0, 0),
          new T.Vector3(-1, 0, 0),
        ]) {
          const face = new T.Group();
          face.quaternion.setFromUnitVectors(up, axis);
          block.add(face);
          for (const offset of i ? [-8, 8] : [0]) {
            const dot = mesh(face, new T.CircleGeometry(0.005, 28), white, offset, offset, 25.05);
            dot.castShadow = false;
          }
        }
      });
      // Printed alignment guide for the demonstration target, never a collider.
      const ink = material(0x285468, 0.8);
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          for (const [x, y, w, d] of [
            [a * 33, -130 + b * 42, 22, 4],
            [a * 42, -130 + b * 33, 4, 22],
          ]) {
            const mark = mesh(root, new T.PlaneGeometry(...mm(w, d)), ink, x, y, 0.15);
            mark.castShadow = false;
          }
        }
    }
    function dispose() {
      scene.remove(root);
      const materials = new Set();
      root.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) materials.add(o.material);
      });
      materials.forEach((m) => m.dispose());
    }
    return { props, dispose };
  }
  window.DualTasks = Object.freeze({ create });
})();
