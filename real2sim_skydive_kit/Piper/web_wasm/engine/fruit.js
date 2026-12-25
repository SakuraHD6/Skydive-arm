/* Original procedural fruit meshes. Local Z is up, lengths are metres.
 * Build one indexed mesh per species, shared by both arms and all cameras. */
(function (root) {
  'use strict';
  const T = root.THREE;
  const {sin, cos, PI, abs, exp, pow} = Math;
  const clamp = x => Math.min(1, Math.max(0, x));
  const cache = new Map();

  function build(fruit) {
    const {kind, radius} = fruit;
    const positions = [], indices = [], colors = [];
    const base = new T.Color(fruit.color);
    const blush = new T.Color(kind === 'peach' ? 0xe73749 : 0xff9b26);
    let seed = 413;
    const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647;

    // Sweep a closed cross-section from the bottom to the crown, stitching
    // the last vertex back to the first to avoid a lighting seam.
    function sweep(rows, sides, sample) {
      const start = positions.length / 3;
      for (let j = 0; j <= rows; j++) {
        const row = start + j * sides;
        for (let i = 0; i < sides; i++) {
          const [x,y,z,color] = sample(j / rows, i * 2 * PI / sides);
          positions.push(x,y,z);
          colors.push(color.r,color.g,color.b);
          if (j < rows) {
            const a = row + i, b = row + (i + 1) % sides;
            indices.push(a,b,a+sides, b,b+sides,a+sides);
          }
        }
      }
    }

    function stem(height, length, lean) {
      sweep(6, 12, (t,a) => {
        const r = (t === 1 ? 0 : .0017 - .0006 * sin(PI*t));
        const bark = new T.Color(0x583419).multiplyScalar(.7 + .4 * noise());
        return [lean*t*t + r*cos(a), r*sin(a), height + t*length, bark];
      });
    }
    function leaf(start, angle, length, halfWidth) {
      const green = new T.Color(0x286017), light = new T.Color(0x92b936);
      sweep(16, 16, (t,a) => {
        const s = sin(PI*t), vein = pow(abs(sin(a)), 28);
        const x = length*t, y = halfWidth * pow(s,.8) * cos(a);
        const z = s*(.005 + .0007*sin(a) - .0018*abs(cos(a))) + .006*t + y*(.35-t);
        const color = green.clone().lerp(light, .18 + .23*t + .35*vein + .09*noise());
        return [start[0]+x*cos(angle)-y*sin(angle), x*sin(angle)+y*cos(angle), start[1]+z, color];
      });
    }

    function roundFruit() {
      const apple = kind === 'apple', peach = kind === 'peach';
      sweep(40, 72, (t,a) => {
        const theta = PI*(t-.5), h = sin(theta), w = cos(theta);
        let r = w, z = h, shade = 1;
        const color = base.clone();
        const dimple = exp(-w*w*15);
        if (apple) {
          const lobe = cos(5*a+.3);
          r *= (1 + .125*h + .02*lobe) * (1 + .07*h*h);
          z = h*(1.06 - (h > 0 ? .37 : .15)*dimple) + .09*w*h*h*lobe;
          const stripe = sin(13*a+2*h)*sin(23*a-h) + .3*sin(39*a);
          color.lerp(blush, clamp(.035 + .16*stripe*h*h + .55*dimple));
          shade = .85 + .2*sin(a+.45) + .09*noise() - .5*dimple;
          if (noise() > .986) color.lerp(blush,.35);
        } else if (peach) {
          const cleft = exp(-48*(1-cos(a+1.02))*w*w);
          r *= 1 + .05*h - .105*cleft;
          z = h*(1.08 - (h > 0 ? .31 : .12)*dimple) - .052*cleft*h;
          color.lerp(blush, clamp(.46 + .56*sin(a+.9)*w + .29*h + .08*noise()));
          shade = 1 - .32*cleft - .32*dimple;
        } else {
          // A slightly flattened orange, with a dimpled rind and green calyx.
          const pore = noise();
          r *= 1 + .012*(pore-.5);
          z = h*(1 - (h>0 ? .065 : 0)*dimple);
          color.lerp(blush, .15 + .38*w*w);
          shade = .82 + .22*pore - .24*dimple;
        }
        return [radius*r*cos(a),radius*r*sin(a),radius*z,color.multiplyScalar(shade)];
      });
      if (apple) {
        stem(.016,.016,.004);
        leaf([.002,.027],.54,.025,.007);
      } else if (peach) {
        stem(.018,.010,-.002);
        leaf([-.002,.026],-2.7,.024,.0055);
      } else {
        sweep(8,40,(t,a) => {
          const r = .006*sin(PI*t)*(.79+.21*cos(5*a));
          return [r*cos(a),r*sin(a),.022+.0027*t,new T.Color(0x5f761e)];
        });
        stem(.023,.003,.0005);
      }
    }

    function banana() {
      // Interpolate the contact centres, taper the ends and continue into
      // a short stalk. The cross-section has five soft longitudinal ridges.
      const stations = [[-.050,.030,0],[-.049,.029,.0035],...fruit.curve,
        [.054,.035,.0045],[.055,.036,.0042],[.0554,.0365,0]];
      const path = new T.CatmullRomCurve3(stations.map(p=>new T.Vector3(...p)),false,'catmullrom',.45);
      const tip = new T.Color(0x4a2c16), neck = new T.Color(0x8fa82d);
      sweep((stations.length-1)*4,30,(t,a) => {
        const point = path.getPoint(t), tangent = path.getTangent(t);
        const d = Math.hypot(tangent.x,tangent.y);
        const ridge = cos(5*a+.32);
        const r = point.z*(1+.034*ridge);
        const color = base.clone().lerp(neck,clamp((t-.74)*5));
        if (t <= .085 || t >= .91) color.copy(tip);
        if (noise() > .99) color.lerp(tip,.4);
        color.multiplyScalar(.91 + .075*ridge + .08*noise());
        return [point.x-r*cos(a)*tangent.y/d,point.y+r*cos(a)*tangent.x/d,r*sin(a)*.975,color];
      });
    }

    if (fruit.curve) banana(); else roundFruit();
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const roughness = {apple:.36, orange:.62, banana:.56, peach:.84}[kind];
    const material = new T.MeshStandardMaterial({vertexColors:true,roughness});
    return {geometry,material};
  }
  root.PiperFruit = fruit => {
    if (!cache.has(fruit.kind)) cache.set(fruit.kind,build(fruit));
    return cache.get(fruit.kind);
  };
})(window);
