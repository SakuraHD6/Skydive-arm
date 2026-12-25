/* Franka mesh and studio helpers adapted from Skydive in Robotics, MIT. */
(function () {
  'use strict';
  const T = THREE,
    { PI, sin, cos } = Math;
  const vec = (...args) => new T.Vector3(...args),
    rad = PI / 180;
  const up = vec(0, 0, 1);
  const put = (parent, child, x = 0, y = 0, z = 0) => {
    child.position.set(x, y, z);
    parent.add(child);
    return child;
  };
  const group = (parent, ...p) => put(parent, new T.Group(), ...p);
  const surface = (color, roughness = 0.55, metalness = 0, extra = {}) =>
    new T.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const mesh = (parent, geometry, mat, ...p) => {
    const m = put(parent, new T.Mesh(geometry, mat), ...p);
    m.castShadow = m.receiveShadow = true;
    return m;
  };

  // Softened solid edges with planar UVs and a continuous edge normal.
  function rounded(w, d, h, r) {
    const g = new T.BoxGeometry(w, d, h, 5, 5, 5);
    const pos = g.attributes.position,
      n = g.attributes.normal;
    const dim = vec(w, d, h).multiplyScalar(0.5),
      core = dim.clone().subScalar(r);
    const a = vec(),
      b = vec(),
      c = vec();
    for (let i = 0; i < pos.count; i++) {
      a.fromBufferAttribute(pos, i);
      for (let k of ['x', 'y', 'z']) {
        const magnitude = Math.abs(a[k] / dim[k]);
        a[k] = Math.sign(a[k]) * (core[k] + (magnitude > 0.9 ? r : magnitude > 0.5 ? r * 0.56 : 0));
        b[k] = Math.sign(a[k]) * core[k];
      }
      c.copy(a).sub(b).normalize();
      a.copy(b).addScaledVector(c, r);
      pos.setXYZ(i, ...a.toArray());
      n.setXYZ(i, ...c.toArray());
    }
    // Reproject the UV coordinates on each of the six original faces.
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const side = Math.floor((6 * i) / pos.count);
      let s = side < 2 ? pos.getZ(i) / h : pos.getX(i) / w;
      let t = side < 2 || side >= 4 ? pos.getY(i) / d : pos.getZ(i) / h;
      uv.setXY(i, s + 0.5, t + 0.5);
    }
    return g;
  }
  function box(parent, mat, w, d, h, x = 0, y = 0, z = 0, r = 0) {
    return mesh(
      parent,
      r ? rounded(w, d, h, Math.min(w / 2, d / 2, h / 2, r)) : new T.BoxGeometry(w, d, h),
      mat,
      x,
      y,
      z,
    );
  }
  function cylinder(parent, mat, r, h, x = 0, y = 0, z = 0, segments = 48) {
    const obj = mesh(parent, new T.CylinderGeometry(r, r, h, segments), mat, x, y, z);
    obj.rotation.x = PI / 2;
    return obj;
  }
  function paint(w, h, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext('2d'), w, h);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }
  const shade = paint(128, 128, (c) => {
    const fill = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [k, a] of [
      [0, 1],
      [0.37, 0.83],
      [0.64, 0.4],
      [0.86, 0.08],
      [1, 0],
    ])
      fill.addColorStop(k, 'rgba(35,19,10,' + a + ')');
    c.fillStyle = fill;
    c.fillRect(0, 0, 128, 128);
  });
  const ao = (parent, x, y, w, d, opacity = 0.38, z = 0.0006) =>
    put(
      parent,
      new T.Mesh(
        new T.PlaneGeometry(w, d),
        new T.MeshBasicMaterial({
          map: shade,
          opacity,
          transparent: true,
          depthWrite: false,
        }),
      ),
      x,
      y,
      z,
    );
  function studio(renderer) {
    const space = new T.Scene();
    space.background = new T.Color(0xb1bac5);
    for (let [x, y, z, w, h, power] of [
      [0, 1, 5, 4, 2, 2.6],
      [-3, 1, 1, 1.2, 4, 5.5],
      [0.7, -4, 1, 3, 2, 1.4],
      [4, 3, 1, 1, 4, 4.8],
      [1, 0, -4, 12, 12, 0.1],
      [-1, 4, 0, 4, 2, 0.07],
      [4, -2, -0.2, 4, 2, 0.06],
    ]) {
      const panel = new T.Mesh(
        new T.PlaneGeometry(w, h),
        new T.MeshBasicMaterial({ color: new T.Color().setScalar(power) }),
      );
      put(space, panel, x, y, z).lookAt(0, 0, 0);
    }
    const pmrem = new T.PMREMGenerator(renderer);
    const map = pmrem.fromScene(space, 0.025, 0.05, 20);
    pmrem.dispose();
    return map.texture;
  }

  function robot(scene) {
    const materials = {
      white: surface(0xf6f8fc, 0.32, 0.09),
      off_white: surface(0xd8dee5, 0.41, 0.12),
      black: surface(0x20232b, 0.33, 0.39),
      green: surface(0x12de95, 0.3, 0.1, { emissive: 0x057457 }),
      light_blue: surface(0x167cee, 0.28, 0.24),
    };
    function body(name) {
      const g = group(scene);
      for (const part of PandaAssets[name]) {
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.BufferAttribute(part.positions, 3));
        geometry.setAttribute('normal', new T.BufferAttribute(part.normals, 3));
        geometry.setIndex(new T.BufferAttribute(part.indices, 1));
        mesh(g, geometry, materials[part.material]);
      }
      return g;
    }
    const links = Array.from({ length: 8 }, (_, i) => body('link' + i));
    return { links, hand: body('hand'), left: body('finger'), right: body('finger') };
  }

  // A single WebGL context renders three actual cameras. The two wrist
  // transforms are fixed on the hands, independent of the orbit camera.
  window.createDualView = function ({ bases, table }) {
    const main = document.querySelector('#mainView');
    const renderer = new T.WebGLRenderer({
      canvas: main,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const scene = new T.Scene();
    scene.background = new T.Color(0xd2dde9);
    scene.fog = new T.FogExp2(0xd2dde9, 0.123);
    scene.environment = window.pandaLighting || studio(renderer);
    const sun = put(scene, new T.DirectionalLight(0xfff6e8, 1.84), -1.08, -1.02, 2.8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -1.18,
      right: 1.18,
      top: 1.13,
      bottom: -1.13,
      near: 0.1,
      far: 5,
    });
    sun.shadow.bias = -0.00008;
    sun.shadow.normalBias = 0.00085;
    put(scene, new T.DirectionalLight(0xd2e5ff, 0.72), 1.7, -0.45, 1.52);
    let dirty = true,
      shadows = true;
    const wood = new T.TextureLoader().load(window.WOOD, () => {
      dirty = true;
    });
    wood.colorSpace = T.SRGBColorSpace;
    wood.anisotropy = 8;
    const oak = surface(0xffffff, 0.54, 0, { map: wood });
    oak.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n diffuseColor.rgb=diffuseColor.rgb*vec3(1.15,1.37,1.62)+vec3(.148,.13,.11);',
      );
    };
    const dark = surface(0x263248, 0.36, 0.32),
      steel = surface(0xb4c4d4, 0.31, 0.66);
    const [w, d] = table;
    box(scene, oak, w, d, 0.055, 0, 0, -0.0275, 0.009).castShadow = false;
    box(scene, dark, w - 0.032, d - 0.032, 0.045, 0, 0, -0.0775, 0.005);
    for (const x of [-0.755, 0.755])
      for (const y of [-0.41, 0.41]) {
        box(scene, dark, 0.072, 0.068, 0.65, x, y, -0.415, 0.008);
        box(scene, steel, 0.037, 0.07, 0.644, x, y, -0.417, 0.004);
      }
    const grid = paint(512, 512, (c) => {
      c.fillStyle = '#b7c4d3';
      c.fillRect(0, 0, 512, 512);
      c.strokeStyle = '#a3b5c9';
      c.lineWidth = 1.2;
      c.strokeRect(0, 0, 512, 512);
    });
    grid.wrapS = grid.wrapT = T.RepeatWrapping;
    grid.repeat.set(88, 88);
    mesh(
      scene,
      new T.PlaneGeometry(56, 56),
      surface(0xffffff, 0.9, 0, { map: grid }),
      0,
      0,
      -0.74,
    ).castShadow = false;
    ao(scene, 0, 0, 3.3, 2.15, 0.33, -0.739);
    const mounts = {};
    const cameras = {};
    const sides = Object.keys(bases);
    for (const side of sides) {
      const base = bases[side];
      const anchor = group(scene, ...base.pos);
      anchor.rotation.z = base.yaw;
      const tint = surface(side === 'left' ? 0x2665ee : 0xcc5928, 0.38, 0.15);
      box(anchor, dark, 0.258, 0.222, 0.01, -0.036, 0, -0.001, 0.004);
      for (const sign of [-1, 1]) {
        box(anchor, tint, 0.148, 0.009, 0.001, -0.036, sign * 0.103, 0.004, 0.0004);
        for (const x of [-0.15, 0.078]) {
          cylinder(anchor, steel, 0.007, 0.003, x, sign * 0.09, 0.005, 28);
          cylinder(anchor, dark, 0.003, 0.001, x, sign * 0.09, 0.0066, 6);
        }
      }
      ao(anchor, -0.036, 0, 0.36, 0.34, 0.44);
      mounts[side] = { arm: robot(anchor), anchor };
      const canvas = document.querySelector('#' + side + 'Wrist');
      cameras[side] = {
        cam: new T.PerspectiveCamera(84, 1, 0.004, 8),
        canvas,
        ctx: canvas.getContext('2d', { alpha: false }),
      };
    }
    const orbit = new T.PerspectiveCamera(33, 1, 0.015, 30);
    const centre = vec();
    let yaw, elevation, zoom, distance, drag;
    function home() {
      yaw = -PI / 2;
      elevation = 0.43;
      zoom = 1;
      centre.set(0, 0, 0.323);
      dirty = true;
    }
    home();
    const setPose = (obj, pose) => {
      obj.position.fromArray(pose.p);
      obj.quaternion.fromArray(pose.q);
    };
    function update(models) {
      for (const side of sides) {
        const { arm, anchor } = mounts[side],
          m = models[side],
          { cam } = cameras[side];
        m.links.forEach((link, i) => setPose(arm.links[i], link));
        for (const name of ['hand', 'left', 'right']) setPose(arm[name], m[name]);
        const q = anchor.quaternion.clone().multiply(arm.hand.quaternion);
        const hand = arm.hand.position
          .clone()
          .applyQuaternion(anchor.quaternion)
          .add(anchor.position);
        const at = (x, z) => vec(x, 0, z).applyQuaternion(q).add(hand);
        cam.position.copy(at(-0.052, 0.052));
        cam.up.copy(vec(1, 0, 0).applyQuaternion(q));
        cam.lookAt(at(0, 0.149));
      }
      dirty = shadows = true;
    }
    const depthEnabled = { left: false, right: false };
    const depthMaterial = new T.MeshDepthMaterial({ depthPacking: T.BasicDepthPacking, side: T.DoubleSide });
    function setDepth(side, enabled) {
      if (!Object.hasOwn(depthEnabled, side)) throw new RangeError('请选择 left 或 right 腕相机');
      depthEnabled[side] = !!enabled; dirty = true;
    }
    function draw() {
      scene.overrideMaterial = null;
      if (!dirty) return;
      const W = main.clientWidth,
        H = main.clientHeight;
      if (!W || !H) return;
      dirty = false;
      const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(1950000 / (W * H)));
      const w = Math.round(W * ratio),
        h = Math.round(H * ratio);
      if (w !== main.width || h !== main.height) renderer.setSize(w, h, false);
      if (shadows) {
        renderer.shadowMap.needsUpdate = true;
        shadows = false;
      }
      for (const [side, { cam, canvas, ctx }] of Object.entries(cameras)) {
        const aspect = canvas.clientWidth / (canvas.clientHeight || 1);
        if (!aspect) continue;
        const sw = Math.min(
          w,
          Math.floor(h * aspect),
          Math.max(520, Math.round(canvas.clientWidth * ratio)),
        );
        const sh = Math.max(1, Math.round(sw / aspect));
        if (canvas.width !== sw || canvas.height !== sh) {
          canvas.width = sw;
          canvas.height = sh;
        }
        cam.aspect = sw / sh;
        cam.fov = Math.min(
          105,
          (2 * Math.atan(Math.tan(42 * rad) * Math.max(1, 1.46 / cam.aspect))) / rad,
        );
        cam.updateProjectionMatrix();
        renderer.setViewport(0, 0, sw, sh);
        const useDepth = depthEnabled[side];
        scene.overrideMaterial = useDepth ? depthMaterial : null;
        renderer.render(scene, cam);
        scene.overrideMaterial = null;
        ctx.drawImage(main, 0, h - sh, sw, sh, 0, 0, sw, sh);
      }
      orbit.aspect = w / h;
      distance = Math.max(1.74, 3.17 / orbit.aspect) * zoom;
      orbit.position
        .set(cos(elevation) * cos(yaw), cos(elevation) * sin(yaw), sin(elevation))
        .multiplyScalar(distance)
        .add(centre);
      orbit.up.copy(up);
      orbit.lookAt(centre);
      orbit.updateProjectionMatrix();
      renderer.setViewport(0, 0, w, h);
      renderer.render(scene, orbit);
    }
    const resize = new ResizeObserver(() => {
      dirty = true;
    });
    for (const c of [main, cameras.left.canvas, cameras.right.canvas]) resize.observe(c);
    main.addEventListener('pointerdown', (e) => {
      if (drag || ![0, 2].includes(e.button)) return;
      main.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, pan: e.shiftKey || e.button === 2 };
    });
    main.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (drag.pan)
        centre.addScaledVector(
          vec(-dx, dy, 0).applyQuaternion(orbit.quaternion),
          distance * 0.00092,
        );
      else {
        yaw -= dx * 0.006;
        elevation = T.MathUtils.clamp(elevation + dy * 0.006, 0.03, 1.52);
      }
      drag.x = e.clientX;
      drag.y = e.clientY;
      dirty = true;
    });
    main.addEventListener('lostpointercapture', (e) => {
      if (drag?.id === e.pointerId) drag = null;
    });
    main.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        zoom = T.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.0012), 0.27, 2.7);
        dirty = true;
      },
      { passive: false },
    );
    main.addEventListener('contextmenu', (e) => e.preventDefault());
    main.addEventListener('dblclick', home);
    const frames = { main, leftWrist: cameras.left.canvas, rightWrist: cameras.right.canvas };
    function capture(camera) {
      if (!Object.hasOwn(frames, camera))
        throw new RangeError('请选择 main、leftWrist 或 rightWrist');
      draw();
      return frames[camera].toDataURL('image/png');
    }
    return {
      scene,
      update,
      draw,
      home,
      capture,
      setDepth,
      invalidate() {
        dirty = shadows = true;
      },
    };
  };
})();
