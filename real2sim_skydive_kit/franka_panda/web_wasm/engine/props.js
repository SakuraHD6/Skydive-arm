/* Additional tabletop tasks. Z up, metres. The item local origin is its base. */
(function () {
  'use strict';
  const { PI, sin, cos } = Math;

  window.buildTaskProps = function (ctx, config) {
    const {
      T,
      scene,
      group,
      surface,
      box,
      cylinder,
      torus,
      rigid,
      paint,
      label,
      mesh,
      ceramic,
      oak,
      walnut,
      dark,
      lightSteel,
      ivory,
    } = ctx;
    const item = group(scene, ...config.start),
      decor = group(scene);
    const [gx, gy, gz] = config.goal;
    const target = group(decor, gx, gy, 0);

    // Collision shapes use full dimensions in body coordinates. Compound
    // bodies keep the spaces inside handles, arches and containers open.
    const cuboid = (w, d, h, x = 0, y = 0, z = h / 2, yaw = 0) => ({
      type: 'box',
      size: [w, d, h],
      pos: [x, y, z],
      euler: [0, 0, yaw],
    });
    const drum = (r, h, x = 0, y = 0, z = h / 2) => ({
      type: 'cylinder',
      size: [r, h],
      pos: [x, y, z],
    });
    const ball = (r, x, y, z) => ({ type: 'sphere', size: [r], pos: [x, y, z] });
    const rod = (r, a, b) => ({ type: 'capsule', size: [r], fromto: [...a, ...b] });
    const hull = (vertices) => ({ type: 'hull', vertices });
    const prism = (profile, depth) =>
      hull([-depth / 2, depth / 2].flatMap((y) => profile.map(([x, z]) => [x, y, z])));
    // Sweep a convex radial profile in wedges. The profile radii specify
    // the faces at segment centres, including the two parallel grip faces.
    function annulus(count, profile) {
      const a = PI / count;
      return Array.from({ length: count }, (_, i) =>
        hull(
          [-a, a].flatMap((da) =>
            profile.map(([r, z]) => {
              const t = 2 * i * a + da,
                k = r / cos(a);
              return [k * cos(t), k * sin(t), z];
            }),
          ),
        ),
      );
    }

    function extrude(parent, shape, mat, depth, bevel, x, y, z) {
      const geometry = new T.ExtrudeGeometry(shape, {
        depth: depth - 2 * bevel,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 14,
      });
      return mesh(parent, geometry, mat, x, y, z + bevel);
    }
    function roundRect(w, h, r) {
      const x = w / 2,
        y = h / 2,
        p = new T.Shape();
      p.moveTo(-x + r, -y);
      p.lineTo(x - r, -y);
      p.quadraticCurveTo(x, -y, x, -y + r);
      p.lineTo(x, y - r);
      p.quadraticCurveTo(x, y, x - r, y);
      p.lineTo(-x + r, y);
      p.quadraticCurveTo(-x, y, -x, y - r);
      p.lineTo(-x, -y + r);
      p.quadraticCurveTo(-x, -y, -x + r, -y);
      return p;
    }
    const slab = (parent, mat, w, h, d, r, x, y, z, b = 0.001) =>
      extrude(parent, roundRect(w - 2 * b, h - 2 * b, r - b), mat, d, b, x, y, z);
    function pipe(parent, mat, r, pts) {
      const curve = new T.CatmullRomCurve3(pts.map((v) => new T.Vector3(...v)));
      return mesh(parent, new T.TubeGeometry(curve, 36, r, 8, false), mat);
    }
    function oval(parent, mat, x, y, z, rx, ry, rz) {
      const m = mesh(parent, new T.SphereGeometry(1, 30, 16), mat, x, y, z);
      m.scale.set(rx, ry, rz);
      return m;
    }

    function blocks() {
      // A thin layer of printed grain shows through the lacquer.
      const grain = paint(512, 512, (c) => {
        c.fillStyle = '#fff9ed';
        c.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 1000; i++) {
          c.strokeStyle = 'rgba(121,42,20,' + (0.015 + 0.027 * (1 + sin(i * 21.1))) + ')';
          c.beginPath();
          for (let j = 0; j <= 512; j += 16) {
            const x =
              i * 0.52 +
              1.4 * sin(j * 0.031 + i * 0.049) +
              5 * sin(j * 0.009 - i * 0.008) +
              2 * sin(i * 2.764);
            c.lineTo(x, j);
          }
          c.stroke();
        }
      });
      const lacquer = (color) => surface(color, 0.35, 0.025, { map: grain });
      const red = lacquer(0xe52c28),
        teal = lacquer(0x099c9a),
        honey = lacquer(0xffbd3e),
        blue = lacquer(0x245a9d),
        mint = lacquer(0x92d7bb);
      box(item, red, 0.054, 0.054, 0.054, 0, 0, 0.027, 0.0038);
      const letter = paint(256, 256, (c) => {
        c.fillStyle = '#fff1c8';
        c.strokeStyle = c.fillStyle;
        c.lineWidth = 7;
        c.beginPath();
        c.roundRect(8, 8, 240, 240, 22);
        c.stroke();
        c.textAlign = 'center';
        c.font = 'bold 218px Georgia';
        c.fillText('A', 128, 204);
      });
      for (let i = 0; i < 5; i++) {
        const angle = (i * PI) / 2,
          z = i === 4 ? 0.05408 : 0.027;
        const mark = label(
          item,
          letter,
          0.042,
          0.042,
          i === 4 ? 0 : 0.02708 * sin(angle),
          i === 4 ? 0 : -0.02708 * cos(angle),
          z,
        );
        mark.material.transparent = true;
        mark.material.alphaTest = 0.05;
        mark.rotation.set(i === 4 ? 0 : PI / 2, 0, i === 4 ? -PI / 2 : angle, 'ZXY');
      }
      rigid(item, 'block', 0.085, [cuboid(0.054, 0.054, 0.054)]);
      slab(target, surface(0xb9191a, 0.6), 0.125, 0.125, gz, 0.009, 0, 0, 0);
      const pad = paint(512, 512, (c) => {
        c.fillStyle = '#e02326';
        c.fillRect(0, 0, 512, 512);
        c.fillStyle = '#ffead6';
        c.beginPath();
        c.roundRect(19, 19, 474, 474, 24);
        c.fill();
        c.strokeStyle = '#e02326';
        c.lineWidth = 19;
        c.lineCap = 'round';
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.moveTo(100, 180);
          c.lineTo(100, 100);
          c.lineTo(180, 100);
          c.stroke();
          c.translate(512, 0);
          c.rotate(PI / 2);
        }
        c.fillStyle = '#e02326';
        c.textAlign = 'center';
        c.font = 'bold 182px Georgia';
        c.fillText('A', 256, 318);
      });
      label(target, pad, 0.116, 0.116, 0, 0, gz + 0.00006).rotation.z = -PI / 2;

      rigid(target, 'pad', 0.072, [cuboid(0.125, 0.125, gz)], 0.82);

      // A layout frame never moves. Its children are independent toy parts.
      const fort = group(decor, 0.574, 0.307, 0);
      fort.rotation.z = 0.09;
      const bridge = group(fort);
      const arch = new T.Shape();
      arch.moveTo(-0.06, 0);
      arch.lineTo(-0.06, 0.064);
      arch.lineTo(0.06, 0.064);
      arch.lineTo(0.06, 0);
      arch.lineTo(0.035, 0);
      arch.lineTo(0.035, 0.013);
      arch.absarc(0, 0.013, 0.035, 0, PI, false);
      arch.lineTo(-0.035, 0);
      arch.closePath();
      extrude(bridge, arch, teal, 0.05, 0.002, 0, 0.023, 0.002).rotation.x = PI / 2;
      const archShapes = [cuboid(0.124, 0.05, 0.02, 0, 0, 0.058)];
      for (const s of [-1, 1]) {
        archShapes.push(cuboid(0.029, 0.05, 0.048, s * 0.0475, 0, 0.024));
        archShapes.push(
          prism(
            [
              [s * 0.033, 0.016],
              [s * 0.033, 0.048],
              [0, 0.048],
              [s * 0.023, 0.039],
            ],
            0.05,
          ),
        );
      }
      rigid(bridge, 'arch', 0.128, archShapes);
      const attic = group(fort, 0, 0, 0.068);
      const roof = new T.Shape();
      roof.moveTo(-0.059, 0);
      roof.lineTo(0.059, 0);
      roof.lineTo(0, 0.051);
      roof.closePath();
      extrude(attic, roof, oak, 0.05, 0.0018, 0, 0.0232, 0.0018).rotation.x = PI / 2;
      rigid(attic, 'roof', 0.084, [
        prism(
          [
            [-0.061, 0],
            [0.061, 0],
            [0, 0.055],
          ],
          0.05,
        ),
      ]);
      for (const side of [-1, 1]) {
        const x = 0.093 * side,
          suffix = side < 0 ? 'left' : 'right';
        const post = group(fort, x, 0, 0),
          top = group(fort, x, 0, 0.095),
          spire = group(fort, x, 0, 0.107);
        box(post, side === 1 ? honey : mint, 0.05, 0.05, 0.095, 0, 0, 0.0475, 0.003);
        box(top, oak, 0.055, 0.055, 0.012, 0, 0, 0.006, 0.002);
        const cap = mesh(spire, new T.ConeGeometry(0.031, 0.055, 48), blue, 0, 0, 0.0275);
        cap.rotation.x = PI / 2;
        const rim = Array.from({ length: 12 }, (_, i) => [
          0.031 * cos((i * PI) / 6),
          0.031 * sin((i * PI) / 6),
          0,
        ]);
        rigid(post, 'tower_' + suffix, 0.124, [cuboid(0.05, 0.05, 0.095)]);
        rigid(top, 'tower_tile_' + suffix, 0.021, [cuboid(0.055, 0.055, 0.012)]);
        rigid(spire, 'spire_' + suffix, 0.029, [hull([...rim, [0, 0, 0.055]])]);
      }
      const layout = group(decor, 0.098, 0.267, 0);
      layout.rotation.z = -0.17;
      const tray = group(layout),
        walls = [cuboid(0.177, 0.116, 0.012)];
      box(tray, walnut, 0.177, 0.116, 0.012, 0, 0, 0.006, 0.003);
      for (const s of [-1, 1]) {
        box(tray, oak, 0.177, 0.007, 0.028, 0, s * 0.0545, 0.019, 0.002);
        box(tray, oak, 0.007, 0.103, 0.028, s * 0.085, 0, 0.019, 0.002);
        walls.push(
          cuboid(0.177, 0.007, 0.021, 0, s * 0.0545, 0.0225),
          cuboid(0.007, 0.102, 0.021, s * 0.085, 0, 0.0225),
        );
      }
      rigid(tray, 'block_tray', 0.152, walls);
      for (let i = 0; i < 3; i++) {
        const cube = group(layout, (i - 1) * 0.052, -0.025, 0.012);
        const pin = group(layout, (i - 1) * 0.052, 0.025, 0.012),
          h = i === 1 ? 0.075 : 0.048;
        box(cube, [honey, blue, oak][i], 0.049, 0.047, 0.047, 0, 0, 0.0235, 0.003);
        cylinder(pin, [teal, oak, mint][i], 0.023, h, 0, 0, h / 2);
        rigid(cube, 'tray_block_' + i, 0.059, [cuboid(0.049, 0.047, 0.047)]);
        rigid(pin, 'tray_pin_' + i, 0.9 * h, [drum(0.023, h)]);
      }
    }

    function groceries() {
      const aluminum = surface(0xe8edf0, 0.24, 0.83);
      const canTop = surface(0xc4cbd0, 0.34, 0.74);
      const lemon = surface(0xffc31f, 0.26, 0.2);
      // The can body, neck, folded metal seams, score line and pull tab.
      ceramic(
        item,
        aluminum,
        [
          [0, 2.3],
          [20, 2],
          [23, 0],
          [24, 0],
          [25, 1],
          [25, 2],
          [29.2, 6],
          [29.9, 8],
          [29.9, 89],
          [28, 94],
          [25, 97],
          [25, 99],
          [0, 99],
        ],
        0,
        0,
      );
      ceramic(
        item,
        lemon,
        [
          [25, 2],
          [29.1, 5.8],
          [30, 8],
          [30, 89],
          [29.75, 90.5],
          [25.5, 96],
          [25, 97.5],
        ],
        0,
        0,
      );
      torus(item, aluminum, 0.0247, 0.001, 0.099);
      torus(item, lightSteel, 0.0226, 0.00055, 0.0991);
      cylinder(item, canTop, 0.0217, 0.0002, 0, 0, 0.0991);
      oval(item, lightSteel, 0, -0.0105, 0.09916, 0.008, 0.0087, 0.00032);
      oval(item, canTop, 0, -0.0106, 0.09922, 0.0073, 0.0079, 0.0003);
      const tab = torus(item, aluminum, 0.005, 0.0012, 0.09965, 0, 0.007);
      tab.scale.set(0.93, 1.34, 0.29);
      box(item, aluminum, 0.009, 0.007, 0.00058, 0, -0.001, 0.09965, 0.00028);
      cylinder(item, lightSteel, 0.002, 0.0006, 0, 0, 0.0997);
      const wrap = paint(1024, 512, (c) => {
        c.fillStyle = '#ffc31f';
        c.fillRect(0, 0, 1024, 512);
        for (let x of [256, 768]) {
          c.save();
          c.translate(x, 0);
          c.fillStyle = '#ffe355';
          c.beginPath();
          c.ellipse(0, 300, 199, 194, 0, 0, 2 * PI);
          c.fill();
          c.save();
          c.translate(0, 315);
          c.rotate(-0.28);
          c.fillStyle = '#147751';
          c.beginPath();
          c.ellipse(89, -75, 60, 26, -0.42, 0, 2 * PI);
          c.fill();
          for (const [r, color] of [
            [107, '#e79207'],
            [99, '#fffad9'],
            [88, '#ffbf00'],
          ]) {
            c.fillStyle = color;
            c.beginPath();
            c.arc(0, 0, r, 0, 2 * PI);
            c.fill();
          }
          c.strokeStyle = '#fffad9';
          c.lineWidth = 6;
          for (let i = 0; i < 8; i++) {
            c.rotate(PI / 4);
            c.beginPath();
            c.moveTo(0, 0);
            c.lineTo(88, 0);
            c.stroke();
          }
          c.restore();
          c.save();
          c.translate(0, 155);
          c.rotate(-0.13);
          c.textAlign = 'center';
          c.fillStyle = '#145043';
          c.font = 'italic bold 124px Georgia';
          c.strokeStyle = '#fff9d8';
          c.lineWidth = 14;
          c.strokeText('Lemon', 0, 0);
          c.fillText('Lemon', 0, 0);
          c.restore();
          c.fillStyle = '#244d37';
          c.font = 'bold 25px Arial';
          c.textAlign = 'center';
          c.fillText('S P A R K L I N G', 0, 476);
          for (const [x, y, r] of [
            [-143, 233, 11],
            [-122, 211, 5],
            [111, 423, 7],
            [128, 400, 14],
            [13, 46, 10],
          ]) {
            c.lineWidth = 3;
            c.strokeStyle = '#fffdf0';
            c.beginPath();
            c.arc(x, y, r, 0, 2 * PI);
            c.stroke();
          }
          c.restore();
        }
      });
      const sleeve = mesh(
        item,
        new T.CylinderGeometry(0.03004, 0.03004, 0.081, 80, 1, true, -1.05),
        surface(0xffffff, 0.31, 0.13, { map: wrap }),
        0,
        0,
        0.0485,
      );
      sleeve.rotation.x = PI / 2;

      const teal = surface(0x087982, 0.33),
        lip = surface(0x12989e, 0.285);
      rigid(
        item,
        'can',
        0.165,
        [drum(0.025, 0.005), drum(0.03, 0.089, 0, 0, 0.0495), drum(0.0255, 0.006, 0, 0, 0.097)],
        0.55,
      );
      slab(target, teal, 0.18, 0.164, gz, 0.014, 0, 0, 0, 0.0016);
      for (let i = -3; i <= 3; i++) {
        box(target, lip, 0.003, 0.14, 0.00048, i * 0.022, 0, gz - 0.00022, 0.00021);
      }
      // Open slots and rounded rolled rim let the can stay visible after release.
      for (let d = 0; d < 4; d++) {
        const wall = group(target);
        wall.rotation.z = (d * PI) / 2;
        const w = d % 2 ? 0.164 : 0.18,
          offset = d % 2 ? 0.087 : 0.079;
        box(wall, teal, w, 0.006, 0.009, 0, -offset, 0.011, 0.002);
        box(wall, teal, w, 0.006, 0.009, 0, -offset, 0.042, 0.002);
        for (let j = -5; j <= 5; j++)
          box(
            wall,
            teal,
            j % 5 === 0 ? 0.011 : 0.005,
            0.0058,
            0.026,
            (j * (w - 0.012)) / 10,
            -offset,
            0.026,
            0.0015,
          );
      }
      const rim = roundRect(0.187, 0.171, 0.015);
      rim.holes.push(roundRect(0.168, 0.152, 0.009));
      extrude(target, rim, lip, 0.007, 0.00145, 0, 0, 0.043);
      const walls = [cuboid(0.18, 0.164, gz)];
      for (const s of [-1, 1]) {
        walls.push(
          cuboid(0.18, 0.007, 0.05 - gz, 0, s * 0.079, (0.05 + gz) / 2),
          cuboid(0.007, 0.151, 0.05 - gz, s * 0.087, 0, (0.05 + gz) / 2),
        );
      }
      rigid(target, 'basket', 0.118, walls, 0.67);

      // A rigid approximation of an open paper bag, with two loop handles.
      const bag = group(decor, 0.595, 0.273, 0);
      bag.rotation.z = 0.15;
      const bagShapes = [cuboid(0.144, 0.094, 0.003)];
      const kraft = surface(0xc0915d, 0.79),
        fold = surface(0xa5764c, 0.85),
        rope = surface(0x92603d);
      box(bag, fold, 0.144, 0.093, 0.003, 0, 0, 0.0015);
      for (const s of [-1, 1]) {
        box(bag, kraft, 0.145, 0.002, 0.158, 0, s * 0.046, 0.079, 0.0008);
        box(bag, fold, 0.002, 0.092, 0.158, s * 0.0716, 0, 0.079, 0.0008);
        box(bag, kraft, 0.146, 0.0025, 0.011, 0, s * 0.046, 0.1525, 0.0006);
        const y = s * 0.046;
        const path = [
          [-0.03, y, 0.144],
          [-0.03, y, 0.18],
          [-0.021, y, 0.201],
          [0, y, 0.208],
          [0.021, y, 0.201],
          [0.03, y, 0.18],
          [0.03, y, 0.144],
        ];
        pipe(bag, rope, 0.0023, path);
        bagShapes.push(
          cuboid(0.145, 0.0025, 0.155, 0, y, 0.0805),
          cuboid(0.0025, 0.09, 0.155, s * 0.0716, 0, 0.0805),
        );
        for (let i = 1; i < path.length; i++) bagShapes.push(rod(0.0023, path[i - 1], path[i]));
      }
      const print = paint(256, 192, (c) => {
        c.fillStyle = '#28543a';
        c.textAlign = 'center';
        c.font = 'bold 60px Georgia';
        c.fillText('Market', 128, 170);
        c.beginPath();
        c.ellipse(98, 67, 44, 19, 0.75, 0, PI * 2);
        c.fill();
        c.beginPath();
        c.ellipse(166, 49, 53, 25, -0.85, 0, PI * 2);
        c.fill();
      });
      const logo = label(bag, print, 0.104, 0.078, 0, -0.04725, 0.07);
      logo.material.transparent = true;
      logo.rotation.x = PI / 2;
      rigid(bag, 'bag', 0.058, bagShapes, 0.54);

      const layout = group(decor, 0.106, 0.257, 0),
        dish = group(layout);
      ceramic(
        dish,
        ivory,
        [
          [0, 0],
          [53, 0],
          [67, 5],
          [79, 18],
          [78, 21],
          [75, 21],
          [64, 10],
          [55, 5],
          [0, 5],
        ],
        0,
        0,
      );
      const rimShapes = annulus(12, [
        [0.054, 0.005],
        [0.064, 0.004],
        [0.076, 0.018],
        [0.075, 0.021],
        [0.072, 0.021],
        [0.062, 0.01],
      ]);
      rigid(dish, 'fruit_dish', 0.242, [drum(0.055, 0.005), ...rimShapes]);
      const leaf = surface(0x368144);
      for (let i = 0; i < 3; i++) {
        const a = (i * 2 * PI) / 3,
          x = 0.038 * cos(a),
          y = 0.038 * sin(a);
        const fruit = group(layout, x, y, 0.036);
        oval(fruit, surface([0xf28a15, 0xefae27, 0x8db431][i], 0.56), 0, 0, 0, 0.031, 0.031, 0.031);
        oval(fruit, leaf, 0.008, 0, 0.03, 0.014, 0.006, 0.0027).rotation.z = a * 0.7;
        rigid(fruit, 'citrus_' + i, 0.108, [ball(0.031, 0, 0, 0)], 0.72);
      }
    }

    function rings() {
      const blue = surface(0x0b4cc9, 0.235, 0.055),
        orange = surface(0xfc690e, 0.31, 0.025);
      // Rounded, flat-bottomed cross section with a true 36 mm centre bore.
      ceramic(
        item,
        blue,
        [
          [24, 0],
          [30, 0],
          [32.6, 0.52],
          [35, 2.1],
          [36.5, 4.4],
          [37, 7],
          [37, 19],
          [36.5, 21.6],
          [35, 23.9],
          [32.6, 25.48],
          [30, 26],
          [24, 26],
          [21.7, 25.55],
          [19.8, 24.2],
          [18.45, 22.3],
          [18, 20],
          [18, 6],
          [18.45, 3.7],
          [19.8, 1.8],
          [21.7, 0.45],
          [24, 0],
        ],
        0,
        0,
      );
      const wedges = annulus(16, [
        [0.022, 0],
        [0.032, 0],
        [0.037, 0.005],
        [0.037, 0.021],
        [0.032, 0.026],
        [0.022, 0.026],
        [0.018, 0.022],
        [0.018, 0.004],
      ]);
      rigid(item, 'ring', 0.058, wedges, 0.67);
      slab(target, orange, 0.105, 0.105, 0.004, 0.014, 0, 0, 0);
      box(target, oak, 0.103, 0.103, gz - 0.003, 0, 0, (gz + 0.003) / 2, 0.004);
      torus(target, orange, 0.041, 0.00145, gz - 0.0007);
      ceramic(
        target,
        orange,
        [
          [0, gz * 1000],
          [7, gz * 1000],
          [7, 44],
          [6.8, 46],
          [6, 47.6],
          [4.75, 49],
          [3, 49.8],
          [0, 50],
        ],
        0,
        0,
      );

      rigid(
        target,
        'peg',
        0.081,
        [
          cuboid(0.105, 0.105, gz),
          drum(0.007, 0.043 - gz, 0, 0, (0.043 + gz) / 2),
          ball(0.007, 0, 0, 0.043),
        ],
        0.68,
      );

      // The keys and frame move together, the mallet is a separate body.
      const layout = group(decor, 0.596, 0.295, 0);
      layout.rotation.z = 0.2;
      const toy = group(layout),
        instrument = [];
      const keys = [0xc64954, 0xe88230, 0xf3c743, 0x7eb866, 0x138e8b, 0x5792bb, 0x815794];
      for (const s of [-1, 1]) {
        instrument.push(cuboid(0.265, 0.018, 0.029, 0, s * 0.046, 0.0145, s * 0.104));
        box(toy, walnut, 0.265, 0.018, 0.027, 0, s * 0.046, 0.0135, 0.004).rotation.z = s * 0.104;
        box(toy, dark, 0.25, 0.006, 0.004, 0, s * 0.046, 0.027, 0.0015).rotation.z = s * 0.104;
      }
      keys.forEach((color, i) => {
        const x = (i - 3) * 0.036;
        instrument.push(cuboid(0.032, 0.142 + 0.21 * x, 0.008, x, 0, 0.033));
        box(toy, surface(color, 0.31, 0.18), 0.032, 0.142 + 0.21 * x, 0.008, x, 0, 0.033, 0.003);
        for (const s of [-1, 1]) {
          cylinder(toy, lightSteel, 0.0038, 0.002, x, s * (0.046 + 0.104 * x), 0.0375, 18);
        }
      });
      rigid(toy, 'xylophone', 0.356, instrument);
      const stick = group(layout, 0.01, -0.13, 0);
      stick.rotation.z = -1.37;
      const stem = cylinder(stick, walnut, 0.004, 0.188, 0, 0, 0.01);
      stem.rotation.x = Math.atan2(0.012, 0.187);
      oval(stick, walnut, 0, 0.093, 0.016, 0.016, 0.016, 0.016);
      rigid(stick, 'mallet', 0.022, [
        rod(0.004, [0, -0.094, 0.004], [0, 0.093, 0.016]),
        ball(0.016, 0, 0.093, 0.016),
      ]);
      // Each layer is an individual stacking toy. The knob belongs to the lid.
      const stack = group(decor, 0.102, 0.262, 0),
        base = group(stack);
      cylinder(base, oak, 0.067, 0.012, 0, 0, 0.006);
      rigid(base, 'stack_base', 0.099, [drum(0.067, 0.012)]);
      for (const [i, color] of [0x218e83, 0x7cb79f, 0xf2b84c, 0xe76150].entries()) {
        const r = 57 - 8 * i,
          disc = group(stack, 0, 0, 0.012 + 0.023 * i);
        ceramic(
          disc,
          surface(color, 0.32),
          [
            [0, 0],
            [r - 6, 0],
            [r - 1, 2],
            [r, 6],
            [r, 17],
            [r - 1, 20],
            [r - 6, 23],
            [0, 23],
          ],
          0,
          0,
        );
        const parts = [drum(r * 0.001, 0.023)];
        if (i === 3) {
          oval(disc, oak, 0, 0, 0.03, 0.018, 0.018, 0.018);
          parts.push(ball(0.018, 0, 0, 0.03));
        }
        rigid(disc, 'stack_disc_' + i, [0.125, 0.091, 0.066, 0.053][i], parts);
      }
    }
    function flipCup() {
      // Body origin at the outside of the base. Local +Z points to the open rim.
      item.rotation.x = PI;
      const glaze = surface(0x13857f, 0.24, 0.04, { side: T.DoubleSide });
      ceramic(item, glaze, [[0,0],[29,0],[32,2],[32,106],[31,108],[29,108],
        [28,106],[28,9],[26,6],[0,6]], 0, 0);
      const trim = surface(0xe6b86b, 0.22, 0.35);
      torus(item, trim, 0.030, 0.002, 0.106);
      for (const z of [0.012,0.017]) torus(item, ivory, 0.0315, 0.001, z);
      const walls = annulus(16, [[.028,.006],[.032,.006],[.032,.108],[.028,.108]]);
      rigid(item, 'flip_cup', .109, [{ ...drum(.032, .006), weight: 4 }, ...walls], .76);
    }
    switch (config.id) {
      case 'flip_cup':
        flipCup();
        break;
      case 'block':
        blocks();
        break;
      case 'can':
        groceries();
        break;
      case 'ring':
        rings();
        break;
      default:
        throw new RangeError('未知场景 ' + config.id);
    }
    return { item, decor };
  };
})();
