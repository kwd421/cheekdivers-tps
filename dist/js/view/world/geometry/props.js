import { foldedFace, pressedFace } from "./factory-weather.js";
import { transportCase, restockCase } from "./field-quarters.js";
import { failingBuilding, bakeStructure } from "./field-wreck.js";
import { TRIM } from "./fortifications.js";
import { toolLever } from "../../../rules/campaign/mission-rules.js";
import { smooth } from "../../../engine/lib/math/scalar.js";
import { factoryFinish, finishOf, STEEL, RIM, SIGNAL, INSET, LID } from "./factory-paint.js";
import { fenceCollider, crateCollider, barrelCollider, lampCollider } from "../../../content/maps/geometry/props-rules.js";
import * as THREE from "three";
import { canvasTexture, material, labelTexture } from "../../../engine/world/materials.js";
import { weatheredStone } from "../ground-paint.js";
import { registerAuthoredLogPile } from "../static-log-piles.js";
import { mesh, box, cylinder, beam, facets } from "../../../engine/world/geometry/primitives.js";

// A weathered formation is cut from adjacent blocks. The long joints
// follow the bedding and end at different heights. Everything stands in
// the gameplay footprint and at least one crown reaches the box's top.
const STRATA = {
  mesa: [[.39, .93], [.66, .85], [.77, .96], [1, .73]],
  spire: [[.34, .92], [.6, .77], [.84, .59], [1, .31]],
  pillar: [[.38, .91], [.68, .83], [.82, .71], [1, .56]],
  hoodoo: [[.37, .93], [.64, .71], [.72, .93], [1, .68]],
  stack: [[.28, .9], [.36, .97], [.62, .8], [.68, .9], [1, .67]],
  ledge: [[.43, .92], [.67, .78], [.77, .9], [1, .61]],
  outcrop: [[.42, .91], [.69, .82], [1, .49]],
};
const SHARD = [[.56, .91], [1, .46]], SHELF = [[.51, .94], [.74, .87], [1, .7]];
const CORNERS = [[-.69, -1], [.56, -1], [1, -.46], [1, .44], [.46, 1], [-.55, 1], [-1, .51], [-1, -.54]];
const CHIPS = [[-.53, -1], [.62, -.86], [1, .25], [.33, .93], [-.57, 1], [-1, -.35]];
export function stoneProfile(kind, rng, color, small = false) {
  const profile = Object.hasOwn(STRATA, kind) ? STRATA[kind] : STRATA.outcrop;
  const { face, finish } = facets(), tone = new THREE.Color(color), c = new THREE.Color(), counts = [];
  const slopeX = (rng() - .5) * .21, slopeZ = (rng() - .5) * .26;
  function block(x, z, w, d, h, layers, strength) {
    const corners = small || layers === SHARD ? CHIPS : CORNERS;
    counts.push(corners.length * (2 * layers.length + 1)); // sides and cap of this piece
    const rim = corners.map(([u, v]) => [u * (.85 + .15 * rng()), v * (.85 + .15 * rng()),
      u * slopeX + v * slopeZ + (rng() - .5) * .13, .81 + .31 * rng()]);
    const lx = rng() * 1.26 - .63, lz = rng() * 1.26 - .63;
    function ring(y, width) {
      return rim.map(([u, v, slope]) => {
        const k = width * (.94 + .06 * rng()), bend = (1 - k) * Math.max(0, y);
        return [x + w * (u * k + lx * bend), Math.min(h, h * y * (1 + slope)), z + d * (v * k + lz * bend)];
      });
    }
    let previous = ring(small ? -.37 : -.21, 1);
    for (const [height, width] of layers) {
      const next = ring(height, width);
      const light = strength * (.58 + height * .38 + .13 * rng());
      for (let i = 0; i < rim.length; i++) {
        const j = (i + 1) % rim.length;
        c.copy(tone).multiplyScalar(light * rim[i][3]);
        face(previous[i], next[i], next[j], c);
        face(next[j], previous[j], previous[i], c.multiplyScalar(.92 + .1 * rng()));
      }
      previous = next;
    }
    const top = [x + w * lx * .53, h, z + d * lz * .53];
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length;
      face(top, previous[j], previous[i], c.copy(tone).multiplyScalar(strength * (1.03 + rng() * .19)));
    }
  }
  if (small) {
    block(0, 0, 1, 1, 1, kind === "ledge" ? SHELF : SHARD, 1);
  } else {
    const cut = .16 + .23 * rng(), side = rng() < .5 ? 1 : -1;
    block(-cut, 0, 1 - cut, 1, 1, profile, 1);
    block(.49 - cut * .41, -.23 * side, .51 + cut * .41, .77, .64 + .29 * rng(), profile, .93);
    block(.57, .63 * side, .43, .37, .37 + .32 * rng(), SHELF, 1.05);
    for (let j = 0; j < 4; j++) {
      const width = .2 + .12 * rng(), sign = j % 2 ? 1 : -1;
      block(j < 2 ? -.46 : .28, sign * (1 - width), .37, width, .2 + .25 * rng(), SHARD, .9 + rng() * .15);
    }
  }
  const geo = finish();
  geo.userData.pieceFaces = counts;
  return geo;
}
export function formation(parent, r, rng, y) {
  const geo = stoneProfile(r.formation, rng, r.color ?? "#8d9486");
  const made = mesh(geo, weatheredStone(crateMaterial), parent, [r.x, y, r.z]);
  made.scale.set(r.w / 2, r.height, r.d / 2);
  return made;
}

// Loose props: log piles, crates, barrels, sandbags, fences, street lamps.
export function trunkPile(parent, count = 8, length = 5) {
  const g = new THREE.Group(), logs = [];
  parent.add(g);
  const wood = material("#a98a55"),
    bark = material("#67533a");
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / 4),
      col = i % 4;
    const geometry = new THREE.CylinderGeometry(0.34, 0.38, length, 10),
      [, top, bottom] = geometry.groups;
    // Both contiguous cap groups use the same wood material; keep the torso.
    if (geometry.groups.length === 3 && top.materialIndex === 1 &&
        bottom.materialIndex === 2 && top.start + top.count === bottom.start) {
      top.count += bottom.count;
      geometry.groups.pop();
    }
    const log = mesh(
      geometry,
      [bark, wood, wood],
      g,
      [(col - 1.5) * 0.72, 0.4 + row * 0.67, 0],
    );
    log.rotation.x = Math.PI / 2;
    logs.push(log);
    for (const zz of [-length / 2 - 0.01, length / 2 + 0.01]) {
      const ring = mesh(
        new THREE.TorusGeometry(0.22, 0.018, 3, 12),
        material("#82613d"),
        g,
        [(col - 1.5) * 0.72, 0.4 + row * 0.67, zz],
      );
      ring.rotation.z = 0.3;
    }
  }
  registerAuthoredLogPile(g, logs);
  return g;
}

// A crate is one mesh: its parts' colours ride as vertex colours on one
// shared material, merged once per kind and size. Separate parts cost a
// draw each, plus one each in the sun shadow (~0.75 ms render CPU for the
// five crates near the sawmill spawn).
const crateGeometries = new Map(), crateMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
crateMaterial.userData.shared = true;
crateMaterial.userData.toonGrain = .28;
export function crate(parent, x, y, z, kind = "wood", size = 1.25) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  const key = `${kind}/${size}`;
  if (!crateGeometries.has(key)) crateGeometries.set(key, crateGeometry(kind, size));
  mesh(crateGeometries.get(key), kind==="military" || kind==="supply" ? factoryFinish() : crateMaterial, g);
  g.userData.kind = kind;
  g.userData.collider = crateCollider(size);
  return g;
}

function crateGeometry(kind, size) {
  const g = new THREE.Group();
  if (kind==="military" || kind==="supply") {
    if (kind==="military") transportCase(g);
    else restockCase(g);
    return paintedParts(g,kind==="military"?.83:.78).scale(size,size,size);
  }
  const c = kind === "medical" ? "#c3d1c7" : "#92704a";
  box(g, 0, size * 0.4, 0, size, size * 0.8, size * 0.8, c, 0.08);
  for (const sx of [-1, 1]) {
    box(
      g,
      sx * size * 0.39,
      size * 0.4,
      0,
      0.11,
      size * 0.83,
      size * 0.84,
      kind === "wood" ? "#bb985d" : "#394641",
    );
    box(g, 0, size * 0.74, sx * size * 0.3, size * 0.97, 0.1, 0.12, "#454c41");
  }
  if (kind === "medical") {
    box(g, 0, size * 0.825, 0, size * 0.45, 0.018, size * 0.14, "#bd5f4f");
    box(g, 0, size * 0.825, 0, size * 0.14, 0.018, size * 0.45, "#bd5f4f");
  } else {
    box(g, 0, size * 0.41, size * 0.412, 0.25, 0.18, 0.035, "#3b4239");
  }
  return paintedParts(g);
}

// Bake colour, finish and local occlusion into a single static assembly.
export function paintedParts(g, height = 0) {
  // A suspended assembly rotates around its pivot. Neither side is a
  // ground contact. Zero still means plain vertex colour without enamel.
  const suspended=height===null;
  if (suspended) height=1;
  // The order of the expanded triangles also controls the press's fill.
  // Write to the final arrays once, including previously indexed corners,
  // without cloning every part and copying it again during the merge.
  const count=g.children.reduce((n,{geometry})=>n+(geometry.index?.count??geometry.attributes.position.count),0);
  const merged=new THREE.BufferGeometry();
  const position=new THREE.BufferAttribute(new Float32Array(3*count),3);
  const normal=new THREE.BufferAttribute(new Float32Array(3*count),3);
  const uv=new THREE.BufferAttribute(new Float32Array(2*count),2);
  const colors=new Float32Array(3*count);
  const v=new THREE.Vector3(), normals=new THREE.Matrix3();
  let next=0;
  for (const part of g.children) {
    part.updateMatrix();
    normals.getNormalMatrix(part.matrix);
    const {index,attributes:src}=part.geometry, color=part.material.color;
    const end=next+(index?.count??src.position.count);
    const finish = height ? finishOf(color) : 0, plate = part.userData.print;
    const folded=finish>=.875 && finish<=1.25 && part.geometry.type==="BoxGeometry";
    const die=finish>=.875 && finish<=1.25 && part.geometry.type==="ExtrudeGeometry";
    const slab = finish === .25 && part.geometry.type === "ExtrudeGeometry";
    // Each band of glass has its own lintel, including the upper gallery.
    const glazing = finish>1.5 && finish<2.5;
    let lintel=-Infinity,sill=Infinity;
    if (glazing) for(let j=0;j<src.position.count;j++){
      const y=Math.fround(v.fromBufferAttribute(src.position,j).applyMatrix4(part.matrix).y);
      lintel=Math.max(lintel,y);
      sill=Math.min(sill,y);
    }
    for (let i=next;i<end;i++) {
      const corner=index?index.getX(i-next):i-next;
      v.fromBufferAttribute(src.position,corner).applyMatrix4(part.matrix);
      position.setXYZ(i,v.x,v.y,v.z);
      v.fromBufferAttribute(src.normal,corner).applyNormalMatrix(normals);
      normal.setXYZ(i,v.x,v.y,v.z);
      if (!height || folded || plate) uv.setXY(i,src.uv.getX(corner),src.uv.getY(corner));
      // Warm dust at the base, deep soffits, slightly sun-bleached upper
      // edges. Bake into the assembly so no extra material pass is needed.
      const y = suspended ? .68 : height ? Math.min(1, Math.max(0, position.getY(i) / height)) : 1;
      if (plate) uv.setXY(i, plate[0]+.015+.47*uv.getX(i), plate[1]+.015+.47*uv.getY(i));
      else if (part.userData.ribbed) {
        const u = Math.abs(normal.getX(i)) > .5 ? position.getZ(i) : position.getX(i);
        uv.setXY(i, u - 64, y);
      } else if (glazing) uv.setXY(i,finish,(position.getY(i)-sill)/Math.max(.001,lintel-sill));
      else if (folded) foldedFace(uv,i,part.geometry,finish,y,corner);
      else if (die) pressedFace(uv,i,part.geometry,finish,y,corner);
      else if (height) {
        const flatWall = slab && Math.max(Math.abs(normal.getX(i)), Math.abs(normal.getZ(i))) > .96;
        uv.setXY(i, flatWall ? 0 : finish, y);
      }
      const value = height ? (.69 + .56 * y) * (1 + .21 * normal.getY(i) + .09 * normal.getX(i)) : 1;
      colors[i * 3] = color.r * value * (1.11 - .11 * y);
      colors[i * 3 + 1] = color.g * value;
      colors[i * 3 + 2] = color.b * value * (.92 + .08 * y);
    }
    next=end;
  }
  merged.setAttribute("position",position);
  merged.setAttribute("normal",normal);
  merged.setAttribute("uv",uv);
  merged.setAttribute("color",new THREE.BufferAttribute(colors,3));
  merged.userData.shared = true;
  return merged;
}

// Bake one draw per rigid assembly. Unlike map crates, these shapes are
// not stored in a shared template cache, so the world owns them.
// Supply a height for a standing object or omit it for a free pivot.
export function assembly(parent, parts, h=null) {
  const geometry = paintedParts(parts, h);
  geometry.userData.shared = false;
  return mesh(geometry, factoryFinish(), parent);
}

// A standing work station shares the paired hand sockets used by gunners.
// The moving part is in the worksite's local space, regardless of its own roll.
export function workGrip(part, halfSpan = .19, depth = .11) {
  const gun = new THREE.Object3D();
  part.parent.add(gun);
  gun.rotation.y = Math.PI;
  return { part, gun, grips: [[halfSpan,0,-depth],[-halfSpan,0,-depth]], weight: 0,
    operate(point,pose,age) {
      const {gesture, motion}=point, amount=pose[motion]??0;
      const seat=smooth(0,.198,age), reach=smooth(.038,.217,age);
      this.weight=seat;
      this.clearance=gesture==="wheel" ? .076 : gesture==="polish" ? -.037 : 0;
      this.reach=reach;
      this.angle=point.angle;
      this.clench=smooth(.09,.228,age);
      // Follow the actual handle instead of playing a second turning loop.
      // When input stops, knees, shoulders and the mechanism stop together.
      const pad=gesture==="polish" || gesture==="scan";
      if (pad) this.anchorX=point.x;
      const wheel=gesture==="wheel", turn=pad ? .41*(pose[point.axis]??0) : (wheel ? .45 : .29)*gun.rotation.z;
      const brace=smooth(.063,.228,age)-smooth(.228,.413,age);
      const press=point.yank ? smooth(.46,.93,amount) : gesture==="pull" ? toolLever(amount,point.strokes) : gesture==="type" ? amount : 0;
      const click=gesture || point.yank ? 0 : smooth(.23,.66,amount)-smooth(.68,1,amount);
      const pull=smooth(.16,.91,press), load=wheel ? .5-.5*Math.cos(2*part.rotation.z) : 0;
      const drop=pull+.53*Math.abs(turn)+.44*click+.51*load+(pad ? .47*amount : 0);
      this.bend=seat*(.033+.112*drop+.041*brace);
      this.lean=reach*(.114+.166*drop+.146*click+.094*brace-.279*pull*pull);
      this.twist=(turn+.097*pull-.109*brace)*seat;
      this.nod=reach*(.054+.085*drop)-.118*click-.154*pull*pull;
    }
  };
}

const fortifications = new Map();
export function fortification(parent, spec, y, floor) {
  const { kind, x, z, w, d, height: h, color }=spec;
  const key = [kind, w, h, d, color, spec.room].join("/");
  let geometry=fortifications.get(key);
  if (!geometry) {
    const g = new THREE.Group();
    TRIM[kind](g, w, h, d, color ?? "#454b57",spec.room);
    geometry = bakeStructure(g,spec,paintedParts);
    // The editor allows arbitrary block sizes. Cache only the common ones.
    if (fortifications.size >= 96) geometry.userData.shared = false;
    else fortifications.set(key, geometry);
  }
  const body=mesh(geometry, factoryFinish(), parent, [x, y, z]);
  const failure=spec.breakable?.collapse;
  return failure==="building" || failure==="arm" ? failingBuilding(body,spec,floor,paintedParts) : body;
}

export function barrel(parent, x, y, z, color = "#536d6b") {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  cylinder(g, 0, 0.6, 0, 0.42, 1.2, color, 16);
  for (const h of [0.14, 0.44, 0.84, 1.1])
    cylinder(g, 0, h, 0, 0.434, 0.045, "#354d4c", 16);
  cylinder(g, 0.16, 1.215, 0, 0.07, 0.025, "#293d3b", 10);
  g.userData.collider = barrelCollider();
  return g;
}

// size ({ w, d, height } m): a wall of that size instead (the GLB's own five
// bags: SANDBAGS_GLB).
const SANDBAGS_GLB = { w: 4.16, d: 0.62, height: 0.84 };
export function sandbags(parent, x, z, count = 5, rot = 0, size) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  // Cover (combat/cover.js) that can be shot down: kept out of static batching.
  g.userData.cover = true;
  g.userData.destructible = true;
  parent.add(g);
  // The GLB wall holds five bags a course; longer walls stretch it. Filled
  // by world/model-slots.js fillModelSlots (this file loads in Node tests).
  g.userData.modelSlot = size
    ? { id: "sandbags", scale: [size.w / SANDBAGS_GLB.w, size.height / SANDBAGS_GLB.height, size.d / SANDBAGS_GLB.d] }
    : { id: "sandbags", scaleX: count / 5 };
  return g;
}

// The galvanized wire crosses over, then under. A 4 m replacement panel
// shares two keyed uprights, pressed shoes and a bent tension arm per post.
// Cache the two common spans, including the sag between their fittings.
let links;
const panels = new Map();
function chainLink(group,a,b,len,n) {
  if (!links) {
    const map = canvasTexture(64,64,c => {
      for (const [ink,width,offset] of [[INSET,6,0],[STEEL,4,0],[LID,1.35,-1]]) {
        c.strokeStyle = ink;
        c.lineWidth = width;
        c.beginPath();
        for (const x of [-64,0,64]) {
          c.moveTo(x+offset,0); c.lineTo(x+64+offset,64);
          c.moveTo(x+64+offset,0); c.lineTo(x+offset,64);
        }
        c.stroke();
      }
    });
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.userData.shared = true;
    links = new THREE.MeshStandardMaterial({map,side:THREE.DoubleSide,alphaTest:.36,roughness:.65});
    links.userData.shared = true;
  }
  if (!panels.has(len)) {
    const cloth = new THREE.PlaneGeometry(len,1.76,n*6,4), {uv,position} = cloth.attributes;
    for (let i=0;i<uv.count;i++) {
      const u=uv.getX(i), v=uv.getY(i), bend=Math.sin(Math.PI*n*u);
      position.setY(i,position.getY(i)-.048*bend*bend);
      position.setZ(i,.051*bend*Math.sin(Math.PI*v));
      uv.setXY(i,u*len*3,v*5.3);
    }
    cloth.computeVertexNormals();
    cloth.userData.shared=true;
    const frame=new THREE.Group();
    for (let i=0;i<=n;i++) {
      const x=(len-.26)*(i/n-.5);
      cylinder(frame,x,1.01,0,.062,2.18,STEEL,8,.052);
      cylinder(frame,x,.08,0,.128,.31,RIM,8,.092);
      cylinder(frame,x,.22,0,.094,.073,SIGNAL,8);
      cylinder(frame,x,1.89,0,.082,.086,SIGNAL,8);
      beam(frame,[x,1.89,0],[x,2.33,.18],.058,RIM,0);
      for (const y of [.19,1.86]) {
        cylinder(frame,x,y,.075,.055,.05,LID,6).rotation.x=Math.PI/2;
      }
    }
    for (const [y,z,r] of [[.12,0,.038],[1.86,0,.043],[2.11,.09,.015],[2.31,.173,.015]])
      cylinder(frame,0,y,z,r,len,STEEL,6).rotation.z=Math.PI/2;
    for (const s of [-1,1]) beam(frame,[s*(len/2-.13),.27,0],[s*(len/2-.55),.11,0],.04,RIM,0);
    const fittings=paintedParts(frame,2.35);
    // map-field raises the ends independently, keeping the posts upright.
    cloth.userData.instanceShear=fittings.userData.instanceShear=true;
    panels.set(len, { cloth, frame:fittings });
  }
  const {cloth,frame}=panels.get(len);
  group.position.set((a[0]+b[0])/2,0,(a[1]+b[1])/2);
  group.rotation.y=Math.atan2(a[1]-b[1],b[0]-a[0]);
  group.userData.collider = fenceCollider([-len/2,0],[len/2,0],len);
  const hinge=new THREE.Group();
  group.add(hinge);
  mesh(frame,factoryFinish(),hinge);
  const panel = mesh(cloth,links,hinge,[0,1,0]);
  panel.castShadow=false;
  // The foot shears on contact, the wire keeps moving after the first
  // slap against the ground. Leave it where the driver or blast sent it.
  let side, rest, age=0, fall=.315, kick=0;
  group.fallApart = (sign, speed) => {
    if (side) return false;
    side=sign;
    // The bumper sweeps the mesh flat in the first 1.3m. Use the
    // velocity normal to this bay, including when spectating a teammate.
    if (speed > 0) {
      fall=Math.min(fall, Math.max(.052,1.3/speed));
      kick=Math.min(.82,speed*.12);
    }
    rest=1.55-.05*side-(group.bank?.[+(side>0)] ?? 0);
    return true;
  };
  group.advanceFall = (dt,view) => {
    if (age<fall && age+dt>=fall) view?.land(group,len*.408,side*(1.97+.28*kick),true);
    age+=dt;
    const u=Math.min(1,age/fall), bounce=Math.min(1,Math.max(0,(age-fall)/.154));
    hinge.rotation.x=side*(rest*u*(1+(kick-.19)*(1-u))-.32*bounce*(1-bounce));
    hinge.position.z=side*.28*kick*u*(2-u);
    hinge.position.y=.083*u;
    hinge.updateMatrix();
    panel.position.z=side*.107*Math.sin(age*31)*Math.max(0,1-age/.53);
    panel.updateMatrix();
    return age < .53;
  };
  return group;
}

export function fence(parent, a, b, kind = "wood") {
  const group = new THREE.Group();
  parent.add(group);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]),
    n = Math.ceil(len / 2.4);
  group.userData.collider = fenceCollider(a, b, len);
  if (kind === "mesh") return chainLink(group,a,b,len,n);
  const color = kind === "wood" ? "#8e795a" : "#687975";
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      x = a[0] + (b[0] - a[0]) * t,
      z = a[1] + (b[1] - a[1]) * t;
    box(group, x, 0.8, z, 0.12, 1.65, 0.12, color);
  }
  for (const h of [0.5, 1.25])
    beam(group, [a[0], h, a[1]], [b[0], h, b[1]], 0.075, color);
  if (kind === "wire") {
    for (let i = 0; i < n; i++) {
      const t = i / n,
        t2 = (i + 1) / n;
      beam(
        group,
        [a[0] + (b[0] - a[0]) * t, 0.15, a[1] + (b[1] - a[1]) * t],
        [a[0] + (b[0] - a[0]) * t2, 1.4, a[1] + (b[1] - a[1]) * t2],
        0.025,
        color,
      );
    }
  }
  return group;
}

export function lamp(parent, x, y, z, h = 6, color = "#c4ad77") {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  cylinder(g, 0, h / 2, 0, 0.095, h, "#53615d", 8);
  beam(g, [0, h, 0], [1.2, h, 0], 0.11, "#53615d");
  box(g, 1.15, h - 0.1, 0, 0.7, 0.22, 0.48, "#344741");
  const lens = box(
    g,
    1.15,
    h - 0.24,
    0,
    0.54,
    0.035,
    0.34,
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.7,
    }),
  );
  g.userData.collider = lampCollider(h);
  return g;
}

export function panel(parent, text, x,y,z,w,h,bg,fg) {
  const face = new THREE.MeshStandardMaterial({ map: labelTexture(text, { bg,fg,size:74 }),roughness:.72 });
  const plate = mesh(new THREE.PlaneGeometry(w,h),face,parent,[x,y,z]);
  plate.castShadow = false;
  return plate;
}
