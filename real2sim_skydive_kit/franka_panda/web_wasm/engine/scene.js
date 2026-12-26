/* Local, metric, Z-up tabletop scene. The two cameras share a scene and one GL context.
   Derived from skydive-in-robotics (MIT), copyright 2026 619lyz; see licenses/. */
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
  function torus(parent, mat, r, thick, z, x = 0, y = 0) {
    return mesh(parent, new T.TorusGeometry(r, thick, 10, 72), mat, x, y, z);
  }
  function ceramic(parent, material, pairs, x, y) {
    const geometry = new T.LatheGeometry(
      pairs.map(([r, z]) => new T.Vector2(r / 1000, z / 1000)),
      80,
    );
    const m = mesh(parent, geometry, material, x, y, 0);
    m.rotation.x = PI / 2;
    return m;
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
  function label(parent, texture, w, h, ...pos) {
    return put(
      parent,
      new T.Mesh(
        new T.PlaneGeometry(w, h),
        new T.MeshStandardMaterial({ map: texture, roughness: 0.6 }),
      ),
      ...pos,
    );
  }
  function cookies(parent, x, y) {
    const pack = group(parent, x, y, 0);
    pack.rotation.z = -0.28;
    const art = paint(512, 360, (c, w, h) => {
      c.fillStyle = '#ef9429';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffd25b';
      c.beginPath();
      c.ellipse(130, 80, 355, 225, -0.13, 0, 2 * PI);
      c.fill();
      c.fillStyle = '#193b75';
      c.fillRect(0, 0, w, 30);
      c.fillRect(0, h - 30, w, 30);
      c.save();
      c.translate(180, 170);
      c.rotate(-0.14);
      c.textAlign = 'center';
      c.font = 'italic 900 83px Georgia';
      c.fillStyle = '#24375d';
      c.lineWidth = 13;
      c.strokeStyle = 'white';
      c.strokeText('Cookies', 0, 0);
      c.fillText('Cookies', 0, 0);
      c.font = 'bold 23px Arial';
      c.fillText('CHOCO CHIP', -10, 45);
      c.restore();
      for (const [px, py] of [
        [413, 173],
        [360, 251],
      ]) {
        c.beginPath();
        c.arc(px, py, 77, 0, PI * 2);
        c.fillStyle = '#bf5927';
        c.fill();
        c.beginPath();
        c.arc(px, py - 8, 73, 0, PI * 2);
        c.fillStyle = '#f4b656';
        c.fill();
        for (let i = 0; i < 14; i++) {
          c.fillStyle = '#69331f';
          c.beginPath();
          c.arc(
            px + Math.sqrt(i) * 15 * cos(i * 2.4),
            py - 6 + Math.sqrt(i) * 15 * sin(i * 2.4),
            5 + 2 * (i % 3),
            0,
            PI * 2,
          );
          c.fill();
        }
      }
    });
    box(pack, surface(0xd87a19), 0.131, 0.092, 0.039, 0, 0, 0.02, 0.002);
    box(pack, surface(0x193966), 0.1316, 0.0926, 0.012, 0, 0, 0.015, 0.001);
    label(pack, art, 0.128, 0.09, 0, 0, 0.0399);
    return pack;
  }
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

  function makeTable(scene, config, invalidate) {
    const plywood = new T.TextureLoader().load(window.WOOD, invalidate);
    plywood.colorSpace = T.SRGBColorSpace;
    plywood.wrapS = plywood.wrapT = T.RepeatWrapping;
    plywood.anisotropy = 8;
    const oak = surface(0xffffff, 0.5, 0, { map: plywood });
    oak.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n diffuseColor.rgb=diffuseColor.rgb*vec3(1.19,1.36,1.61)+vec3(0.143,0.115,0.084);',
      );
    };
    const lacquer = surface(0x201f22, 0.22, 0.16, { side: T.DoubleSide });
    const ivory = surface(0xfffcf3, 0.22, 0.03, { side: T.DoubleSide });
    const lightSteel = surface(0xa5a9ad, 0.3, 0.67);
    const dark = surface(0x242832, 0.36, 0.32);
    const walnut = surface(0xd89d68, 0.45, 0, { map: plywood });
    const tabletop = box(scene, oak, 1.38, 1.04, 0.055, 0.435, 0, -0.0275, 0.008);
    tabletop.castShadow = false;
    box(scene, dark, 1.34, 1.005, 0.048, 0.435, 0, -0.078, 0.008);
    for (const x of [-0.165, 1.033])
      for (const y of [-0.427, 0.427]) {
        box(scene, dark, 0.066, 0.066, 0.71, x, y, -0.44, 0.005);
        box(scene, lightSteel, 0.016, 0.068, 0.7, x, y, -0.44, 0.003);
      }
    // Background and floor, kept neutral to separate the moving links.
    const floorMap = paint(512, 512, (c) => {
      c.fillStyle = '#bbc5cf';
      c.fillRect(0, 0, 512, 512);
      c.strokeStyle = '#adb8c3';
      c.lineWidth = 1.4;
      c.strokeRect(0, 0, 512, 512);
    });
    floorMap.wrapS = floorMap.wrapT = T.RepeatWrapping;
    floorMap.repeat.set(100, 100);
    const floor = mesh(
      scene,
      new T.PlaneGeometry(90, 90),
      surface(0xffffff, 0.8, 0, { map: floorMap }),
      0,
      0,
      -0.796,
    );
    floor.castShadow = false;
    scene.fog = new T.FogExp2(0xd1dae2, 0.155);
    scene.background = new T.Color(0xd1dae2);
    ao(scene, 0.46, 0, 3.1, 2.4, 0.29, -0.795);
    ao(scene, -0.025, 0, 0.405, 0.33, 0.54);
    // Recessed anchor plate under the robot.
    box(scene, dark, 0.27, 0.205, 0.011, -0.04, 0, -0.001, 0.005);
    for (const x of [-0.158, 0.078])
      for (const y of [-0.085, 0.085]) {
        cylinder(scene, lightSteel, 0.007, 0.002, x, y, 0.005, 20);
        cylinder(scene, dark, 0.003, 0.001, x, y, 0.0061, 6);
      }
    // 50 mm grid, aligned to the Panda base, regardless of camera angle.
    const ticks = [];
    for (let x = -5; x <= 22; x++) ticks.push(x * 0.05, -0.515, 0.001, x * 0.05, 0.515, 0.001);
    for (let y = -10; y <= 10; y++) ticks.push(-0.25, y * 0.05, 0.001, 1.12, y * 0.05, 0.001);
    const lines = new T.BufferGeometry();
    lines.setAttribute('position', new T.Float32BufferAttribute(ticks, 3));
    const grid = new T.LineSegments(
      lines,
      new T.LineBasicMaterial({ color: 0x304673, opacity: 0.29, transparent: true }),
    );
    grid.visible = false;
    scene.add(grid);

    // Each rigid prop has one independent scene node. Cache immutable spawn
    // transforms alongside the visuals so scene changes never reuse a moved pose.
    const cache = new Map();
    function changeScene(config) {
      if (!cache.has(config.id)) {
        const objects = [];
        const rigid = (node, id, mass, shapes, friction = 0.65, rail = null) =>
          objects.push({ node, id, mass, shapes, friction, rail });
        const ctx = {
          T,
          scene,
          group,
          put,
          surface,
          box,
          cylinder,
          torus,
          paint,
          label,
          mesh,
          ceramic,
          plywood,
          oak,
          walnut,
          dark,
          lightSteel,
          ivory,
          lacquer,
          cookies,
          rigid,
        };
        const content = (config.id.startsWith('spatial') ? buildKitchen : buildTaskProps)(
          ctx,
          config,
        );
        const root = group(scene);
        for (const o of objects) {
          root.attach(o.node);
          o.pos = o.node.position.toArray();
          o.quat = o.node.quaternion.toArray();
          const extent = new T.Box3().setFromObject(o.node).getSize(vec());
          o.shade = ao(root, 0, 0, extent.x * 1.82, extent.y * 1.82, 0.46, 0.0004);
        }
        root.add(content.decor);
        cache.set(config.id, { objects, root });
      }
      for (const [id, c] of cache) c.root.visible = id === config.id;
      return cache.get(config.id).objects;
    }
    return { grid, changeScene };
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

  window.SkyViewport = function (config) {
    const canvas = document.querySelector('#mainView'),
      secondary = document.querySelector('#wristView');
    const viewport = canvas.parentNode;
    const renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
    });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.outputColorSpace = T.SRGBColorSpace;
    const scene = new T.Scene();
    scene.environment = window.pandaLighting || studio(renderer);
    const sun = put(scene, new T.DirectionalLight(0xfff7ec, 1.77), -0.75, -1.25, 2.48);
    sun.target.position.set(0.34, 0, 0);
    scene.add(sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -1.03,
      right: 1.03,
      bottom: -0.9,
      top: 0.96,
      near: 0.25,
      far: 5,
    });
    sun.shadow.bias = -0.00013;
    sun.shadow.normalBias = 0.001;
    put(scene, new T.DirectionalLight(0xbfd9ff, 0.72), 0.2, 0.6, 0.5);
    let dirty = true,
      swapped = false,
      orbitSurface = null;
    const table = makeTable(scene, config, () => {
      dirty = true;
    });
    let objects = table.changeScene(config);
    const arm = robot(scene);
    const orbit = new T.PerspectiveCamera(33, 1, 0.015, 18);
    const wrist = new T.PerspectiveCamera(84, 1, 0.004, 10);
    const sensor = window.createWristDepth(renderer, scene, wrist, 'single', secondary, () => { dirty = true; });
    let yaw, elevation, distance, center;
    const sideGrip = () => objects.some(p => p.id === 'flip_cup');
    function resetView() {
      yaw = sideGrip() ? .56 : -1.018;
      elevation = 0.445;
      distance = 1.711;
      center = vec(0.345, 0.01, 0.314);
      dirty = true;
    }
    resetView();
    function orientMain() {
      orbit.position
        .set(cos(elevation) * cos(yaw), cos(elevation) * sin(yaw), sin(elevation))
        .multiplyScalar(distance * Math.max(1, 1.35 / orbit.aspect))
        .add(center);
      orbit.up.copy(up);
      orbit.lookAt(center);
    }
    const pose = (obj, state) => {
      obj.position.fromArray(state.p);
      obj.quaternion.fromArray(state.q);
    };
    function update(model) {
      model.links.forEach((state, i) => pose(arm.links[i], state));
      for (const name of ['hand', 'left', 'right']) pose(arm[name], model[name]);
      const hand = arm.hand;
      const point = (x, y, z) => vec(x, y, z).applyQuaternion(hand.quaternion).add(hand.position);
      wrist.position.copy(point(-0.052, 0, 0.052));
      // The horizontal setup starts with local X pointing down. Keep RGB and depth aligned.
      wrist.up.copy(vec(sideGrip() ? -1 : 1, 0, 0).applyQuaternion(hand.quaternion));
      wrist.lookAt(point(0, 0, 0.149));
      for (const { node, shade } of objects) {
        const { x, y, z } = node.position;
        shade.visible = x > -0.25 && x < 1.12 && Math.abs(y) < 0.515 && z > -0.001 && z < 0.075;
        if (shade.visible) {
          shade.position.set(x, y, 0.0004);
          shade.material.opacity = 0.46 * Math.max(0, 1 - z / 0.075);
          shade.quaternion.setFromAxisAngle(up, node.rotation.z);
        }
      }
      dirty = true;
      renderer.shadowMap.needsUpdate = true;
    }

    function draw(force = false) {
      if (!dirty && !force) return;
      dirty = false;
      const W = viewport.clientWidth,
        H = viewport.clientHeight;
      if (!W || !H) return;
      const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2400000 / (W * H)));
      const w = Math.round(W * ratio),
        h = Math.round(H * ratio);
      if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
      const a = secondary.clientWidth / secondary.clientHeight || 1.5;
      const sw = Math.min(
        Math.max(480, Math.round(secondary.clientWidth * ratio)),
        w,
        Math.floor(h * a),
      );
      const sh = Math.round(sw / a);
      if (secondary.width !== sw || secondary.height !== sh) {
        secondary.width = sw;
        secondary.height = sh;
      }
      let [major, minor] = swapped ? [wrist, orbit] : [orbit, wrist];
      minor.aspect = sw / sh;
      major.aspect = w / h;
      wrist.fov =
        wrist.aspect < 1.4
          ? Math.min(100, (2 * Math.atan((Math.tan(42 * rad) * 1.4) / wrist.aspect)) / rad)
          : 84;
      minor.updateProjectionMatrix();
      major.updateProjectionMatrix();
      orientMain();
      renderer.setViewport(0, 0, sw, sh);
      if (swapped) renderer.render(scene, orbit);
      else sensor.render();
      secondary.getContext('2d').drawImage(canvas, 0, h - sh, sw, sh, 0, 0, sw, sh);
      renderer.setViewport(0, 0, w, h);
      if (swapped) sensor.render();
      else renderer.render(scene, orbit);
    }
    const ro = new ResizeObserver(() => {
      dirty = true;
    });
    ro.observe(viewport);
    ro.observe(secondary);
    let drag = null;
    const zoom = (k) => {
      distance = T.MathUtils.clamp(distance * k, 0.36, 3.9);
      dirty = true;
    };
    // Swapping views changes which canvas displays the external camera.
    // Camera gestures never submit robot commands or move the wrist camera.
    const endDrag = (e) => {
      if (drag?.id === e.pointerId) drag = null;
    };
    for (const surface of [canvas, secondary]) {
      surface.addEventListener('contextmenu', (e) => {
        if (surface === orbitSurface) e.preventDefault();
      });
      surface.addEventListener('pointerdown', (e) => {
        if (surface !== orbitSurface || drag || ![0, 2].includes(e.button)) return;
        if (e.isTrusted) surface.setPointerCapture(e.pointerId);
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
      });
      surface.addEventListener('pointermove', (e) => {
        if (surface !== orbitSurface || drag?.id !== e.pointerId) return;
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y;
        if (drag.pan) {
          const v = vec(-dx, dy, 0).applyQuaternion(orbit.quaternion);
          center.addScaledVector(v, distance * 0.00095);
        } else {
          yaw -= dx * 0.006;
          elevation = T.MathUtils.clamp(elevation + dy * 0.006, 0.03, 1.54);
        }
        Object.assign(drag, { x: e.clientX, y: e.clientY });
        dirty = true;
      });
      surface.addEventListener('lostpointercapture', endDrag);
      surface.addEventListener(
        'wheel',
        (e) => {
          if (surface !== orbitSurface) return;
          e.preventDefault();
          zoom(Math.exp(e.deltaY * 0.0012));
        },
        { passive: false },
      );
      surface.addEventListener('dblclick', () => {
        if (surface === orbitSurface) resetView();
      });
    }
    window.addEventListener('pointerup', endDrag, true);
    window.addEventListener('pointercancel', endDrag, true);
    window.addEventListener('blur', () => {
      drag = null;
    });
    const frame = document.createElement('canvas');
    frame.width = 640;
    frame.height = 400;
    // Render both observations before yielding to the event loop. The UI's
    // camera layout and pixel ratio do not affect the observation size.
    function observe() {
      const w = frame.width,
        h = frame.height,
        showGrid = table.grid.visible;
      const captureFrame = (camera) => {
        camera.aspect = w / h;
        if (camera === wrist) wrist.fov = 84;
        camera.updateProjectionMatrix();
        if (camera === orbit) orientMain();
        renderer.setViewport(0, 0, w, h);
        renderer.render(scene, camera);
        frame.getContext('2d').drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
        return frame.toDataURL('image/png');
      };
      try {
        table.grid.visible = false;
        if (canvas.width < w || canvas.height < h) renderer.setSize(w, h, false);
        return { main: captureFrame(orbit), wrist: captureFrame(wrist) };
      } finally {
        table.grid.visible = showGrid;
        draw(true);
      }
    }
    function dragTCP(move, getPosition, isBusy) {
      let active = null;
      const targets = [arm.hand, arm.left, arm.right], ray = new T.Raycaster(), plane = new T.Plane(), hit = new T.Vector3();
      const point = (event) => {
        const rect = canvas.getBoundingClientRect();
        ray.setFromCamera(new T.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), orbit);
        return ray;
      };
      const down = (event) => {
        if (canvas.classList.contains('measuring') || event.button !== 0 || active || isBusy()) return;
        draw(true);
        if (!point(event).intersectObjects(targets, true).length) return;
        event.stopImmediatePropagation(); event.preventDefault();
        const normal = orbit.getWorldDirection(new T.Vector3()); normal.z = 0; normal.normalize();
        plane.setFromNormalAndCoplanarPoint(normal, arm.hand.position);
        point(event).ray.intersectPlane(plane, hit);
        active = { id: event.pointerId, last: hit.clone(), vertical: event.shiftKey };
        canvas.setPointerCapture(event.pointerId); canvas.classList.add('tcp-dragging');
      };
      const movePointer = (event) => {
        if (!active || active.id !== event.pointerId) return;
        event.stopImmediatePropagation(); event.preventDefault();
        point(event).ray.intersectPlane(plane, hit);
        const delta = active.vertical ? new T.Vector3(0, 0, -event.movementY * distance * .001) : hit.clone().sub(active.last);
        const d = delta.toArray().map(v => v * 1000);
        if (Math.hypot(...d) > .1 && Math.hypot(...d) < 100) { move(d.concat(0, 0, 0), 'world'); active.last.copy(hit); }
      };
      const up = (event) => {
        if (!active || active.id !== event.pointerId) return;
        event.stopImmediatePropagation(); active = null; canvas.classList.remove('tcp-dragging');
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      };
      canvas.addEventListener('pointerdown', down, true); canvas.addEventListener('pointermove', movePointer, true);
      canvas.addEventListener('pointerup', up, true); canvas.addEventListener('pointercancel', up, true);
      return () => {
        canvas.removeEventListener('pointerdown', down, true); canvas.removeEventListener('pointermove', movePointer, true);
        canvas.removeEventListener('pointerup', up, true); canvas.removeEventListener('pointercancel', up, true);
        canvas.classList.remove('tcp-dragging'); active = null;
      };
    }
    return {
      update,
      draw,
      dragTCP,
      projectTCP() {
        draw(true);
        const p = arm.hand.position.clone().project(orbit), rect = canvas.getBoundingClientRect();
        return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 };
      },
      resetView,
      observe,
      objects: () => objects,
      setCameras(swap, interactive) {
        drag = null;
        if (swapped !== swap) sensor.attach(swap ? canvas : secondary);
        swapped = swap;
        orbitSurface = interactive ? (swapped ? secondary : canvas) : null;
        for (const surface of [canvas, secondary]) {
          surface.classList.toggle('orbit-control', surface === orbitSurface);
        }
        dirty = true;
      },
      changeScene(next) {
        objects = table.changeScene(next);
        drag = null;
        dirty = true;
        renderer.shadowMap.needsUpdate = true;
      },
      grid(on) {
        table.grid.visible = on;
        dirty = true;
      },
      captureDepth() { draw(); return sensor.capture(); },
      capture(which = 'main') {
        if (!['main', 'wrist'].includes(which)) throw new RangeError('相机应为 main 或 wrist');
        draw(true);
        return ((which === 'main') !== swapped ? canvas : secondary).toDataURL('image/png');
      },
    };
  };
})();
