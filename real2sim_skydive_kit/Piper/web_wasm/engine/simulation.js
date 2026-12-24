/* Piper single/dual simulation with measured, model-derived joint limits and task feedback. */
(function(root){
'use strict';
const K=root.PiperKinematics,T=root.PiperTasks;
root.createPiperSimulation=function(mj,dual=false){
 const physics=root.buildPiperPhysics(mj,dual),view=root.PiperViewport(dual),sides=dual?['left','right']:['single'];let active=dual?'left':'single',count=0;
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function state(side){const s=physics.readArm(side),task=taskState(side);return{jointsDeg:s.joints.map(v=>v*180/Math.PI),jointLimitsDeg:K.limits.map(l=>l.map(v=>v*180/Math.PI)),tcp:s.tcp,gripperMm:s.width,sceneId:dual?'fruit_dual':'fruit',task};}
 // Dual: one shared box, each arm owns the fruits on its side (L_/R_ prefix). Single: original three fruits.
 function taskState(side){const prefix=dual?(side==='left'?'L_':'R_'):'',b=physics.objectPosition('basket'),spec=dual?T.dualLayout().basket:T.basket,hx=spec.floor[0]-.011,hy=spec.floor[1]-.011,fruits=dual?T.dual.fruits:T.fruits,items=fruits.map(f=>({id:f.id,pos:physics.objectPosition(prefix+f.id)})),inside=items.filter(({pos})=>pos&&Math.abs(pos[0]-b[0])<hx&&Math.abs(pos[1]-b[1])<hy&&pos[2]>0&&pos[2]<.076).length;return{inBasket:inside,total:fruits.length,success:inside===fruits.length,instruction:dual?'两臂把各自一侧的水果放进中间的盒子':'将三个水果放入篮子'};}
 function refresh(){view.update(Object.fromEntries(sides.map(s=>[s,physics.readArm(s).model])));physics.paint(view.props);view.draw();}
 function setJoints(side,degrees){if(degrees.length!==6||!degrees.every(Number.isFinite))throw new TypeError('需要六个关节角');const q=degrees.map((v,i)=>{const[l,h]=K.limits[i],d=v*Math.PI/180;if(d<l||d>h)throw new RangeError(`J${i+1} 超出 Piper 限位`);return d;});physics.drive(side,q);count++;return state(side);}
 function planEE(side,delta,frame='world'){const steps=Math.max(1,Math.ceil(Math.max(...delta.slice(3).map(Math.abs))/8));let q=physics.readArm(side).joints;for(let i=0;i<steps;i++)q=K.increment(q,delta.map(v=>v/steps),frame);return q;}
 function moveEE(side,delta,frame='world'){const q=planEE(side,delta,frame);physics.drive(side,q);count++;return state(side);}
 function moveTo(side,pose){const current=physics.readArm(side).joints,target=K.solve(pose,current),dot=K.fk(current).tcp.q.reduce((s,v,i)=>s+v*pose.q[i],0),align=Math.abs(dot)>1e-9?dot:1e-9,angle=2*Math.acos(Math.min(1,Math.abs(dot))),steps=Math.max(1,Math.ceil(angle/(8*Math.PI/180)));let q=current,start=K.fk(current).tcp;for(let i=1;i<=steps;i++){const a=i/steps,qrel=K.mul(K.conj(start.q),pose.q),half=qrel[0]<0?-1:1,theta=2*Math.acos(Math.min(1,Math.abs(qrel[0]))),axis=qrel[0]>=0?qrel.slice(1):qrel.slice(1).map(v=>-v),n=Math.hypot(...axis),qi=n<1e-8?start.q:K.mul(start.q,K.rotVec(axis.map(v=>v/n*theta*a)));q=K.solve({p:start.p.map((v,j)=>v+(pose.p[j]-v)*a),q:qi},q);}physics.drive(side,target);count++;return state(side);}
 function setGripper(side,gap){if(!Number.isFinite(gap)||gap<0||gap>70)throw new RangeError('Piper 夹爪开度为 0 至 70 mm');physics.drive(side,null,gap);count++;return state(side);}
 function reset(){physics.reset();count=0;refresh();return state(active);}
 function hold(){for(const side of sides){const q=physics.readArm(side).joints,g=physics.readArm(side).width;physics.drive(side,q,g);}refresh();return state(active);}
 function getState(){const current=state(active);return dual?{...current,left:state('left'),right:state('right')}:current;}
 function objectPosition(id){return physics.objectPosition(id);}
 function loop(){physics.live(document.hidden?0:4);refresh();requestAnimationFrame(loop);}
 refresh();requestAnimationFrame(loop);
 return{getState,view,setJoints,moveEE,checkEE:(side,delta,frame)=>{planEE(side,delta,frame);},moveTo,setGripper,reset,hold,selectArm(side){if(!sides.includes(side))throw new Error('未知机械臂');active=side;return state(side);},listScenes(){return[{id:dual?'fruit_dual':'fruit',title:dual?'双臂水果入篮':'水果入篮'}];},objectPosition,physics,view};
};
})(typeof window==='undefined'?globalThis:window);
