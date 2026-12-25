/* High-resolution Piper scene using the original MJCF mesh transforms. */
(function(root){
'use strict';
const T=THREE,K=root.PiperKinematics,M=root.PiperModel,Tasks=root.PiperTasks;
const v=(a)=>new T.Vector3(...a), q=(a)=>new T.Quaternion(a[1],a[2],a[3],a[0]);
function studio(renderer){const pm=new T.PMREMGenerator(renderer),env=pm.fromScene(new T.Scene(),.04),texture=env.texture;pm.dispose();return texture;}
function bytes(){return root.PiperMeshData;}
function makeMesh(geom,material){const m=new T.Mesh(geom,material);m.castShadow=true;m.receiveShadow=true;return m;}
function geometry(data){const g=new T.BufferGeometry(),dataBytes=bytes();g.setAttribute('position',new T.BufferAttribute(new Float32Array(dataBytes.buffer,data.positionsOffset,data.positionsLength/4),3));g.setAttribute('normal',new T.BufferAttribute(new Float32Array(dataBytes.buffer,data.normalsOffset,data.normalsLength/4),3));g.setIndex(new T.BufferAttribute(new Uint32Array(dataBytes.buffer,data.indicesOffset,data.indicesLength/4),1));return g;}
function robot(scene,base){const groups={};for(const name of K.names){const body=M.bodies[name],group=new T.Group();group.name=name;for(const g of body.geoms){if(!g.mesh || g.collision)continue;const mat=new T.MeshStandardMaterial({color:new T.Color().setRGB(...g.color.slice(0,3),T.SRGBColorSpace),roughness:.38,metalness:.08});const mesh=makeMesh(geometry(root.PiperGeometry[g.mesh]),mat);mesh.position.fromArray(g.pos);mesh.quaternion.copy(q(g.quat));group.add(mesh);}scene.add(group);groups[name]=group;}return groups;}
function woodTexture(){const c=document.createElement('canvas');c.width=c.height=256;const ctx=c.getContext('2d');ctx.fillStyle='#c7a276';ctx.fillRect(0,0,256,256);for(let i=0;i<350;i++){ctx.strokeStyle=`rgba(94,56,27,${Math.random()*.1})`;ctx.beginPath();ctx.moveTo(0,Math.random()*256);ctx.bezierCurveTo(80,Math.random()*256,150,Math.random()*256,256,Math.random()*256);ctx.stroke();}const texture=new T.CanvasTexture(c);texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.repeat.set(2,2);return texture;}
function buildTable(scene,dual){
 const t=Tasks.table,L=dual?Tasks.dualLayout():null,x=dual?L.table.pos[0]:t.pos[0],w=dual?L.table.size[0]:t.size[0],d=dual?L.table.size[1]:t.size[1];
 const map = !dual && root.WOOD ? new T.TextureLoader().load(root.WOOD) : woodTexture();
 if (!dual && root.WOOD) {
   map.colorSpace = T.SRGBColorSpace;
   map.anisotropy = 8;
 }
 const wood = new T.MeshStandardMaterial({map, roughness:.62});
 const dark=new T.MeshStandardMaterial({color:0x263248,roughness:.36,metalness:.32});
 const steel=new T.MeshStandardMaterial({color:0xb4c4d4,roughness:.31,metalness:.66});
 const top=makeMesh(new T.BoxGeometry(w,d,t.size[2]),wood);top.position.set(x,0,t.pos[2]);top.castShadow=false;scene.add(top);
 const apron=makeMesh(new T.BoxGeometry(w-.032,d-.032,.045),dark);apron.position.set(x,0,-.0525);scene.add(apron);
 for(const lx of[-w/2+.07,w/2-.07])for(const ly of[-d/2+.11,d/2-.11]){
  const leg=makeMesh(new T.BoxGeometry(.072,.068,.645),dark);leg.position.set(x+lx,ly,-.3975);scene.add(leg);
  const trim=makeMesh(new T.BoxGeometry(.037,.07,.639),steel);trim.position.set(x+lx,ly,-.3975);scene.add(trim);
 }
 const floor=makeMesh(new T.PlaneGeometry(12,12),new T.MeshStandardMaterial({color:dual ? 0xb7c4d3 : 0xc6d4e4,roughness:.9}));floor.position.z=-.72;floor.castShadow=false;scene.add(floor);
 for(const base of dual?[L.bases.left,L.bases.right]:[[0,0,0]]){
  const y=base[1],bx=base[0]+.005,mount=makeMesh(new T.BoxGeometry(.18,.17,.008),dark);mount.position.set(bx,y,.004);scene.add(mount);
  for(const sx of[-1,1])for(const sy of[-1,1]){const bolt=makeMesh(new T.CylinderGeometry(.005,.005,.003,16),steel);bolt.position.set(bx+sx*.065,y+sy*.065,.009);scene.add(bolt);}
 }
}
function fruitMesh(f){let geo;if(f.shape==='sphere')geo=new T.SphereGeometry(f.radius,40,24);else geo=new T.CylinderGeometry(f.radius,f.radius,f.length,40);return makeMesh(geo,new T.MeshStandardMaterial({color:f.color,roughness:.5}));}
function basketMeshes(scene,dual){const nodes={},b=dual?Tasks.dualLayout().basket:Tasks.basket,mat=new T.MeshStandardMaterial({color:0xdf943a,roughness:.52});const g=new T.Group(),floor=makeMesh(new T.BoxGeometry(...b.floor.map(v=>v*2)),mat);floor.position.set(0,0,.006);g.add(floor);for(const w of b.walls){const m=makeMesh(new T.BoxGeometry(...w.slice(3).map(v=>v*2)),mat);m.position.fromArray(w.slice(0,3));g.add(m);}g.position.fromArray(b.pos);scene.add(g);nodes.basket=g;return nodes;}
root.PiperViewport=function(dual){
 const isJetsonBrowser=/Linux aarch64|Linux armv/i.test(navigator.userAgent)||new URLSearchParams(location.search).get('quality')==='orin';
 const pixelBudget=isJetsonBrowser?1350000:2400000,shadowSize=isJetsonBrowser?1024:2048;
 const main=document.querySelector('#mainView'),secondary=document.querySelector(dual?'#leftWrist':'#wristView'),rightSecondary=dual?document.querySelector('#rightWrist'):null,renderer=new T.WebGLRenderer({canvas:main,antialias:!isJetsonBrowser,preserveDrawingBuffer:true,powerPreference:isJetsonBrowser?'low-power':'high-performance'});renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;renderer.outputColorSpace=T.SRGBColorSpace;
 const scene = new T.Scene();
 scene.background = new T.Color(0xd3e0eb);
 scene.environment = studio(renderer);
 scene.add(new T.HemisphereLight(0xffffff, dual ? 0x7d8792 : 0xd3e1f5, dual ? 1 : 1.92));
 const sun = new T.DirectionalLight(dual ? 0xfff7e8 : 0xfff8ed, dual ? 1.25 : 1.94);
 if (dual) {
   sun.position.set(-.3, -.4, 1.5);
 } else {
   sun.position.set(.65, -.55, 1.5);
   const fill = new T.DirectionalLight(0xf2f6ff, 1.32);
   fill.position.set(-1, .9, .7);
   scene.add(fill);
 }
 sun.castShadow = true;
 sun.shadow.mapSize.set(shadowSize,shadowSize);
 Object.assign(sun.shadow.camera,{left:-1,right:1,bottom:-1,top:1,near:.1,far:4});
 scene.add(sun);
 buildTable(scene,dual);
 const arms={},armSides=dual?['left','right']:['single'];for(const side of armSides)arms[side]=robot(scene);
 const props={...basketMeshes(scene,dual)};for(const f of dual?Tasks.dualLayout().fruits:Tasks.fruits){const mesh=fruitMesh(f);mesh.position.fromArray(f.pos);scene.add(mesh);props[f.id]=mesh;}
  const depthMaterial=new T.MeshDepthMaterial({depthPacking:T.BasicDepthPacking,side:T.DoubleSide});let depthEnabled={left:false,right:false};
 // Fit the work area horizontally. The minimum distance also keeps the elbow in
 // frame on wide screens. The oblique single view separates the jaws and basket.
 const VIEW = {
   dual: {yaw:-Math.PI, elev:48*Math.PI/180, min:.5, fit:1.474, center:[.02,0,.18]},
   single: {yaw:-54*Math.PI/180, elev:32*Math.PI/180, min:1.26, fit:1.24, center:[.22,.03,.17]},
 };
 const currentView=()=>VIEW[dual?'dual':'single'];
 const orbit=new T.PerspectiveCamera(33,1,.015,20),wrist=new T.PerspectiveCamera(84,1,.004,8),rightWrist=new T.PerspectiveCamera(84,1,.004,8);let focused=dual?'left':'single';let yaw=currentView().yaw,elev=currentView().elev,distance=1,center=v(currentView().center),swapped=false,dirty=true; function pose(node,state){node.position.fromArray(state.p);node.quaternion.copy(q(state.q));}
 let wristModels={};
 function update(models){wristModels=models;for(const side of armSides){const model=models[side],groups=arms[side],base=side==='left'?[0,.45,0]:side==='right'?[0,-.45,0]:[0,0,0];K.names.forEach((name,i)=>{const state=model.links[i];pose(groups[name],state);});}dirty=true;renderer.shadowMap.needsUpdate=true;}
 // Reference wrist mount (skydive-in-robotics dual/view.js) adapted to Piper. Panda's hand X points away from
 // the base, Piper's link6 X points back toward it, so X is negated: camera sits behind the jaws (base side) and
 // image-up is "forward", like the reference. Piper fingertips are ~0.135 m ahead of link6, hence the larger offsets.
 // The single mount sits farther back to keep both fingertips and all three fruits visible at rest.
 const WRIST_CAM = window.PIPER_WRIST_CAM || (dual
   ? {back:.09, up:.10, look:.28}
   : {back:.115, up:.015, look:.45});
 function wristPose(camera,side){const model=wristModels[side];if(!model)return;
  const hand=model.hand,rotation=q(hand.q),point=(x,z)=>new T.Vector3(x,0,z).applyQuaternion(rotation).add(v(hand.p));
  camera.position.copy(point(WRIST_CAM.back,WRIST_CAM.up));camera.up.copy(new T.Vector3(-1,0,0).applyQuaternion(rotation));camera.lookAt(point(0,WRIST_CAM.look));}
 // Use the aspect of the destination canvas even when the two feeds are swapped.
 function frameOrbit(aspect) {
   const view = currentView();
   orbit.aspect = aspect;
   const span = 2 * Math.tan(orbit.fov * Math.PI / 360) * aspect;
   const radius = distance * Math.max(view.min, view.fit / span);
   orbit.position.set(Math.cos(elev)*Math.cos(yaw),Math.cos(elev)*Math.sin(yaw),Math.sin(elev))
     .multiplyScalar(radius).add(center);
   orbit.up.set(0,0,1);
   orbit.lookAt(center);
   orbit.updateProjectionMatrix();
 }
 function frameWrist(camera, side, aspect) {
   camera.aspect = aspect;
   camera.fov = Math.min(105, 2*Math.atan(Math.tan(42*Math.PI/180)*Math.max(1,1.46/aspect))*180/Math.PI);
   wristPose(camera,side);
   camera.updateProjectionMatrix();
 }
 function draw(force=false){
  scene.overrideMaterial=null;
  if(!dirty&&!force)return;dirty=false;const W=main.clientWidth,H=main.clientHeight;if(!W||!H)return;
  const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(pixelBudget/(W*H))),w=Math.round(W*ratio),h=Math.round(H*ratio);renderer.setSize(w,h,false);
  const wristMain = swapped && !dual;
  if (wristMain) frameWrist(wrist, focused, w/h);
  else frameOrbit(w/h);
  const cameras=dual?[[wrist,'left',secondary],[rightWrist,'right',rightSecondary]]:[[wrist,focused,secondary]];
  for(const[cam,arm,canvas]of cameras){
   const cw=canvas.clientWidth,ch=canvas.clientHeight;if(!cw||!ch)continue;const aspect=cw/ch,sw=Math.min(w,Math.floor(h*aspect),Math.max(520,Math.round(cw*ratio))),sh=Math.max(1,Math.round(sw/aspect));
   if(canvas.width!==sw||canvas.height!==sh){canvas.width=sw;canvas.height=sh;}
   if (wristMain) frameOrbit(sw/sh);
   else frameWrist(cam, arm, sw/sh);
   renderer.setViewport(0,0,sw,sh);const useDepth=dual&&depthEnabled[arm]===true;scene.overrideMaterial=useDepth?depthMaterial:null;
   renderer.render(scene,wristMain ? orbit : cam);scene.overrideMaterial=null;canvas.getContext('2d').drawImage(main,0,h-sh,sw,sh,0,0,sw,sh);
  }
  renderer.setViewport(0,0,w,h);
  renderer.render(scene, wristMain ? wrist : orbit);
 }
 const resize=new ResizeObserver(()=>{dirty=true;});resize.observe(main.parentNode);resize.observe(secondary);if(dual&&rightSecondary)resize.observe(rightSecondary);
 const home=()=>{const V=currentView();yaw=V.yaw;elev=V.elev;distance=1;center=v(V.center);dirty=true;};
 let drag=null;for(const canvas of dual?[main]:[main,secondary]){canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);});canvas.addEventListener('pointermove',e=>{if(!drag)return;yaw-=(e.clientX-drag.x)*.006;elev=Math.max(.03,Math.min(1.5,elev+(e.clientY-drag.y)*.006));drag={x:e.clientX,y:e.clientY};dirty=true;});canvas.addEventListener('pointerup',()=>drag=null);canvas.addEventListener('wheel',e=>{e.preventDefault();distance=Math.max(.4,Math.min(4,distance*Math.exp(e.deltaY*.001)));dirty=true;},{passive:false});canvas.addEventListener('dblclick',home);}
 // `orbit` (the main-view camera) is exposed read-only so tests can verify the picture is not stretched.
 return{update,draw,props,arms,scene,orbit,setArm(side){focused=side;dirty=true;},resetView:home,setDepth(side,enabled){if(side in depthEnabled)depthEnabled[side]=!!enabled;dirty=true;},setCameras(s){swapped=s;dirty=true;},grid(enabled){}};
};
})(typeof window==='undefined'?globalThis:window);
