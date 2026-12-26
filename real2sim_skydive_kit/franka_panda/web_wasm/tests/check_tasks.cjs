/* Headless physics checks using the shipped MuJoCo Wasm, no browser or network. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const file=f=>fs.readFileSync(path.join(root,f),'utf8');
const THREE=require(path.join(root,'vendor/three.min.js'));
const load=Function('document','__dirname',file('vendor/mujoco-loader.js')+'\nreturn loadMujoco;')({baseURI:require('node:url').pathToFileURL(__filename).href},__dirname);
async function main(){
  const mj=await load({wasmBinary:require('node:zlib').gunzipSync(fs.readFileSync(path.join(root,'vendor/mujoco-wasm.bin')))});
  global.window=global;
  global.THREE=THREE;
  const run=f=>Function(file(f))();
  run('task-kit.js');
  run('arms/tasks.js');
  run('arms/simulation.js');
  for(const key of ['sawyer','so101','xle_dual','so101_dual']){
    for(const task of [null,...TaskKit.available(key)]){
      const cfg=JSON.parse(file('arms/models/'+key+'.scene.json'));
      const sim=createArmSimulation(mj,file('arms/models/'+key+'.xml'),cfg,task);
      const id=task?.id||'block';
      sim.advance(800);
      assert(!sim.success());
      sim.demo();sim.advance(250);sim.hold();assert(!sim.playing);
      sim.demo();sim.advance(26000);
      assert(!sim.playing && sim.success(),key+' '+id);
      console.log('PASS',key,id);
      sim.reset();assert(!sim.success());
    }
  }
  run('engine/kinematics.js');run('engine/robot-shapes.js');run('engine/physics.js');run('engine/props.js');
  const K=PandaKinematics;
  const pose=(deg=0)=>new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),Math.PI/2).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-Math.PI/2).multiply(new THREE.Quaternion(1,0,0,0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),deg*Math.PI/180))).toArray();
  {
    const props=[],noop=()=>{};
    buildTaskProps({T:THREE,scene:new THREE.Group(),surface:noop,ceramic:noop,torus:noop,
      group:(parent,...pos)=>{const g=new THREE.Group();if(pos.length)g.position.fromArray(pos);parent.add(g);return g;},
      rigid:(node,id,mass,shapes,friction)=>props.push({node,id,mass,shapes,friction,pos:node.position.toArray(),quat:node.quaternion.toArray()})},
      {id:'flip_cup',start:[.5,.13,.1082],goal:[0,0,0]});
    const w=buildPhysics(mj,props);
    const move=(y,z,deg=180)=>{const r=K.ik(w.read().joints,{p:[.50,y,z],q:pose(deg)});assert(r.ok);w.drive(r.q);};
    assert.equal(w.cupStatus().tiltDeg,180);
    move(.05,.19);move(.05,.055);move(.13,.055);w.drive(null,0);
    assert(Math.abs(w.read().width-64)<1);move(.13,.20);
    for(const deg of [135,90,45,0]){
      move(.13,.20,deg);
      assert(Math.abs(w.cupStatus().tiltDeg-deg)<2 && !w.cupStatus().success);
    }
    move(.13,.06,0);w.drive(null,80);
    for(let i=0;i<50;i++)assert(!w.cupStatus().success);
    move(.04,.06,0);w.advance(350);assert(w.cupStatus().success);
    w.reset();assert(!w.cupStatus().success);w.dispose();
    console.log('PASS Panda flip_cup');
  }
  for(const f of ['kinematics','robot-shapes','physics','tasks'])run('dual/engine/'+f+'.js');
  {
    const scene=DualTasks.create(new THREE.Scene(),'rack_plates');
    const bases={left:{pos:[-.648,0,0],yaw:0},right:{pos:[.648,0,0],yaw:Math.PI}};
    const w=buildDualPhysics(mj,{bases,table:[1.68,1],props:scene.props});
    const move=(x,y,z)=>{const cmd={};for(const side of ['left','right']){
      const r=PandaKinematics.ik(w.read(side).joints,{p:[.648-x,side==='left'?y:-y,z],q:[1,0,0,0]});assert(r.ok);cmd[side]={q:r.q};
    }w.drive(cmd);};
    assert(!w.rackStatus().success);move(.218,-.13,.21);move(.218,-.13,.120);w.drive({left:{gap:0},right:{gap:0}});assert(Math.abs(w.read("left").width-14)<1);
    move(.218,-.13,.236);move(.167,.118,.236);move(.167,.118,.139);
    w.drive({left:{gap:80}});w.advance(350);assert(!w.rackStatus().success);
    w.drive({right:{gap:80}});assert(!w.rackStatus().success);
    move(.167,.118,.24);w.advance(500);assert(w.rackStatus().success);
    w.reset();assert(!w.rackStatus().success);w.dispose();scene.dispose();
    console.log('PASS Panda rack_plates');
  }
  for(const dual of [false,true]){
    const P={PiperViewport:()=>({props:{},update(){},draw(){}})};
    global.location={search:'?task=sort'};
    for(const f of ['assets/piper-model','engine/tasks','engine/kinematics','engine/physics','engine/simulation']){
      const js=file('../../Piper/web_wasm/'+f+'.js').split('window.PiperGeometryReady=')[0];
      Function('window','requestAnimationFrame',js)(P,()=>{});
    }
    const sim=P.createPiperSimulation(mj,dual),phy=sim.physics;
    const bins=P.PiperTasks.baskets(dual);
    const down=[0,0,1,0], angle=[.258819,0,.965926,0];
    assert(!sim.getState().task.success);
    for(const side of dual?['left','right']:['single']){
      const sign=side==='right'?-1:1, prefix=dual?(sign===1?'L_':'R_'):'';
      const move=(p,q=angle)=>sim.moveTo(side,{p,q});
      const release=dual?{banana:[.278,-.21,.14],apple:[.41,-.25,.145],orange:[.41,-.194,.145],peach:[.41,-.14,.145]}:
        {banana:[.285,.265,.140],apple:[.26,-.28,.145],orange:[.319,-.28,.145]};
      for(const [kind,drop] of Object.entries(release)){
        const id=prefix+kind,fruit=(dual?P.PiperTasks.dual:P.PiperTasks).fruits.find(f=>f.id===kind);
        const [x,y0]=fruit.pos,y=sign*y0;drop[1]*=sign;
        move([x,y,.16]);move([x,y,fruit.radius+.03],down);sim.setGripper(side,0);move([x,y,.20]);
        const touched=phy.contacts().filter(pair=>pair.some(g=>g?.startsWith(id+'_geom'))).flat();
        const both=[7,8].every(i=>touched.some(g=>g?.startsWith(prefix+'link'+i+'_')));
        const high=phy.objectPosition(id)[2];
        assert(both && high>.12,id);
        const pre=[drop[0],drop[1],.18];move(pre);move(drop);sim.setGripper(side,100);phy.advance(1100);move(pre);
        assert(phy.readArm(side).width>99);
      }
    }
    phy.advance(2000);
    for(const f of dual?P.PiperTasks.dualLayout().fruits:P.PiperTasks.fruits){
      const [good,bad]=f.kind==='banana'?bins:[bins[1],bins[0]];
      assert(phy.contained(f.id,good) && !phy.contained(f.id,bad));
      // Exclude a wall straddling a fruit even when its centre is in bounds.
      const [x,y]=phy.objectPosition(f.id);
      assert(!phy.contained(f.id,{...good,pos:[x+good.walls[0][0]-.005,y,0]}));
    }
    assert(sim.getState().task.success);sim.reset();assert(!sim.getState().task.success);
    console.log('PASS Piper sort',dual?'dual':'single');
    phy.dispose();
  }
}
main().catch(e=>{console.error(e);process.exit(1)});
