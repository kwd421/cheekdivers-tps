// Upper decks share their sections with the projectile / Jolt hulls.
// Profiles run from the left eave to the right in local XY, front at +Z.
import * as THREE from "three";
import { box, beam, cylinder } from "../../../engine/world/geometry/primitives.js";
import { panel, pipe, standingSeam } from "./citadel.js";
import { face, inset, hatch, pressing, grille, RIGHT } from "./field-cladding.js";
import { R41 as P } from "./garrison-paint.js";
import { PLATE } from "./factory-paint.js";

function ridge(w,h,radio) {
  const x=w/2;
  if(radio) return [[-x,h-.17],[-x+.42,h+.53],[-.19*x,h+1.61],
    [.01*x,h+1.56],[.27*x,h+.27],[x-.36,h+.045],[x,h-.177]];
  const lift=w>=12?1.94:1.36;
  return [-1,-.94,-.79,-.59,-.32,0,.32,.59,.79,.94,1].map(k=>
    [x*k,h-.138+lift*Math.sqrt(1-k*k)]);
}

// The control cab is offset over the switch room. The maintenance
// gallery is open, so a round can go past it below the aerials.
const cabX=2.68, cabZ=.638, cabHeight=3.84, cabW=6.24, cabD=4.1;
export function stationShell(record,kind,room) {
  const {w,d,height:h}=record, x=w/2;
  const paths=[];
  if(kind==="service") paths.push([ridge(w,h,room==="radio"),0,d,0]);
  else if(kind==="command") {
    paths.push([[[-x,h],[x,h]],0,d,0]);
    paths.push([[[cabX-cabW/2,h+cabHeight],[cabX+cabW/2,h+cabHeight]],h,cabD,cabZ]);
  } else return;
  record.height=Math.max(...paths.flatMap(([path])=>path.map(p=>p[1])));
  const points=[];
  for(const [path,foot,depth,z] of paths) {
    const edge=[[path[0][0],foot],...path,[path.at(-1)[0],foot]];
    const form=new THREE.Shape(edge.map(([a,b])=>new THREE.Vector2(a,b)));
    const geo=new THREE.ExtrudeGeometry(form,{depth,bevelEnabled:false});
    geo.translate(0,-record.height/2,z-depth/2);
    points.push(...geo.attributes.position.array);
    geo.dispose();
  }
  record.triangles=new Float32Array(points);
}

// Riveted arch seams, sloped north light on the radio shop. A standing
// seam surface follows the same bent sheet instead of a flat texture.
export function shopCrown(g,w,h,d,radio) {
  const z=d/2, run=ridge(w,h,radio);
  const arc=dy=>run.map(([x,y])=>[x,y+dy]);
  const strap=(y,thick,lip)=>arc(y).concat(arc(y-thick).reverse())
    .map(([x,height])=>[Math.abs(x)===w/2?x+Math.sign(x)*lip:x,height]);
  const arch=arc(-.138).concat([[w/2,h-.739],[-w/2,h-.739]]);
  pressing(g,0,0,0,arch,d-.085,P.housing);
  pressing(g,0,0,0,strap(-.038,.156,.046),d+.701,P.carbon);
  face(g,0,0,0,RIGHT,()=>standingSeam(g,0,0,d+.665,arc(-.023),P.grey,PLATE.iron));
  for(const k of [-1,0,1]) pressing(g,0,0,k*z*.633,strap(.029,.065,.081),.121,P.housing);
  for(const s of [-1,1]) {
    face(g,0,0,s*z,s>0?0:Math.PI,()=>{
      const length=w*.704;
      box(g,0,h-.568,.065,w+.183,.257,.406,P.armour,0);
      box(g,0,h-.633,.272,length,.092,.068,P.grey,0);
      if(radio) {
        const x=w*.186*s;
        hatch(g,-x,h+.211,.01,w*.357,1.299,.106,.19,P.carbon);
        grille(g,-x,h+.226,.073,w*.305,.865,6);
        inset(g,x,h-.194,.021,w*.201,.099,0,P.lamp);
      } else {
        const slot=length*.196, rise=w>=12?.858:.557;
        hatch(g,0,h+.193,.008,length,rise+.26,.144,.153,P.rubber);
        for(let i=-2;i<=2;i++) {
          hatch(g,i*slot,h+.191,.075,slot-.098,rise,.042,.061,P.window);
          box(g,i*slot,h+.035,.126,slot-.054,.056,.075,P.hinge,0);
        }
        for(let i=-1;i<=1;i++)
          pressing(g,i*1.11,h+rise*.76+.46,.01,[[-.503,-.044],[0,.127],[.447,.094],[.613,-.071]],.121,P.armour);
      }
    });
    pressing(g,0,0,s*(z+.258),strap(.057,.294,.12),.245,P.armour);
    pressing(g,0,0,s*(z+.394),strap(.019,.074,.162),.058,P.ceramic);
    const x=s*(w/2-.249);
    pressing(g,0,0,z+.16,[[s*w/2,h+.008],[x,h-.11],[x-.408*s,h-.879],
      [x-.024*s,h-1.482],[s*(w/2+.161),h-.49]],.498,P.carbon,.021);
    pipe(g,[[x,.299,-z-.271],[x,.51,-z-.101],[x,h-.931,-z-.091],[x,h-.458,-z-.26]],.084,P.hinge);
    // Dovetailed return from the arch onto each gatepost.
    inset(g,x-.12*s,h-.722,z+.434,.478,.119,s*1.036,P.lamp);
  }
}

export function controlCab(g,h) {
  const x=cabX,z=cabZ;
  panel(g,x,h+.014,z,cabW+.809,cabD+.883,.392,.699,P.armour,.214);
  panel(g,x,h+.34,z,cabW-.61,cabD-.477,.779,.556,P.housing,-.182);
  panel(g,x,h+1.031,z,cabW-.546,cabD-.389,.233,.547,P.seal,-.119);
  panel(g,x,h+1.18,z,cabW-.511,cabD-.488,2.046,.499,P.window,-.381);
  // The mullions lean out with the glass and terminate inside the eaves.
  for(const s of [-1,1]) {
    const high=h+3.281;
    for(const front of [true,false]) {
      const edge=(front?cabD:cabW)/2, span=(front?cabW:cabD)-1.327, n=front?5:3;
      face(g,x+(front?0:s*edge),h,z+(front?s*edge:0),front?s>0?0:Math.PI:s*RIGHT,()=>{
        for(let i=0;i<=n;i++) {
          const u=span*(i/n-.5);
          beam(g,[u,1.034,-.269],[u,3.268,.184],.145,P.armour,0);
        }
        box(g,0,2.721,.058,span+.084,.06,.124,P.seal,0);
        inset(g,0,.713,-.079,span*.603,.095,0,P.lamp);
      });
    }
    for(const t of [-1,1]) {
      beam(g,[x+s*2.545,h+1.011,z+t*1.593],[x+s*2.987,high,z+t*1.976],.309,P.carbon,0);
    }
    const a=x+s*2.543;
    beam(g,[a,h+.096,z+1.79],[a,h+.668,z+2.721],.214,P.housing,0);
    panel(g,a,h+cabHeight-.031,z-.167,.414,2.776,.191,.131,P.armour);
  }
  panel(g,x,h+3.126,z,cabW+.613,cabD+.615,.297,.655,P.carbon,-.192);
  panel(g,x,h+3.41,z,cabW+.936,cabD+.926,.43,.708,P.grey,.581);
  // Walkway toe board and welded railing. It terminates at the service
  // hatch behind the cab instead of tracing an unbroken rectangle.
  const a=x-3.769,b=x+3.715, end=z+3.011,start=z-2.619;
  panel(g,x,h+.257,z+.117,7.906,6.037,.169,.561,P.carbon);
  for(const y of [.871,1.423]) {
    const rail=[[a,start],[a,end-.451],[a+.459,end],[b-.455,end],[b,end-.447],[b,start+.221]];
    for(let i=1;i<rail.length;i++) {
      const [u,v]=rail[i-1], [p,q]=rail[i];
      beam(g,[u,h+y,v],[p,h+y,q],.061,P.zinc,0);
    }
  }
  for(let k=0;k<=5;k++) {
    const u=a+.459+(b-a-.914)*k/5;
    box(g,u,h+.916,end,.073,1.036,.085,P.hinge,0);
    if(k===0||k===5) for(let j=0;j<4;j++)
      box(g,k?b:a,h+.919,start+.223+1.546*j,.103,1.041,.102,P.hinge,0);
  }
  // Navigation beacon in a raised collar.
  cylinder(g,x+1.52,h+3.92,z-.699,.167,.25,P.carbon,9);
  cylinder(g,x+1.52,h+4.112,z-.699,.117,.186,P.lamp,9);
}
