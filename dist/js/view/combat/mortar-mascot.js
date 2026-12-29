import * as THREE from "three";
import { material } from "../../engine/world/materials.js";
import { celShade } from "../actors/sd-toon.js";

// Original little spotter. Swatches and the 0.39 : 1 mortar height ratio
// from the supplied Canoa studies 02 and 04. No sheet or texture at runtime.
const SKIN = 0x778087, CHEEK = 0x626874, FIN = 0x7a838a, SOLE = 0xb3bcc1;
const INK = 0x3b2b2b, STAR = 0xfefefe, ROSE = 0xec8c90, PEARL = 0xe9e9df;
const STEEL = 0xbfc4c8, EDGE = 0xb3b6bb, RIM = 0x5d6570, SEAM = 0x3a4348;
const JADE = 0x788c8a, MINT = 0x97b0aa, AQUA = 0x59c3d3, BELLY = 0xdadace;
const TAU = 2*Math.PI, GRIP = -.99;
const place = (x,y,z, yaw=0, pitch=0, roll=0) =>
  new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch,yaw,roll,"YXZ")).setPosition(x,y,z);

// Build one indexed surface directly. Rings share their vertices at the
// seam and have a single vertex at each pole. All distances are in metres.
function sculpt() {
  const xyz = [], rgb = [], faces = [];
  const p = new THREE.Vector3(), color = new THREE.Color();
  function point(m, x,y,z, tint) {
    const i = xyz.length/3;
    p.set(x,y,z).applyMatrix4(m).toArray(xyz,xyz.length);
    color.setHex(tint).toArray(rgb,rgb.length);
    return i;
  }
  function join(a,b) {
    if (!a) return;
    const n = Math.max(a.length,b.length);
    for (let i=0; i<n; i++) {
      const j = (i+1)%n;
      if (a.length>1) faces.push(a[i],a[j],b[i%b.length]);
      if (b.length>1) faces.push(a[j%a.length],b[j],b[i]);
    }
  }
  function turn(m, n, profile, depth=1) {
    let previous;
    for (const [r,y,tint] of profile) {
      const ring = [];
      for (let i=0; i<(r ? n : 1); i++) {
        const a = i*TAU/n;
        ring.push(point(m,r*Math.sin(a),y,depth*r*Math.cos(a),tint));
      }
      join(previous,ring);
      previous = ring;
    }
  }
  function bead(m, w,h,d, tint, n=8) {
    turn(m,n,[[0,-h,tint],[.78*w,-.63*h,tint],[w,0,tint],[.78*w,.63*h,tint],[0,h,tint]],d/w);
  }
  // Anchor the inset under the curved surface, including at glancing angles.
  function relief(m, path, centre, tint) {
    const pin = point(m,...centre,tint);
    const back = point(m,centre[0],centre[1],-.005,tint);
    const edge = path.map(q => point(m,...q,tint));
    for (let i=0; i<edge.length; i++) {
      const a = edge[i], b = edge[(i+1)%edge.length];
      faces.push(pin,a,b,back,b,a);
    }
  }

  // Broad pads settle on the floor, then hook up and back. Transport a
  // local frame down each bend to keep the pale underside and cups together.
  function arm(index) {
    const grip = index===0 || index===7;
    const base = place(0,0,0,GRIP+(grip ? 0 : (index+.5)*TAU/8));
    const side = index%2 ? 1 : -1;
    const lift = [.009,.041,-.006,.019,.003,.022,.034,-.011][index];
    // Two arms curl around the next round, clear of the eyes.
    const path = grip ? [
      [.079,.12,.032,0],[.105,.109,.05,.053],[.137,.09,.069,.058],
      [.17,.065,.087,.056],[.214,.069,.11,.05],[.265,.085,.123,.044],
      [.31,.132,.13,.042],[.334,.187,.131,.042],
      [.348,.254,.138,.037],[.361,.301,.158,.031],
      [.372,.342,.179,.024],[.378,.373,.185,0],
    ] : [
      [.079,.12,0,0],[.105,.109,0,.053],[.137,.09,0,.058],
      [.167,.065,.003,.056],[.201,.046,.009,.046],[.236,.046,.018,.042],
      [.261,.057,.028,.034],[.278,.077,.036,.026],
      [.285,.10+lift*.4,.039,.021],[.282,.119+lift*.76,.035,.016],
      [.276,.132+lift,.025,.011],[.266,.138+lift,.015,0],
    ];
    const spine = path.map(([z,y,x]) => new THREE.Vector3(side*x,y,z));
    const across = new THREE.Vector3(), along = new THREE.Vector3(), sole = new THREE.Vector3();
    const m = new THREE.Matrix4();
    let previous;
    for (let j=0; j<spine.length; j++) {
      const r = path[j][3];
      along.subVectors(spine[j+1] ?? spine[j],spine[j-1] ?? spine[j]).normalize();
      sole.crossVectors(across.set(1,0,0),along).normalize();
      across.crossVectors(along,sole);
      m.makeBasis(across,along,sole).setPosition(spine[j]).premultiply(base);
      const ring = [];
      for (let i=0; i<(r ? 8 : 1); i++) {
        const a = i*TAU/8;
        const tint = !i || !r ? BELLY : i===1 || i===7 ? SOLE : FIN;
        ring.push(point(m,r*Math.sin(a),0,r*Math.cos(a),tint));
      }
      join(previous,ring);
      previous = ring;
      if (j===3 || j===7) {
        const cup = place(0,0,r-.004,0,Math.PI/2).premultiply(m);
        const w = r*.34;
        turn(cup,5,[[0,-.002,BELLY],[w,0,BELLY],[w*.93,.008,PEARL],[w*.52,.008,PEARL],[0,.004,JADE]]);
      }
    }
  }
  for (let i=0; i<8; i++) arm(i);

  // Squat mantle, an inset soft belly and a pair of small fins at the back.
  turn(place(0,0,0),24,[
    [0,.033,JADE],[.032,.031,BELLY],[.092,.043,BELLY],[.135,.07,SOLE],
    [.163,.111,SKIN],[.192,.157,SKIN],[.205,.205,SKIN],[.207,.247,SKIN],
    [.198,.291,SKIN],[.18,.333,SKIN],[.146,.372,SKIN],[0,.405,SKIN],
  ],.94);
  for (const s of [-1,1]) {
    bead(place(s*.174,.277,-.095,s*.44,.12,-s*.28),.051,.023,.031,FIN);
    for (const [x,y,r] of [[.124,.225,.015],[.095,.242,.01],[.104,.208,.007]]) {
      const z = -.94*Math.sqrt(.205**2-x*x);
      bead(place(s*x,y,z,-s*.58),r,r,.005,SOLE,5);
    }
    const cheek = place(s*.134,.198,.145,s*.68,.19);
    bead(cheek,.034,.021,.009,CHEEK);
    for (const x of [-.009,.005]) bead(place(x,.002,.008,0,0,-.32).premultiply(cheek),.0028,.007,.002,SOLE,5);
    const eye = place(s*.078,.246,.179,s*.36);
    bead(eye,.029,.035,.016,INK,12);
    // Four-point inlay and a smaller round glint in each glass eye.
    const star = [];
    for (let i=0; i<8; i++) {
      const a = i*TAU/8, r = i%2 ? .0048 : .012;
      const x = r*Math.cos(a), y = 1.16*r*Math.sin(a);
      star.push([x,y,.0007-.16*(Math.abs(x-.004)+Math.abs(y+.005))]);
    }
    relief(place(-.004,.005,.016).premultiply(eye),star,[0,0,.002],STAR);
    bead(place(.009,-.009,.014).premultiply(eye),.004,.004,.002,STAR,5);
  }
  const smile = place(0,.205,.1905,0,.12);
  relief(smile,[[-.026,.009,-.001],[-.021,-.007,0],[-.012,-.017,0],[0,-.02,0],
    [.012,-.017,0],[.021,-.007,0],[.026,.009,-.001],[.011,.004,.001],[-.011,.004,.001]],
    [0,-.005,.003],INK);
  bead(place(0,-.012,.002).premultiply(smile),.011,.005,.002,ROSE);

  // A rolled edge, narrow webbing and side fasteners on a tilted steel bowl.
  const helmet = place(0,.333,-.005,0,-.066,.064);
  turn(helmet,24,[
    [0,-.013,RIM],[.19,-.012,RIM],[.212,-.007,SEAM],[.221,0,SEAM],
    [.223,.009,EDGE],[.22,.015,STEEL],[.211,.018,STEEL],[.209,.019,JADE],
    [.206,.034,JADE],[.204,.036,STEEL],[.192,.077,STEEL],[.166,.124,STEEL],
    [.131,.161,STEEL],[.087,.187,STEEL],[.043,.199,STEEL],[0,.203,STEEL],
  ],.956);
  for (const s of [-1,1]) {
    const bolt = place(s*.209,.027,0,s*Math.PI/2).premultiply(helmet);
    bead(bolt,.015,.015,.005,SEAM);
    bead(place(0,0,.005).premultiply(bolt),.01,.01,.004,EDGE);
  }
  // Five flutes fan out from the pearl at the hinge of a scallop pin.
  const pin = place(.084,.087,.1585,.455,-.485,-.15).premultiply(helmet);
  const hinge = point(pin,0,-.028,.002,JADE), back = point(pin,0,-.016,-.015,SEAM);
  let previous, first;
  for (let i=0; i<=20; i++) {
    const angle = (10-i)*.13;
    const scallop = (1-Math.cos(i*Math.PI/2))*.5;
    const r = .055+.008*scallop;
    const x = .83*r*Math.sin(angle), y = r*Math.cos(angle)-.028;
    const bend = -2.4*x*x;
    const edge = point(pin,x,y,.001+bend,SEAM);
    const ridge = point(pin,.91*x,.91*y-.002,.004+.004*scallop+bend,scallop ? MINT : AQUA);
    if (previous) {
      faces.push(hinge,previous.ridge,ridge,previous.ridge,previous.edge,edge,previous.ridge,edge,ridge);
      faces.push(back,edge,previous.edge);
    } else first = { edge,ridge };
    previous = { edge,ridge };
  }
  faces.push(hinge,first.edge,first.ridge,hinge,back,first.edge,
    hinge,previous.ridge,previous.edge,hinge,previous.edge,back);
  bead(place(0,-.021,.006).premultiply(pin),.011,.01,.007,PEARL);

  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position",new THREE.Float32BufferAttribute(xyz,3));
  shape.setAttribute("color",new THREE.Float32BufferAttribute(rgb,3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  shape.computeBoundingBox();
  // Pivot at the head for the tumble, including the two raised arms.
  shape.translate(0,-.245,0);
  shape.computeBoundingSphere();
  shape.userData.shared = true;
  return shape;
}

let shape, shot;

// Clip 4, frame 0, centre of the iron ball (median sRGB).
// The one in the arms and the pooled projectile share the same geometry.
export function createMortarRound() {
  shot ??= new THREE.SphereGeometry(.113,18,12);
  shot.userData.shared = true;
  const round = new THREE.Mesh(shot,material(0x181e1e,.48,.46));
  round.name = "Mortar round";
  round.castShadow = round.receiveShadow = true;
  celShade(round);
  return round;
}

export function createMortarMascot(round) {
  const mascot = new THREE.Mesh(shape ??= sculpt(),material(0xffffff,.85,0,true));
  mascot.name = "Mortar spotter";
  mascot.castShadow = mascot.receiveShadow = true;
  celShade(mascot);
  round.position.set(.37*Math.sin(GRIP),.17,.37*Math.cos(GRIP));
  mascot.add(round);
  return mascot;
}
