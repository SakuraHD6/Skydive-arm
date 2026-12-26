/* Shared startup for the LAN server and subdirectory deployments. The head
 * starts both binary downloads before any dependent scripts have to run. */
(() => {
  'use strict';
  const {name, wasm, model, light} = window.armDownloads;
  // Keep just the URL manifest after handing the large buffers to the decoder.
  delete window.armDownloads.wasm;
  delete window.armDownloads.model;
  delete window.armDownloads.light;
  // Previously cached shells pass compressed responses instead of prepared data.
  async function prepared(request) {
    const value = await request;
    if (!(value instanceof Response)) return value;
    if (!value.ok) throw Error('无法加载资源 ' + value.url);
    return new Response(value.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  async function engine() {
    const module = await prepared(wasm);
    if (module instanceof ArrayBuffer) return loadMujoco({wasmBinary: new Uint8Array(module)});
    // Emscripten only supplies a success callback. Forward asynchronous
    // errors as well so a bad download cannot leave the console waiting.
    return new Promise((resolve, reject) => {
      loadMujoco({instantiateWasm(imports, ready) {
        WebAssembly.instantiate(module, imports)
          .then(instance => ready(instance, module)).catch(reject);
        return {};
      }}).then(resolve, reject);
    });
  }
  // Invert build_web_assets.delta16, preserving every coordinate and index.
  function restore(src, dst, offset, count, stride) {
    const out = new Uint16Array(dst, offset, count * stride);
    for (let lane = 0; lane < stride; lane++) {
      let value = 0;
      const low = offset + 2 * lane * count;
      for (let i = 0, j = lane; i < count; i++, j += stride) {
        const code = src[low+i] | (src[low+count+i] << 8);
        value = (value + ((code >>> 1) ^ -(code & 1))) & 65535;
        out[j] = value;
      }
    }
    return out;
  }
  function unpackPanda(groups, src, buffer) {
    const result = {};
    for (const [link, parts] of Object.entries(groups)) {
      result[link] = parts.map(([material,n,origin,step,offset,length]) => {
        const xyz = restore(src,buffer,offset,n,3);
        const normal = restore(src,buffer,offset+n*6,n,3);
        const indices = restore(src,buffer,offset+n*12,(length-n*12)/2,1);
        const positions = new Float32Array(n*3), normals = new Float32Array(n*3);
        for (let i = 0; i < xyz.length; i++) {
          positions[i] = origin[i%3] + step[i%3]*xyz[i];
          normals[i] = ((normal[i] << 16) >> 16) / 32767;
        }
        return {material,positions,normals,indices};
      });
    }
    return result;
  }
  async function geometry() {
    const data = await prepared(model);
    const length = new DataView(data).getUint32(0,true);
    const info = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,length)));
    const bytes = new Uint8Array(data,4+length);
    if (name === 'piper') {
      window.PiperGeometry = info;
      window.PiperMeshData = bytes.slice(); // Typed geometry views use offset zero.
    } else if (name === 'panda') {
      window.PandaAssets = unpackPanda(info,bytes,new ArrayBuffer(bytes.length));
    } else {
      const buffer = new ArrayBuffer(bytes.length);
      for (const [offset,n,f] of Object.values(info.library.meshes)) {
        restore(bytes,buffer,offset,n,3);
        restore(bytes,buffer,offset+n*6,f*3,1);
      }
      window.armModels = {...info,buffer};
    }
  }
  async function lighting() {
    if (!light) return;
    const bytes = await prepared(light);
    if (bytes.byteLength !== 768*1024*8) throw Error('环境光贴图尺寸错误');
    const T = THREE, map = new T.DataTexture(new Uint16Array(bytes),768,1024,T.RGBAFormat,T.HalfFloatType);
    map.mapping = T.CubeUVReflectionMapping;
    map.colorSpace = T.LinearSRGBColorSpace;
    map.minFilter = map.magFilter = T.LinearFilter;
    map.needsUpdate = true;
    window.pandaLighting = map;
  }
  const ready = Promise.all([engine(), geometry(), lighting()]).then(([mj]) => mj);
  ready.catch(() => {}); // Each console displays the error when its own scripts finish loading.
  window.loadPhysicsEngine = () => ready;
})();
