import * as THREE from "three";
import { box, cylinder, facets, mesh } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { mergeByMaterial, mergePainted } from "../../engine/render/model-lod.js";
import { paddleCollars, powerHouse, sluiceWinch } from "./geometry/workshop-tools.js";
import { waterWheel } from "./geometry/structures.js";
import { MeshEffectBatch } from "../../engine/render/effect-batch.js";
import { millCurrent } from "./mill-current.js";
import { glowing } from "../../engine/core/bloom-pipeline.js";
import { handWheel } from "./field-stalls.js";
import { MILL_DIAL } from "../../content/campaign/field-jobs.js";
import { paintedParts, workGrip } from "./geometry/props.js";
import { factoryFinish, INSET, STEEL, RED, FRAME, DEEP, IVORY, BASE, CAP, GLASS, PLATE, WARN, COIL, RIB, SIGNAL } from "./geometry/factory-paint.js";

// Field colours sampled from the supplied backgrounds 10, 11, 20, 23, 35
// and 37. Kyarot's cane has a slanted cut and a leaf just below each joint.
const WHITE = "#fbfbe9", SKY = "#baf2f8", TEAL = "#3ca3c7", MINT = "#89e0e9";
const OAK = "#825a37", BARK = "#543e2a", WOOD = "#af8a62";
const SUN = "#fa8403", FRUIT = "#ed5f20", ROOF = "#cf5734", GREEN = "#46994e";
const LIME = "#96c44e", LEAF = "#6cc86d", CANE = "#e4e7b2", KNOT = "#a08f5c";
const coat = material(0xffffff, .85, 0, true);
const HALF = Math.PI / 2;
const foam = new THREE.Color(WHITE);

function part(parent, x, y, z) {
  const g = new THREE.Group();
  parent.add(g);
  g.position.set(x, y, z);
  return g;
}

// Flatten the mirrored trim into its owner's coordinates before baking
// the same earthen tide line, enamel and window finish as the field relay.
function enamel(g, height) {
  const parts = [];
  g.traverse(o => { if (o.isMesh) parts.push(o); });
  for (const p of parts) if (p.parent !== g) g.attach(p);
  const geometry = paintedParts({ children: parts }, height);
  geometry.userData.shared = false;
  g.clear();
  mesh(geometry, factoryFinish(), g);
}

// A painted shape on a vertical face. No image/alpha texture or canvas.
function print(g, z, color, points) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return mesh(new THREE.ShapeGeometry(shape), material(color), g, [0, 0, z]);
}

function badge(parent, bit, x, y, z, size) {
  const g = part(parent, x, y, z);
  g.scale.setScalar(size);
  const accent = bit === 1 ? MINT : bit === 2 ? SUN : LIME;
  cylinder(g, 0, 0, 0, .86, .018, BARK, 28).rotation.x = HALF;
  mesh(new THREE.CircleGeometry(.8, 28), material(accent), g, [0, 0, .022]);
  mesh(new THREE.CircleGeometry(.72, 28), material(RIB), g, [0, 0, .043]);
  if (bit === 1) {
    const s = new THREE.Shape();
    s.moveTo(0, .6);
    s.bezierCurveTo(-.05, .39, -.42, .11, -.42, -.13);
    s.bezierCurveTo(-.42, -.68, .42, -.68, .42, -.13);
    s.bezierCurveTo(.42, .11, .05, .39, 0, .6);
    mesh(new THREE.ShapeGeometry(s, 10), material(WHITE), g, [0, 0, .055]);
    print(g, .064, TEAL, [[-.31, -.09], [-.2, -.29], [.04, -.4], [-.15, -.4], [-.29, -.29]]);
  } else if (bit === 2) {
    print(g, .055, WHITE, [[-.45, -.47], [-.15, .23], [.02, .32], [.17, .29], [.32, .15],
      [.33, -.02], [.19, -.16], [-.09, -.26], [-.04, -.16], [-.17, -.3]]);
    print(g, .055, WHITE, [[.13, .36], [.08, .57], [.24, .61], [.28, .43], [.39, .54],
      [.53, .42], [.4, .29], [.6, .3], [.57, .12], [.36, .15]]);
    print(g, .064, SUN, [[-.12, .12], [-.09, .21], [.08, .03]]);
  } else {
    const stalk = part(g, 0, 0, .055);
    stalk.rotation.z = -.22;
    for (const y of [-.4, -.07]) box(stalk, 0, y, 0, .24, .28, .01, WHITE, 0);
    print(stalk, 0, WHITE, [[-.12, .12], [.12, .12], [.12, .4], [-.12, .61]]);
    print(stalk, 0, WHITE, [[.13, .06], [.2, .27], [.48, .43], [.37, .18]]);
    print(stalk, 0, WHITE, [[-.13, -.27], [-.42, -.16], [-.56, .12], [-.25, .02]]);
  }
  return g;
}

// The hand wheel raises the gate in its channels. The beam, guides and
// winch remain in place, including the solid crossbar over the water.
function sluice(fixed, live, handles, x,z,side,bit,motion,sill=0) {
  const g = part(live,x,0,z);
  const handleX=x+side*1.45;
  const wheel=handWheel(live,handleX);
  wheel.position.set(handleX,1.1,z+.46);
  const grip=handles[motion]=workGrip(wheel,.27,.096);
  for (const s of [-1,1]) {
    box(fixed,x+s*1.84,1.31+sill/2,z,.32,2.63+sill,.56,COIL,.029);
    box(fixed,x+s*1.84,.23,z,.39,.54,.59,INSET,.024);
    box(fixed,x+s*1.84,2.58+sill,z,.51,.19,.58,SIGNAL,0);
    box(fixed,x+s*1.84,2.57+sill,z+.303,.41,.14,.044,INSET,0);
    cylinder(g,1.52*s,2.09,0,.055,.92,STEEL,8);
  }
  box(fixed,x,2.45+sill,z,3.65,.24,.55,INSET,.019);
  box(fixed,handleX,1.07,z+.273,.62,.59,.22,COIL,.05);
  cylinder(fixed,handleX,1.1,z+.37,.11,.18,SIGNAL,12).rotation.x=HALF;
  box(g, 0, 1, 0, 3.91, 1.97, .12, BARK, 0);
  for (let i = 0; i < 5; i++) {
    box(g, 0, .2 + i * .4, 0, 3.9, .373, .164, i % 2 ? OAK : WOOD, 0).userData.print=PLATE.board;
    box(g, 0, .367 + i * .4, 0, 3.86, .026, .17, "#c98354", 0);
  }
  for (const side of [-1, 1]) {
    const face = part(g, 0, 0, 0);
    if (side === -1) face.rotation.y = Math.PI;
    badge(face, bit, 0, 1, .091, .88);
    for (const s of [-1, 1]) {
      box(face, s * 1.84, 1, .06, .278, 2, .114, RIB, 0);
      box(face, s * 1.7, 1, .09, .055, 1.92, .06, SIGNAL, 0);
      for (const h of [.21, 1.79]) {
        box(face, s * 1.59, h, .109, .81, .23, .042, INSET, 0);
        for (const t of [1.29, 1.86]) mesh(new THREE.CircleGeometry(.061, 6), material(CAP), face, [s * t, h, .14]);
      }
      // Tapered wedges on yellow cleats, with the narrow end down.
      const key = part(face, s * 1.18, 1.02, .11);
      key.rotation.z = -.16 * s;
      print(key, .01, SUN, [[-.143, .53], [.143, .53], [.048, -.54], [-.048, -.54]]);
      box(key, 0, .54, .015, .34, .11, .048, WARN, 0);
      box(face, s * 1.18, .99, .13, .43, .22, .037, STEEL, 0);
      box(face, s * 1.18, 1.07, .151, .392, .038, .019, CAP, 0);
    }
  }
  sluiceWinch(fixed,g,x,z,sill,handleX);
  enamel(g, 2);
  let stop;
  return (u,clock)=>{
    // A little backlash as the pawl catches. The heavy gate moves a
    // fraction later than the red rim; it cannot lift beyond the rails.
    if (u<1) stop=undefined;
    else stop??=clock;
    const age=clock-(stop??clock);
    const kick=age<.58 ? Math.sin(32*age)*Math.exp(-8*age) : 0;
    const turn=4*Math.PI*u-.114*Math.sin(8*Math.PI*u);
    wheel.rotation.z=-turn-.254*kick;
    wheel.updateMatrix();
    grip.gun.rotation.z=-.73*Math.sin(turn);
    // A tooth bites before the gate takes the load, at the same eight
    // detents as the handwheel. A stopped handle leaves the rack still.
    const teeth = 8*u, locked = Math.floor(teeth);
    const drag = THREE.MathUtils.smoothstep(teeth-locked,.18,1);
    g.position.y=sill+.62*(locked+drag)/8-.049*kick;
    g.updateMatrix();
  };
}

// The reservoir spills through the raised gate. The separate penstock
// carries the same head over the path to the wheel's bucket nozzles.
function forebay(fixed) {
  box(fixed,0,.53,-5.43,3.94,1.09,2.23,BASE,.042);
  box(fixed,0,1.73,-6.41,3.99,3.52,.26,COIL,.035);
  box(fixed,0,2.59,-4.86,3.63,1.78,.25,RIB,.026);
  box(fixed,0,1.39,-4.972,1.82,.665,.076,INSET,0);
  box(fixed,0,1.04,-4.38,2.18,.09,.34,CAP,.02);
  for(const s of [-1,1]) {
    box(fixed,s*1.84,1.74,-5.54,.35,3.51,1.86,COIL,.044);
    box(fixed,s*1.84,3.48,-5.51,.36,.12,1.99,SIGNAL,0);
    box(fixed,s*1.32,1.39,-4.87,.86,.67,.25,RIB,0);
  }
  box(fixed,0,3.48,-6.412,4,.14,.29,SIGNAL,0);
  cylinder(fixed,-5,3.09,-6.15,.224,6.5,COIL,16).rotation.z=HALF;
  for(const x of [-7.68,-6.03,-4.16,-2.17])
    cylinder(fixed,x,3.09,-6.15,.263,.118,SIGNAL,16).rotation.z=HALF;
}

// Keep the masonry and the vanes within the original west shed.
function station(fixed, live) {
  const g = part(fixed, -10.3, 0, -8);
  box(g, 0, 1.51, -.47, 4.98, 3.02, 3.56, IVORY, 0);
  box(g, 0, .29, -.47, 5.2, .59, 3.77, BASE, .05);
  box(g, 0, .62, -.47, 5.24, .13, 3.81, CAP, 0);
  box(g, 0, 2.93, -.47, 5.35, .26, 3.91, DEEP, 0);
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      box(g, s * 2.42, 1.72, -.47 + t * 1.74, .23, 2.23, .26, FRAME, 0);
      box(g, s * 2.42, .88, -.47 + t * 1.74, .28, .37, .32, RIB, 0);
    }
    const end = part(g, 0, 3, -.47 + s * 1.79);
    if (s < 0) end.rotation.y = Math.PI;
    print(end, 0, SIGNAL, [[-2.54, 0], [2.54, 0], [0, 1.8]]);
    box(end, 0, .78, .034, .17, 1.56, .16, FRAME, 0);
    badge(end, 1, 0, .74, .145, .69);
    // Overlap the two eaves along the ridge, with one end proud of the other.
    const roof = part(g, s * 1.34, 3.93, -.43 + .018 * s);
    roof.rotation.z = -s * .576;
    box(roof, 0, 0, 0, 3.26, .19, 4.07, DEEP, 0);
    for (let i = 0; i < 5; i++) {
      const x = s * (.64 * i - 1.28);
      box(roof, x, .108, 0, .631, .1, 4.04, ROOF, 0).rotation.z=-s*.076;
      for(let k=-4;k<=4;k++)
        cylinder(roof,x,.154,.431*k,.057,.665,k%3===0?RED:ROOF,8).rotation.z=HALF-s*.076;
      box(roof, x + s * .28, .15, 0, .063, .07, 4.06, RED, 0);
    }
    box(roof, 0, -.013, 2.05, 3.23, .18, .09, "#e8d98c", 0);
    const side = part(g, s * 2.5, 1.8, -.47);
    side.rotation.y = s * HALF;
    box(side, 0, 0, 0, 2.53, 1.43, .08, RIB, 0);
    for (let i = -1; i <= 1; i++) {
      box(side, i * .82, 0, .05, .72, 1.24, .055, COIL, 0);
      box(side, i * .82, .26, .079, .67, .69, .022, GLASS, 0);
      box(side, i * .82, -.32, .079, .67, .35, .022, GLASS, 0);
    }
    box(side, 0, -.75, .04, 2.69, .12, .24, CAP, 0);
    box(side, 0, .83, .04, 2.81, .14, .38, ROOF, 0);
  }
  cylinder(g, 0, 4.86, -.43, .132, 4.1, FRAME, 8).rotation.x = HALF;
  // Turbine housing, pipe flanges and a flume just above the buckets.
  box(g, -1.94, 1.49, 1.59, .78, 1.96, .47, RIB, .06);
  for (let i = 0; i < 5; i++) box(g, -1.94, .94 + .17 * i, 1.85, .53, .056, .08, STEEL, 0);
  for (const [r, z, c] of [[.24, 1.9, SIGNAL], [.19, 1.95, SKY]]) {
    cylinder(g, -1.94, 2.09, z, r, .062, c, 20).rotation.x = HALF;
  }
  box(g, -1.89, 2.13, 1.99, .034, .17, .024, DEEP, 0).rotation.z = -.6;
  const feed = MILL_DIAL.x - g.position.x;
  cylinder(g, feed, 1.59, 1.74, .251, 3.18, COIL, 12);
  for (const h of [.51, 1.03, 2.47, 2.99]) cylinder(g, feed, h, 1.74, .278, .095, SIGNAL, 12);
  powerHouse(g,feed);
  cylinder(g, .27,1.565,1.39,.28,.32,RIB,16).rotation.x=HALF;
  const wheel = waterWheel(live, -10.03, 1.565, -6.14);
  wheel.scale.setScalar(.535);
  for (const [r, z, c] of [[.56, .83, RIB], [.42, .99, SIGNAL], [.23, 1.11, CAP]]) {
    cylinder(wheel, 0, 0, z, r, .15, c, 12).rotation.x = HALF;
  }
  for (let i = 0; i < 12; i++) {
    const a = Math.PI / 6 * i;
    cylinder(wheel, 2.6 * Math.cos(a), 2.6 * Math.sin(a), .818, .115, .088, SIGNAL, 6).rotation.x = HALF;
  }
  paddleCollars(wheel);
  enamel(wheel,null);
  return wheel;
}

// Low footstones around an open centre. Leave the upstream edge clear
// where the channel comes alongside the central firing position.
function footing(g, x, z) {
  const pad = part(g, x, .022, z);
  cylinder(pad, 0, 0, 0, .79, .036, "#95856b", 18);
  cylinder(pad, 0, .022, 0, .646, .036, "#cfc9b4", 18);
  const mark = part(pad, 0, .047, 0);
  mark.rotation.x = -HALF;
  mesh(new THREE.RingGeometry(.396, .462, 28), material(WHITE), mark);
  print(mark, .002, WHITE, [[-.25, .13], [0, -.2], [.25, .13], [0, .007]]);
  for (let i = 0; i < 14; i++) {
    const a = i * Math.PI / 7;
    const block = box(pad, Math.sin(a) * .877, .018, Math.cos(a) * .877,
      .354, .093, .22, (i === 6 || i === 8) ? SIGNAL : (i % 3 ? CAP : BASE), 0);
    block.rotation.y = a;
  }
}

function garden(soil, live, s) {
  const x = s * 9, z = 8.8;
  const shoots = part(live, x, .139, z);
  for (const side of [-1, 1]) {
    const row = side * 1.47;
    box(soil, x + row, .055, z, 1.23, .113, 3.02, BARK, .05);
    for (const edge of [-1, 1]) {
      box(soil, x + row + edge * .565, .087, z, .12, .16, 3.1, WOOD, 0);
      box(soil, x + row, .087, z + edge * 1.485, 1.19, .16, .09, OAK, 0);
    }
    for (let i = -2; i <= 2; i++) {
      const k = i * 1.85 + side;
      const dx = row + .206 * Math.cos(k), dz = i * .542;
      cylinder(soil, x + dx, .108, z + dz, .33, .116, OAK, 7, .235);
      const bush = part(shoots, dx, 0, dz);
      bush.rotation.y = k;
      bush.rotation.z = .14 * Math.cos(k);
      bush.scale.setScalar(.93 + .13 * Math.sin(k));
      const h = s < 0 ? .26 : .98;
      if (s < 0) {
        cylinder(bush, 0, .09, 0, .13, .22, FRUIT, 10, .217);
        cylinder(bush, 0, .232, 0, .217, .079, SUN, 10, .133);
      } else {
        cylinder(bush, 0, h / 2, 0, .099, h, CANE, 8, .079);
        for (const y of [.31, .64, .955]) cylinder(bush, 0, y, 0, .101, .052, KNOT, 8);
      }
      for (let j = 0; j < 5; j++) {
        const leaf = part(bush, 0, j === 4 ? h * .6 : h, 0);
        leaf.rotation.y = j * 2.4;
        leaf.rotation.z = j === 3 ? .19 : .67 + .18 * Math.sin(j + k);
        const blade = cylinder(leaf, 0, .225, 0, .075, .45, [GREEN, LIME, LEAF, LIME, GREEN][j], 4, .009);
        blade.scale.set(1.64, 1, .48);
      }
    }
  }
  // An independent tint per bank: the first harvest mustn't wake the other.
  mergePainted(shoots, new THREE.MeshStandardMaterial({ vertexColors: true }));
  const tint = new THREE.Color("#af8a62");
  let last;
  return growth => {
    if (last === growth) return;
    last = growth;
    const t = 1 - growth;
    shoots.scale.y = .26 + .74 * (1 + t * t * (1.7 - 2.7 * t));
    shoots.children[0].material.color.copy(tint).lerp(foam, growth);
    shoots.updateMatrix();
  };
}

// The marks on the face are the same limits the governor accepts.
function governor(fixed, live) {
  const panel = part(fixed, MILL_DIAL.x, 1.72, -5.86);
  box(panel, 0,-.4,0, 1.03,1.77,.41, DEEP,.066);
  box(panel, 0,-.37,.12, .957,1.59,.25, SIGNAL,.04);
  cylinder(panel, 0,0,.24, .46,.105, FRAME,32).rotation.x = HALF;
  cylinder(panel, 0,0,.296, .411,.018, INSET,32).rotation.x = HALF;
  mesh(new THREE.RingGeometry(.232,.38,32,1,0,Math.PI),material(WHITE),panel,[0,0,.308]);
  mesh(new THREE.RingGeometry(.232,.38,20,1,HALF*(1-MILL_DIAL.width),Math.PI*MILL_DIAL.width),
    material("#78f859"),panel,[0,0,.311]);
  for (let i = 0; i <= 10; i++) {
    const r = Math.PI * (i/10-.5);
    box(panel, .35*Math.sin(r),.35*Math.cos(r),.315, .014,.064,.008, INSET,0).rotation.z = -r;
  }
  const bar = part(live,MILL_DIAL.x,1.72,-5.52);
  box(bar,0,.172,0, .041,.405,.028, RED,0);
  cylinder(bar,0,0,.023, .058,.036, WHITE,14).rotation.x = HALF;
  mergePainted(bar,coat);
  box(panel,0,-.65,.244,.82,.17,.108,FRAME,.037);
  box(panel,0,-.65,.299,.71,.083,.02,INSET,0);
  for (let i=-3;i<=3;i++) box(panel,i*.094,-.48,.266,.018,i%3?.045:.084,.046,INSET,0);
  print(panel,.268,WHITE,[[-.021,-.79],[-.157,-1],[-.028,-1],[-.064,-1.17],[.161,-.93],[.018,-.93],[.108,-.79]]);
  return rpm => {
    bar.rotation.z = HALF - Math.PI * rpm;
    bar.updateMatrix();
  };
}

// A service siding sits on the two buildings. Unlit panes are part of
// the baked assembly. Only the lit panes are submitted, in one batch.
function powerLine(fixed,live) {
  const lamps=new MeshEffectBatch(live,new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({vertexColors:true}),
    64,{fixed:true});
  lamps.mesh.userData.noOutline=true;
  lamps.mesh.frustumCulled=true;
  lamps.mesh.boundingSphere=new THREE.Sphere(new THREE.Vector3(-2,3,-3),17);
  lamps.mesh.castShadow=false;
  glowing(lamps.mesh,1.27);
  const at=new THREE.Vector3(), scale=new THREE.Vector3(), q=new THREE.Quaternion();
  const aqua=new THREE.Color(SKY), warm=new THREE.Color("#fff2b4"), green=new THREE.Color("#81ff91");
  const pane = new THREE.Color("#f9cb82").multiplyScalar(.63);
  const light=(x,y,z,w,h,d,c)=>lamps.add(at.set(x,y,z),q,scale.set(w,h,d),c);
  box(fixed,-4.92,5.71,-6.2,13.72,.38,.79,COIL,.052);
  for(const s of [-1,1]) {
    box(fixed,-4.92,5.963,-6.2+s*.34,13.72,.139,.24,CAP,.02);
    box(fixed,-4.92,5.458,-6.2+s*.34,13.72,.14,.24,STEEL,.02);
  }
  for(const x of [-10.3,0]) {
    const y=x ? 4.58 : 3.4, z=x ? -6.61 : -6.2;
    box(fixed,x,(5.42+y)/2,z,.51,5.42-y,x ? 1.29 : .48,RIB,.032);
    box(fixed,x,5.37,-6.2,1.22,.23,1.01,SIGNAL,.03);
    box(fixed,x,5.14,-5.928,.32,.27,.09,INSET,.024);
  }
  for(let i=0;i<16;i++) box(fixed,-11.25+i*.84,5.71,-5.798,.75,.223,.04,INSET,0);
  box(fixed,-10.3,3.095,-6.588,1.94,.175,.094,INSET,.023);
  for(let i=-1;i<=1;i++) box(fixed,MILL_DIAL.x+i*.129,1.49,-5.54,.108,.068,.024,STEEL,0);
  // The upper feeder is above the operator’s view once the handle lets go.
  // Put the three porcelain cut-outs on the flume too, at working height.
  const feeds = [-6.03, -4.16, -2.17];
  box(fixed,-4.93,2.86,-5.998,5.68,.102,.128,STEEL,.012);
  for (const x of feeds) {
    box(fixed,x,2.71,-6.02,.156,.349,.25,FRAME,.02);
    box(fixed,x,2.58,-5.992,.49,.3,.31,RIB,.04);
    box(fixed,x,2.564,-5.83,.427,.219,.064,SIGNAL,.016);
    box(fixed,x,2.564,-5.796,.367,.16,.038,INSET,.014);
    box(fixed,x,2.73,-5.935,.58,.083,.49,FRAME,.02);
  }
  let step=-1, circuit=0, closed=-Infinity;
  return (turn,mask,finish,clock)=>{
    if (turn!==circuit) { closed=clock; circuit=turn; }
    const strike=Math.min(1,(clock-closed)/.39);
    const lit=turn===3 ? Math.min(16,Math.floor(finish*6.15)) : 0;
    const next=turn*20+lit;
    if(step===next && strike>=1) return;
    step=strike<1 ? -1 : next;
    lamps.clear();
    if (turn && strike<1) {
      const r=Math.sin(Math.PI*strike)*.157, x=MILL_DIAL.x+.129*(turn-2);
      light(x,1.49,-5.465,.043+r*3.9,.021,.019,warm);
      light(x,1.49,-5.464,.021,.029+r*2.2,.019,aqua);
    }
    for(let i=0;i<turn;i++) light(MILL_DIAL.x+.129*(i-1),1.49,-5.52,.092,.051,.024,green);
    for (let i=0; i<turn; ++i) {
      const x=feeds[i], hot=lit>i*4+3;
      const contact=i===turn-1 ? Math.min(1,strike*3.5) : 1;
      light(x,2.564,-5.766,.329*contact,.137,.058,hot ? warm : aqua);
      if (hot) light(x,2.466,-5.81,.287,.043,.15,warm);
    }
    if (lit) {
      const travel=5.52*lit/16;
      light(-7.668+travel*.5,2.86,-5.923,travel,.045,.04,warm);
      if (lit<16) light(-7.668+travel,2.86,-5.91,.096,.115,.052,aqua);
    }
    if(turn>=1) light(-10.3,3.095,-6.527,1.81,.11,.04,warm);
    if(turn>=1) for(const s of [-1,1]) for(let i=-1;i<=1;i++) {
      const x=-10.3+s*2.594, z=-8.47+i*.82;
      light(x,2.06,z,.024,.63,.6,pane);
      light(x,1.48,z,.024,.295,.6,pane);
    }
    if(turn>=2) for(const s of [-1,1]) {
      light(1.84*s,3.65,-4.165,.37,.11,.04,aqua);
      light((mask&2?-9:9)+1.84*s,2.57,4.835,.37,.11,.04,aqua);
    }
    for(let i=0;i<lit;i++) light(-11.25+i*.84,5.71,-5.77,.69,.166,.041,aqua);
    if(lit>0) light(-10.3,5.14,-5.866,.27,.22,.045,warm);
    if(lit===16) light(0,5.14,-5.866,.27,.22,.045,warm);
    lamps.flush();
  };
}

export function millWorks(root, block, y, cargo, r, {waves,data}) {
  const g = part(root, r.x, y, r.z);
  const live = g.userData.workLive = part(g, 0, 0, 0);
  const fixed = part(g, 0, 0, 0);
  const wheel = station(fixed, live);
  const meter = governor(fixed, live), lights=powerLine(fixed,live);
  const valve = handWheel(live,-12.24), grip = workGrip(valve,.26,.095);
  const throttle=part(live,MILL_DIAL.x,1.07,-5.532);
  cylinder(throttle,0,0,.087,.069,.33,DEEP,12).rotation.z=HALF;
  for(const s of [-1,1]) cylinder(throttle,s*.145,0,.087,.077,.032,SIGNAL,10).rotation.z=HALF;
  cylinder(throttle,0,0,-.023,.04,.171,STEEL,10).rotation.x=HALF;
  enamel(throttle,null);
  g.userData.handles = { crank: grip, governor: workGrip(throttle,.102,.114) };
  valve.position.set(-12.24,1.1,-5.749);
  cylinder(fixed,-12.24,1.1,-5.981,.125,.543,STEEL,12).rotation.x=HALF;
  const gates = g.userData.handles;
  forebay(fixed);
  const intake = sluice(fixed,live,gates,0,-4.5,1,1,"intake",1.08);
  const ground = part(g, 0, 0, 0), bank = part(ground, 0, 0, 0), dry = facets();
  footing(bank, 0, 1.75);
  const arms = [-1, 1].map(s => {
    footing(bank, s * 11, 10.75);
    const bit=s<0 ? 2 : 4, name=s<0 ? "west" : "east";
    const lift=sluice(fixed,live,gates,s*9,4.5,s,bit,name);
    return {side:s,bit,name,lift,start:Infinity,grow:garden(bank,live,s)};
  });
  const water=millCurrent(live,bank,dry,waves,data,arms,wheel);
  enamel(fixed,5);
  mergePainted(bank, coat);
  bank.children[0].castShadow = false;
  mesh(dry.finish(), coat, ground).castShadow = false;
  mergeByMaterial(ground);
  let spin = 0, last;
  g.userData.workUpdate = (clock, mask, turn, progress, pose = {}) => {
    const {rpm=0,flow=0,crank=0,finish=0}=pose;
    const raised=mask&1 ? 1 : pose.intake??0;
    intake(raised,clock);
    for(const a of arms) {
      a.open=mask&a.bit ? 1 : pose[a.name]??0;
      a.lift(a.open,clock);
    }
    throttle.position.x = MILL_DIAL.x + (flow-.5)*.55;
    throttle.updateMatrix();
    const amount = mask & 16 ? 1 : crank;
    valve.rotation.z = -4*Math.PI*amount;
    valve.updateMatrix();
    grip.gun.rotation.z = -.67*Math.sin(amount*4*Math.PI);
    lights(turn,mask,finish,clock);
    const fill = Math.min(1,progress*2), boost = Math.max(0,progress*2-1);
    const dt = Math.max(0,Math.min(.1,clock-(last ?? clock)));
    last = clock;
    meter(boost<1 ? boost*.109 : rpm);
    const opening=amount*(.24+.22*boost+.54*flow);
    if (opening) {
      spin -= dt*(.32*amount + boost*(1.22+1.9*rpm));
      wheel.rotation.z = spin;
      wheel.updateMatrix();
    }
    water(clock,mask,fill,boost,raised,opening);
  };
  g.userData.workUpdate(0, 0, 0, 0);
  return g;
}
