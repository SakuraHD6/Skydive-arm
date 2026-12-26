/* Piper single/dual simulation with V100 URDF joint limits and task feedback. */
(function(root){
'use strict';
const K=root.PiperKinematics,T=root.PiperTasks;
root.createPiperSimulation=function(mj,dual=false,onState=()=>{}){
 const physics=root.buildPiperPhysics(mj,dual),view=root.PiperViewport(dual),sides=dual?['left','right']:['single'];let active=dual?'left':'single',count=0;
 const bins=T.baskets(dual);
 const sorting=T.task?.id==='sort';
 const sceneId=sorting?'sort':dual?'fruit_dual':'fruit';
 const tray = dual ? T.dual.basket : T.basket;
 const fruits = dual ? T.dual.fruits : T.fruits;
 const [wallX,,wallZ,thickX,,halfZ] = tray.walls[0];
 const [,wallY,,,thickY] = tray.walls[2];
 const instruction = sorting ? T.task.instruction : dual ? '将两侧的水果放入中间的收纳盒' : '将三个水果放入收纳篮';
 const layout = dual ? T.dualLayout() : null;
 let reported = '';
 function progress(n, total) { return { inBasket: n, total, success: n === total, instruction }; }
 function taskState(side) {
   const prefix = dual ? (side === 'left' ? 'L_' : 'R_') : '';
   const [bx, by, bz] = tray.pos;
   const inside = fruits.filter(fruit => {
     if(sorting)return physics.contained(prefix+fruit.id,bins[fruit.kind==='banana'?0:1]);
     const pos = physics.objectPosition(prefix + fruit.id);
     if (!pos) return false;
     const [x, y, z] = pos;
     // Check the inner faces and rim of the very same shape used for contact and rendering.
     return Math.abs(x - bx) < wallX - thickX && Math.abs(y - by) < wallY - thickY &&
       z > bz + 2 * tray.floor[2] && z < bz + wallZ + halfZ;
   });
   return progress(inside.length, fruits.length);
 }
 function state(side) {
   const s = physics.readArm(side);
   // Keep the original base-frame p/q API for IK. The console displays the shared world frame.
   const tcp = s.tcp;
   if (dual) {
     const [w,x,y,z] = tcp.q;
     tcp.positionMm = tcp.p.map((v,i) => (v + layout.bases[side][i]) * 1000);
     tcp.quaternion = [x,y,z,w];
   }
   return { jointsDeg: s.joints.map(v=>v*180/Math.PI), jointLimitsDeg: K.limits.map(l=>l.map(v=>v*180/Math.PI)),
     tcp, gripperMm: s.width, sceneId, task: taskState(side) };
 }
 function syncView() {
   view.update(Object.fromEntries(sides.map(s=>[s,physics.readArm(s).model])));
   physics.paint(view.props);
   view.draw();
 }
 function captureDepth(side=active) {
   syncView();
   return view.captureDepth(side);
 }
 function refresh() {
   syncView();
   const snapshot = getState();
   const key = sides.map(side => {
     const arm = dual ? snapshot[side] : snapshot;
     return [arm.task.inBasket, arm.gripperMm.toFixed(1), ...arm.jointsDeg.map(q=>q.toFixed(2))].join(',');
   }).join('|');
   if (key !== reported) { reported = key; onState(snapshot); }
 }
 function setJoints(side,degrees){if(degrees.length!==6||!degrees.every(Number.isFinite))throw new TypeError('需要六个关节角');const q=degrees.map((v,i)=>{const[l,h]=K.limits[i],d=v*Math.PI/180;if(d<l||d>h)throw new RangeError(`J${i+1} 超出 Piper 限位`);return d;});physics.drive(side,q);count++;return state(side);}
 function planEE(side,delta,frame='world'){const steps=Math.max(1,Math.ceil(Math.max(...delta.slice(3).map(Math.abs))/8));let q=physics.readArm(side).joints;for(let i=0;i<steps;i++)q=K.increment(q,delta.map(v=>v/steps),frame);return q;}
 function moveEE(side,delta,frame='world'){const q=planEE(side,delta,frame);physics.drive(side,q);count++;return state(side);}
 function moveTo(side,pose){const current=physics.readArm(side).joints,target=K.solve(pose,current),dot=K.fk(current).tcp.q.reduce((s,v,i)=>s+v*pose.q[i],0),align=Math.abs(dot)>1e-9?dot:1e-9,angle=2*Math.acos(Math.min(1,Math.abs(dot))),steps=Math.max(1,Math.ceil(angle/(8*Math.PI/180)));let q=current,start=K.fk(current).tcp;for(let i=1;i<=steps;i++){const a=i/steps,qrel=K.mul(K.conj(start.q),pose.q),half=qrel[0]<0?-1:1,theta=2*Math.acos(Math.min(1,Math.abs(qrel[0]))),axis=qrel[0]>=0?qrel.slice(1):qrel.slice(1).map(v=>-v),n=Math.hypot(...axis),qi=n<1e-8?start.q:K.mul(start.q,K.rotVec(axis.map(v=>v/n*theta*a)));q=K.solve({p:start.p.map((v,j)=>v+(pose.p[j]-v)*a),q:qi},q);}physics.drive(side,target);count++;return state(side);}
 function setGripper(side,gap){if(!Number.isFinite(gap)||gap<0||gap>root.PiperModel.maxGap)throw new RangeError('Piper 夹爪开度为 0 至 100 mm');physics.drive(side,null,gap);count++;return state(side);}
 function reset(){physics.reset();count=0;refresh();return state(active);}
 function hold(){for(const side of sides){const q=physics.readArm(side).joints,g=physics.readArm(side).width;physics.drive(side,q,g);}refresh();return state(active);}
 function getState() {
   if (!dual) return state(active);
   const left = state('left'), right = state('right');
   const task = progress(left.task.inBasket + right.task.inBasket, left.task.total + right.task.total);
   return { ...(active === 'left' ? left : right), left, right, task };
 }
 function objectPosition(id){return physics.objectPosition(id);}
 function loop(){physics.live(document.hidden?0:4);refresh();requestAnimationFrame(loop);}
 refresh();requestAnimationFrame(loop);
 return{getState,view,captureDepth,setJoints,moveEE,checkEE:(side,delta,frame)=>{planEE(side,delta,frame);},moveTo,setGripper,reset,hold,selectArm(side){if(!sides.includes(side))throw new Error('未知机械臂');active=side;return state(side);},listScenes(){return[{id:dual?'fruit_dual':'fruit',title:dual?'双臂水果入盒':'水果入篮'},...TaskKit.available(dual?'piper_dual':'piper')];},objectPosition,physics,view};
};
})(typeof window==='undefined'?globalThis:window);
