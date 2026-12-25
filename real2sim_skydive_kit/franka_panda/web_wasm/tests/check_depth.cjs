/* node check_depth.cjs <gallery URL> [proxy]. Requires Playwright and Chrome. */
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const [gallery, proxy] = process.argv.slice(2);

async function checkReference(page) {
  const actual = await page.evaluate(() => {
    const T = THREE, renderer = new T.WebGLRenderer({preserveDrawingBuffer:true});
    const canvas = renderer.domElement, host = document.createElement('div');
    host.append(canvas);
    renderer.setSize(120,80);
    const camera = new T.PerspectiveCamera(90,1.5,.004,8), scene = new T.Scene();
    const background = scene.background = new T.Color(0xabcdef);
    // Five off-axis targets occupy the upper half only. Each plane faces
    // the camera, so both the centre and edges have the same axial Z.
    function plane(x, mm) {
      const z=mm/1000;
      const mesh=new T.Mesh(new T.PlaneGeometry(.42*z,.72*z), new T.MeshBasicMaterial());
      mesh.position.set((x-60)*z/40,.5*z,-z);
      scene.add(mesh);
      return mesh;
    }
    const xs=[12,36,60,84,108];
    [50,255,256,600,1260].forEach((mm,i)=>plane(xs[i],mm));
    const cameraFeed=createWristDepth(renderer,scene,camera,'single',canvas,()=>{});
    cameraFeed.setDepth(true);
    cameraFeed.render();
    const frame=cameraFeed.capture();
    const gl=renderer.getContext(), rgba=new Uint8Array(4);
    const colors=xs.map(x=>{
      gl.readPixels(x,59,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return Array.from(rgba.slice(0,3));
    });
    const samples=xs.map(x=>frame.data[20*120+x]);
    const edge=frame.data[20*120+114], miss=frame.data[60*120+60];
    const occluder=plane(84,137);
    cameraFeed.render();
    const first=cameraFeed.capture().data[20*120+84];
    occluder.visible=false;
    cameraFeed.render();
    const behind=cameraFeed.capture().data[20*120+84];
    cameraFeed.setDepth(false);
    renderer.dispose();
    return {samples,edge,miss,colors,first,behind,restored:scene.background===background && !scene.overrideMaterial};
  });
  assert.deepEqual(actual.samples,[50,255,256,600,1260]);
  assert.equal(actual.edge,1260);
  assert.equal(actual.miss,0);
  assert.equal(actual.first,137);
  assert.equal(actual.behind,600);
  assert(actual.restored);
  assert.deepEqual(actual.colors[0],[239,68,68]);
  assert.deepEqual(actual.colors[3],[30,41,82]);
  assert.deepEqual(actual.colors[4],actual.colors[3]);
  console.log('PASS known Z (mm), clipping, background, occlusion and orientation',actual.samples);
}

// Compare the rendered colours with the independent metric values, including
// when the wrist occupies the main WebGL canvas after a swap.
async function checkFrame(page,side) {
  const result = await page.evaluate(side => {
    const api=window.piper || window.skydive || window.panda;
    const button=document.querySelector('[data-camera-side='+side+'][data-camera-mode=depth]');
    const panel=button.closest('.feed'), canvas=panel.querySelector('canvas');
    const {data,width,height,unit}=api.captureDepth(side);
    const copy=document.createElement('canvas');
    copy.width=width; copy.height=height;
    const ctx=copy.getContext('2d');
    ctx.drawImage(canvas,0,0);
    const pixels=ctx.getImageData(0,0,width,height).data;
    let valid=0, warm=0, cool=0, bright=0;
    const levels=new Set();
    for (let i=0;i<data.length;i++) {
      const z=data[i], r=pixels[4*i], g=pixels[4*i+1], b=pixels[4*i+2];
      if (z>=50 && z<=600) { valid++; levels.add(z); }
      if (z>0 && z<145 && r>b+75) warm++;
      if (z>440 && b>r+30) cool++;
      if (Math.max(r,g,b)>100) bright++;
    }
    const point=panel.querySelector('.depth-marker').getBoundingClientRect(), rect=canvas.getBoundingClientRect();
    const x=Math.floor((point.left+point.width/2-rect.left)*width/rect.width);
    const y=Math.floor((point.top+point.height/2-rect.top)*height/rect.height);
    return {unit, size:data instanceof Uint16Array && data.length===width*height && width===canvas.width && height===canvas.height,
      valid:valid/data.length, levels:levels.size, bright:bright/data.length, warm, cool,
      z:data[y*width+x], readout:parseInt(panel.querySelector('.depth-scale b').textContent,10)};
  },side);
  assert(result.size && result.unit==='mm');
  assert(result.valid>.25 && result.levels>100 && result.bright>.35,JSON.stringify(result));
  assert(result.warm>100 && result.cool>100,JSON.stringify(result));
  assert(result.z>0 && Math.abs(result.z-result.readout)<=2,JSON.stringify(result));
  return result.z;
}

async function checkMotion(page,dual) {
  const changes = await page.evaluate(dual=>{
    const side = dual ? 'left' : 'single';
    const before = piper.captureDepth(side).data;
    const right = dual && piper.captureDepth('right').data;
    piper.moveEE([0,0,10,0,0,0]);
    function fractionChanged(old,side) {
      const {data}=piper.captureDepth(side);
      let changed=0;
      for(let i=0;i<data.length;i++) if(Math.abs(data[i]-old[i])>5) changed++;
      return changed/data.length;
    }
    return [fractionChanged(before,side),dual ? fractionChanged(right,'right') : 0];
  },dual);
  assert(changes[0]>.20 && changes[1]<.02,JSON.stringify(changes));
  console.log('PASS 10 mm wrist displacement, fraction changed >5 mm',changes);
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader'],
    ...(proxy?{proxy:{server:proxy}}:{})});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900}}), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error' && /WebGL|Shader/.test(m.text()))errors.push(m.text());});
    await page.goto(gallery);
    const routes=await page.locator('a.card').evaluateAll(cards=>cards.map(a=>a.href));
    const tested=[];
    for (const route of routes.filter(r=>!r.includes('/arms/'))) {
      await page.goto(route);
      await page.locator('body.ready').waitFor({timeout:60000});
      const id=await page.locator('#robotSelect').inputValue(), dual=id.endsWith('_dual');
      tested.push(id);
      if(id==='piper') await checkReference(page);
      const sides=dual?['left','right']:['single'];
      const button=(side,mode)=>page.locator('[data-camera-side='+side+'][data-camera-mode='+mode+']');
      const value=await page.evaluate(side=>{
        const frame=(window.piper||window.panda||window.skydive).captureDepth(side);
        return frame.data[Math.floor(frame.height/2)*frame.width+Math.floor(frame.width/2)];
      },sides[0]);
      assert(value>0 && value<600);
      for (const side of sides) {
        assert.equal(await button(side,'rgb').getAttribute('aria-pressed'),'true');
        await button(side,'depth').click();
        const panel = page.locator(dual?'.feed.'+side:'.feed.wrist');
        await panel.locator('.depth-scale b').filter({hasText:/[0-9]+ mm/}).waitFor();
        const z=await checkFrame(page,side);
        if(side===sides[0])assert(Math.abs(value-z)<=2,'RGB and depth are not registered');
        const box=await panel.locator('canvas').boundingBox();
        await page.mouse.click(box.x+box.width*.61,box.y+box.height*.71);
        const other=await checkFrame(page,side);
        assert.notEqual(z,other,'Measuring a different point did not update the display');
        console.log('PASS',id,side,'centre and selected depth (mm)',z,other);
      }
      if (id.startsWith('piper')) await checkMotion(page,dual);
      if (!dual) {
        await page.click('#btnSwap');
        await page.locator('.primary .depth-scale').waitFor();
        await page.waitForTimeout(350);
        await checkFrame(page,'single');
        await page.click('#btnSwap');
      }
      for(const side of sides) {
        assert.equal(await button(side,'depth').getAttribute('aria-pressed'),'true');
        await button(side,'rgb').click();
      }
      assert.equal(await page.locator('.depth-scale:visible').count(),0);
    }
    assert.deepEqual(tested.sort(),['panda','panda_dual','piper','piper_dual']);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
