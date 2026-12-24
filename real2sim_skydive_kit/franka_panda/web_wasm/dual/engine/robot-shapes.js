// Contact proxies fitted to panda-assets.js in the local frame of each FK pose.
// Dimensions below are in mm. Exposed shapes use metres and full box/cylinder
// lengths. Convert lengths to half extents only when writing the MJCF geoms.
// Exclude contacts between adjacent links and between the palm and fingers.
(function () {
  'use strict';
  const m = (values) => values.map((x) => x / 1000);
  const box = (pos, size, euler = [0, 0, 0]) => ({
    type: 'box',
    pos: m(pos),
    size: m(size),
    euler,
  });
  const cylinder = (pos, r, length) => ({ type: 'cylinder', pos: m(pos), size: m([r, length]) });
  const capsule = (from, to, r) => ({ type: 'capsule', fromto: m([...from, ...to]), size: m([r]) });
  const sphere = (pos, r) => ({ type: 'sphere', pos: m(pos), size: m([r]) });
  window.robotShapes = {
    link0: [
      box([-64, 0, 5.25], [178, 168, 10]),
      box([-62, 0, 46], [131, 149, 77]),
      cylinder([0, 0, 51], 71, 101.5),
      cylinder([0, 0, 93], 57, 94),
    ],
    link1: [
      cylinder([0, 0, -150], 55, 84),
      capsule([0, -6, -130], [0, -59, -37], 54),
      capsule([0, -76, 0], [0, -25, 0], 55),
    ],
    link2: [
      capsule([0, -178, 0], [0, -108, 0], 55),
      capsule([0, -130, 6], [0, -37, 59], 54),
      cylinder([0, 0, 32], 55, 64),
      capsule([0, 0, 53], [0, 0, 77], 53),
    ],
    link3: [
      cylinder([0, 0, -87], 55, 68),
      capsule([0, 0, -68], [64, 36, -14], 51),
      capsule([82.5, 26, 0], [82.5, 57, 0], 55),
    ],
    link4: [
      capsule([0, 0, 24], [0, 0, 57], 55),
      capsule([-20, 19, 42], [-82.5, 66, 0], 51),
      capsule([-82.5, 65, 0], [-82.5, 108, 0], 55),
    ],
    link5: [
      cylinder([0, 0, -226], 55, 66),
      capsule([0, 3, -214], [0, 48, -188], 46),
      capsule([0, 59, -181], [0, 92, -19], 33),
      capsule([0, 38, 0], [0, 80, 0], 50),
    ],
    link6: [
      cylinder([0, 0, 18], 48, 66),
      capsule([18, -8, 16], [48, 34, 11], 41),
      capsule([88, -12, 0], [86, 40, 0], 45),
      box([88, -29, 0], [77, 44.4, 74]),
    ],
    link7: [
      cylinder([0, 0, 75], 44, 46),
      cylinder([0, 0, 102], 31.5, 9.6),
      box([37.5, 37.5, 80], [69, 78, 35], [0, 0, Math.PI / 4]),
      sphere([-33, -33, 86], 7),
    ],
    hand: [
      cylinder([0, 0, 4], 31.5, 8),
      box([0, -3, 11], [54, 197, 36]),
      box([0, 0, 44], [41.5, 200, 44]),
      box([0, -73, -15], [11.5, 56, 21]),
    ],
    // Shared by both sides. The right finger's FK already contains Rz(pi).
    // The inner face at y=0 is the jaw opening datum. With the 58.4 mm mount
    // offset, the 45 mm pad centre coincides with the 103.4 mm hand TCP.
    finger: [
      box([0, 18.5, 11.5], [21, 14.5, 16.5]),
      box([0, 17.1, 26.7], [20, 6.8, 23], [Math.PI / 6, 0, 0]),
      box([0, 11.9, 44.7], [17.6, 5, 17.4]),
      { ...box([0, 4.7, 45], [17.8, 9.4, 17.8]), pad: true, friction: [1.35, 0.006, 0.0012] },
    ],
  };
})();
