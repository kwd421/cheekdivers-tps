// R41 bent plate stock, vents, lamps and the barracks door. Build in the
// local XY plane with +Z pointing out of the gate. Everything bakes into
// the normal field batch, except the one moving door.
import * as THREE from "three";
import { box, cylinder, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { plate } from "./citadel.js";
import { PLATE } from "./factory-paint.js";
import { R41 as P } from "./garrison-paint.js";

export const RIGHT=Math.PI/2;

// Place fittings around a facade before the static bake. Rotating a
// complete corner keeps the return, recess and bolts together.
export function face(g,x,y,z,yaw,draw) {
  const first=g.children.length;
  draw();
  const turn=new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z);
  for(let i=first;i<g.children.length;i++) g.children[i].applyMatrix4(turn);
}

export function pressing(g,x,y,z,path,depth,paint,edge=0) {
  const outline=new THREE.Shape(path.map(([u,v])=>new THREE.Vector2(u,v)));
  const shape=new THREE.ExtrudeGeometry(outline,{depth,bevelEnabled:edge>0,
    bevelThickness:edge,bevelSize:edge,bevelSegments:1});
  return mesh(shape,material(paint),g,[x,y,z-depth/2]);
}

// A shallow chamfer on the access panels, not on every screw and pipe.
export function hatch(g,x,y,z,w,h,d,cut,paint) {
  const a=w/2,b=h/2,c=Math.min(a*.92,b*.92,cut);
  return pressing(g,x,y,z,[[-a+c,-b],[a-c,-b],[a,-b+c],[a,b-c],
    [a-c,b],[-a+c,b],[-a,b-c],[-a,-b+c]],d,paint);
}

export function inset(g,x,y,z,w,h,angle=0,paint=P.lamp) {
  for(const [outer,depth,coat] of [[1,.03,P.rubber],[0,.026,paint]]) {
    const slot=hatch(g,x,y,z+(outer?0:.021),w+outer*.101,h+outer*.097,depth,h*.46,coat);
    slot.rotation.z=angle;
    slot.userData.keepAtRange=true;
  }
}

// Actual returns and separate blades catch skylight from above.
export function grille(g,x,y,z,w,h,count) {
  hatch(g,x,y,z,w,h,.064,.055,P.seal);
  const pitch=(h-.106)/count;
  for(let i=0;i<count;i++) {
    const fin=box(g,x,y+(i-(count-1)*.5)*pitch,z+.041,w-.111,pitch*.35,.107,P.grey,0);
    fin.rotation.x=.62;
  }
}

export function stud(g,x,y,z,r=.04,paint=P.zinc) {
  cylinder(g,x,y,z,r,.044,paint,6).rotation.x=RIGHT;
}

// Tapered structural shoes sit against the four cast corner collars.
export function rib(g,x,h,s,width=.3,offset=.19) {
  const a=width/2;
  pressing(g,x,0,0,[[-s*(a+.07),.043],[s*(a+.04),.043],[s*(a+.04+offset),h-.32],
    [s*offset,h+.105],[-s*a,h-.14]],.232,P.carbon,.027);
  pressing(g,x,0,.126,[[s*(a-.043),.31],[s*(a-.024+offset*.86),h-.4],
    [s*(offset-.049),h-.51],[-s*a*.81,.31]],.036,P.grey);
  hatch(g,x,.196,.024,width+.217,.27,.359,.057,P.housing);
  stud(g,x,.209,.211);
}

// Light is let through narrow opposing slits in the brow rather than
// painting a symbol or lettering over each piece of equipment.
export function brow(g,w,h,z) {
  const a=w*.5;
  pressing(g,0,h,z,[[-a+.22,-.23],[-.414,-.23],[0,-.104],[.414,-.23],
    [a-.22,-.23],[a,.082],[a-.286,.253],[-a+.286,.253],[-a,.082]],.297,P.carbon,.019);
  const span=Math.min(w*.298,2.19);
  for(const s of [-1,1]) {
    pressing(g,s*(a-.29),h,z+.161,[[s*.104,.06],[0,-.102],[-s*span,-.102],
      [-s*(span+.221),.06]],.032,P.ceramic);
    stud(g,s*.334,h+.039,z+.152,.05,P.hinge);
  }
}

let doorSkin;
const hinge=.725;
function entranceLeaf(g) {
  // Recessed service glass with a narrow privacy screen, crash bar,
  // retractable latch, gasket and a sill that clears the outside landing.
  const x=-hinge;
  hatch(g,x,1.249,0,1.448,2.287,.104,.128,P.seal);
  for (const s of [-1,1]) face(g,x,0,0,s>0 ? 0 : Math.PI,()=>{
    hatch(g,0,1.252,.048,1.373,2.187,.042,.123,P.housing);
    hatch(g,0,1.798,.069,1.118,.736,.051,.102,P.rubber);
    plate(g,0,1.797,.097,.962,.554,0,P.window,PLATE.wiredGlass);
    for(const u of [-.281,.281]) box(g,u,1.8,.109,.032,.636,.032,P.hinge,0);
    hatch(g,0,.472,.077,1.148,.472,.05,.057,P.armour);
    grille(g,0,.46,.121,.94,.317,3);
    inset(g,-s*.486,1.309,.083,.132,.038,0,P.core);
    hatch(g,-s*.536,1.027,.087,.171,.337,.063,.032,P.hinge);
    box(g,-s*.338,1.069,.187,.433,.058,.092,P.zinc,0);
    box(g,-s*.533,1.071,.132,.064,.07,.139,P.zinc,0);
  });
  for(const y of [.369,1.148,2.103]) cylinder(g,-.012,y,0,.058,.202,P.hinge,9);
}

export function doorway(bake,parent,door) {
  if(!doorSkin) {
    const g=new THREE.Group();
    entranceLeaf(g);
    doorSkin=bake(g,2.48);
  }
  const leaf=mesh(doorSkin,parent.material,parent,[door.u+hinge,0,door.v+.126]);
  let angle=0,left=0;
  return {
    node:leaf,
    start(time) {
      left=Math.max(left,time);
      return left>0;
    },
    step(dt) {
      left=Math.max(0,left-dt);
      angle=Math.max(0,Math.min(1,angle+dt*(left>.29?5.8:-3.75)));
      leaf.rotation.y=-1.561*angle*angle*(3-2*angle);
      leaf.updateMatrix();
      return left>0 || angle>0;
    },
  };
}
