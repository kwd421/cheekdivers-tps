// Roof plant, shop awnings and weather returns. The walkable aisles and
// machinery keep their original clearances and printed faces.
import * as THREE from "three";
import { mesh, box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { pipe, sheet, panel } from "./citadel.js";
import { print } from "./fortifications.js";
import { INSET, RIM, EDGE, SIGNAL, RIB, LAMP, STEEL, LID,
  FRAME, IVORY, GLASS, DEEP, PLATE, YARD } from "./factory-paint.js";

const half=Math.PI/2;
const {PINE,JADE,CLAY}=YARD;

function condenser(g,x,y,z,paint) {
  for(const s of [-1,1]) box(g,x+s*.94,y+.086,z,.144,.202,1.775,RIM,0);
  panel(g,x,y+.167,z,3.133,1.623,.157,.219,paint);
  panel(g,x,y+.31,z,3.07,1.56,.851,.187,LID,.057);
  panel(g,x,y+1.119,z,3.02,1.493,.093,.147,STEEL);
  for(const s of [-1,1]) {
    print(g,PLATE.louvre,x,y+.722,z+s*.782,2.621,.729,s===1?0:Math.PI);
    print(g,PLATE.louvre,x+s*1.531,y+.723,z,1.084,.691,s*half);
    const u=x+s*.691;
    cylinder(g,u,y+1.241,z,.62,.111,INSET,24);
    mesh(new THREE.TorusGeometry(.589,.038,6,24),material(LID),g,[u,y+1.308,z]).rotation.x=half;
    for(let j=0;j<6;j++) {
      const a=j*Math.PI/3;
      box(g,u+.302*Math.cos(a),y+1.302,z+.302*Math.sin(a),.382,.016,.136,STEEL,0).rotation.y=.31-a;
    }
    cylinder(g,u,y+1.33,z,.142,.064,paint,12);
    // Guard struts seat against the central hub instead of crossing through it.
    for(let j=0;j<4;j++) {
      const a=half*(j+.5);
      box(g,u+.344*Math.cos(a),y+1.346,z-.344*Math.sin(a),.449,.023,.036,LID,0).rotation.y=a;
    }
  }
}

function drain(g,x,y,z,side) {
  pipe(g,[[x-side*.323,y+.091,z+.253],[x,y-.039,z+.018],[x,y-.415,z],
    [x,.482,z],[x,.281,z-.083],[x,.236,z-.241]],.098,STEEL);
  for(const h of [.68,y*.59,y-.53]) {
    cylinder(g,x,h,z,.124,.119,LID,10);
    box(g,x,h,z+.112,.38,.083,.157,RIM,0);
  }
}

// Rear bank cools the display cases below. The thick insulated return
// bends down through the raised boot, keeping the roof's fall uninterrupted.
function chilledRoof(g) {
  for(const x of [-6.23,-2.531,6.809]) {
    condenser(g,x,6.611,-10.611,PINE);
    for(const s of [-1,1]) {
      pipe(g,[[x+s*1.299,7.172,-9.878],[x+s*1.324,6.995,-9.516],[x+s*1.331,6.805,-9.203],
        [x+s*.991,6.752,-8.717],[x+s*.352,6.727,-8.608],[x+s*.197,6.616,-8.476]],s===1?.095:.065,s===1?RIB:STEEL);
    }
    panel(g,x,6.59,-8.478,.942,.688,.103,.124,JADE);
  }
  for(let k=-6;k<=6;k++) {
    const x=k*1.893;
    box(g,x,6.622,-4.705,.047,.056,17.051,LID,0);
  }
  for(const s of [-1,1]) {
    box(g,s*12.357,6.686,-4.701,.328,.251,17.373,PINE,0);
    box(g,s*12.359,6.845,-4.701,.418,.067,17.397,LID,0);
    box(g,s*12.58,5.43,-4.371,.217,1.951,16.771,PINE,0);
    box(g,s*12.734,6.067,-4.371,.202,.187,16.683,JADE,0);
    box(g,s*12.714,4.798,-4.371,.126,.069,16.654,SIGNAL,0);
    // Side transoms, cream mullion caps and an insulated baseboard.
    for(let k=0;k<=5;k++) {
      const z=2.247+(k-5)*3.27+1.581;
      box(g,s*12.561,2.257,z,.143,4.342,.151,PINE,0);
      box(g,s*12.653,1.824,z,.085,2.692,.069,LID,0);
    }
    box(g,s*12.57,.314,-4.321,.202,.681,16.613,STEEL,0);
    drain(g,s*11.798,6.617,-13.644,s);
    for(let j=0;j<2;j++) {
      const x=s*(4.321+4.883*j);
      panel(g,x,.238,-13.538,3.26,.244,2.16,.101,RIB);
      for(let k=0;k<2;k++) print(g,PLATE.louvre,x,1.337+k*.789-.326,-13.677,2.821,.714,Math.PI);
      sheet(g,x,-13.5,3.533,[[-.371,2.414],[-.341,2.542],[.068,2.683],[.063,2.437]],STEEL);
    }
  }
  panel(g,0,6.575,-13.323,25.234,.457,.216,.198,JADE);
  // A sunshade and a band of clerestories above the loading ramp.
  panel(g,0,3.881,-13.504,24.303,.423,.127,.083,JADE);
  for(let j=-3;j<=3;j++) {
    const x=j*3.298;
    box(g,x,4.966,-13.545,3.189,1.479,.132,PINE,0);
    for(const s of [-1,1]) box(g,x+.77*s,4.952,-13.644,1.484,1.248,.073,GLASS,0);
    box(g,x,5.143,-13.692,3.125,.059,.097,LID,0);
  }
  panel(g,0,5.868,-13.521,24.073,.787,.253,.153,PINE,.128);
  // Shutter and compression seals below the service canopy.
  panel(g,0,-.021,-13.478,4.066,.311,3.644,.12,RIB);
  for(let k=0;k<14;k++) box(g,0,.15+k*.233,-13.661,3.614,.221,.072,k%3?LID:EDGE,0);
  for(const x of [-1.94,1.94]) box(g,x,1.815,-13.743,.091,3.517,.151,SIGNAL,0);
  sheet(g,0,-13.352,4.286,[[-.649,3.433],[-.649,3.564],[-.552,3.655],[.089,3.796],[.076,3.478]],PINE);
}

export function marketFront(g,green,milk,melon,yellow) {
  chilledRoof(g);
  // Continuous rolled fascia. White lower return and thin inlaid dividers
  // bend with the leading edge; retain a recess for the illuminated sign.
  sheet(g,0,0,25.094,[[3.436,4.177],[3.399,6.489],[3.604,6.761],[4.164,6.782],
    [4.349,6.611],[4.413,6.486],[4.363,5.923],[4.206,5.773],[4.177,4.55],
    [4.317,4.391],[4.199,4.198]],green);
  sheet(g,0,0,25.251,[[3.631,6.79],[4.198,6.813],[4.405,6.625],[4.448,6.507],
    [4.454,6.445],[4.265,6.426],[3.679,6.675]],PINE);
  sheet(g,0,0,25.202,[[4.21,6.381],[4.465,6.433],[4.439,6.213],[4.194,6.143]],melon);
  for(const s of [-1,1]) {
    const u=s*8.99;
    sheet(g,u,0,7.164,[[3.801,4.402],[4.311,4.697],[5.31,4.394],[5.473,4.247],[5.458,4.016],
      [5.286,3.951],[5.105,4.021],[3.867,4.083]],PINE);
    sheet(g,u,0,7.063,[[4.379,4.697],[5.318,4.416],[5.506,4.222],[5.483,4.143],[5.272,4.279],[4.319,4.578]],green);
    sheet(g,u,0,6.972,[[5.328,4.112],[5.504,4.176],[5.47,4.019],[5.282,3.932],[5.27,4.016]],milk);
    panel(g,u,4.082,5.474,7.113,.108,.069,.048,yellow);
    for(let j=-3;j<=3;j++){
      const x=u+j*.919;
      sheet(g,x,0,.047,[[4.321,4.742],[5.355,4.439],[5.515,4.25],[5.42,4.267],[5.261,4.35],[4.297,4.618]],JADE);
      box(g,x,5.24,4.193,.049,.872,.061,PINE,0);
    }
    // Lights over the walk-through bays. The alarm lenses at y=4.8
    // stay exposed; the surrounding rubber cups remain when quiet.
    for(const x of [s*6.64,s*10.791]) {
      panel(g,x,3.995,4.664,2.151,.344,.066,.081,RIM);
      panel(g,x,3.965,4.664,1.816,.238,.041,.089,LAMP);
    }
    cylinder(g,s*6.64,4.568,4.498,.311,.071,STEEL,16);
    cylinder(g,s*6.64,5.021,4.533,.256,.093,INSET,16);
    box(g,s*6.64,4.817,4.184,.346,.47,.347,INSET,0);
    box(g,u,5.387,4.226,6.636,.086,.099,melon,0);
    box(g,u,5.143,4.228,5.722,.052,.085,yellow,0);
    for(const x of [s*9.302,s*11.921]) {
      beam(g,[x,3.534,3.981],[x,4.079,4.989],.117,JADE,0);
      box(g,x,3.653,4.008,.263,.353,.211,green,0);
    }
    for (const x of [s*4.026,s*9.318]) {
      panel(g,x,-.036,3.759,.341,.757,.421,.088,PINE,.04);
      box(g,x,2.294,4.014,.304,3.825,.134,green,0);
    }
    box(g,s*5.409,5.673,4.788,.278,2.927,.445,PINE,.111);
    for(let k=-2;k<=2;k++) cylinder(g,s*5.416,5.675+k*.55,5.025,.057,.073,milk,10).rotation.x=half;
    // Refrigeration return above the aisle, half a metre behind the door.
    box(g,s*6.616,5.079,3.357,4.679,.7,.199,STEEL,0);
    print(g,PLATE.louvre,s*6.61,5.096,3.233,4.544,.611,Math.PI);
  }
  sheet(g,0,0,10.861,[[3.938,4.304],[5.175,4.163],[5.393,4.086],[5.398,3.953],
    [5.017,3.942],[4.938,4.036],[3.885,4.084]],INSET);
  panel(g,0,7.102,4.389,11.118,1.546,.27,.382,PINE,.111);
  panel(g,0,7.31,4.402,10.93,1.217,.106,.224,melon,.093);
}

// Lapped rooflights pick up the sky along the sawtooth. The raised rear
// seam leaves room below for the press exhaust and condenser return.
export function pressRoof(g,w,d,h,rear) {
  const mid=rear+d*.5;
  panel(g,0,h-.32,mid,w+.53,d+.507,.286,.311,DEEP,.049);
  panel(g,0,h-.173,mid,w+.581,d+.542,.092,.335,SIGNAL);
  for(let k=-1;k<=1;k++) {
    const z=mid+1.567+k*1.949;
    sheet(g,0,z,11.316,[[-.878,h-.052],[-.716,h+.947],[-.503,h+1.082],[.873,h+.103],[.877,h-.086]],FRAME);
    sheet(g,0,z,11.257,[[-.542,h+1.063],[.767,h+.135],[.864,h+.172],[-.552,h+1.183]],GLASS);
    box(g,0,h+1.121,z-.577,11.414,.106,.291,DEEP,0);
    for(let j=-4;j<=4;j++)
      sheet(g,j*1.39,z,.094,[[-.638,h+1.184],[.847,h+.19],[.863,h+.052],[-.591,h+.981]],EDGE);
  }
  condenser(g,-3.032,h-.011,rear+1.425,FRAME);
  for(const s of [-1,1]) {
    drain(g,s*(w*.5-.391),h,rear-.167,s);
    const x=s*(w*.5-1.37);
    for(const z of [mid-2.29,mid+2.99]) {
      panel(g,x,h-.059,z,1.235,1.235,.253,.151,STEEL);
      cylinder(g,x,h+.532,z,.419,.789,RIB,16,.354);
      cylinder(g,x,h+.869,z,.48,.128,SIGNAL,16);
      cylinder(g,x,h+.998,z,.436,.182,INSET,16);
      cylinder(g,x,h+1.177,z,.667,.247,CLAY,16,.17);
      cylinder(g,x,h+1.043,z,.666,.053,DEEP,16);
    }
    pipe(g,[[x,h+.319,mid-2.29],[x,h+.277,mid-.762],[x,h+.287,mid+2.446],[x,h+.391,mid+2.99]],.121,LID);
    panel(g,x,3.514,2.599,2.934,1.496,.196,.274,DEEP);
    panel(g,x,3.694,2.544,3.029,1.616,.062,.313,IVORY);
    panel(g,x,3.734,2.518,2.87,1.497,.156,.301,FRAME,.177);
    for(const t of [-1,1]) {
      beam(g,[x+t*.978,2.966,2.474],[x+t*.978,3.548,3.199],.077,STEEL,0);
      cylinder(g,x+t*.83,3.49,2.982,.137,.059,LAMP,10);
      box(g,x+t*1.116,1.011,2.531,.086,.661,.072,SIGNAL,0);
    }
    pipe(g,[[s*4.831,6.701,2.453],[s*5.186,6.379,2.572],[s*5.315,5.453,2.618],[s*5.639,4.414,2.548]],.054,STEEL);
    box(g,s*3.914,3.178,rear-.146,1.33,.134,.368,RIB,0);
    box(g,s*3.914,3.107,rear-.188,1.17,.055,.217,LAMP,0);
    for(const z of [mid-3.17,mid+3.17]) {
      beam(g,[s*(w/2),3.141,z-.531],[s*(w/2+.607),3.72,z-.531],.087,STEEL,0);
      beam(g,[s*(w/2),3.141,z+.531],[s*(w/2+.607),3.72,z+.531],.087,STEEL,0);
      panel(g,s*(w/2+.135),3.704,z,.956,2.261,.164,.171,DEEP);
    }
  }
}

// The leading scallop is continuous with each stripe's rolled seam.
export function canopy(g,i,paint) {
  const x=i*.6;
  sheet(g,x,0,.5998,[[1.898,3.772],[2.247,3.714],[2.621,3.59],[2.973,3.359],
    [3.083,3.242],[3.046,3.192],[2.962,3.248],[2.563,3.523],[2.214,3.625],[1.893,3.705]],paint);
  const flap=new THREE.Shape();
  flap.moveTo(-.299,3.257);
  flap.lineTo(.299,3.257);
  flap.lineTo(.299,3.127);
  flap.bezierCurveTo(.283,2.968,-.283,2.968,-.299,3.127);
  flap.closePath();
  mesh(new THREE.ExtrudeGeometry(flap,{depth:.047,bevelEnabled:false,curveSegments:6}),material(paint),g,[x,0,3.031]);
  const hem=[];
  for(let j=-3;j<=3;j++) hem.push([x+j*.097,3.028+.106*(j/3)**2,3.081]);
  pipe(g,hem,.011,SIGNAL);
}

export function displayRail(g) {
  sheet(g,0,-12.08,21.661,[[-.388,3.376],[.24,3.992],[.83,4.137],[1.091,4.001],
    [1.129,3.877],[.923,3.671],[.521,3.458],[.173,3.267],[-.391,3.209]],PINE);
  for(let j=-3;j<=3;j++) {
    const x=j*2.948;
    print(g,PLATE.louvre,x,3.756,-10.944,2.662,.331);
    box(g,x,3.583,-11.144,2.817,.052,.129,SIGNAL,0);
    for(const s of [-1,1]) box(g,x+s*1.349,3.753,-11.058,.083,.539,.18,JADE,0);
  }
  // Exposed tracks and returns break up the otherwise bare high wall.
  for (const s of [-1,1]) {
    const x=11.679*s;
    box(g,x,4.579,-4.533,.573,.398,15.736,JADE,0);
    box(g,x-.191*s,4.439,-4.58,.277,.143,15.637,SIGNAL,0);
    for(let k=0;k<6;k++){
      const z=-10.8+k*2.556;
      box(g,x,4.867,z,.754,.115,.152,LID,0);
      cylinder(g,x-.21*s,5.373,z,.045,1.057,STEEL,7);
    }
  }
}
