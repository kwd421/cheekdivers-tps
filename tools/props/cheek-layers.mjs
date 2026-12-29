// Two actual, separately selectable surfaces. Keep the outer skin at the
// sculpted positions. The opaque colour underneath meets it at the rim.
import * as T from "three";

const sat = x => Math.min(Math.max(x, 0), 1);
function tint([x,y,z], base, { centre, radius, pink, flush, curl }) {
  const u = (Math.abs(x)-centre[0])/radius[0], v = (y-centre[1])/radius[1];
  const r = u*u + v*v;
  const cover = sat((1.045-r)*10) * sat(z/20);
  if (!cover) return base;
  // Three slanted, tapered marks on the fuller part of each cheek.
  const along = (v+.064)*3.54;
  const across = (u+.066)*3.92;
  let mark = 0;
  for (const k of [-1,0,1]) {
    const curve = curl && x>0 ? (.22-k*.05)*along*along : Math.sign(x)*(.31+k*.068)*along;
    const dash = (across - k + curve)*4.42;
    mark = Math.max(mark,sat((1.22 - dash*dash - (along+.048*k)**2)*2.42));
  }
  return base.map((c,k) => c+(pink[k]+(flush[k]-pink[k])*mark-c)*cover);
}

export function cheeks(root, mesh, region, draw, look) {
  const g = mesh.geometry, { position, normal, uv } = g.attributes;
  // A face may point its lighting normals away from individual cheek folds.
  // Inset along the sculpt so the pigment stays inside even at a steep lip.
  const inward = region.surfaceNormal ?? normal;
  const { x, y, w, h, start } = region, { width, height, data } = mesh.material.map.image;
  const n = region.coords?.length ?? region.samples.length;
  const local = i => [(uv.getX(i)*width-x-.5)/(w-1), (uv.getY(i)*height-y-.5)/(h-1)];
  const depth = new Float32Array(position.count);
  for (let i = start; i < start+n; i++) {
    // The lip inside an eye socket can share the cheek's painted UV.
    // Keep that return edge closed as the eyelid bends.
    if (inward.getZ(i) <= 0) continue;
    const [a,b,c] = draw(...local(i));
    const u = (Math.abs(a)-look.centre[0])/look.radius[0], v = (b-look.centre[1])/look.radius[1];
    depth[i] = sat((1.6-u*u-v*v)*2) * sat(c/20) * look.depth;
  }
  // Take a one-triangle skirt around each inset. Every boundary vertex
  // stays shared in position, normal, skin weights and expression deltas.
  const ids = new Map(), patches = [], rest = [];
  for (let i = 0; i < g.index.count; i+=3) {
    const tri = [g.index.getX(i),g.index.getX(i+1),g.index.getX(i+2)];
    if (!tri.some(j=>depth[j])) { rest.push(...tri); continue; }
    for (const j of tri) {
      if (!ids.has(j)) ids.set(j, ids.size);
      patches.push(ids.get(j));
    }
  }
  g.setIndex(rest);
  function extract(attr) {
    const a = new T.BufferAttribute(new attr.array.constructor(ids.size*attr.itemSize),attr.itemSize,attr.normalized);
    for (const [i,j] of ids) a.copyAt(j,attr,i);
    a.name = attr.name;
    return a;
  }
  const skin = new T.BufferGeometry();
  for (const [k,a] of Object.entries(g.attributes)) skin.setAttribute(k,extract(a));
  for (const [k,arr] of Object.entries(g.morphAttributes)) skin.morphAttributes[k] = arr.map(extract);
  skin.morphTargetsRelative = g.morphTargetsRelative;
  skin.setIndex(patches);
  const blush = skin.clone(), p = blush.attributes.position;
  for (const [i,j] of ids) {
    p.setXYZ(j, position.getX(i)-inward.getX(i)*depth[i], position.getY(i)-inward.getY(i)*depth[i],
      position.getZ(i)-inward.getZ(i)*depth[i]);
    const [u,v] = local(i);
    blush.attributes.uv.setXY(j,(u*(w-1)+.5)/w,(v*(h-1)+.5)/h);
  }
  const pixels = new Uint8Array(w*h*4).fill(255);
  for (let j=0;j<h;j++) for (let i=0;i<w;i++) {
    const src = ((y+j)*width+x+i)*4;
    const rgb = tint(draw(i/(w-1),j/(h-1)), Array.from(data.subarray(src,src+3)), look);
    for (let k=0;k<3;k++) pixels[(j*w+i)*4+k] = Math.round(rgb[k]);
  }
  const pigment = new T.DataTexture(pixels,w,h);
  pigment.colorSpace = T.SRGBColorSpace;
  pigment.magFilter = T.LinearFilter;
  pigment.minFilter = T.LinearMipmapLinearFilter;
  pigment.generateMipmaps = true;
  pigment.needsUpdate = true;
  for (const [name,geometry] of [["Blush",blush], ["CheekSkin",skin]]) {
    const m = mesh.material.clone();
    m.name = mesh.name+"_"+name;
    m.userData.outlined = true;
    if (geometry===skin) {
      m.transparent = true;
      m.depthWrite = false;
      m.opacity = look.opacity;
    } else m.map = pigment;
    const part = new T.SkinnedMesh(geometry,m);
    part.name = mesh.name+name;
    part.bind(mesh.skeleton,mesh.bindMatrix);
    root.add(part);
  }
}
