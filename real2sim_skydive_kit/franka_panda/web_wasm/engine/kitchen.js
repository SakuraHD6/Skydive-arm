/* Freestanding tabletop props. Each body has its origin on its bottom face.
   Three.js and collision coordinates are in metres, ceramic profiles in mm. */
(function () {
  'use strict';
  const { PI, cos, sin } = Math;

  // Revolve each section as a ring of convex wedges. A single hull around
  // the full ring would close the opening and prevent stacking.
  function hollow(radius, height, section, count = 16) {
    const shapes = [{ type: 'cylinder', pos: [0, 0, height / 2], size: [radius, height] }];
    for (let i = 0; i < count; i++) {
      const vertices = [];
      for (const j of [i, (i + 1) % count]) {
        const a = (j * 2 * PI) / count;
        for (const [r, z] of section)
          vertices.push([(r * cos(a)) / 1000, (r * sin(a)) / 1000, z / 1000]);
      }
      shapes.push({ type: 'hull', vertices });
    }
    return shapes;
  }

  window.buildKitchen = function (ctx, config) {
    const {
      T,
      scene,
      group,
      surface,
      box,
      cylinder,
      torus,
      ceramic,
      walnut,
      dark,
      lightSteel,
      ivory,
      lacquer,
      cookies,
      rigid,
    } = ctx;
    const decor = group(scene);
    const stacked = config.id === 'spatial06';
    const lip = surface(0x41444c, 0.2, 0.3);

    function bowl(parent, id, position) {
      const body = group(parent, ...position);
      ceramic(
        body,
        lacquer,
        [
          [0, 1],
          [18, 1],
          [18.5, 0.3],
          [21, 0],
          [21.5, 1],
          [22, 4],
          [26, 7],
          [30, 12],
          [33, 18],
          [35, 24],
          [36.4, 30],
          [36.9, 36.8],
          [36.5, 38.2],
          [35.7, 38.5],
          [34.6, 38],
          [34, 37],
          [33.3, 31],
          [32.1, 25],
          [30, 19],
          [26, 13],
          [21, 9],
          [15, 7],
          [7, 6],
          [0, 6],
        ],
        0,
        0,
      );
      torus(body, lip, 0.036, 0.00045, 0.0379);
      const wall = [
        [20, 4],
        [22, 4],
        [26, 7],
        [30, 12],
        [33, 18],
        [35.7, 27],
        [36.9, 36.8],
        [36.4, 38.3],
        [34, 38],
        [20, 6],
      ];
      rigid(body, id, 0.09, hollow(0.0215, 0.006, wall), 0.72);
      return body;
    }

    const item = bowl(scene, 'bowl', config.start);
    bowl(decor, 'spare', stacked ? [0.265, 0.205, 0] : [0.405, 0.326, 0]);

    const plate = group(decor, config.goal[0], config.goal[1], 0);
    ceramic(
      plate,
      ivory,
      [
        [0, 1],
        [43, 1],
        [44, 0.3],
        [46, 0],
        [47, 2],
        [54, 2.5],
        [63, 5],
        [74, 10],
        [81, 12],
        [83, 13],
        [83.7, 14.7],
        [83, 16],
        [81, 16.7],
        [74, 15],
        [68, 12],
        [61, 9],
        [56, 7],
        [49, 6],
        [0, 6],
      ],
      0,
      0,
    );
    torus(plate, surface(0x7386a1, 0.42), 0.079, 0.00065, 0.0163);
    torus(plate, surface(0x435b78, 0.42), 0.076, 0.00036, 0.0158);
    rigid(
      plate,
      'plate',
      0.235,
      hollow(0.046, 0.006, [
        [45, 2],
        [54, 2.5],
        [63, 5],
        [83, 13],
        [83.7, 14.7],
        [81, 16.7],
        [74, 15],
        [45, 6],
      ]),
      0.58,
    );

    // The narrow ramekin's flat rolled rim supports the bowl foot at 41 mm.
    // Its centre stays open. Both pieces can move independently on contact.
    const cup = stacked
      ? group(decor, config.start[0], config.start[1], 0)
      : group(decor, 0.245, 0.17, 0);
    const cupProfile = stacked
      ? [
          [0, 1],
          [19, 0],
          [21, 3],
          [23.5, 35],
          [25.8, 37],
          [26, 39.5],
          [24.8, 41],
          [19, 41],
          [18.5, 40],
          [18.5, 35],
          [17, 6],
          [0, 6],
        ]
      : [
          [0, 1],
          [31, 0],
          [34, 3],
          [39, 35],
          [41, 37],
          [41, 40],
          [39, 41],
          [37, 40],
          [35, 35],
          [31, 6],
          [0, 6],
        ];
    ceramic(cup, ivory, cupProfile, 0, 0);
    const ribCount = stacked ? 32 : 40;
    const r = stacked ? 0.0222 : 0.036;
    const lean = stacked ? 0.078 : 0.15;
    for (let i = 0; i < ribCount; i++) {
      const a = (2 * PI * i) / ribCount;
      const flute = cylinder(
        cup,
        ivory,
        stacked ? 0.0015 : 0.0021,
        0.032,
        r * cos(a),
        r * sin(a),
        0.02,
        8,
      );
      flute.quaternion.setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        new T.Vector3(lean * cos(a), lean * sin(a), 1).normalize(),
      );
    }
    const cupShapes = stacked
      ? hollow(0.019, 0.006, [
          [17, 3],
          [22.3, 3],
          [24.8, 35],
          [26, 37],
          [26, 39.5],
          [24.8, 41],
          [19, 41],
          [17, 6],
        ])
      : hollow(0.031, 0.006, [
          [30, 3],
          [35.5, 3],
          [41, 37],
          [41, 40],
          [39, 41],
          [36, 40],
          [30, 6],
        ]);
    rigid(cup, 'cup', stacked ? 0.088 : 0.14, cupShapes, 0.6);

    const pack = cookies(decor, 0.619, stacked ? -0.066 : 0.035);
    rigid(
      pack,
      'cookies',
      0.122,
      [{ type: 'box', pos: [0, 0, 0.02], size: [0.1316, 0.0926, 0.04] }],
      0.5,
    );

    const cabinet = group(decor, 0.757, 0.303, 0);
    cabinet.rotation.z = -0.26;
    // The free cabinet carries three independent, passive sliding drawers.
    const panel =
      (node, parts) =>
      (mat, w, d, h, x, y, z, radius = 0.0015) => {
        box(node, mat, w, d, h, x, y, z, radius);
        parts.push({ type: 'box', size: [w, d, h], pos: [x, y, z] });
      };
    const parts = [],
      board = panel(cabinet, parts);
    for (const side of [-1, 1]) board(walnut, 0.011, 0.15, 0.17, side * 0.118, 0, 0.097, 0.002);
    board(walnut, 0.226, 0.009, 0.17, 0, 0.071, 0.097);
    board(walnut, 0.255, 0.163, 0.012, 0, 0, 0.188, 0.003);
    board(walnut, 0.25, 0.163, 0.012, 0, 0, 0.006, 0.003);
    rigid(cabinet, 'cabinet', 1.16, parts, 0.53);
    for (let i = 0; i < 3; i++) {
      const z = 0.041 + i * 0.055;
      const drawer = group(cabinet, 0, 0, z);
      const shapes = [],
        piece = panel(drawer, shapes);
      piece(walnut, 0.222, 0.015, 0.051, 0, -0.082, 0, 0.0025);
      piece(walnut, 0.217, 0.136, 0.006, 0, -0.006, -0.02);
      piece(walnut, 0.217, 0.006, 0.038, 0, 0.059, 0.001);
      for (const sign of [-1, 1]) {
        piece(walnut, 0.006, 0.13, 0.038, sign * 0.1055, -0.009, 0.001);
        piece(dark, 0.007, 0.029, 0.007, sign * 0.033, -0.103, 0.004);
      }
      piece(dark, 0.075, 0.009, 0.009, 0, -0.121, 0.004, 0.002);
      rigid(drawer, 'drawer_' + i, 0.135, shapes, 0.52, {
        parent: 'cabinet',
        pos: [0, 0, z],
        travel: 0.106,
      });
    }

    const stove = group(decor, 0.076, 0.242, 0);
    box(stove, dark, 0.21, 0.215, 0.028, 0, 0, 0.014, 0.006);
    box(stove, surface(0x17191d, 0.2, 0.35), 0.205, 0.21, 0.007, 0, 0, 0.03, 0.003);
    for (const radius of [0.073, 0.068, 0.044])
      torus(stove, lightSteel, radius, 0.00065, 0.034, 0, 0.016);
    for (let i = 0; i < 4; i++)
      box(stove, lightSteel, 0.009, 0.001, 0.0006, -0.032 + 0.02 * i, -0.077, 0.034);
    cylinder(stove, surface(0xee5331), 0.003, 0.001, 0.066, -0.077, 0.034);
    rigid(
      stove,
      'stove',
      0.87,
      [{ type: 'box', pos: [0, 0, 0.017], size: [0.21, 0.215, 0.034] }],
      0.67,
    );
    return { item, decor };
  };
})();
