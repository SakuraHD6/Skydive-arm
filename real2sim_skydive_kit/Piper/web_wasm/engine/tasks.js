/* Dimensions in metres. Basket floor and wall sizes use MuJoCo half extents. */
(function (root) {
  'use strict';
  function sharedTray() {
    const x = .18 / 2, y = .30 / 2, wall = .008 / 2;
    const rim = .065, z = (rim + .006) / 2, h = (rim - .006) / 2;
    return {
      pos: [.245, 0, 0], floor: [x, y, .006],
      walls: [
        [x - wall, 0, z, wall, y, h], [wall - x, 0, z, wall, y, h],
        [0, y - wall, z, x - 2 * wall, wall, h], [0, wall - y, z, x - 2 * wall, wall, h],
      ],
    };
  }

  // Banana centreline samples [x, radius] in mm. The full-width section
  // extends to ±26 mm to support the centre of mass when resting on the table.
  const banana = [
    [-47,6], [-40,10], [-33,13], [-26,15], [-13,15], [0,15],
    [13,15], [26,15], [33,13], [40,10], [46,6], [51,4],
  ].map(([x,r]) => [x / 1000, .0118 * x * x / 1000, r / 1000]);
  const fruitTypes = {
    apple:  {radius:.025, mass:.041, color:'#c82025'},
    orange: {radius:.024, mass:.040, color:'#f58309'},
    banana: {radius:.015, mass:.059, color:'#ffcb17', curve:banana},
    peach:  {radius:.026, mass:.045, color:'#fdaf55'},
  };
  function fruit(id, x, y) {
    const type = fruitTypes[id];
    return {id, kind:id, pos:[x, y, type.radius], ...type};
  }

  // The rendered floor, collision walls and success check share the same inner faces.
  function bin(id,x,y,width,length,color){
    const a=width/2,b=length/2,w=.003;
    return {id,color,pos:[x,y,0],floor:[a,b,.006],walls:[
      [a-w,0,.041,w,b,.035],[w-a,0,.041,w,b,.035],
      [0,b-w,.041,a-2*w,w,.035],[0,w-b,.041,a-2*w,w,.035],
    ]};
  }
  const task=TaskKit.selected('piper');
  root.PiperTasks = {
    task,
    baskets(dual){
      const yellow=0xeaa625,teal=0x008e8a;
      if(!task)return [{id:'basket',color:0xdf943a,...(dual?this.dual.basket:this.basket)}];
      return dual ? [bin('basket',.108,0,.15,.32,yellow),bin('round',.26,0,.134,.40,teal)]
        : [bin('basket',.30,.26,.15,.11,yellow),bin('round',.30,-.29,.16,.11,teal)];
    },
    // Leave 35 mm behind the single-arm mounting plate. Keep base coordinates unchanged.
    table: { size: [.74, .80, .03], pos: [.25, 0, -.015] },
    basket: {"pos":[0.3,0.26,0],"floor":[0.075,0.055,0.006],"walls":[[0.069,0,0.041,0.006,0.055,0.035],[-0.069,0,0.041,0.006,0.055,0.035],[0,0.049,0.041,0.075,0.006,0.035],[0,-0.049,0.041,0.075,0.006,0.035]]},
    fruits: [
      fruit('apple', 0.26, -0.17),
      fruit('orange', 0.33, 0.02),
      fruit('banana', 0.235, 0.095),
    ],
    baseSpacing: 0.9,
    home: [0,1.57,-1.3485,0,0,0],
    hover: [0.31,0,0.2],
    workspace: [[0.08,0.46],[-0.3,0.3],[0.025,0.42]],
    dual: {
      baseSpacing: .60, edge: .17,
      // Both plates sit on the tabletop, with the same 35 mm rear margin as the single arm.
      table: { pos: [.09, 0, -.015], size: [.76, 1.20, .03] },
      basket: sharedTray(),
      // Left base coordinates. Mirror the Y component for the right arm.
      fruits: [
        fruit('apple', 0.26, -0.03),
        fruit('orange', 0.36, 0.08),
        fruit('banana', 0.235, 0.12),
        fruit('peach', 0.3, 0.2),
      ],
    },
    dualLayout() {
      const D = this.dual, half = D.baseSpacing / 2;
      const bases = { left: [-D.edge, half, 0], right: [-D.edge, -half, 0] };
      const mirror = (fruit, sign) => ({ ...fruit, id: (sign < 0 ? 'R_' : 'L_') + fruit.id,
        pos: [fruit.pos[0] - D.edge, sign * (half + fruit.pos[1]), fruit.pos[2]] });
      // moveTo accepts base coordinates. Aim at the centre of each half of the same tray.
      const releaseFor = (side) => {
        if (!Object.hasOwn(bases, side)) throw new RangeError('请选择左臂或右臂');
        const [x, y] = D.basket.pos;
        const slot = (side === 'left' ? 1 : -1) * D.basket.floor[1] / 2;
        return [x - bases[side][0], y + slot - bases[side][1], .16];
      };
      return { bases, table: D.table, basket: D.basket, releaseFor, release: releaseFor('left'),
        fruits: [...D.fruits.map(f => mirror(f, 1)), ...D.fruits.map(f => mirror(f, -1))] };
    },
  };
})(window);
