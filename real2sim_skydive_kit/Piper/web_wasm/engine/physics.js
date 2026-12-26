/* Browser MJCF builder: Piper bodies/joints from original model, no Panda constants. */
(function(root){
'use strict';
const M=root.PiperModel,T=root.PiperTasks,K=root.PiperKinematics;
const fmt=(a)=>a.map(x=>Number(x.toPrecision(10))).join(' ');
const geom=(tag,attrs)=>`<${tag} ${attrs}/>`;
const inertia=({inertial:i})=>`<inertial mass="${i.mass}" pos="${fmt(i.pos)}" fullinertia="${fmt(i.fullinertia)}"/>`;
const capsule=(a,b,r,extra='')=>`<geom type="capsule" fromto="${fmt([...a,...b])}" size="${r}" ${extra}/>`;
const box=(pos,size,extra='')=>`<geom type="box" pos="${fmt(pos)}" size="${fmt(size.map(v=>v/2))}" ${extra}/>`;
const contact='contype="2" conaffinity="5" friction="1.6 .05 .001"';
function arm(prefix,base){
 const b=M.bodies,pad='priority="2" condim="6" friction="2.5 .05 .001" solref=".005 1"';
 let x=`<body name="${prefix}base_link" pos="${fmt(base)}" gravcomp="1">${inertia(b.base_link)}${box([0,0,.045],[.105,.11,.09],contact)}`;
 const collisions=[
  [[0,0,0],[0,0,.09],.041],
  [[0,0,0],[.28358,.028726,0],.035],
  [[0,0,0],[-.207,.058,0],.031],
  [[0,0,0],[.045,0,0],.03],
  [[0,0,0],[0,.06,0],.03],
  [[-.054,0,.031],[.054,0,.031],.029],
 ];
 for(let i=1;i<=6;i++){
  const body=b['link'+i],joint=body.joints[0],act=M.actuators[i-1];
  x+=`<body name="${prefix}link${i}" pos="${fmt(body.pos)}" quat="${fmt(body.quat)}" gravcomp="1">${inertia(body)}<joint name="${prefix}${joint.name}" axis="${fmt(joint.axis)}" range="${fmt(joint.range)}" frictionloss="${joint.frictionloss}" armature="${joint.armature}"/>${capsule(...collisions[i-1],contact)}`;
 }
 for (const i of [7,8]) {
  const body=b['link'+i],joint=body.joints[0],sign=i===7?-1:1;
  const finger = prefix + 'link' + i;
  x+=`<body name="${prefix}link${i}" pos="${fmt(body.pos)}" quat="${fmt(body.quat)}" gravcomp="1">${inertia(body)}
    <joint name="${prefix}joint${i}" type="slide" axis="${fmt(joint.axis)}" range="${fmt(joint.range)}" armature=".005"/>
    ${box([0,sign*.010,-.0035],[.025,.030,.007],'name="'+finger+'_tip" '+pad)}
    ${box([0,sign*.037,-.008],[.033,.024,.012],'name="'+finger+'_pad" '+pad)}
    ${box([0,sign*.060,-.013],[.042,.022,.022],'name="'+finger+'_base" '+contact)}</body>`;
 }
 return x+'</body>'.repeat(7);
}
function actuators(prefix){return M.actuators.map((a,i)=>`<position name="${prefix}${a.name}" joint="${prefix}${a.joint}" kp="${a.kp}" kv="${a.kv}" forcerange="${fmt(a.forcerange)}"/>`).join('');}
function fruit(f) {
  // Each fruit has one free joint. Distribute the specified total mass over
  // overlapping contact spheres rather than assigning it to every segment.
  const parts = f.curve || [[0, 0, f.radius]];
  const weight = parts.reduce((sum, [,,r]) => sum + r ** 3, 0);
  const shapes = parts.map(([x, y, r], i) => {
    const name = f.id + '_geom' + (i ? '_' + i : '');
    const mass = f.mass * r ** 3 / weight;
    return geom('geom', `name="${name}" type="sphere" pos="${fmt([x, y, 0])}" size="${r}" mass="${mass}"
      friction="1.6 .05 .01" condim="${T.task && !f.curve ? 6 : 4}" solref=".004 1" solimp=".95 .99 .001"`);
  });
  return `<body name="${f.id}" pos="${fmt(f.pos)}"><freejoint name="${f.id}_free"/>${shapes.join('')}</body>`;
}
function basket(b){const p=b.pos;let x=`<body name="${b.id}" pos="${fmt(p)}">${box([0,0,.006],b.floor.map(v=>v*2),'contype="4" conaffinity="3" friction=".8"')}`;
 for(const w of b.walls)x+=box(w.slice(0,3),w.slice(3).map(v=>v*2),'contype="4" conaffinity="3" friction=".8"');
 return x+'</body>';}
function xml(dual=false){
 const L=dual?T.dualLayout():null;
 let arms=arm('',[0,0,0]),drives=actuators(''),eq='<equality><joint joint1="joint8" joint2="joint7" polycoef="0 -1 0 0 0" solref=".005 1"/></equality>';
 const containers=T.baskets(dual).map(basket).join('');
 let props=T.fruits.map(fruit).join('')+containers;
 if(dual){
  arms=arm('L_',L.bases.left)+arm('R_',L.bases.right);drives=actuators('L_')+actuators('R_');
  eq='<equality><joint joint1="L_joint8" joint2="L_joint7" polycoef="0 -1 0 0 0" solref=".005 1"/><joint joint1="R_joint8" joint2="R_joint7" polycoef="0 -1 0 0 0" solref=".005 1"/></equality>';
  // Shared box at the front centre; each arm's fruits sit on its outer side.
  props=L.fruits.map(fruit).join('')+containers;
 }
 const top = dual ? L.table : T.table;
 return `<mujoco model="piper_${dual?'dual':'single'}_wasm"><compiler angle="radian" autolimits="true" alignfree="false"/><option timestep=".001" integrator="implicitfast" solver="Newton" cone="elliptic" impratio="10" gravity="0 0 -9.81"/><default><geom contype="1" conaffinity="7" condim="4" solref=".006 1" solimp=".94 .99 .001"/></default><worldbody><geom name="floor" type="plane" pos="0 0 -.72" size="4 4 .05" contype="4" conaffinity="1"/>${box(top.pos,top.size,'contype="4" conaffinity="1" friction=".58 .003 .0003"')}${arms}${props}</worldbody>${eq}<actuator>${drives}</actuator></mujoco>`;
}
root.buildPiperPhysics=function(mj,dual=false){
 const model=mj.MjModel.from_xml_string(xml(dual)),data=new mj.MjData(model),sides=dual?['left','right']:['single'],nu=dual?14:7,bases=dual?T.dualLayout().bases:{single:[0,0,0]};
 const arm=(side)=>{const p=side==='single'?'':side==='left'?'L_':'R_',offset=bases[side],start=side==='right'?7:0;
  const ids=Array.from({length:8},(_,i)=>mj.mj_name2id(model,mj.mjtObj.mjOBJ_JOINT.value,p+'joint'+(i+1)));
  const act=Array.from({length:7},(_,i)=>mj.mj_name2id(model,mj.mjtObj.mjOBJ_ACTUATOR.value,p+(i===6?'gripper':'joint'+(i+1))));
  const qadr=ids.map(i=>model.jnt_qposadr[i]);
  return {side,prefix:p,offset,start,qadr,vadr:act,goal:null,jawGoal:M.maxGap};};
 const arms=sides.map(arm),readArm=(side)=>{const a=typeof side==='string'?arms.find(a=>a.side===side):side,q=a.qadr.slice(0,6).map((i)=>data.qpos[i]).map((v,i)=>Math.max(K.limits[i][0],Math.min(K.limits[i][1],v))),left=data.qpos[a.qadr[6]],right=data.qpos[a.qadr[7]],base=a.offset,visual=K.fk(q,(left-right)*1000,base);
  for(const[name,key]of[['link7','left'],['link8','right']]){const id=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,a.prefix+name);visual[key]={p:Array.from(data.xpos.subarray(id*3,id*3+3)),q:Array.from(data.xquat.subarray(id*4,id*4+4))};visual.links[K.names.indexOf(name)]=visual[key];}
  return{joints:q,width:Math.max(0,Math.min(M.maxGap,(left-right)*1000)),model:visual,tcp:K.fk(q).tcp};};
 const fruits=dual?T.dualLayout().fruits:T.fruits;
 const objects=[...T.baskets(dual).map(b=>b.id),...fruits.map(f=>f.id)].map(id=>({id,index:mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,id)}));
 const advance=(n)=>{for(let i=0;i<n;i++)mj.mj_step(model,data);};
 // Keep the single gripper above the fruit with a clear line of sight to the basket.
 const ready = (dual ? [-0.33, 83.53, -65.54, 0.06, 67, -0.35] : [0, 64, -58, 0, 57, 0])
   .map(deg => deg * Math.PI / 180);
 function reset(){arms.forEach(a=>{a.goal=null;a.jawGoal=M.maxGap;});mj.mj_resetData(model,data);for(const a of arms){a.qadr.slice(0,6).forEach((i,j)=>data.qpos[i]=ready[j]);data.qpos[a.qadr[6]]=M.maxGap/2000;data.qpos[a.qadr[7]]=-M.maxGap/2000;a.vadr.slice(0,6).forEach((i,j)=>data.ctrl[i]=ready[j]);data.ctrl[a.vadr[6]]=M.maxGap/2000;}mj.mj_forward(model,data);advance(200);}
 function drive(side,goal,gap){
  const a=arms.find(a=>a.side===side);if(!a)throw new Error('未知机械臂');
  if(goal){const start=a.vadr.slice(0,6).map(i=>data.ctrl[i]),dist=Math.max(...goal.map((v,i)=>Math.abs(v-start[i]))),steps=Math.ceil(Math.max(.25,Math.sqrt(6*dist/2.5))/.001);
   for(let k=1;k<=steps;k++){const u=k/steps,s=u*u*(3-2*u);for(let j=0;j<6;j++)data.ctrl[a.vadr[j]]=start[j]+(goal[j]-start[j])*s;mj.mj_step(model,data);}
  }
  if(gap!==undefined){
   a.jawGoal=gap;
   const idx=a.vadr[6],start=data.ctrl[idx],end=Math.max(0,Math.min(M.maxGap/2000,gap/2000));
   const steps=Math.ceil(Math.max(60,1500*Math.abs(end-start)/M.bodies.link7.joints[0].velocity));
   for(let k=1;k<=steps;k++){
    const t=k/steps;data.ctrl[idx]=start+(end-start)*t*t*(3-2*t);mj.mj_step(model,data);
   }
  }
  advance(120);return readArm(a);
 }
 function objectPosition(id){const name=id==='L_basket'||id==='R_basket'?'basket':id,i=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,name);return i<0?null:Array.from(data.xpos.subarray(i*3,i*3+3));}
 function paint(nodes){mj.mj_kinematics(model,data);let changed=false;for(const o of objects){const node=nodes[o.id];if(!node)continue;node.position.fromArray(data.xpos.subarray(o.index*3,o.index*3+3));node.quaternion.set(data.xquat[o.index*4+1],data.xquat[o.index*4+2],data.xquat[o.index*4+3],data.xquat[o.index*4]);changed=true;}return changed;}
 function live(n){for(let k=0;k<n;k++)mj.mj_step(model,data);}
 // Test every sphere of the banana, not only its centre. Geom positions include rotation.
 const fruitGeoms=new Map(fruits.map(f=>[f.id,Array.from({length:f.curve?.length||1},(_,i)=>
   mj.mj_name2id(model,mj.mjtObj.mjOBJ_GEOM.value,f.id+'_geom'+(i?'_'+i:'')))]));
 function contained(id,b){
   const [x,y,z]=b.pos, innerX=b.walls[0][0]-b.walls[0][3],innerY=b.walls[2][1]-b.walls[2][4];
   const lip=z+b.walls[0][2]+b.walls[0][5];
   let bottom=Infinity;
   for(const i of fruitGeoms.get(id)){
     const r=model.geom_size[3*i],a=data.geom_xpos, h=a[3*i+2];
     bottom=Math.min(bottom,h-r);
     if(Math.abs(a[3*i]-x)+r>innerX+.001 || Math.abs(a[3*i+1]-y)+r>innerY+.001 || h+r>lip+.001)return false;
   }
   if(Math.abs(bottom-z-2*b.floor[2])>.0015)return false;
   const i=model.geom_bodyid[fruitGeoms.get(id)[0]],adr=model.jnt_dofadr[model.body_jntadr[i]];
   if(Math.hypot(...data.qvel.subarray(adr,adr+3))>.018)return false;
   const bin=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,b.id);
   return TaskKit.touching(data,model,i,bin) && arms.every(arm=>[7,8].every(n=>
     !TaskKit.touching(data,model,i,mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,arm.prefix+'link'+n))));
 }
 function contacts() {
   // Embind exposes MjContactVec, not a JS array. Release the temporary
   // vector and the handles returned by get() after copying the two names.
   const pairs = [], list = data.contact;
   const name = id => mj.mj_id2name(model, mj.mjtObj.mjOBJ_GEOM.value, id);
   try {
     for (let i = 0; i < data.ncon; i++) {
       const c = list.get(i);
       try { pairs.push([name(c.geom1), name(c.geom2)]); }
       finally { c.delete(); }
     }
     return pairs;
   } finally { list.delete(); }
 }
 reset();return{model,data,contained,readArm,drive,reset,advance,live,paint,objectPosition,contacts,dt:.001,dispose(){data.delete();model.delete();}};
};
})(typeof window==='undefined'?globalThis:window);
