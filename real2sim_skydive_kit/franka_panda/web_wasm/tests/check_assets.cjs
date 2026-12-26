/* Compare the actual browser decoder with the checked-in inputs. Node 20+. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const web = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(web, file));
const json = file => JSON.parse(read(file));
const wasm = read('vendor/mujoco-wasm.bin');
const original = read('vendor/mujoco.js').toString().match(/const compressed = "([^"]+)"/)[1];
assert(wasm.equals(Buffer.from(original, 'base64')), 'Wasm payload changed');

async function decode(name) {
  const window = {armDownloads: {name, wasm: new Response(wasm),
    model: new Response(read('assets/' + name + '-pack.bin'))}};
  // Exercise the non-streaming fallback without running a physics simulation.
  vm.runInNewContext(read('engine/start.js').toString(), {
    window, ArrayBuffer, Response, DecompressionStream, TextDecoder, WebAssembly: {},
    loadMujoco({wasmBinary}) { assert(Buffer.from(wasmBinary).equals(zlib.gunzipSync(wasm))); },
  });
  await window.loadPhysicsEngine();
  return window;
}

(async () => {
  const originalPanda = {};
  vm.runInNewContext(read('assets/panda-assets.js').toString(), {window: originalPanda, atob});
  const panda = (await decode('panda')).PandaAssets;
  assert.deepEqual(Object.keys(panda), Object.keys(originalPanda.PandaAssets));
  for (const [link, parts] of Object.entries(originalPanda.PandaAssets)) {
    assert.equal(panda[link].length, parts.length);
    parts.forEach((part, i) => {
      const actual = panda[link][i];
      assert.equal(actual.material, part.material);
      for (const key of ['positions','normals','indices']) {
        const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
        assert(bytes(actual[key]).equals(bytes(part[key])), [link,i,key].join(' '));
      }
    });
  }
  const piper = await decode('piper');
  const prefix = '../../Piper/web_wasm/assets/piper-geometry.';
  assert.deepEqual(structuredClone(piper.PiperGeometry), json(prefix+'json'));
  assert(read(prefix+'bin').equals(Buffer.from(piper.PiperMeshData)));
  for (const [name, keys] of Object.entries({sawyer:['sawyer','sawyer_slot2'],
    so101:['so101','so101_dual'], xle:['xle_dual']})) {
    const {library,buffer,scenes} = (await decode(name)).armModels;
    const base = 'arms/models/';
    assert(read(base+name+'.bin').equals(Buffer.from(buffer)), name);
    assert.deepEqual(structuredClone(library), json(base+name+'.json'));
    assert.deepEqual(Object.keys(scenes), keys);
    for (const key of keys) {
      assert.equal(scenes[key].xml, read(base+key+'.xml').toString().replaceAll('\r\n','\n'));
      assert.deepEqual(structuredClone(scenes[key].config), json(base+key+'.scene.json'));
    }
  }
  console.log('PASS MuJoCo, five mesh libraries, scene XML and configurations');
})().catch(err => {console.error(err); process.exitCode = 1;});
