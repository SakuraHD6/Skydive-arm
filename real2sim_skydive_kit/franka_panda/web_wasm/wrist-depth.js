/* Metric wrist camera for the Panda and Piper Wasm consoles. */
(function (root) {
  'use strict';
  const T = root.THREE;
  // Piper's 50–600 mm preview range with extra contrast at the tabletop.
  // Values outside the colour scale are retained in the measurement buffer.
  const stops = [[0,239,68,68], [.16,250,140,38], [.31,250,232,72],
    [.51,52,211,153], [.66,25,181,225], [.82,56,112,246], [1,30,41,82]];
  const gradient = stops.map(([t,r,g,b]) => 'rgb(' + [r,g,b] + ') ' + t*100 + '%').join(',');
  const black = new T.Color(0);
  function createBuffer() {
    // Store optical-axis Z as two bytes in an ordinary, non-MSAA RGBA8
    // target. Zero is reserved for rays that missed the scene.
    const target = new T.WebGLRenderTarget(1, 1, {
      minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false,
    });
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader: `
        varying float zMetres;
        void main() {
          vec4 eye = modelViewMatrix * vec4(position, 1.0);
          zMetres = -eye.z;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: `
        varying float zMetres;
        void main() {
          float mm = clamp(floor(zMetres * 1000.0 + 0.5), 1.0, 65535.0);
          gl_FragColor = vec4(mod(mm, 256.0), floor(mm / 256.0), 0.0, 255.0) / 255.0;
        }`,
    });
    const palette = new Uint8Array(551 * 4);
    for (let i = 0; i <= 550; i++) {
      const t = i / 550, k = stops.findIndex(([end], j) => j && end >= t);
      const a = stops[k-1], b = stops[k], f = (t-a[0]) / (b[0]-a[0]);
      for (let c = 0; c < 3; c++) palette[i*4+c] = Math.round(a[c+1] + f*(b[c+1]-a[c+1]));
      palette[i*4+3] = 255;
    }
    const ramp = new T.DataTexture(palette, 551, 1);
    ramp.needsUpdate = true;
    const preview = new T.Scene(), camera = new T.OrthographicCamera(-1,1,1,-1,0,2);
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
      uniforms: { image: {value: target.texture}, ramp: {value: ramp} },
      depthTest: false, depthWrite: false,
      vertexShader: `
        varying vec2 coord;
        void main() { coord = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D image, ramp;
        varying vec2 coord;
        void main() {
          vec2 bytes = floor(texture2D(image, coord).rg * 255.0 + 0.5);
          float mm = bytes.x + 256.0 * bytes.y;
          float u = (clamp(mm, 50.0, 600.0) - 49.5) / 551.0;
          gl_FragColor = mm == 0.0 ? vec4(15.0,23.0,42.0,255.0)/255.0 : texture2D(ramp, vec2(u, 0.5));
        }`,
    }));
    quad.frustumCulled = false;
    preview.add(quad);
    return {target, material, preview, camera};
  }

  root.createWristDepth = function (renderer, scene, wrist, side, canvas, invalidate) {
    let buffer, enabled = false, pending = 0, u = .5, v = .5;
    const pixel = new Uint8Array(4);
    const controls = document.createElement('div');
    controls.className = 'camera-mode';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', {single:'腕部图像类型',left:'左腕图像类型',right:'右腕图像类型'}[side]);
    controls.innerHTML = '<button type="button" data-camera-mode="rgb" aria-pressed="true">彩色</button>' +
      '<button type="button" data-camera-mode="depth" aria-pressed="false" title="切换深度后，点按画面测量光轴方向的距离">深度</button>';
    const overlay = document.createElement('div');
    overlay.className = 'depth-overlay';
    overlay.hidden = true;
    overlay.innerHTML = '<i class="depth-marker"></i><div class="depth-scale"><span>50</span><i></i><span>600</span><b>— mm</b></div>';
    overlay.querySelector('.depth-scale i').style.background = 'linear-gradient(90deg,' + gradient + ')';
    const marker = overlay.firstChild, reading = overlay.querySelector('b');
    const buttons = controls.querySelectorAll('button');
    for (const button of buttons) {
      button.dataset.cameraSide = side;
      button.onclick = () => setDepth(button.dataset.cameraMode === 'depth');
    }
    root.ArmLocale.refresh(controls);
    function setDepth(on) {
      enabled = !!on;
      for (const button of buttons) button.setAttribute('aria-pressed', String(enabled === (button.dataset.cameraMode === 'depth')));
      overlay.hidden = !enabled;
      canvas.classList.toggle('measuring', enabled);
      if (!enabled) reading.textContent = '— mm';
      invalidate();
    }
    function sample() {
      pending = 0;
      if (!enabled || !buffer) return;
      const {target} = buffer;
      const x = Math.min(target.width-1, Math.floor(u*target.width));
      const y = Math.min(target.height-1, Math.floor(v*target.height));
      renderer.readRenderTargetPixels(target, x, target.height-1-y, 1, 1, pixel);
      const mm = pixel[0] + 256*pixel[1];
      reading.textContent = (mm || '—') + ' mm';
    }
    function select(event) {
      if (!enabled) return;
      const rect = canvas.getBoundingClientRect();
      u = T.MathUtils.clamp((event.clientX-rect.left)/rect.width, 0, 1);
      v = T.MathUtils.clamp((event.clientY-rect.top)/rect.height, 0, 1);
      marker.style.left = u*100 + '%';
      marker.style.top = v*100 + '%';
      clearTimeout(pending);
      sample();
    }
    function attach(next) {
      canvas.removeEventListener('click', select);
      canvas.classList.remove('measuring');
      canvas = next;
      canvas.parentNode.append(controls, overlay);
      canvas.classList.toggle('measuring', enabled);
      canvas.addEventListener('click', select);
    }
    attach(canvas);

    function measure() {
      buffer ??= createBuffer();
      const {target, material} = buffer;
      target.setSize(canvas.width, canvas.height);
      const previous = renderer.getRenderTarget(), {background, overrideMaterial} = scene;
      const shadows = renderer.shadowMap.enabled, hidden = [];
      try {
        // Exclude the studio grid and transparent contact-shadow decals.
        scene.traverseVisible(node => {
          if (node.isLine || node.material?.depthWrite === false) {
            hidden.push(node);
            node.visible = false;
          }
        });
        renderer.shadowMap.enabled = false;
        scene.background = black;
        scene.overrideMaterial = material;
        renderer.setRenderTarget(target);
        renderer.render(scene, wrist);
      } finally {
        renderer.setRenderTarget(previous);
        scene.background = background;
        scene.overrideMaterial = overrideMaterial;
        renderer.shadowMap.enabled = shadows;
        for (const node of hidden) node.visible = true;
      }
      return target;
    }
    function render() {
      if (!enabled) return renderer.render(scene, wrist);
      measure();
      renderer.render(buffer.preview, buffer.camera);
      // Limit synchronous readback to one pixel at 10 Hz while moving.
      if (!pending) pending = setTimeout(sample, 100);
    }
    function capture() {
      const target = enabled && buffer ? buffer.target : measure();
      const {width, height} = target, data = new Uint16Array(width*height);
      const bytes = new Uint8Array(data.length*4);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, bytes);
      // WebGL starts at the lower left. Consumers index from the top left.
      for (let y = 0; y < height; y++) {
        let i = (height-1-y)*width*4;
        for (let x = 0; x < width; x++, i += 4) data[y*width+x] = bytes[i] + 256*bytes[i+1];
      }
      return {width, height, unit:'mm', data};
    }
    return {render, capture, setDepth, attach};
  };
})(window);
