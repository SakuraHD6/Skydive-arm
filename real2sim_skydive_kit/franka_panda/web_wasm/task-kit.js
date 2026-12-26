/* Common rules for the browser simulators. Time is MuJoCo time in seconds. */
(() => {
  'use strict';
  const tasks = [
    ['drawer','开合抽屉','夹住把手拉开至少 14 cm，松手后再推回并撤离。',['sawyer']],
    ['button','弹簧按钮','从上方按下红色按钮，再抬手让按钮回弹。',['sawyer']],
    ['push_t','推 T 形块','沿桌面将 T 形块推入轮廓，保持方向一致后撤回夹爪。',['so101']],
    ['reach_dual','双臂触达','两臂指尖中心对准同色光环，同时保持 0.5 秒。',['so101_dual','xle_dual']],
    ['digits','数字排序','按标记从左至右排出最大三位数，松开两爪。',['xle_dual']],
    ['sort','双篮分拣','香蕉放入黄色篮，其他水果放入青色篮。',['piper','piper_dual']],
    ['flip_cup','翻转杯子','沿 Y 轴靠近并侧夹杯身，抬高后绕工具 Z 轴转动 −180°，放稳松爪。',['panda']],
    ['rack_plates','双盘入架','夹住两只盘子的上沿，移入同色盘架，松开双爪。',['panda_dual']],
  ].map(([id,title,instruction,robots])=>Object.freeze({id,title,instruction,robots}));
  const available = robot => tasks.filter(t=>t.robots.includes(robot));
  function selected(robot, id=new URLSearchParams(location.search).get('task')) {
    return available(robot).find(t=>t.id===id);
  }
  function switchTo(id) {
    const url=new URL(location.href);
    url.searchParams.set('task',id);
    location.assign(url);
  }
  // Reading state multiple times in one frame must never advance a task.
  function dwell(seconds) {
    let start=null,last=-1;
    return (time,valid)=>{
      if(!valid || time<last) start=null;
      last=time;
      if(!valid)return false;
      start ??= time;
      return time-start+1e-9>=seconds;
    };
  }
  // Only active contacts count. The temporary Embind objects own JS handles.
  function touching(data,model,body,other) {
    const list=data.contact;
    try {
      for(let i=0;i<data.ncon;i++) {
        const c=list.get(i);
        try {
          if(c.efc_address<0 || c.dist>.0001)continue;
          const x=model.geom_bodyid[c.geom1],y=model.geom_bodyid[c.geom2];
          if((body===x && other===y)||(body===y && other===x))return true;
        } finally {c.delete();}
      }
      return false;
    } finally {list.delete();}
  }
  function still(data,model,body){
    const j=model.body_jntadr[body], v=model.jnt_dofadr[j];
    return Math.hypot(...data.qvel.subarray(v,v+3))<.012 &&
      Math.hypot(...data.qvel.subarray(v+3,v+6))<.18;
  }
  window.TaskKit=Object.freeze({available,selected,switchTo,dwell,touching,still});
})();
