// The shelter, runners and returns all bake into the shop. The actual
// openings line up with the two gaps in the shop's collision frontage.
import * as THREE from "three";
import {box,mesh,beam,cylinder} from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { RIM, STEEL, INSET, EDGE, YARD, PAD, GLASS, PLATE } from "./factory-paint.js";
import { sheet, panel, pipe, standingSeam } from "./citadel.js";
import { hatch, pressing, face, RIGHT } from "./field-cladding.js";

const {PINE,JADE}=YARD;

// Suspended bow truss with the rain lip rolled over the customer side.
// The front of the projection curves across the doorway. The little
// bonnet, the visible underside and the edge band have one radius.
function canopy(g,s,green,milk,melon,yellow) {
  const x=s*6.64, a=2.48;
  const reach=s<0?6.72:6.32;
  const roll=(y,h,r,tone)=>{
    const p=new THREE.Shape();
    p.moveTo(-a-r,3.556+.69*(y-3.47));
    p.lineTo(-a-r,reach-.56);
    p.absarc(-a,reach-.56,r,Math.PI,Math.PI/2,true);
    p.lineTo(a,reach-.56+r);
    p.absarc(a,reach-.56,r,Math.PI/2,0,true);
    p.lineTo(a+r,3.556+.69*(y-3.47));
    const roof=new THREE.ExtrudeGeometry(p,{depth:h,curveSegments:4,bevelEnabled:false});
    mesh(roof.rotateX(Math.PI/2),material(tone),g,[x,y,0]);
  };
  roll(3.947,.114,.563,green);
  roll(3.835,.219,.541,milk);
  roll(3.621,.071,.568,yellow);
  roll(3.561,.092,.49,PINE);
  roll(3.476,.043,.396,JADE);
  for(const end of [-1,1]){
    const u=x+end*2.602;
    // A curved knee with a second, smaller return under the gutter.
    sheet(g,u,0,.189,[[3.81,2.594],[4.128,2.652],[4.423,3.053],[4.803,3.233],
      [reach-.43,3.422],[reach-.38,3.549],[3.823,3.662]],PINE);
    beam(g,[u,2.842,4.071],[u,3.451,reach-.696],.096,melon,0);
    panel(g,u,2.66,4.106,.321,.166,.322,.062,JADE);
    const z=reach-.913;
    cylinder(g,u,2.697,4.21,.053,.114,EDGE,8).rotation.x=Math.PI/2;
    pipe(g,[[u,3.869,4.131],[u,3.976,4.902],[u,4.047,z-.191],[u,4.016,z+.145],[u,3.901,z+.24]],.044,PINE);
    panel(g,x+end*1.059,3.366,z,1.822,.455,.09,.136,INSET);
    panel(g,x+end*1.059,3.346,z,1.701,.336,.053,.127,milk);
    for(let j=0;j<2;j++)
      hatch(g,x+end*(1.815+j*.232),3.723,reach-.016,.117,.118,.048,.037,melon).rotation.z=.51;
  }
  // Slim motor housing, sensor, a guide track and two parked glass
  // leaves. Behind the fixed shop panes, never across the walking lane.
  sheet(g,x,0,5.31,[[3.021,3.195],[3.121,3.084],[3.618,3.109],
    [3.718,3.297],[3.535,3.889],[3.026,3.756]],green);
  panel(g,x,3.057,3.376,5.157,.331,.075,.032,INSET);
  panel(g,x,3.01,3.349,.525,.239,.093,.067,STEEL);
  hatch(g,x,3.039,3.481,.294,.055,.039,.025,PINE);
  for(const z of [3.188,3.552]) box(g,x,.092,z,5.003,.035,.053,STEEL,0);
}

function stowed(g,panes,s,side) {
  const x=s*(side<0?2.733:10.612),z=3.229;
  for(const k of [-1,1]) {
    const u=x+1.219*k;
    box(g,u,1.592,z,.081,2.89,.129,JADE,0);
    box(g,u+k*.05,1.61,z,.026,2.785,.097,INSET,0);
  }
  panes.push(new THREE.PlaneGeometry(2.398,2.925).translate(x,1.609,z));
  for(const h of [.236,2.963]) box(g,x,h,z,2.424,.237,.115,PINE,0);
  for(const v of [-1,1]) {
    box(g,x,1.161,z+v*.029,2.443,.129,.026,PAD,0);
    box(g,x,1.049,z+v*.03,2.451,.032,.019,YARD.FLAX,0);
  }
}

// The lower baskets are nested, so only the first one's tapered shell
// and the rolled rims show. The upper return has open slats and handles.
function baskets(g,x,n,tone,grip) {
  const z=2.716;
  for(const a of [-1,1]) {
    const u=x+a*.414;
    for(const side of [-1,1]) {
      const v=z+side*.253;
      cylinder(g,u,.143,v,.088,.076,INSET,8).rotation.x=Math.PI/2;
      box(g,u,.221,v,.109,.116,.1,STEEL,0);
    }
  }
  panel(g,x,.269,z,1.183,.762,.102,.134,RIM);
  panel(g,x,.348,z,.934,.581,.436,.074,tone,-.082);
  for(let j=0;j<n;j++) {
    const k=.688+j*.088;
    panel(g,x,k,z,1.107,.688,.068,.095,tone);
    box(g,x,k+.045,z,1.019,.038,.591,PINE,0);
  }
  const base=.674+n*.088;
  for(const s of [-1,1]){
    for(let i=-4;i<=4;i++) {
      const rib=box(g,x+i*.102,base+.123,z+s*.281,.055,.041,.302,tone,0);
      rib.rotation.x=Math.PI/2-s*.193;
    }
    box(g,x+s*.477,base+.131,z,.049,.308,.611,tone,0).rotation.z=-s*.177;
    pipe(g,[[x+.438,base+.226,z+s*.324],[x+.413,base+.294,z+s*.358],
      [x+.263,base+.326,z+s*.365],[x-.328,base+.314,z+s*.366],
      [x-.455,base+.255,z+s*.324]],.025,grip);
    box(g,x,base+.258,z+s*.329,.946,.047,.091,tone,0);
    box(g,x+s*.499,base+.26,z,.101,.093,.693,tone,0);
  }
}

// Glazed barrel above the central market aisle. A deep leaded fan at
// the street end, lighter hoops over the ridge, gutters draining aft.
function arcade(g,green,milk,yellow) {
  const cz=-1.05, depth=11.02;
  const curve=(n,dr=0)=>[Math.cos(n)* (3.53+dr),6.855+Math.sin(n)*(2.907+dr)];
  const arc=dr=>Array.from({length:19},(_,k)=>curve(Math.PI*(18-k)/18,dr));
  const ribbon=(z,outer,inner,d,tone)=>
    pressing(g,0,0,z,[...arc(outer),...arc(inner).reverse()],d,tone);
  face(g,0,0,cz,RIGHT,()=>{
    standingSeam(g,0,0,depth,arc(0),GLASS,PLATE.wiredGlass);
    standingSeam(g,0,0,depth,arc(-.04).reverse(),PAD,PLATE.wiredGlass);
  });
  for(const z of [-6.448,3.542]) {
    panel(g,0,6.263,z,5.084,.342,.63,.067,PINE);
    box(g,0,6.417,z,4.936,.069,.391,yellow,0);
  }
  for(const s of [-1,1]){
    panel(g,2.957*s,6.251,cz,1.417,depth+.287,.676,.062,PINE);
    box(g,2.314*s,6.324,cz,.302,.127,depth,green,0);
    box(g,2.19*s,6.544,cz,.243,.066,depth,milk,0);
  }
  // Tie rods and a narrow interior fascia sit above the aisles.
  for(const z of [cz-3.65,cz,cz+3.65]){
    box(g,0,6.681,z,4.634,.088,.097,JADE,0);
    for(const s of [-1,1]){
      beam(g,[2.219*s,6.667,z],[.59*s,8.405,z],.092,milk,0);
      beam(g,[.64*s,6.683,z],[.64*s,9.684,z],.057,JADE,0);
    }
    hatch(g,0,6.622,z,1.617,.2,.154,.075,yellow);
    hatch(g,0,6.562,z,1.476,.147,.179,.051,PAD);
  }
  for(const x of [-3.58,3.58]){
    panel(g,x,6.84,cz,.325,depth+.172,.202,.05,green);
    panel(g,x,7.008,cz,.348,depth+.283,.104,.052,milk);
  }
  for(let j=-2;j<=2;j++) ribbon(cz+j*1.825,.091,-.116,.097,JADE);
  for(let k=3;k<18;k+=3) {
    const [x,y]=curve(Math.PI*k/18,.019);
    box(g,x,y,cz,.054,.093,depth+.019,milk,0).rotation.z=Math.atan2(y-6.855,x)-RIGHT;
  }
  for(const s of [-1,1]){
    const z=cz+s*depth/2;
    pressing(g,0,0,z,arc(.015),.127,JADE);
    pressing(g,0,0,z+s*.062,arc(-.082),.076,GLASS);
    ribbon(z,.159,-.188,.346,PINE);
    ribbon(z+s*.091,.108,-.011,.253,milk);
    for(let j=1;j<=7;j++) {
      const [x,y]=curve(Math.PI*j/8,-.149);
      beam(g,[x*.265,6.872+(y-6.855)*.302,z+s*.148],[x,y,z+s*.148],.092,milk,0);
    }
    const fan=arc(.002).map(([x,y])=>[x*.327,6.857+.381*(y-6.855)]);
    pressing(g,0,0,z+s*.188,fan,.149,PINE);
    pressing(g,0,0,z+s*.242,fan.map(([x,y])=>[x*.831,6.916+.804*(y-6.855)]),.093,yellow);
  }
}

export function marketEntry(g,panes,green,milk,melon,yellow) {
  arcade(g,green,milk,yellow);
  for(const s of [-1,1]) {
    canopy(g,s,green,milk,melon,yellow);
    for(const side of [-1,1]) stowed(g,panes,s,side);
  }
  baskets(g,-3.204,6,green,yellow);
  baskets(g,-1.957,3,yellow,INSET);
  baskets(g,3.093,8,green,yellow);
}
