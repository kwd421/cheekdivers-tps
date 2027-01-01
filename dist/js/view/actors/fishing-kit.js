// One painted batch per moving part. The shape and fabric colours are shared
// by the squad. Only the flexing blank and the monofilament need new vertices.
import * as T from "three";
import { box, cylinder, mesh } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { mergePainted } from "../../engine/render/model-lod.js";

const tube = 0x8597ab, ink = 0x222438, sky = 0x88e2dd, seam = 0xb4c9d6;
const canvas = 0x33374b, cork = 0xebae62, flare = 0xff5640, milk = 0xfff5ce;
const pi = Math.PI;
function paint(root, rough = .78, metal = 0) {
  mergePainted(root, material(0xffffff,rough,metal,true));
  const part = root.children[0];
  part.geometry.userData.shared = true;
  return part;
}
function pipe(part, radius, colour, points, n = points.length*2) {
  const path = new T.CatmullRomCurve3(points.map(v => new T.Vector3(...v)));
  return mesh(new T.TubeGeometry(path,n,radius,7), material(colour), part);
}
function oval(parent,x,y,z,w,h,d,colour,n = 10) {
  const m = mesh(new T.SphereGeometry(1,n,7),material(colour),parent,[x,y,z]);
  m.scale.set(w,h,d);
  return m;
}
function crossPin(root, x, y, z, r, w, color) {
  cylinder(root,x,y,z,r,w,color).rotation.z = pi/2;
}

// Opposing U frames hinge at their shared axle. At full spread the top
// rails tension the seat and the longer pair turns up into the backrest.
function chair(back) {
  const g = new T.Group(), a = back ? .294 : .263;
  pipe(g,.016,tube,[[-a,.245,0],[-a,-.136,0],[-a+.016,-.23,0],[-a+.093,-.244,0],
    [a-.093,-.244,0],[a-.016,-.23,0],[a,-.136,0],[a,.245,0]]);
  for (const s of [-1,1]) {
    const x = a*s;
    crossPin(g,x*.68,-.243,0,.022,.119,ink);
    crossPin(g,x,0,0,.036,.045,ink);
    crossPin(g,x*1.08,0,0,.021,.021,cork);
    cylinder(g,x,.206,0,.021,.078,ink);
    if (!back) continue;
    pipe(g,.016,tube,[[x,.172,0],[x,.243,0],[x,.297,.032],[x,.536,.32],[x*.91,.578,.37],[x*.5,.584,.38]]);
  }
  crossPin(g,0,.236,0,.022,2*a,ink);
  if (back) {
    crossPin(g,0,.584,.38,.016,a,tube);
    for (const h of [.352,.436,.52]) {
      const y = h, z = (h-.27)*1.19;
      if (h===.436) box(g,0,y,z,.624,.273,.033,canvas).rotation.x = .873;
      else box(g,0,y,z,.623,.012,.034,h>.5 ? seam : ink,.005).rotation.x = .873;
    }
    // A sewn-on tab wraps the edge of the backrest.
    box(g,.263,.414,.198,.065,.114,.043,cork,.006).rotation.x = .873;
  }
  return paint(g,.58,.2);
}
function hammock() {
  const g = new T.Group();
  box(g,0,0,0,.531,.033,.382,canvas,.016);
  for (const s of [-1,1]) {
    box(g,s*.255,.011,0,.024,.027,.39,ink,.011);
    box(g,s*.235,.016,0,.004,.004,.371,seam,0);
  }
  return paint(g);
}
function bucket() {
  const g = new T.Group();
  const profile = [[0,.01],[.152,.01],[.162,.028],[.198,.324],[.208,.331],[.207,.359],
    [.18,.359],[.177,.337],[.155,.16],[0,.16]].map(([r,y])=>new T.Vector2(r,y));
  mesh(new T.LatheGeometry(profile,24),material(0xff9729),g);
  for (const [h,r,c] of [[.035,.162,0xbe5319],[.323,.197,ink],[.351,.205,milk]]) {
    mesh(new T.TorusGeometry(r,.009,5,24),material(c),g,[0,h,0]).rotation.x=pi/2;
  }
  cylinder(g,0,.255,0,.174,.008,0x3e95ac,24);
  oval(g,.075,.262,.111,.056,.002,.014,0xa9ecee);
  for (const s of [-1,1]) crossPin(g,s*.194,.294,.006,.031,.041,ink);
  for (const s of [-1,1]) {
    oval(g,s*.179,.181,0,.013,.045,.079,0x216194).rotation.z = -.122*s;
    oval(g,s*.191,.189,.037,.007,.012,.012,milk);
    for (const h of [-1,1]) oval(g,s*(.153+h*.005),.182+h*.024,-.099,.014,.021,.049,0x216194).rotation.x=h*.55;
  }
  return paint(g,.53);
}
function bail() {
  const g = new T.Group();
  pipe(g,.009,ink,[[-.213,0,0],[-.22,.085,0],[-.174,.21,0],[0,.267,0],[.174,.21,0],[.22,.085,0],[.213,0,0]]);
  crossPin(g,0,.267,0,.021,.166,ink);
  return paint(g,.53);
}
function tackle(lid) {
  const g = new T.Group();
  if (lid) {
    box(g,.153,.008,0,.322,.025,.412,0x2b566e);
    box(g,.153,.019,0,.282,.021,.371,0xb5d5dc);
    box(g,.307,.011,0,.048,.026,.098,cork);
    for (const s of [-1,1]) cylinder(g,0,0,s*.128,.02,.087,ink).rotation.x = pi/2;
  } else {
    box(g,0,.063,0,.312,.127,.4,0x2d6482);
    box(g,0,.122,0,.325,.027,.412,ink,.012);
    box(g,0,.14,0,.293,.02,.38,0x8cb2b8,.008);
    box(g,.161,.105,0,.022,.063,.088,cork,.008);
    for (const z of [-.08,.08]) box(g,0,.151,z,.29,.039,.011,milk,0);
    for (let i=0; i<4; i++) {
      oval(g,-.1+i*.064,.153,.137,.025,.027,.039,i%2 ? flare : milk);
      oval(g,-.102+i*.065,.156,-.132,.025,.024,.031,cork);
    }
    pipe(g,.015,0xe46458,[[-.106,.164,0],[-.055,.182,.044],[.022,.164,-.042],[.098,.162,0]]);
  }
  return paint(g,.61);
}
function reel() {
  const g = new T.Group(), brass = 0xd79a48, teal = 0x27536a;
  function barrel(y,z,r,h,color) {
    cylinder(g,0,y,z,r,h,color).rotation.x = pi/2;
  }
  // Split cork grip, locking nut and cut-away foot. The spindle sits
  // below the blank and points along it, not across the rod.
  barrel(0,-.009,.021,.515,ink);
  for (const [z,h,r,col] of [[-.239,.042,.035,ink],[-.195,.073,.032,cork],
      [-.161,.018,.034,brass],[-.061,.136,.031,cork],[.065,.135,.029,teal],
      [.136,.018,.033,brass],[.174,.064,.03,cork],[.214,.022,.031,ink],[.234,.012,.025,milk]]) {
    barrel(0,z,r,h,col);
  }
  for (const z of [-.22,-.064,-.034,.14,.186]) barrel(0,z,.032,.005,0xad6132);
  pipe(g,.016,teal,[[0,-.019,.012],[0,-.051,-.016],[0,-.079,.003],[0,-.098,.038]],6);
  oval(g,0,-.099,.016,.039,.043,.063,ink);
  crossPin(g,0,-.096,.038,.043,.069,teal);
  crossPin(g,0,-.096,.038,.029,.076,brass);
  crossPin(g,0,-.096,.038,.019,.083,ink);
  barrel(-.109,.08,.051,.05,teal);
  barrel(-.109,.11,.048,.023,ink);
  barrel(-.109,.141,.041,.052,sky);
  for (const z of [.117,.168]) barrel(-.109,z,.05,.009,brass);
  barrel(-.109,.178,.031,.016,ink);
  for (const s of [-1,1]) {
    pipe(g,.012,teal,[[s*.036,-.11,.062],[s*.058,-.114,.1],[s*.061,-.11,.146]],5);
    crossPin(g,.061*s,-.109,.146,.018,.022,brass);
  }
  pipe(g,.005,seam,[[-.06,-.11,.142],[-.056,-.065,.163],[0,-.047,.197],[.056,-.065,.184],[.061,-.11,.146]],12);
  return paint(g,.49,.21);
}
function crank() {
  const g = new T.Group();
  crossPin(g,.052,0,0,.014,.028,milk);
  pipe(g,.009,ink,[[.065,0,0],[.079,.024,0],[.079,.052,0]],5);
  crossPin(g,.111,.052,0,.019,.069,cork);
  return paint(g,.5,.14);
}
function bobber() {
  const g = new T.Group();
  cylinder(g,0,.036,0,.012,.22,ink);
  cylinder(g,0,.137,0,.018,.069,flare);
  oval(g,0,.04,0,.052,.058,.052,flare);
  oval(g,0,.008,0,.051,.052,.051,milk);
  cylinder(g,0,.025,0,.054,.011,ink);
  return paint(g,.4);
}

// Loft the body from mouth to tail stock. Flanks are broader at the gill
// plate and flatten towards the fork. Local +Z faces the belly.
function scales(g,h,l,k,body) {
  const sections = [[0,.089,.075],[.04,.39,.344],[.12,.69,.717],[.23,.886,.938],[.37,1,1],
    [.5,.982,.921],[.64,.834,.78],[.76,.54,.49],[.86,.29,.266],[.94,.2,.146],[1,.21,.074]];
  const p=[], index=[], n=20;
  for (const [u,depth,wide] of sections) {
    const at=p.length/3;
    for(let j=0;j<n;j++) {
      const a=j*2*pi/n, v=Math.sin(a), w=Math.cos(a);
      const belly = depth*(k===1 ? 1.01 : 1);
      p.push(h*.68*wide*w, -l*u, h*(v*belly+.08*(1-u)*(1-2*u)));
      const here=at+j, next=at+(j+1)%n;
      if(at)index.push(here-n,next-n,here,next-n,next,here);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(p,3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  mesh(geo,material(body),g).name="scales";
}
function sidePaint(fish,h,l,k,body,fin,side) {
  const {position:p,color} = fish.geometry.attributes, [start,n] = fish.userData.pieces.get("scales");
  const scale = new T.Color(), base = new T.Color(body), top = new T.Color(fin);
  const stripe = new T.Color(side), belly = new T.Color(milk);
  for(let i=start;i<start+n;i++) {
    const u=-p.getY(i)/l, v=p.getZ(i)/h, x = Math.abs(p.getX(i))/h;
    const edge = v-.066*Math.sin(u*9);
    scale.copy(base).lerp(top,Math.max(0,-v)*.97);
    if(k===1)scale.lerp(top,.55*Math.max(0,Math.cos(13*pi*u))*x);
    const band = Math.max(0,1-Math.abs(edge)*(k===2 ? 3.45 : 1.86));
    scale.lerp(stripe,band*.92);
    scale.lerp(belly, T.MathUtils.smoothstep(edge,.12,.55));
    color.setXYZ(i,scale.r,scale.g,scale.b);
  }
}
// The nose stays at the origin. The tail has its own hinge, so tension can
// hold the head on the hook without killing the fish's kick.
function catchOfDay(k) {
  const g = new T.Group(), tail = new T.Group();
  const [body, fin, side, size] = [[0xff961d,0xe94020,0xffc849,.422],[0x399d9c,0x1d4560,0x80dcbd,.49],
    [0x6a9592,0x243953,0xfb808a,.61]][k];
  const h = size*[.243,.293,.163][k], l = size*.78;
  scales(g,h,l,k,body);
  oval(g,0,-l*.47,-h*.97,h*.128,l*.226,h*.28,fin).rotation.x=.224;
  for (const s of [-1,1]) {
    oval(g,s*h*.599,-l*.201,h*.066,h*.143,h*.274,h*.253,milk);
    oval(g,s*h*.691,-l*.187,h*.073,h*.121,h*.221,h*.206,ink);
    oval(g,s*h*.792,-l*.161,h*.139,h*.048,h*.078,h*.079,0xffffff,7);
    oval(g,s*h*.687,-l*.43,h*.237,h*.146,l*.173,h*.236,fin).rotation.z = s*.58;
    if (k===1) oval(g,s*h*.646,-l*.307,-h*.265,h*.049,h*.16,h*.148,ink);
    for (let j=0; j<(k===2?8:4); j++) {
      const u=.38+j*.047*(k===2?1:2), z=-(.2+(j%3)*.12);
      const x=h*(.73-.67*(u-.33)-.5*z*z);
      oval(g,s*x,-l*u,h*z,h*.055,h*(k===1?.083:.059),h*(k===1?.25:.069),k===0?milk:ink,7);
    }
    const span = k===0?.85:.62;
    oval(tail,0,-size*.109,s*size*.093,h*.116,size*.174,h*(k===0?.49:.33),fin).rotation.x=-s*span;
    if (!k) oval(tail,s*.026,-size*.125,0,.016,size*.157,h*.39,0xffbf52).rotation.z=s*.53;
  }
  oval(g,0,-.003,h*.083,h*.221,.016,h*.17,fin);
  const fish = paint(g,.52), fluke = paint(tail,.54);
  sidePaint(fish,h,l,k,body,fin,side);
  fluke.position.y = -l*.95;
  fish.add(fluke);
  return fish;
}

// One inked note follows the exhale between casting and the first peck.
function hum() {
  const g=new T.Group();
  for (const [r,z,c] of [[.026,0,milk],[.014,.024,0x235684]]) {
    const d=r-.014;
    oval(g,-.018,0,z,.043+d,.029+d,.012,c).rotation.z=.43;
    pipe(g,r,c,[[.014,0,z],[.014,.108,z],[.019,.127,z],[.043,.113,z],[.072,.08,z],[.062,.062,z]]);
  }
  const shape=paint(g,.9);
  shape.castShadow=shape.receiveShadow=false;
  return shape;
}

let shapes;
export function fishingKit(parent) {
  shapes ||= [chair(true),chair(false),hammock(),bucket(),bail(),tackle(false),tackle(true),reel(),bobber(),
    hum(),crank(),catchOfDay(0),catchOfDay(1),catchOfDay(2)];
  const [back,front,seat,pail,handle,box,lid,rod,float,note,winch,...fish] = shapes.map(m => m.clone());
  rod.add(winch); winch.position.set(0,-.096,.038);
  pail.add(handle); handle.position.set(0,.294,.006);
  box.add(lid); lid.position.set(.16,.147,0);
  lid.rotation.order = "YZX";
  lid.rotation.y = pi;
  parent.add(back,front,seat,pail,box,rod,float,note,...fish);
  return {back,front,seat,pail,handle,box,lid,rod,float,note,fish,winch};
}
