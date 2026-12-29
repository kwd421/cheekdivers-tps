import * as T from "three";
// The v6 side drawing keeps the profile almost flush. Use the head rings as
// the back of a shallow socket. The iris travels under both lids.
import { bone, between, net, step, mix, grad, front, profile,
  abs, max, sqrt, cos, sin } from "./canoa-surface.mjs";

const plum = front(319,251), rim = front(289,256), blue = front(293,260);
const glint = front(281,260), aqua = front(296,265), pearl = front(278,264);
const arc = d => max(0, 1 - ((d-49)/30)**2);
const top = d => 260 - 11.8*arc(d)**.68;
const bottom = d => 260 + 15*arc(d)**.38;
// Matching points of the upper and lower contours in the supplied turn-around.
const lash = [[18,260,18,260.3],[20,254,23,256],[24,249,28,253],[30,245,34,250.9],
  [37,242.2,41,249.6],[45,241,48,249.35],[54,241.2,55,249.7],[62,242.8,62,250.9],
  [70,245,68,253],[77,247,73,256.5],[84,248.8,76,263.5],[91,249.5,86.5,258],
  [98,249.4,97.9,249.6]];
function lens(d, y) {
  const x = d - 44.5, h = y - 260;
  const r = Math.hypot(x,h);
  const swirl = Math.cos(r * 1.16 + Math.atan2(h,x));
  let tint = grad([[245,plum],[252,front(305,258)],[258,front(302,260)],[266,pearl],[273,aqua]],y);
  const line = max(step(1.9,.76,r), step(.42,.86,swirl) * step(13,10,r));
  tint = mix(tint,blue,line);
  tint = mix(tint,front(308,263),step(15.2,17.9,Math.hypot(x,h*.76)));
  return mix(tint,glint,max(step(3.8,3.1,Math.hypot(x+10,h+5)),step(1.7,1,Math.hypot(x-8,h-6))));
}

// Sample the uncut v6 face before making the eye openings. Preserve its
// own UVs and normals right up to the lid. The wall turns inward only there.
// The reference surface and ray casting exist solely during the GLB bake.
export function sockets({ shape, rows, cols, bind, vertex, index, seams, start, chart }) {
  const base = new T.PlaneGeometry(1, 1, cols, rows);
  const { position, normal } = base.attributes;
  const half = cols / 2, face = [], samples = chart.samples = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const [x, y, z] = shape(i/cols, j/rows);
      position.setXYZ(j*(cols+1)+i, x, -y, z);
    }
  }
  base.computeVertexNormals();
  const mesh = new T.Mesh(base), ray = new T.Raycaster();
  ray.ray.direction.set(0, 0, -1);
  function hit(x, y) {
    ray.ray.origin.set(x, -y, 150);
    return ray.intersectObject(mesh, false)[0];
  }
  function emit(point, skin, u, v, n) {
    const id = start + samples.length;
    vertex(point, skin);
    samples.push({ u, v, n });
    return id;
  }
  for (let j = 0; j <= rows; j++) {
    const row = [];
    face.push(row);
    for (let i = 0; i <= cols; i++) {
      const d = abs(i-half);
      if (j > 4 && j < 8 && d > 1 && d < 11) { row.push(-1); continue; }
      const n = new T.Vector3().fromBufferAttribute(normal, j*(cols+1)+i);
      const a = emit(shape(i/cols,j/rows),bind,i/cols,j/rows,n);
      row.push(a);
      if (!i || !j) continue;
      const l = row[i-1], t = face[j-1][i], c = face[j-1][i-1];
      if (l >= 0 && t >= 0 && c >= 0) index.push(c,l,t,l,a,t);
    }
    seams.push([row[0],row[cols]]);
  }
  // Walk the actual grid boundary. Shape the opening only inside this ring.
  for (const k of [-1,1]) {
    const suffix = k > 0 ? "_L" : "_R";
    bone("Iris"+suffix, "Face", [0,262,12]);
    bone("LidUpper"+suffix, "Face", [49*k,248,82]);
    bone("LidLower"+suffix, "Face", [49*k,274,82]);
    const loop = [];
    for (let n = 0; n < 28; n++) {
      const upper = n <= 14, a = upper ? n : 28-n;
      const side = 2, span = 10+2*side;
      const i = half+k*(1+Math.min(10,max(0,a-side)));
      const j = 6+(upper ? -1 : 1)*Math.min(side, a, span-a);
      const [x,y] = shape(i/cols,j/rows);
      loop.push({ x, y, id:face[j][i], upper, t:a*Math.PI/span });
    }
    const rings = [[2,0],[1,0],[.4,0],[0,-.1],[.2,-2],[.8,-9]];
    rings.forEach(([gap, inset], r) => {
      const ids = [];
      for (const edge of loop) {
        const { upper, t } = edge, d = 49-30*cos(t);
        let x = k*(d-gap*cos(t)), y = upper ? top(d)-gap*sin(t) : bottom(d)+gap*sin(t);
        if (!r) { x = (edge.x+x)*.5; y = (edge.y+y)*.5; }
        const h = hit(x,y);
        const lid = (upper ? "LidUpper" : "LidLower") + suffix;
        const w = step(0,3,r) * (bottom(d)-top(d)) * (upper ? .8/28 : .2/7);
        ids.push(emit([x,y,h.point.z+inset],between(bind,lid,w),h.uv.x,1-h.uv.y,r<4 ? h.normal.normalize() : null));
      }
      for (let i=0; i<loop.length; i++) {
        const j = (i+1)%loop.length, a = loop[i].id, b = ids[i], c = loop[j].id, d = ids[j];
        if (k>0) index.push(a,b,c,c,b,d);
        else index.push(a,c,b,c,d,b);
      }
      loop.forEach((entry,i) => entry.id = ids[i]);
    });
  }
  return (x,y) => hit(x,y).point.z;
}

export function eyes(project) {
  const flat = () => 0;
  const ball = (d,y,surface) => surface(d,260) - 4.2 + 2.4*arc(d) - .009*(y-264)**2;
  for(const k of [-1,1]){
    const suffix=k>0?"_L":"_R", iris="Iris"+suffix,upper="LidUpper"+suffix,lower="LidLower"+suffix;
    const patch = (nx,ny,size,fn,paint,bind="Face") => net(nx,ny,(u,v,vertex)=>{
      const [d,y,z] = fn(u,v,vertex ? project : flat);
      return [k*d,y,z];
    },{bind,size,wrap:false,reverse:k<0,paint:(x,...args)=>paint(abs(x),...args)});
    patch(22,6,[128,40],(u,v,surface)=>{
      const d=13+72*u, y=240+v*42;
      return [d,y,ball(d,y,surface)];
    },(d,y)=>mix(front(314,262),glint,step(245,259,y)));
    patch(16,10,[180,112],(u,v,surface)=>{
      const y=243+v*35, x=(2*u-1)*sqrt(18.6**2-((y-260)*.78)**2), d=44.5+x;
      return [d,y,ball(d,y,surface)+.78+.4*(1-(x/19)**2)];
    },lens,iris);
    patch(20,2,[154,16],(u,v,surface)=>{
      const d=26+39*u, y=bottom(d)-.55+(1.4*sin(u*Math.PI)+.05)*v;
      return [d,y,surface(d,y)+.58];
    },()=>mix(plum,rim,.64),
    x=>between("Face",lower,.2*(bottom(abs(x))-top(abs(x)))/7));
    patch(36,5,[280,50],(u,v,surface)=>{
      const [a,b,c,e] = profile(lash,u);
      const x = a+(c-a)*v, y = b+(e-b)*v;
      const z = surface(Math.min(x,75),y)+1.28-.82*max(0,x-75);
      return [x,y,z+.32*sin(Math.PI*v)];
    },(d,y,z,u,v)=>mix(plum,rim,step(19,43,d)*step(73,47,d)*.87+.1*step(.75,1,v)),
    (x,y,z,row)=>{
      const d = abs(x), width = 6.7*step(18,31,d)*step(98,79,d);
      const edge = 265.5+5.2*arc(d)-4*step(77,98,d);
      return between("Face",upper,(edge-y-width*(1-row/5))/28);
    });
    patch(16,2,[112,16],(u,v,surface)=>{
      const d=25+39*u, a=4*u*(1-u), y=238-4*a+(.06+2.1*a)*v;
      return [d,y,surface(d,y)+1];
    },()=>mix(plum,rim,.6));
  }
}
