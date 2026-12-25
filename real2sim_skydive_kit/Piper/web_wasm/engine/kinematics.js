/* Piper FK/IK from the AgileX V100 URDF. Angles are radians, length metres. */
(function (root) {
  'use strict';
  const M = root.PiperModel;
  const names = ['base_link', 'link1', 'link2', 'link3', 'link4', 'link5', 'link6', 'link7', 'link8'];
  const bodies = names.map((name) => M.bodies[name]);
  const limits = bodies.slice(1, 7).map((b) => b.joints[0].range);
  const home = root.PiperTasks.home;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const norm = (a) => Math.sqrt(dot(a, a));
  const unit = (a) => a.map((v) => v / Math.max(1e-12, norm(a)));
  const add = (a, b) => a.map((v, i) => v+b[i]);
  const scale = (a, k) => a.map((v) => v*k);
  const mul = (a, b) => {
    const [w,x,y,z]=a,[v,i,j,k]=b;
    return [w*v-x*i-y*j-z*k,w*i+x*v+y*k-z*j,w*j-x*k+y*v+z*i,w*k+x*j-y*i+z*v];
  };
  const rotate = (q, v) => {
    const t=scale(cross(q.slice(1),v),2);
    return add(add(v,scale(t,q[0])),cross(q.slice(1),t));
  };
  const conj = (q) => [q[0],-q[1],-q[2],-q[3]];
  const normalizeQ = (q) => q.map((v)=>v/Math.max(1e-12,Math.hypot(...q)));
  const rotVec = (a) => {
    const n=norm(a); if(n<1e-12)return [1,0,0,0];
    return [Math.cos(n/2),...scale(a,Math.sin(n/2)/n)];
  };
  const mat = (q) => [rotate(q,[1,0,0]),rotate(q,[0,1,0]),rotate(q,[0,0,1])];
  const qFromMat = (m) => {
    const tr=m[0][0]+m[1][1]+m[2][2];
    if(tr>0) return normalizeQ([Math.sqrt(tr+1)/2,(m[1][2]-m[2][1])/(4*Math.sqrt(tr+1)/2),(m[2][0]-m[0][2])/(4*Math.sqrt(tr+1)/2),(m[0][1]-m[1][0])/(4*Math.sqrt(tr+1)/2)]);
    let i=0;if(m[1][1]>m[i][i])i=1;if(m[2][2]>m[i][i])i=2;
    const j=(i+1)%3,k=(i+2)%3,s=2*Math.sqrt(Math.max(1e-12,1+m[i][i]-m[j][j]-m[k][k])),q=[0,0,0,0];
    q[0]=(m[j][k]-m[k][j])/s;q[i+1]=s/4;q[j+1]=(m[i][j]+m[j][i])/s;q[k+1]=(m[i][k]+m[k][i])/s;
    return normalizeQ(q);
  };
  const transform = (pose, local) => ({p:add(pose.p,rotate(pose.q,local.p||[0,0,0])),q:normalizeQ(mul(pose.q,local.q||[1,0,0,0]))});
  function fk(q, gap=M.maxGap, base=[0,0,0]) {
    const poses={}, links=[];
    let pose={p:base.slice(),q:[1,0,0,0]};
    for(let i=0;i<bodies.length;i++) {
      const b=bodies[i];
      pose=transform(b.parent ? poses[b.parent] : pose,{p:b.pos,q:b.quat});
      if(i>0&&i<7) pose=transform(pose,{q:rotVec(scale(b.joints[0].axis,q[i-1]))});
      if(i>=7){const joint=b.joints[0],travel=i===7?gap/2000:-gap/2000;if(joint.type==='slide')pose=transform(pose,{p:scale(joint.axis,travel)});else pose=transform(pose,{q:rotVec(scale(joint.axis,travel))});}
      poses[bodies[i].name||names[i]]={p:pose.p.slice(),q:pose.q.slice()};
      links.push({p:pose.p.slice(),q:pose.q.slice()});
    }
    // The operator frame uses Y across the jaws. The V100 URDF uses X.
    // Leave all render frames in URDF coordinates and rotate only the tool frame.
    const flange=transform(poses.link6,{q:rotVec([0,0,-Math.PI/2])});
    const tcp={p:add(flange.p,rotate(flange.q,[0,0,0.105])),q:flange.q.slice()};
    return {links,base:poses.base_link,hand:flange,left:poses.link7,right:poses.link8,tcp};
  }
  function jac(q) {
    const poses=[{p:[0,0,0],q:[1,0,0,0]}],axes=[];
    for(let i=1;i<=6;i++) {
      const b=bodies[i]; let pose=transform(poses[i-1],{p:b.pos,q:b.quat});
      axes.push(rotate(pose.q,b.joints[0].axis));
      const anchor=pose.p.slice();
      pose=transform(pose,{q:rotVec(scale(b.joints[0].axis,q[i-1]))});
      poses.push(pose);poses[poses.length-1].anchor=anchor;
    }
    const tcp=add(poses[6].p,rotate(poses[6].q,[0,0,0.105]));
    return axes.map((axis,i)=>({lin:cross(axis,tcp.map((v,k)=>v-poses[i+1].anchor[k])),ang:axis}));
  }
  function poseError(q,target) {
    const f=fk(q),m=f.tcp,qT=target.q;
    const R=mat(m.q),Rd=mat(qT);
    const er=scale(R.reduce((a,col,i)=>add(a,cross(col,Rd[i])),[0,0,0]),0.5);
    return {position:target.p.map((v,i)=>v-m.p[i]),rotation:er,posNorm:norm(target.p.map((v,i)=>v-m.p[i])),rotNorm:norm(er)};
  }
  function solve(target, seed = home) {
    if (!target || target.p.length !== 3 || target.q.length !== 4 || ![...target.p, ...target.q].every(Number.isFinite))
      throw new TypeError('目标位姿需要有限数值');
    let q = seed.map((v, i) => clamp(v, limits[i][0] + 0.002, limits[i][1] - 0.002));
    const currentQ = fk(q).tcp.q;
    if (currentQ.reduce((s, v, i) => s + v * target.q[i], 0) < 0) target = { ...target, q: target.q.map((v) => -v) };
    const linear = (A, b) => {
      const a = A.map((row, i) => [...row, b[i]]);
      for (let c = 0; c < 6; c++) {
        let p = c;
        for (let r = c + 1; r < 6; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
        [a[c], a[p]] = [a[p], a[c]];
        for (let r = c + 1; r < 6; r++) {
          const f = a[r][c] / a[c][c];
          for (let k = c; k < 7; k++) a[r][k] -= f * a[c][k];
        }
      }
      const x = Array(6).fill(0);
      for (let r = 5; r >= 0; r--) {
        let v = a[r][6];
        for (let c = r + 1; c < 6; c++) v -= a[r][c] * x[c];
        x[r] = v / a[r][r];
      }
      return x;
    };
    for (let k = 0; k < 240; k++) {
      const error = poseError(q, target);
      if (error.posNorm < 0.000025 && error.rotNorm < 0.00015) return q;
      const J = jac(q), A = Array.from({ length: 6 }, () => Array(6).fill(0));
      for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
        for (let j = 0; j < 3; j++) A[r][c] += J[r].lin[j] * J[c].lin[j] + 0.3025 * J[r].ang[j] * J[c].ang[j];
        A[r][c] += r === c ? 0.00012 : 0;
      }
      const b = J.map((row) => row.lin.reduce((s, v, i) => s + v * error.position[i], 0) + 0.3025 * row.ang.reduce((s, v, i) => s + v * error.rotation[i], 0));
      const dq = linear(A, b), step = Math.min(1, 0.09 / Math.max(...dq.map(Math.abs), 1e-12));
      q = q.map((v, i) => clamp(v + dq[i] * step, limits[i][0] + 0.002, limits[i][1] - 0.002));
    }
    const error = poseError(q, target);
    if (error.posNorm > 0.006 || error.rotNorm > 0.065)
      throw new RangeError(`目标不可达：位置误差 ${(error.posNorm * 1000).toFixed(1)} mm，姿态误差 ${(error.rotNorm * 180 / Math.PI).toFixed(1)}°；请减小步幅或调整姿态`);
    return q;
  }
  function increment(q,delta,frame='world') {
    if(!Array.isArray(delta)||delta.length!==6||!delta.every(Number.isFinite))throw new TypeError('增量需包含 6 个有限数值');
    const tcp=fk(q).tcp,d=delta.slice(0,3).map((v)=>v/1000),r=delta.slice(3).map((v)=>v*Math.PI/180);
    const localQ=mul(mul(rotVec([0,0,r[2]]),rotVec([0,r[1],0])),rotVec([r[0],0,0]));
    const qd=frame==='tool'?mul(tcp.q,localQ):mul(localQ,tcp.q);
    return solve({p:add(tcp.p,frame==='tool'?rotate(tcp.q,d):d),q:normalizeQ(qd)},q);
  }
  root.PiperKinematics={fk,solve,increment,limits,home,transform,rotate,mul,conj,mat,qFromMat,rotVec,names,poseError,jac};
})(typeof window==='undefined'?globalThis:window);
