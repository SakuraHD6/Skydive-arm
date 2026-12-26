/* Task objects are added before MuJoCo compilation. The original arm, actuators,
 * meshes and solver are shared with the block task. Geometry in metres. */
(() => {
  'use strict';
  const drawer = '<body pos=".56 .26 0">'+
    '<geom type="box" size=".118 .1 .008" pos="0 0 .16"/>'+
    '<geom type="box" size=".008 .1 .084" pos="-.11 0 .084"/>'+
    '<geom type="box" size=".008 .1 .084" pos=".11 0 .084"/>'+
    '<geom type="box" size=".102 .1 .007" pos="0 0 .007"/>'+
    '<body name="drawer" pos="0 -.01 .09">'+
    '<joint name="slide" type="slide" axis="0 1 0" range="-.16 0" damping="2" armature=".001"/>'+
    '<geom type="box" size=".1 .008 .052" pos="0 -.082 .008" mass=".04"/>'+
    '<geom type="box" size=".10 .09 .008" pos="0 0 -.052" mass=".1"/>'+
    '<geom type="box" size=".005 .08 .045" pos=".095 0 0" mass=".02"/>'+
    '<geom type="box" size=".005 .08 .045" pos="-.095 0 0" mass=".02"/>'+
    '<geom type="box" size=".09 .005 .045" pos="0 .08 0" mass=".02"/>'+
    '<geom type="capsule" fromto="-.05 -.15 0 .05 -.15 0" size=".009" mass=".06"/>'+
    '<geom type="capsule" fromto="-.05 -.09 0 -.05 -.15 0" size=".009" mass=".06"/>'+
    '<geom type="capsule" fromto=".05 -.09 0 .05 -.15 0" size=".009" mass=".06"/></body></body>';
  const button = '<body pos=".51 .2 .12">'+
    '<geom type="box" size=".098 .098 .105" pos="0 0 -.015" contype="0" conaffinity="2"/>'+
    '<body name="button"><inertial mass=".01" pos="0 0 .1935" diaginertia=".001 .001 .001"/>'+
    '<joint name="switch" type="slide" axis="0 0 1" range="-.06 0" springref=".5" stiffness=".5" armature=".001" damping="1"/>'+
    '<geom type="cylinder" pos="0 0 .128" size=".021 .039"/><geom type="cylinder" pos="0 0 .166" size=".026 .008"/>'+
    '<geom type="cylinder" pos="0 0 .183" size=".043 .011"/></body></body>';
  const tile = '<body name="tile" pos=".30 .006 .0152"><freejoint/>'+
    '<geom type="box" size=".01 .045 .015" mass=".030"/>'+
    '<geom type="box" pos=".035 0 0" size=".025 .01 .015" mass=".017"/></body>';
  const middle = '<body name="middle" pos=".377 0 .0192"><freejoint/>'+
    '<geom type="box" size=".019 .019 .019" mass=".032"/></body>';
  const offsets = {
    so101:[-.022,.043,-.026], xle:[-.035,-.025,.022]
  };
  function prepare(xml,task) {
    if (!task)return xml;
    if (task.id==='digits')return xml.replace('</worldbody>', middle+'</worldbody>');
    // Only replace the top-level free cubes in generated arms/*.xml.
    const props={drawer,button,push_t:tile,reach_dual:''};
    const world=xml.replace(/<body name="[LR]?block"[^>]*>\s*<freejoint\s*\/>\s*<geom [^>]+\/>\s*<\/body>/g,'');
    if(world===xml || !Object.hasOwn(props,task.id))throw Error('无法创建任务场景');
    return world.replace('</worldbody>',props[task.id]+'</worldbody>');
  }
  function create(task,ctx) {
    const {arms,robot,tcp,position,rotation,body,gap,contact,clock}=ctx;
    const a=arms[0], id=task.id;
    const prop=({drawer:'drawer',button:'button',push_t:'tile',digits:'middle'})[id];
    const index=prop?body(prop):null;
    const point=()=>position(index);
    const fingersOn=(arm,i)=>arm.fingers.some(f=>contact(i,f.bodyId));
    const released=()=>!fingersOn(a,index);
    let stage=0,failed=false,held,done,home,targets;
    function reset(){
      stage=0;failed=false;done=false;
      held=TaskKit.dwell(id==='reach_dual' ? .5 : .18);
      home=arms.map(arm=>tcp(arm));
      if(id==='reach_dual'){
        const [x,y,z]=offsets[robot];
        targets=home.map((p,i)=>p.clone().add(new THREE.Vector3(x,i?-y:y,z)));
      }
    }
    const identity=new THREE.Quaternion();
    function tick(){
      const time=clock();
      if(id==='drawer'){
        const travel=.25-point().y;
        if(!stage && travel>.14 && fingersOn(a,index))stage=1;
        if(stage===1 && travel>.14 && gap(a)>.026 && released())stage=2;
        done=held(time,stage===2 && Math.abs(travel)<.006 && tcp(a).z>.145 && released());
      }else if(id==='button'){
        const travel=.12-point().z;
        if(travel>.046 && fingersOn(a,index))stage=1;
        done=held(time,stage===1 && Math.abs(travel)<.002 && released());
      }else if(id==='push_t'){
        const p=point();
        if(p.z>.0252)failed=true;
        done=held(time,!failed && Math.hypot(p.x-.35,p.y-.006)<.007 && Math.abs(p.z-.015)<.002 &&
          rotation(index).angleTo(identity)<7*Math.PI/180 && tcp(a).distanceTo(home[0])<.025 && released());
      }else if(id==='reach_dual'){
        done=held(time,arms.every((arm,i)=>tcp(arm).distanceTo(targets[i])<.005));
      }else if(id==='digits'){
        const aligned=(i,y)=>{
          const p=position(i);
          return Math.hypot(p.x-.377,p.y-y)<.017 && Math.abs(p.z-.019)<.002 &&
            rotation(i).angleTo(identity)<Math.PI/4 && arms.every(arm=>!fingersOn(arm,i));
        };
        done=held(time,arms.every(arm=>gap(arm)>.04 && aligned(arm.block,arm.goalPoint[1])) && aligned(index,0));
      }
    }
    function readings(){
      const p=point();
      if(id==='drawer')return [[p.x,p.y-.15,p.z],[.56,stage===2 ? .1 : -.06,.09]];
      if(id==='button')return [[p.x,p.y,p.z+.194],[.51,.2,stage ? .314 : .266]];
      return [p.toArray(),[.35,.006,.015]];
    }
    function hint(){
      if(failed)return '方块已抬离桌面，请重置任务。';
      if(id==='drawer' && stage===1)return '张开夹爪，松开把手。';
      if(id==='drawer' && stage===2)return '推回抽屉，再将夹爪抬离把手。';
      if(id==='button' && stage===1)return '抬起夹爪，让按钮回弹。';
      if(id==='push_t' && Math.hypot(point().x-.35,point().y-.006)<.007 && rotation(index).angleTo(identity)<7*Math.PI/180)
        return '将夹爪撤回起点圆环内。';
      return task.instruction;
    }
    function* demo({jog,grip}){
      function* to(axis,value){
        const d=value-tcp(a).getComponent(axis),n=Math.ceil(Math.abs(d)/.019);
        for(let i=0;i<n;i++){
          if(!jog(a,axis,d/n,160))return;
          yield 235;
        }
      }
      function* close(value){grip(a,value);yield 550;}
      if(id==='reach_dual'){
        for(const axis of (offsets[robot][2]>0?[0,1,2]:[2,0,1])){
          for(const [i,arm] of arms.entries()) {
            if(!jog(arm,axis,targets[i].getComponent(axis)-tcp(arm).getComponent(axis),480))return;
          }
          yield 700;
        }
        yield 650;
      }else if(id==='drawer'){
        yield* to(2,.22);yield* to(1,.1);yield* to(2,.09);yield* close(true);
        yield* to(1,-.059);yield 300;yield* close(false);yield* to(2,.23);yield 500;
        yield* close(true);yield* to(1,-.098);yield* to(2,.094);yield* to(1,.077);
        yield 500;yield* to(1,.03);yield* to(2,.22);yield 500;
      }else if(id==='button'){
        yield* close(true);yield* to(2,.362);yield* to(0,.51);yield* to(1,.2);
        yield* to(2,.282);yield 350;yield* to(2,.37);yield 700;
      }else if(id==='push_t'){
        yield* close(true);yield* to(0,.25);yield* to(1,.0175+point().y);yield* to(2,.023);
        yield* to(0,.331);yield* to(0,.25);yield* to(2,.113);yield* to(1,.0175);yield* to(0,.277);yield 700;
      }
    }
    return {id,reset,tick,readings,hint,demo,get targets(){return targets;},get home(){return home;},get done(){return done;}};
  }
  window.WorkbenchTasks={prepare,create};
})();
