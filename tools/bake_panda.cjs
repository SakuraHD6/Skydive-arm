/* Bake the fixed Panda studio once, using the same renderer as the browser. */
'use strict';
const {chromium} = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const web = path.resolve(__dirname,'../real2sim_skydive_kit/franka_panda/web_wasm');
(async () => {
  const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless:true, args:['--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage();
    await page.addScriptTag({path:path.join(web, 'vendor/three.min.js')});
    const data = await page.evaluate(() => {
      const T = THREE, renderer = new T.WebGLRenderer(), space = new T.Scene();
      space.background = new T.Color(0xb1bac5);
      for (const [x,y,z,w,h,power] of [
        [0,1,5,4,2,2.6], [-3,1,1,1.2,4,5.5], [0.7,-4,1,3,2,1.4], [4,3,1,1,4,4.8],
        [1,0,-4,12,12,0.1], [-1,4,0,4,2,0.07], [4,-2,-0.2,4,2,0.06],
      ]) {
        const panel = new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color().setScalar(power)}));
        panel.position.set(x,y,z); panel.lookAt(0,0,0); space.add(panel);
      }
      const pm = new T.PMREMGenerator(renderer), map = pm.fromScene(space,.025,.05,20);
      const {width,height} = map;
      if (width!==768 || height!==1024 || map.texture.type!==T.HalfFloatType) throw Error('Unexpected PMREM format');
      const pixels = new Uint16Array(width*height*4);
      renderer.readRenderTargetPixels(map,0,0,width,height,pixels);
      if (!pixels.some(p=>p>15360)) throw Error('Missing studio reflections');
      const bytes = new Uint8Array(pixels.buffer);
      let base64 = '';
      for(let offset=0;offset<bytes.length;offset+=24576) base64+=btoa(String.fromCharCode(...bytes.subarray(offset,offset+24576)));
      return base64;
    });
    const bytes = zlib.gzipSync(Buffer.from(data,'base64'),{level:9});
    fs.writeFileSync(path.join(web,'assets/panda-light.bin'),bytes);
    console.log('Baked Panda environment',bytes.length);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
