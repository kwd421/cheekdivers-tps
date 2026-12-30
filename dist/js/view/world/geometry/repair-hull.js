// A cold carrier on trestles. Reuse the actual R41 castings, markings,
// suspension pitch and wheel profiles. The shop has no actor, weapon,
// motion or extra draw. Both ends of the open belt are part of the prop.
import * as THREE from "three";
import { MACHINE_SKINS, R41_BODY, R41_CHASSIS } from "../../../content/actors/grey-machine.js";
import { machineGeometry } from "../../actors/grey-appearance.js";
import { material } from "../../../engine/world/materials.js";
import { box, beam, cylinder, mesh } from "../../../engine/world/geometry/primitives.js";
import { panel, pipe } from "./citadel.js";
import { face, hatch, pressing, RIGHT } from "./field-cladding.js";
import { R41 as P } from "./garrison-paint.js";
import { PLATE } from "./factory-paint.js";

const skin=MACHINE_SKINS.carrier;
const {tracks}=skin, scale=R41_BODY.modelScale;
const sole=.673, floor=.326, looseWheels=tracks.wheels.slice(-4);
const parked={u:-.57,v:-1.435,angle:RIGHT-.168};

// The cold hull has no AI. Its two load-bearing volumes stay on the
// foundation when the containing garage (including its hoist) fails.
export function repairSolids({x,z,d,rotation=0},y,colliders) {
  const {u,v}=parked, c=Math.cos(rotation),s=Math.sin(rotation);
  const cx=x+c*u+s*(d/2+v), cz=z-s*u+c*(d/2+v), angle=rotation+parked.angle;
  const add=(along,minY,top,w,depth)=>colliders.push({
    x:cx+Math.sin(angle)*along,z:cz+Math.cos(angle)*along,angle,
    minY:y+minY,height:top-minY,w,d:depth,kind:"furniture"
  });
  const top=sole+R41_CHASSIS.height;
  add(R41_CHASSIS.offset,floor,top,R41_CHASSIS.w,R41_CHASSIS.d);
  add(R41_BODY.turret[1],top,sole+R41_BODY.height,scale*1.422,scale*1.873);
}
const enamel={cast:P.armour,blued:P.carbon,steel:P.hinge,iron:P.rubber,
  glass:P.window,rubber:P.seal,trim:P.rubber};

// Missing finish means a painted identifying mark, the cast mantlet,
// or the back of the cooler. The last one is cold, including its slots.
function casting(g,{shape,size,color,at,rot}) {
  const coat=enamel[skin.finishes[color]] ??
    (color==="#f8f5f5" ? P.ceramic : color==="#a34bbb" ? P.plum :
      color==="#5f5f5f" ? P.housing : P.carbon);
  const part=mesh(machineGeometry(shape,size),material(coat),g,at);
  if(rot) part.rotation.set(...rot);
  if(shape==="plane" && coat===P.ceramic) {
    // Put the strokes crossing the upright of the 4 on a second ply.
    const slant=rot[3]==="ZXY" ? rot[0] : rot[2];
    part.translateZ(size[0]>size[1] ? .002 : slant ? .004 : 0);
  } else if(coat===P.plum) {
    // The shrink-fitted bands have thickness. Clear the cast cheek and
    // the lower skirt fasteners even on the silver return at the tail.
    if(shape==="profile") part.scale.x=1.006;
    if(shape==="box") {
      part.position.x+=Math.sign(at[0])*.005;
      part.scale.z=.995;
    }
  }
  return part;
}

function bogieWheel(g,sign,z) {
  const first=g.children.length;
  for(const [i,part] of tracks.wheel.entries()){
    // The inboard halves use the full tyre. Leave the holes and hub
    // caps on the exposed rim; the back row faces the shop's dark wall.
    if(sign>0 && i>0) break;
    const rim=casting(g,part);
    if(i===0) rim.userData.keepAtRange=true;
  }
  const axis=new THREE.Matrix4().makeRotationY(sign<0 ? Math.PI : 0)
    .setPosition(sign*tracks.offset,tracks.wheelY,z);
  for(let i=first;i<g.children.length;i++) g.children[i].applyMatrix4(axis);
}

// Link centres follow the real idler and sprocket. On the service side
// the lower run unrolls onto the slab; its last link never hovers at the
// height of the suspended chassis. The upper return is inside the skirt.
function track(g,sign) {
  const path=tracks.path, loose=sign<0, rest=(floor-sole)/scale+.047;
  const contact=loose ? [[1.787,.183],[1.809,rest+.133],[1.867,rest+.041],
    [1.985,rest],[2.285,rest]] : [path[0]];
  const points=loose ? [[-.731,rest],[-1.517,rest],[-1.692,rest+.028],
    [-1.815,rest+.174],[-1.829,.131],...path.slice(2,-1),...contact] : [...path,...contact];
  const pitch=path.reduce((sum,[z,y],i)=>{
    const [a,b]=path[(i+1)%path.length];
    return sum+Math.hypot(z-a,y-b);
  },0)/tracks.links;
  let pin=0;
  for(let k=1;k<points.length;k++) {
    const [u,v]=points[k-1], [a,b]=points[k], dz=a-u, dy=b-v, span=Math.hypot(dz,dy);
    if(dz>2) continue; // behind both castings
    const count=loose ? Math.max(1,Math.round(span/pitch)) : 1;
    for(let j=0;j<count;j++,pin++){
      const t=(j+.5)/count;
      const mount=new THREE.Matrix4().makeRotationX(-Math.atan2(dy,dz));
      mount.setPosition(sign*tracks.offset,v+t*dy,u+t*dz);
      for(const [i,spec] of tracks.shoe.entries()){
        if(i && !loose) break;
        const shoe=casting(g,spec);
        // Alternate outer and inner link plates so they can pivot
        // around the idlers without sharing a side face at each joint.
        shoe.scale.x=pin%2 ? .986 : 1;
        shoe.scale.z=span/count*(i?1:.974);
        shoe.applyMatrix4(mount);
        if(!i) shoe.userData.keepAtRange=true;
      }
    }
  }
}

// A tied canvas sleeve covers the muzzle and hangs below its rim.
function bonnet(g) {
  const cuts=[[1.533,.091,.002],[1.588,.083,.003],[1.625,.115,-.013],
    [1.842,.134,-.029],[2.092,.148,-.035],[2.165,.113,-.055],[2.187,.007,-.07]];
  const n=10, cloth=new THREE.PlaneGeometry(1,1,n,cuts.length-1);
  for(const [j,[z,r,sag]] of cuts.entries()) for(let i=0;i<=n;i++) {
    const a=i*2*Math.PI/n, d=r*(1+.067*Math.sin(a*4+j*.61));
    cloth.attributes.position.setXYZ(j*(n+1)+i,d*Math.sin(a),sag+d*Math.cos(a),z);
  }
  cloth.computeVertexNormals();
  mesh(cloth,material(P.cloth),g,[0,1.4,0]).userData.print=PLATE.tarp;
  cylinder(g,0,1.4,1.584,.095,.044,P.seal,10).rotation.x=RIGHT;
  pressing(g,0,1.338,1.563,[[-.088,.012],[.045,-.03],[.088,-.237],
    [.051,-.359],[-.062,-.328],[-.037,-.174]],.021,P.film);
}

function trestle(g,z) {
  // Tapered cast stand, adjustable screw and saddle under the keel.
  const top=.17;
  panel(g,0,(floor-sole)/scale,z,.641,.511,.088,.053,P.carbon,.031);
  panel(g,0,-.242,z,.517,.383,.253,.046,P.plum,.106);
  cylinder(g,0,.031,z,.111,.089,P.hinge,8);
  cylinder(g,0,.108,z,.072,.091,P.zinc,8);
  panel(g,0,.124,z,.438,.297,top-.12,.034,P.seal,-.025);
}

function scaleFrom(g,first) {
  const m=new THREE.Matrix4().makeScale(scale,scale,scale);
  for(let i=first;i<g.children.length;i++) g.children[i].applyMatrix4(m);
}

export function repairHull(g) {
  const first=g.children.length;
  face(g,parked.u,sole,parked.v,parked.angle,()=>{
    for(const spec of skin.parts) {
      const part=casting(g,spec);
      if(spec.turret && spec.shape==="cylinder" && spec.size[2]>.21)
        part.userData.keepAtRange=true;
    }
    bonnet(g);
    // With the bogie lifted out the shackle pins on its cradle show.
    face(g,-.523,0,.763,-RIGHT,()=>{
      for(const s of [-1,1]) {
        const x=s*.264;
        pressing(g,x,0,0,[[-.128,.317],[.118,.304],[.07,.137],
          [-.018,.098],[-.084,.161]],.337,P.housing);
        cylinder(g,x,.183,.167,.062,.082,P.hinge,8).rotation.x=RIGHT;
        cylinder(g,x,.183,.214,.034,.031,P.rubber,7).rotation.x=RIGHT;
      }
    });
    for(const sign of [-1,1]){
      track(g,sign);
      for(const z of tracks.wheels) {
        if(sign<0 && looseWheels.includes(z)) continue;
        bogieWheel(g,sign,z);
      }
    }
    for(const z of [-1.044,.935]) trestle(g,z);
    scaleFrom(g,first);
  });
  for(let i=first;i<g.children.length;i++) g.children[i].userData.fixture=true;
}

// The missing four wheels hang on their own beam. Its ears and the
// hauling ropes belong to the hoist rather than the stationary casting.
export function slungBogie(g) {
  const x=2.265, z=-.564;
  const y=1.607;
  face(g,x,y,z,RIGHT-.177,()=>{
    const first=g.children.length;
    const middle=(looseWheels[0]+looseWheels.at(-1))/2;
    for(const v of looseWheels) bogieWheel(g,-1,v-middle);
    const m=new THREE.Matrix4().makeTranslation(tracks.offset,0,0);
    for(let i=first;i<g.children.length;i++) g.children[i].applyMatrix4(m);
    scaleFrom(g,first);
  });
  face(g,x,y+.23,z,-.177,()=>{
    hatch(g,0,.17,-.071,1.147,.261,.311,.079,P.grey);
    hatch(g,0,.182,.086,.962,.122,.049,.043,P.carbon);
    for(const s of [-1,1]) {
      const a=s*.397;
      box(g,a,.273,-.035,.114,.193,.416,P.housing,0);
      beam(g,[a,.342,-.013],[s*.087,.677,-.018],.047,P.hinge,0);
    }
    pipe(g,[[-.071,.721,-.022],[-.121,.639,-.019],[-.056,.59,-.021],
      [.067,.611,-.022],[.096,.674,-.022]],.031,P.zinc);
    cylinder(g,0,.82,-.025,.097,.229,P.plum,8).rotation.z=.029;
  });
}
