/* The visual meshes follow MuJoCo body transforms. All dimensions are in metres. */
'use strict';
window.createArmView = function (sim, library, binary, canvases) {
  const T=THREE, V=T.Vector3, scene=new T.Scene();
  const {robot,table,size}=sim.config, dual=sim.arms.length===2;
  const saw=robot==='sawyer', xle=robot==='xle';
  const renderer=new T.WebGLRenderer({antialias:true,alpha:false});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  scene.background=new T.Color(0xdce6ed);
  scene.fog=new T.Fog(0xdce6ed,2.6,5.4);
  scene.add(new T.HemisphereLight(0xfffbf6,0xc6d2de,1.75));
  const sun=new T.DirectionalLight(0xfff4df,2.05);
  sun.position.set(1.6,-1.35,3.6);sun.target.position.set(.24,0,0);
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
  const extent=saw ? 1.12 : xle ? .97 : .68;
  Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,near:.15,far:6});
  sun.shadow.normalBias=.00055; sun.shadow.bias=-.00013;
  const rim=new T.DirectionalLight(0xd9eeff,1.1);rim.position.set(-2,3,2);
  scene.add(sun,sun.target,rim);
  const mats=new Map(),frames=new Map();
  function material(color) {
    if (color.isMaterial) return color;
    if (!mats.has(color)) mats.set(color,new T.MeshStandardMaterial({color,roughness:.56,metalness:.09}));
    return mats.get(color);
  }
  function frame(name) {
    const id=typeof name==='number'?name:sim.body(name);
    if (!frames.has(id)) {
      const group=new T.Group();scene.add(group);frames.set(id,group);
    }
    return frames.get(id);
  }
  function mesh(parent,geometry,color,pos) {
    const obj=new T.Mesh(geometry,material(color));
    obj.position.set(...pos);obj.castShadow=obj.receiveShadow=true;parent.add(obj);
    return obj;
  }
  function box(parent,color,p,d,r=0) {
    if (!r) return mesh(parent,new T.BoxGeometry(...d),color,p);
    const [x,y,z]=d.map(n=>n/2-r), g=new T.BoxGeometry(...d,6,6,6);
    const attr=g.attributes.position, normal=g.attributes.normal;
    const v=new V(), c=new V(), lo=new V(-x,-y,-z), hi=new V(x,y,z);
    for (let i=0;i<attr.count;i++) {
      v.fromBufferAttribute(attr,i);c.copy(v).clamp(lo,hi);v.sub(c).normalize();
      normal.setXYZ(i,v.x,v.y,v.z);c.addScaledVector(v,r);attr.setXYZ(i,c.x,c.y,c.z);
    }
    return mesh(parent,g,color,p);
  }
  function cylinder(parent,color,p,r,h) {
    const obj=mesh(parent,new T.CylinderGeometry(r,r,h,40),color,p);
    obj.rotation.x=Math.PI/2;return obj;
  }
  const ink=0x253344, graphite=0x384657, steel=0x8796a7, pearl=0xedeff2, teal=0x078e89;
  const orange=0xe97524, red=0xc42937, gold=0xffb817;
  const geo={};
  for (const [key,[offset,n,f]] of Object.entries(library.meshes)) {
    const vertices=new Int16Array(binary,offset,n*3);
    const indices=new (n<65536 ? Uint16Array : Uint32Array)(binary,offset+n*6,f*3);
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(Float32Array.from(vertices,v=>v*.00001),3));
    g.setIndex(new T.BufferAttribute(indices,1));g.computeVertexNormals();geo[key]=g;
  }
  function finish(key) {
    if (saw) {
      if (key==='standard_narrow') return steel;
      if (key==='basic_soft_tip' || key==='connector_plate') return ink;
      return /^(l6|base|electric_gripper_base)$/.test(key) ? graphite : red;
    }
    if (/otor|sts3215|heel|attery|ervo|plate|ontroller/.test(key)) return ink;
    if (xle) return /Jaw/.test(key) ? graphite : /Arm|Pitch/.test(key) ? pearl : steel;
    return gold;
  }
  for (const prefix of dual && !xle ? ['L_','R_'] : ['']) {
    for (const part of library.parts) {
      const [w,x,y,z]=part.q;
      mesh(frame(prefix+part.body),geo[part.mesh],finish(part.mesh),part.p).quaternion.set(x,y,z,w);
    }
  }
  if (saw) {
    box(frame('screen'),ink,[0,0,.001],[.233,.131,.008],.003);
  }
  // Rethink includes soft-tip meshes. Hinged grippers use added rubber pads.
  if (!saw) for(const arm of sim.arms) for(const pad of arm.fingers) {
    box(frame(pad.bodyId),xle?0x647684:ink,pad.pos,pad.size.map(v=>2*v),.0006).quaternion.copy(pad.quat);
  }
  if (xle) {
    // Upstream provides a transparent collision box between the wheel deck and
    // shoulders. A fixed open cart and camera bracket occupy that space here.
    for (const x of [-.17,.104]) for (const y of [-.15,.15]) {
      cylinder(scene,graphite,[x,y,-.342],.012,.71);
    }
    for (const z of [-.63,-.335,-.033]) {
      box(scene,pearl,[-.032,0,z],[.362,.354,.022],.008);
      for (const y of [-.17,.17]) box(scene,pearl,[-.032,y,z+.025],[.359,.014,.059],.006);
      for (const x of [-.205,.141]) box(scene,pearl,[x,0,z+.025],[.014,.334,.059],.006);
    }
    box(scene,graphite,[-.03,0,.031],[.376,.36,.021],.009);
    for (const y of [-.15,.15]) {
      box(scene,ink,[.117,y,.059],[.078,.059,.042],.005);
      box(scene,y<0?teal:orange,[.156,y,.059],[.002,.045,.012]);
    }
    box(scene,graphite,[-.125,0,.184],[.029,.034,.287],.006);
    const head=frame('head_tilt_link');
    box(head,graphite,[-.024,0,-.009],[.076,.038,.029],.006);
    box(head,ink,[.009,0,0],[.034,.108,.039],.009).rotation.y=.56;
    for (const y of [-.03,.03]) {
      const lens=cylinder(head,0x4d7180,[.025,y,-.01],.011,.008);lens.rotation.set(0,Math.PI/2+.56,0);
    }
  }
  let dirty=true;
  const texture=new T.TextureLoader().load(window.WOOD,()=>{dirty=true;});
  texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=8;
  const ply=new T.MeshStandardMaterial({map:texture,color:0xf1e2cf,roughness:.72});
  const [cx,cy,cz,sx,sy,sz]=table;
  // A planar UV projection keeps the tabletop grain straight, including the bevel.
  const top=box(scene,ply,[cx,cy,cz],[sx,sy,sz],.005);top.castShadow=false;
  const {position:vert,uv}=top.geometry.attributes;
  for(let i=0;i<vert.count;i++) uv.setXY(i,vert.getX(i)/.95+.5,vert.getY(i)/.95+.5);
  box(scene,graphite,[cx,cy,-sz-.009],[sx-.036,sy-.036,.018],.005);
  for (const x of [-1,1]) for (const y of [-1,1]) {
    box(scene,graphite,[cx+x*(sx/2-.055),y*(sy/2-.055),-(sz+.8)/2],[.043,.043,.8-sz],.004);
  }
  box(scene,0xc4d1dc,[0,0,-.812],[12,12,.024]).castShadow=false;
  if (!xle) for (const y of dual ? [-.172,.172] : [0]) {
    const w=saw ? .224 : .128;
    box(scene,graphite,[0,y,.001],[w,w,.005],.002);
    for(const i of [-1,1]) for(const j of [-1,1]) cylinder(scene,steel,[w*i*.42,y+w*j*.42,.004],.004,.002);
  }
  const cameras={};
  const camera=()=>new T.PerspectiveCamera(42,1,.003,12);
  const main=cameras.main=camera();main.up.set(0,0,1);
  const target=new V(), back=new V();
  let radius,az,alt,zoom;
  // Main presets use a Z-up orbit. Wrist presets use metres along the
  // tool's approach and normal axes, followed by the vertical field of view.
  const preset={
    sawyer:{look:[.33,.035,.327],distance:1.52,yaw:-.67,pitch:.51,wrist:[.148,.083,.030,.009,41]},
    so101:{look:[.166,-.018,.101],distance:.702,yaw:-.86,pitch:.49,wrist:[.14,.09,.038,.013,41]},
    so101_dual:{look:[.166,0,.112],distance:.748,yaw:-.42,pitch:.54,wrist:[.14,.09,.038,.013,41]},
    xle_dual:{look:[.22,0,.125],distance:1.01,yaw:-.39,pitch:.49,wrist:[.146,.082,.038,.012,45]}
  }[robot+(dual?'_dual':'')];
  function reset() {
    target.set(...preset.look);radius=preset.distance;az=preset.yaw;
    alt=preset.pitch;zoom=1;dirty=true;
  }
  const task=sim.challenge;
  function hoop(parent,color,position,r,tube=.0016){
    return mesh(parent,new T.TorusGeometry(r,tube,12,64),color,position);
  }
  function numeral(parent,n,color){
    const c=document.createElement('canvas');c.width=c.height=128;
    const ctx=c.getContext('2d');ctx.fillStyle='#fffaf0';ctx.textAlign='center';
    ctx.font='bold 108px Arial';ctx.fillText(n,64,103);
    const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;
    const ink=new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false});
    box(parent,color,[0,0,0],[.038,.038,.038],.003);
    for(const top of [true,false]){
      const face=mesh(parent,new T.PlaneGeometry(.036,.036),ink,top?[0,0,.0192]:[.0192,0,0]);
      face.rotateZ(Math.PI/2);if(!top)face.rotateX(Math.PI/2);
      face.castShadow=false;
    }
  }
  for(const arm of sim.arms)cameras[arm.side+'wrist']=camera();
  if(task?.id==='drawer'){
    Object.assign(preset,{look:[.47,.105,.20],distance:1.03,yaw:-.96,pitch:.50});
    const shell=0x29495a,wood=0xe9b77c,side=0xc78a53;
    for(const sign of [-1,1])box(scene,shell,[.56+sign*.11,.26,.084],[.016,.2,.168],.003);
    box(scene,shell,[.56,.26,.007],[.204,.2,.014],.002);
    box(scene,shell,[.56,.26,.16],[.236,.2,.016],.004);
    const g=frame('drawer');
    box(g,wood,[0,-.082,.008],[.20,.016,.104],.003);
    box(g,wood,[0,0,-.052],[.20,.18,.016],.002);
    box(g,side,[0,.08,0],[.18,.01,.09],.002);
    for(const sign of [-1,1]){
      box(g,side,[sign*.095,0,0],[.01,.16,.09],.002);
      cylinder(g,ink,[sign*.05,-.12,0],.009,.06).rotation.x=0;
    }
    cylinder(g,teal,[0,-.15,0],.009,.118).rotation.set(0,0,Math.PI/2);
    for(const sign of [-1,1])box(scene,teal,[.56+sign*.12,.035,.0004],[.004,.16,.0008]);
  }else if(task?.id==='button'){
    Object.assign(preset,{look:[.43,.115,.26],distance:1.05,yaw:-.66,pitch:.50});
    box(scene,graphite,[.51,.2,.105],[.196,.196,.21],.012);
    box(scene,0xf5bd42,[.51,.2,.201],[.198,.198,.018],.005);
    cylinder(scene,ink,[.51,.2,.215],.052,.012);
    const g=frame('button');
    cylinder(g,steel,[0,0,.128],.021,.078);
    cylinder(g,ink,[0,0,.166],.026,.016);
    cylinder(g,0xee3e39,[0,0,.183],.043,.022);
    hoop(g,0xffaea1,[0,0,.194],.032,.001);
    for(const x of [-.077,.077])for(const y of [-.077,.077])cylinder(scene,steel,[.51+x,.2+y,.21],.005,.002);
  }else if(task?.id==='push_t'){
    Object.assign(preset,{look:[.264,.006,.064],distance:.53,yaw:-.26,pitch:1.02});
    const g=frame('tile');
    for(const [x,w,h] of [[0,.02,.09],[.035,.05,.02]]){
      box(g,orange,[x,0,0],[w,h,.03],.002);
      box(scene,teal,[.35+x,.006,.0004],[w+.004,h+.004,.0008]);
      box(scene,0xbce9df,[.35+x,.006,.0009],[w,h,.0004]);
    }
    hoop(scene,ink,task.home[0].toArray(),.023,.001);
  }else if(task?.id==='reach_dual'){
    for(const [i,p] of task.targets.entries()){
      const color=i?orange:teal;
      hoop(scene,color,p.toArray(),.021,.002);
      hoop(scene,color,[p.x,p.y,.001],.021);
      hoop(scene,color,p.toArray(),.021,.001).rotation.y=Math.PI/2;
      mesh(scene,new T.SphereGeometry(.005,20,14),color,p.toArray());
    }
  }else if(task?.id==='digits'){
    Object.assign(preset,{look:[.329,0,.089],distance:.65,yaw:0,pitch:.87});
    for(const [name,n,y,color] of [['Lblock',8,-.052,teal],['middle',5,0,0x536a90],['Rblock',2,.052,orange]]){
      numeral(frame(name),n,color);
      box(scene,ink,[.377,y,.0004],[.05,.05,.0008]);
      box(scene,0xe2e9ec,[.377,y,.0009],[.046,.046,.0005]);
    }
  }else{
    for (const arm of sim.arms) {
      const color=arm.side==='R' ? orange : teal;
      const block=frame(arm.side+'block');
      box(block,color,[0,0,0],Array(3).fill(size*2),.003);
      const [x,y]=arm.goalPoint, w=size*1.9;
      const pad=box(scene,arm.side==='R' ? 0xffdfbd : 0xbde8d8,[x,y,.00025],[2*w,2*w,.0005]);
      pad.castShadow=false;
      for(const i of [-1,1]) for(const j of [-1,1]) {
        box(scene,color,[x+i*w*.72,y+j*w,.00065],[w*.62,.003,.0008]);
        box(scene,color,[x+i*w,y+j*w*.72,.00065],[.003,w*.62,.0008]);
      }
    }
  }
  reset();
  if (xle) {
    const head=cameras.head=camera();head.up.set(0,0,1);
    head.position.copy(sim.position(sim.body('head_tilt_link'))).add(new V(.031,0,-.014));
    head.lookAt(.365,0,.069);
  }
  const order=['main',...sim.arms.map(a=>a.side+'wrist')];
  function swap(i) { [order[0],order[i]]=[order[i],order[0]];dirty=true; }
  function overhead() {
    // A slight front offset keeps the wrist from hiding the block beneath it.
    recenter();target.set(saw ? .43 : xle ? .34 : .19,dual ? 0 : saw ? .065 : -.035,.04);
    radius=saw ? 1.37 : xle ? .86 : dual ? .82 : .73;az=0;alt=1.07;
  }
  function sideView() {
    recenter();az=-Math.PI/2;alt=.14;
    target.set(saw ? .31 : .18,0,saw ? .34 : .12);
  }
  function wide() {
    const idx=order.findIndex(name=>name==='main'||name==='head');
    if (idx!==0) swap(idx);
    order[0]='main';target.set(.16,0,-.265);radius=2.04;az=-1.30;alt=.24;zoom=1;dirty=true;
  }
  function toggleHead() {
    const idx=order.findIndex(name=>name==='main'||name==='head');
    if (idx!==0) swap(idx);
    order[0]=order[0]==='head'?'main':'head';dirty=true;
  }
  let drag=null;
  canvases.forEach((el,i)=>{
    el.addEventListener('pointerdown',e=>{
      if(order[i]!=='main')return;
      el.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];
    });
    el.addEventListener('pointermove',e=>{
      if(!drag || !el.hasPointerCapture(e.pointerId))return;
      az-=(e.clientX-drag[0])*.008;alt=T.MathUtils.clamp(alt+(e.clientY-drag[1])*.007,-.1,1.52);
      drag=[e.clientX,e.clientY];dirty=true;
    });
    el.addEventListener('lostpointercapture',()=>{drag=null;});
    el.addEventListener('wheel',e=>{
      if(order[i]!=='main')return;
      e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(e.deltaY*.001),.43,2.9);dirty=true;
    },{passive:false});
    el.ondblclick=reset;
    new ResizeObserver(()=>{dirty=true;}).observe(el);
  });
  const paint=canvases.map(c=>c.getContext('2d',{alpha:false}));
  function render(force=false) {
    if (!dirty&&!force)return;
    dirty=false;
    for(const [i,g] of frames) {g.position.copy(sim.position(i));g.quaternion.copy(sim.rotation(i));}
    renderer.shadowMap.needsUpdate=true;
    for(const a of sim.arms) {
      const cam=cameras[a.side+'wrist'], r=sim.rotation(a.handId), p=sim.tcp(a);
      const axis=new V(...a.approach).applyQuaternion(r), span=new V(...a.span).applyQuaternion(r);
      const offset=span.cross(axis).normalize();
      const [back,height,depth,shift]=preset.wrist;
      cam.up.copy(offset);
      cam.position.copy(p).addScaledVector(axis,-back).addScaledVector(offset,height);
      cam.lookAt(p.addScaledVector(axis,depth).addScaledVector(offset,shift));
    }
    const dpr=Math.min(window.devicePixelRatio,1.6);
    // One backing store for the orbit and wrist views. Resizing a WebGL
    // canvas per camera reallocates its multisampled colour and depth buffers.
    const sizes=canvases.map(el=>[Math.round(el.clientWidth*dpr),Math.round(el.clientHeight*dpr)]);
    const width=Math.max(...sizes.map(size=>size[0])), height=Math.max(...sizes.map(size=>size[1]));
    const surface=renderer.domElement;
    if(!width||!height)return;
    if(surface.width!==width||surface.height!==height)renderer.setSize(width,height,false);
    canvases.forEach((el,i)=>{
      const [w,h]=sizes[i];
      if(!w||!h)return;
      if(el.width!==w||el.height!==h){el.width=w;el.height=h;}
      const cam=cameras[order[i]];cam.aspect=w/h;
      if(cam===main) {
        const fit=Math.max(1,(dual?1.46:1.12)/cam.aspect);
        back.set(Math.cos(az)*Math.cos(alt),Math.sin(az)*Math.cos(alt),Math.sin(alt));
        cam.position.copy(target).addScaledVector(back,radius*zoom*fit);cam.lookAt(target);
        if(xle && !i && window.matchMedia('(max-width:760px)').matches)cam.setViewOffset(w,h,0,-h*.055,w,h);
        else if(cam.view?.enabled)cam.clearViewOffset();
      } else {
        const base=cam===cameras.head?62:preset.wrist[4];
        const fit=Math.max(1,(cam===cameras.head?1.35:1.08)/cam.aspect);
        cam.fov=2*Math.atan(Math.tan(base*Math.PI/360)*fit)*180/Math.PI;
      }
      cam.updateProjectionMatrix();renderer.setViewport(0,0,w,h);renderer.render(scene,cam);
      paint[i].drawImage(surface,0,height-h,w,h,0,0,w,h);
    });
  }
  function recenter() {
    order.splice(0,order.length,'main',...sim.arms.map(a=>a.side+'wrist'));
    reset();
  }
  return {render,recenter,overhead,sideView,swap,toggleHead,wide,order};
};
