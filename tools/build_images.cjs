/* One-time WebP conversion of the bundled table texture and gallery renders.
   Run with Node and sharp when the source wood or gallery PNGs change. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'real2sim_skydive_kit/franka_panda/web_wasm/assets');
async function convert(source, target, quality) {
  const {size, width, height} = await sharp(source).webp({quality, effort: 5}).toFile(target);
  console.log(path.basename(target), width, height, size);
}
(async () => {
  const wood = fs.readFileSync(path.join(assets,'wood.js'), 'utf8');
  const jpeg = Buffer.from(wood.match(/base64,([^']+)/)[1], 'base64');
  await convert(jpeg, path.join(assets,'plywood.webp'), 88);
  for (const id of ['piper','piper-dual','panda','panda-dual']) {
    const base = path.join(root,'docs',id);
    await convert(base+'.png', base+'.webp', 90);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
