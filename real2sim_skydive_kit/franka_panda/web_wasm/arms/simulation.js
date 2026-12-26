/* Position servos, free blocks and two independent sets of joint targets. */
'use strict';
window.createArmSimulation = function (mj, xml, config, task = null) {
  xml=WorkbenchTasks.prepare(xml,task);
  const model = mj.MjModel.from_xml_string(xml);
  const data = new mj.MjData(model), test = new mj.MjData(model);
  const T = THREE, V = T.Vector3;
  const id = (kind, name) => {
    const index = mj.mj_name2id(model, mj.mjtObj['mjOBJ_' + kind].value, name);
    if (index < 0) throw Error('模型缺少 ' + name);
    return index;
  };
  const body = name => id('BODY', name);
  const position = (i, d = data) => new V().fromArray(d.xpos, i * 3);
  function rotation(i, d = data) {
    const q = d.xquat, k = 4 * i;
    return new T.Quaternion(q[k+1], q[k+2], q[k+3], q[k]);
  }
  const arms = config.arms.map(spec => {
    const names = spec.joints.concat(spec.pads);
    const {goal:goalPoint, ...arm}=spec;
    const fingers = [0,1].map(i => {
      const g=id('GEOM',spec.side+'pad'+i);
      const [w,x,y,z]=model.geom_quat.slice(g*4,g*4+4);
      return {g,bodyId:model.geom_bodyid[g],size:model.geom_size.slice(g*3,g*3+3),
        pos:model.geom_pos.slice(g*3,g*3+3),quat:new T.Quaternion(x,y,z,w)};
    });
    return {...arm, fingers, goalPoint, handId:body(spec.hand), block:!task || task.id==='digits' ? body(spec.side+'block') : null,
      drives:names.map(name => id('ACTUATOR', name)),
      addr:names.map(name => model.jnt_qposadr[id('JOINT', name)])};
  });
  const tcp = (a, d = data) => new V(...a.tcp).applyQuaternion(rotation(a.handId, d)).add(position(a.handId, d));
  const values = a => a.addr.map(i => data.qpos[i]);
  const current = a => a.drives.map(i => data.ctrl[i]);
  // Project each contact box onto the closing axis, including hinge rotation.
  function gap(a) {
    const axis=new V(...a.span).applyQuaternion(rotation(a.handId));
    const faces=a.fingers.map(({g,size},i)=>{
      const center=new V().fromArray(data.geom_xpos,3*g).dot(axis);
      const m=data.geom_xmat, j=9*g;
      const extent=size.reduce((s,v,k)=>s+v*Math.abs(axis.x*m[j+k]+axis.y*m[j+k+3]+axis.z*m[j+k+6]),0);
      return center+(i ? -extent : extent);
    });
    return faces[1]-faces[0];
  }
  const challenge = task && WorkbenchTasks.create(task,{
    arms,robot:config.robot,tcp,position,rotation,body,gap,clock:()=>data.time,
    contact:(x,y)=>TaskKit.touching(data,model,x,y)
  });
  const success = () => challenge ? challenge.done : arms.every(a => {
    const p = position(a.block);
    return Math.abs(p.z-config.size)<.002 && Math.hypot(p.x-a.goalPoint[0], p.y-a.goalPoint[1])<config.size*.85;
  });
  // Solve in scratch data. Numerical differentiation uses the actual MJCF body frames.
  function sample(a, q) {
    q.forEach((v,i) => test.qpos[a.addr[i]]=v);
    mj.mj_forward(model, test);
    return {p:tcp(a,test), r:rotation(a.handId,test)};
  }
  function orientationDiff(to, from) {
    const r = to.clone().multiply(from.clone().invert());
    return [r.x,r.y,r.z].map(v => .32 * Math.sign(r.w || 1) * v);
  }
  function leastSquares(columns, err) {
    const dot = (a,b) => a.reduce((s,v,k) => s+v*b[k], 0);
    const matrix = columns.map((a,i) => [...columns.map((b,j) => dot(a,b)+(i===j ? .00004 : 0)),dot(a,err)]);
    for (const [i,row] of matrix.entries()) {
      const pivot = row[i];
      for (let k=i;k<row.length;k++) row[k] /= pivot;
      matrix.forEach((r,j) => {
        if (i===j) return;
        const c = r[i];
        for (let k=i;k<r.length;k++) r[k] -= c*row[k];
      });
    }
    return matrix.map(r => r.at(-1));
  }
  function jog(a, axis, delta, duration) {
    const n = a.joints.length, q = a.goal.slice(0,n), start = sample(a,q);
    const dest = start.p.clone(), orient = start.r.clone();
    const pitch = config.robot==='xle' ? [-1,1,1] : [1,1,1];
    const sum = v => pitch.reduce((s,k,i) => s+k*v[i+1],0);
    const tilt = sum(q) + (axis===3 ? delta : 0), roll = q[4]+(axis===4 ? delta : 0);
    if (axis<3) dest.setComponent(axis, dest.getComponent(axis)+delta);
    else if (n===7) orient.premultiply(new T.Quaternion().setFromAxisAngle(new V().setComponent(axis-3,1),delta));
    if (dest.z < .012) return false;
    for (let iter=0;iter<18;iter++) {
      const here = sample(a,q);
      const error = dest.clone().sub(here.p).toArray().concat(n===7 ? orientationDiff(orient,here.r) : [.16*(tilt-sum(q)),.16*(roll-q[4])]);
      if (Math.hypot(...error)<.00015) {
        move(a,q.concat(a.goal.slice(n)),duration);
        return true;
      }
      const columns = q.map((_,i) => {
        const plus=q.slice(); plus[i]+=.0001;
        const step=sample(a,plus);
        const dr=n===7 ? orientationDiff(step.r,here.r) : [.16*(sum(plus)-sum(q)),.16*(plus[4]-q[4])];
        return step.p.sub(here.p).toArray().concat(dr).map(x=>x*10000);
      });
      leastSquares(columns,error).forEach((v,i) => {
        const [lo,hi]=a.limits[i];
        q[i]=Math.min(hi,Math.max(lo,q[i]+Math.max(-.16,Math.min(.16,v))));
      });
    }
    return false;
  }
  let sequence = [], remaining = 0, script=null;
  function move(a, goal, duration) {
    const start = current(a);
    // A smoothstep ramp peaks at 1.5 times its average speed.
    const minimum=Math.max(...a.joints.map((_,i)=>Math.abs(goal[i]-start[i])*(a.speeds ? 1500/a.speeds[i] : 640)));
    a.motion = {start, elapsed:0, duration:Math.max(duration ?? 130,Math.ceil(minimum))};
    a.goal = goal;
  }
  function joint(a,i,angle,duration) {
    const goal=a.goal.slice(), [lo,hi]=a.limits[i];
    goal[i]=Math.max(lo,Math.min(hi,angle));
    if(goal[i]===a.goal[i])return false;
    move(a,goal,duration);return true;
  }
  function setOpening(a,fraction) {
    fraction=Math.min(1,Math.max(0,fraction));
    const fingers=a.closed.map((v,i)=>v+(a.opened[i]-v)*fraction);
    move(a,a.goal.slice(0,a.joints.length).concat(fingers),300);
  }
  function grip(a, close) {
    setOpening(a,close ? 0 : 1);
  }
  function stopJog(a) {
    // Cancel the unfinished arm increment without relaxing a held block.
    const n=a.joints.length;
    a.goal.splice(0,n,...current(a).slice(0,n));
    if(a.motion)a.motion.start.splice(0,n,...a.goal.slice(0,n));
  }
  function hold() {
    sequence=[]; remaining=0;script=null;
    for (const a of arms) { a.motion=null; a.goal=current(a); }
  }
  function reset() {
    hold(); mj.mj_resetData(model,data);
    for (const a of arms) {
      a.goal=a.poses.ready.concat(a.opened);
      a.goal.forEach((v,j) => { data.qpos[a.addr[j]]=data.ctrl[a.drives[j]]=v; });
    }
    mj.mj_forward(model,data);
    challenge?.reset();
  }
  function demo() {
    reset();
    if(challenge && challenge.id!=='digits'){script=challenge.demo({jog,grip});return;}
    sequence=[['ready',false,220],['pick',false,840],['pick',true,350],['ready',true,740],
              ['carry',true,980],['place',true,720],['place',false,350],['carry',false,700],['ready',false,900]];
  }
  function advance(steps) {
    for (let i=0;i<steps;i++) {
      if (remaining===0 && script) {
        const step=script.next();
        if(step.done)script=null;
        else remaining=step.value;
      }
      if (remaining===0 && sequence.length) {
        const [pose,close,ms]=sequence.shift();
        for (const a of arms) move(a, a.poses[pose].concat(close ? a.closed : a.opened),ms);
        remaining=Math.max(...arms.map(a=>a.motion.duration))+140;
      }
      for (const a of arms) {
        const m=a.motion;
        if (!m) continue;
        const t=++m.elapsed/m.duration, s=t*t*(3-2*t);
        a.drives.forEach((idx,k) => { data.ctrl[idx]=m.start[k]+s*(a.goal[k]-m.start[k]); });
        if (t>=1) a.motion=null;
      }
      mj.mj_step(model,data);
      if(challenge)challenge.tick();
      if (remaining>0) remaining--;
    }
  }
  reset();
  return {config, challenge, arms, position, rotation, body, tcp, values, gap, success, reset, jog, joint, stopJog, grip, setOpening, hold, demo, advance,
    get playing(){return !!(script || remaining || sequence.length);}, get contacts(){return data.ncon;}};
};
