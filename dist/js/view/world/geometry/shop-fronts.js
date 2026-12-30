// Roof plant, shop awnings and weather returns. The walkable aisles and
// machinery keep their original clearances and printed faces.
import * as THREE from "three";
import { mesh, box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { pipe, sheet, panel, plate, standingSeam } from "./citadel.js";
import { face, hatch, pressing, stud } from "./field-cladding.js";
import { print } from "./fortifications.js";
import { INSET, RIM, EDGE, SIGNAL, RIB, LAMP, STEEL, LID,
  FRAME, IVORY, GLASS, DEEP, PLATE, YARD, WARN } from "./factory-paint.js";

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
}

export function marketFront(g,green,milk,melon,yellow) {
  chilledRoof(g);
  coolerTrunk(g,milk);
  dock(g,-13.5,1.824,3.349,PINE,JADE);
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
    cornerReturn(g,s,green,melon,yellow);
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
    {
      const x=s*10.791;
      panel(g,x,3.995,4.664,2.151,.344,.066,.081,RIM);
      panel(g,x,3.965,4.664,1.816,.238,.041,.089,LAMP);
    }
    cylinder(g,s*6.64,4.568,4.498,.311,.071,STEEL,16);
    cylinder(g,s*6.64,5.021,4.533,.256,.093,INSET,16);
    box(g,s*6.64,4.817,4.184,.346,.47,.347,INSET,0);
    // Twin trim lines wrap past the alarm rather than dying at the corner.
    {
      const x=s*11.921;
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
  dock(g,rear,1.889,3.099,DEEP,FRAME);
  printShop(g,h,rear);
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
      // Over the east side the tower deck starts only 70 cm above
      // the eaves. Use a low extractor and leave the tall cowls west.
      if(s>0) {
        panel(g,x,h+.174,z,1.072,1.073,.266,.123,RIM);
        panel(g,x,h+.426,z,1.222,1.182,.153,.142,FRAME,.073);
        print(g,PLATE.louvre,x,h+.316,z+.544,.771,.196);
        continue;
      }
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
    if(s<0) for(const z of [mid-3.17,mid+3.17]) {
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
  for(let j=-3;j<=3;j++) hem.push([j*.097,3.014+.106*(j/3)**2]);
  pressing(g,x,0,3.081,[...hem,...hem.reverse().map(([u,v])=>[u,v+.022])],.016,SIGNAL);
  standingSeam(g,x,0,.591,[[1.919,3.78],[2.252,3.725],[2.629,3.602],[2.984,3.37],[3.096,3.25]],paint,PLATE.fabric);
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
  // The cold aisle plenum ducts into the three roof returns. Its bottom
  // lip overlaps the display rail and the risers reach the ceiling void.
  sheet(g,0,-12.488,21.353,[[-.081,4.177],[.513,4.011],[.722,4.394],
    [.622,4.693],[.24,4.834],[-.049,4.838]],STEEL);
  for(const x of [-6.23,-2.531,6.809]) {
    sheet(g,x,-12.138,1.433,[[-.366,4.691],[.25,4.677],[.37,4.883],[.37,5.803],
      [.628,6.043],[.724,6.401],[-.021,6.432],[-.365,5.722]],PINE);
    hatch(g,x,5.346,-11.743,1.232,.778,.078,.057,JADE);
    plate(g,x,5.341,-11.701,1.131,.706,0,STEEL,PLATE.iron);
    print(g,PLATE.louvre,x,5.346,-11.692,.972,.497);
    for(const s of [-1,1]) sheet(g,x+s*.657,-12.138,.079,[[.344,5.686],[.725,6.067],
      [.807,6.341],[.636,6.341],[.315,5.82]],STEEL);
  }
  for(const s of [-1,1]) {
    for(const z of [-10.11,-1.33]) face(g,11.846*s,0,z,-s*half,()=>{
      hatch(g,0,3.113,.014,2.52,.239,.236,.072,PINE);
      for(const t of [-1,1]) {
        hatch(g,t*.553,.432,.074,.979,.45,.05,.051,STEEL);
        plate(g,t*.553,.432,.104,.874,.363,0,LID,PLATE.iron);
        hatch(g,t*.503,1.171,.119,.86,.082,.052,.023,RIM);
        cylinder(g,t*1.065,2.933,.11,.055,.422,PINE,8);
        sheet(g,t*.212,.031,.056,[[-.026,2.613],[.094,2.612],[.149,3.139],[-.042,3.129]],STEEL);
      }
    });
    // Two curved guards follow the register end, clear of the printed snacks.
    for(const y of [.317,.989]){
      const geo=new THREE.TorusGeometry(.575,.029,4,12,Math.PI);
      geo.rotateZ(s<0?half:-half);
      mesh(geo,material(y<.4 ? STEEL : PINE),g,[s*1.845,y,1.34]).rotation.x=half;
    }
    face(g,s*2.389,0,1.34,s*half,()=>{
      // Hinged card reader on the end, facing the queue.
      sheet(g,0,0,.168,[[-.035,.701],[.126,.841],[.121,1.204],[-.029,1.263]],PINE);
      cylinder(g,0,1.177,.128,.066,.232,STEEL,9).rotation.z=half;
      const tilt=-.531;
      const key=(x,v,h,w,depth,paint)=>{
        const y=1.214+v*Math.cos(tilt)-depth*Math.sin(tilt);
        const z=.188+v*Math.sin(tilt)+depth*Math.cos(tilt);
        hatch(g,x,y,z,w,h,h>.3?.076:.012,.029,paint).rotation.x=tilt;
      };
      key(0,0,.368,.229,0,INSET);
      key(0,.07,.171,.197,.039,GLASS);
      key(0,.048,.02,.149,.047,JADE);
      for(let j=0;j<3;j++) for(let i=-1;i<=1;i++)
        key(i*.058,-.051-.039*j,.024,.044,.042,j===2&&i===1?SIGNAL:LID);
      key(0,-.163,.012,.113,.041,DEEP);
    });

  }
  // Exposed tracks carry the inner lamps alongside the door rails.
  for (const s of [-1,1]) {
    const x=11.679*s;
    box(g,x,4.579,-4.533,.573,.398,15.736,JADE,0);
    box(g,x-.191*s,4.439,-4.58,.277,.143,15.637,SIGNAL,0);
    for(let k=0;k<6;k++){
      const z=-10.8+k*2.556;
      box(g,x,4.867,z,.754,.115,.152,LID,0);
      cylinder(g,x-.21*s,5.557,z,.045,1.421,STEEL,7);
    }
  }
}

// A curved end cap joins the two enamel bands across the return at each
// entrance. The alarm lens remains clear between them. Form this lip in
// plan so the radius survives a view along the side of the shop.
function cornerReturn(g,s,green,mint,orange) {
  function wrap(y,h,depth,paint) {
    const base=5.301+.266*h, path=[[base,4.069],[base,depth],[11.748,depth]];
    const r=depth-3.177;
    for(let i=1;i<=7;i++) {
      const angle=i*half/7;
      path.push([11.748+r*Math.sin(angle),3.177+r*Math.cos(angle)]);
    }
    path.push([11.748+r,-12.554],[12.487-.171*h,-12.789-.263*h],[12.28-.15*h,3.147],[12.026-.084*h,3.951]);
    pressing(g,0,y-h*.5,h*.5,path.map(([x,z])=>[s*x,-z]),h,paint).rotation.x=-half;
  }
  wrap(5.334,.548,4.321,green);
  wrap(5.532,.092,4.411,mint);
  wrap(5.173,.074,4.39,orange);
  for(const x of [s*5.774,s*8.321,s*10.047,s*11.387]) {
    // Long tie rods above, shorter box-section brackets underneath.
    const toe=x+s*.108;
    beam(g,[x,5.917,4.342],[toe,4.376,5.253],.071,STEEL,0);
    hatch(g,x,5.922,4.363,.186,.283,.148,.069,PINE);
    stud(g,x,5.967,4.448,.048,LID);
  }
  face(g,12.51*s,0,-4.373,s*half,()=>{
    // Deepen the recess above the bays while preserving the window area.
    for(let j=-2;j<=2;j++) {
      const x=3.27*j;
      plate(g,x,5.789,.186,3.101,.403,0,JADE,PLATE.iron);
      sheet(g,x,.028,3.186,[[-.068,4.354],[.331,4.126],[.476,4.113],[.453,4.239],
        [.31,4.343],[-.044,4.481]],PINE);
      for(const u of [-1.379,1.379]) {
        const a=x+u;
        sheet(g,a,0,.071,[[-.071,3.923],[.391,4.166],[.293,4.212],[-.051,4.079]],STEEL);
      }
    }
  });
}

// Two banks of cold cases, one roof trunk. Bring the insulated pipes
// from their raised boots into it, then down behind the cases.
function coolerTrunk(g,milk) {
  for(const s of [-1,1]) {
    standingSeam(g,s*7.804,-4.75,8.644,[[-8.452,6.63],[-2.719,6.644],[8.211,6.628]],milk,PLATE.iron);
    const x=s*6.511;
    sheet(g,x,-7.361,6.642,[[-.631,6.602],[-.701,6.946],[-.531,7.075],[.609,7.069],[.762,6.851],[.719,6.608]],STEEL);
    standingSeam(g,x,-7.361,6.631,[[-.711,6.956],[-.531,7.089],[.619,7.081],[.769,6.854]],LID,PLATE.iron);
    for(const u of [-2.929,-1.174,.869,2.946]) {
      sheet(g,x+u,-7.359,.094,[[-.743,6.744],[-.736,6.983],[-.559,7.113],[.651,7.114],[.811,6.877],
        [.804,6.699],[.697,6.719],[.571,7.041],[-.598,7.044]],PINE);
    }
    for(const u of [-.476,.491]){
      pipe(g,[[x+u,6.821,-7.116],[x+u,6.783,-6.097],[x+u,6.885,-5.622],
        [x+u,6.81,-4.953],[x+u,6.628,-4.531]],.094,u<0?RIM:JADE);
    }
    // The low heat-exchanger skylight rises just above the side fascia.
    sheet(g,x,-2.412,5.583,[[-1.862,6.606],[-1.829,6.832],[-.661,7.211],[.661,7.227],
      [1.799,6.827],[1.822,6.593]],PINE);
    const arc=[[-1.781,6.867],[-.65,7.239],[.651,7.257],[1.781,6.852]];
    standingSeam(g,x,-2.412,5.496,arc,GLASS,PLATE.wiredGlass);
    for(let i=-3;i<=3;i++) sheet(g,x+.897*i,-2.412,.081,[...arc.map(([z,y])=>[z,y+.051]),
      [1.791,6.764],[.633,7.165],[-.62,7.162],[-1.777,6.756]],JADE);
    for(const u of [-1,1]){
      const a=s*(4.32+(u>0?4.883:0));
      // Rear splitters serve the condensers over the refrigerated wall.
      pipe(g,[[a-.377,2.578,-13.703],[a-.263,2.943,-13.763],
        [a+.278,3.052,-13.778],[a+.389,3.611,-13.559]],.102,STEEL);
      box(g,a,3.344,-13.544,3.41,.317,.166,RIM,0);
      plate(g,a,3.368,-13.631,3.118,.194,Math.PI,LID,PLATE.iron);
    }
  }
  for(const x of [-6.23,-2.531,6.809]) {
    const u=Math.abs(x)<3?x-.797:x;
    pipe(g,[[x,6.68,-8.551],[x,6.818,-8.372],[u,6.945,-8.13],[u,6.923,-7.702]],.136,INSET);
  }
}

// Sectional goods door. Hinges, bumper pads and both chevron seals are
// aligned with the physical delivery bay, never across the public doors.
function dock(g,rear,a,h,paint,trim) {
  face(g,0,0,rear,Math.PI,()=>{
    const span=a*2;
    for(let i=0;i<6;i++) {
      const y=(i+.5)*h/6;
      hatch(g,0,y,.207,span,h/6-.021,.103,.037,STEEL);
      for(const s of [-1,1]){
        const x=.478*s*a;
        hatch(g,x,y,.269,a-.123,h/6-.102,.047,.056,i===3?INSET:LID);
        if(i===3) hatch(g,x,y,.291,a-.237,h/6-.208,.025,.071,GLASS);
      }
    }
    for(const s of [-1,1]) {
      const x=s*(a+.051);
      pressing(g,x,0,.191,[[-.141,.088],[.133,.063],[.137,h+.04],[.074,h+.203],[-.129,h+.086]],.279,paint);
      box(g,x,h*.519,.341,.064,h*.929,.051,SIGNAL,0);
      hatch(g,x,.542,.39,.256,.939,.204,.071,INSET);
      for(const v of [.304,.779]) stud(g,x,v,.504,.04,STEEL);
      hatch(g,x,2.074,.367,.129,1.014,.026,.013,WARN);
      for(let i=1;i<=5;i++) {
        const y=i*h/6,u=x*.81;
        hatch(g,u,y,.319,.102,.18,.044,.021,RIM);
        cylinder(g,u,y,.348,.033,.143,STEEL,6).rotation.z=half;
      }
      sheet(g,x,0,.11,[[.092,h-.625],[.879,h+.096],[.606,h+.133],[.018,h-.362]],trim);
    }
    const hood=[[-.176,h+.473],[.383,h+.421],[.842,h+.261],[.994,h+.134],[.933,h+.023],[-.117,h+.148]];
    sheet(g,0,0,span+.789,hood,paint);
    standingSeam(g,0,0,span+.709,hood.slice(0,4).map(([z,y])=>[z,y+.016]),trim,PLATE.iron);
    panel(g,0,h+.056,.998,span+.746,.121,.149,.051,trim);
    panel(g,0,h+.046,.651,1.951,.137,.071,.051,EDGE);
  });
}

// The bundle slides through the receiving throat. Use an open arc in
// the first course of pipe at the feed height, not a solid disk.
export function intakeCollar(g,roof,z,height,paint) {
  const a=.481,b=1.162,r=y=>1.26-.075*y/height,arc=.831;
  cylinder(g,0,roof+a*.5,z,r(0),a,paint,12,r(a));
  cylinder(g,0,roof+(b+height)*.5,z,r(b),height-b,paint,12,r(height));
  const throat=new THREE.CylinderGeometry(r(b),r(a),b-a,12,1,true,arc,2*Math.PI-2*arc);
  mesh(throat,material(RIB),g,[0,roof+(a+b)*.5,z]);
  for(const s of [-1,1]) {
    hatch(g,.937*s,roof+.815,z+.913,.197,.791,.264,.063,STEEL);
    sheet(g,.873*s,z,.106,[[.92,.427+roof],[1.69,.396+roof],[1.239,1.233+roof],[.799,1.29+roof]],RIB);
  }
  panel(g,0,roof+1.136,z+1.109,2.211,.786,.202,.141,SIGNAL,.062);
}

export function liftTracks(g,x,run,top) {
  // The two undertray forks run at z=.52. Keep the race tangent to
  // their back faces throughout the side transfer and the return trip.
  for(const y of [4.17,top-.123]) {
    sheet(g,x+run*.5,0,run+.796,[[.128,y-.163],[.369,y-.133],[.474,y-.061],
      [.472,y+.029],[.401,y+.161],[.144,y+.173],[.071,y+.083]],STEEL);
    box(g,x+run*.5,y-.049,.486,run+.729,.069,.061,RIM,0);
    box(g,x+run*.5,y+.091,.437,run+.733,.049,.042,SIGNAL,0);
  }
  for(const s of [-1,1]) {
    const u=x+run+s*.32;
    for(const y of [4.17,8.27,18.86,23.16,29.93,top])
      cylinder(g,u,y,.351,.164,.264,RIB,10);
    for(const y of [9.303,19.783,24.22,30.993])
      beam(g,[u,y-.928,.294],[u-1.237,y,.129],.094,STEEL,0);
  }
}

// Break the pressure of the printing room away from the gallery above
// it. The outer louvres and shutter sit below the returning extraction
// duct, the masthead remains on its actual pair of reels.
function printShop(g,h,rear) {
  standingSeam(g,0,rear,15.66,[[.133,h+.014],[2.894,h+.031]],IVORY,PLATE.iron);
  panel(g,.731,h+.019,rear+1.411,1.623,1.151,.338,.155,DEEP,.111);
  for(const s of [-1,1]) {
    const x=s*4.838;
    pipe(g,[[-1.621,h+.551,rear+1.445+.319*s],[-.893,h+.515,rear+1.371+.344*s],
      [-.141,h+.453,rear+1.413+.361*s],[.327,h+.241,rear+1.514+.326*s]],.129,STEEL);
    for(const y of [h-.604,h-2.274]) {
      const u=x+s*.123;
      const side=[[-.092,-.271],[.281,-.24],[.539,-.033],[.312,.286],[-.098,.328]];
      pressing(g,u,y,3.286,side.map(([i,j])=>[s*i,j]),.237,DEEP);
      cylinder(g,u,y,3.421,.135,.061,EDGE,8).rotation.x=half;
      stud(g,u,y,3.476,.078,FRAME);
    }
    // Recessed windows in the return bays, shaded from the west.
    for(const u of [5.678,6.264,6.85,7.436]) {
      sheet(g,u*s,0,.088,[[2.312,4.496],[2.692,4.55],[2.813,5.962],
        [2.634,6.324],[2.34,6.339]],FRAME);
      box(g,s*u,5.312,2.721,.092,1.299,.058,SIGNAL,0).rotation.x=.083;
    }
    panel(g,s*6.561,4.567,2.559,2.479,.508,.105,.074,DEEP);
    sheet(g,s*6.572,0,2.618,[[2.188,6.324],[2.834,6.062],[2.91,6.206],[2.193,6.507]],DEEP);
    // A folded drip flashing across the back of the upper gallery.
    const a=s*5.411;
    hatch(g,a,5.384,rear-.156,.147,1.527,.218,.036,FRAME);
    const u=6*s+1;
    sheet(g,u,rear,1.532,[[.063,3.141],[-.385,2.946],[-.421,2.901],[-.439,3.037],[.099,3.247]],DEEP);
    face(g,-s*3.638,0,rear,Math.PI,()=>{
      hatch(g,0,1.745,.044,1.612,2.472,.167,.097,DEEP);
      hatch(g,0,1.736,.142,1.494,2.314,.071,.071,FRAME);
      plate(g,0,1.739,.183,1.351,2.142,0,IVORY);
      hatch(g,0,2.344,.195,1.116,.629,.07,.086,INSET);
      hatch(g,0,2.341,.227,1.017,.551,.054,.071,GLASS);
      hatch(g,0,1.463,.235,1.266,.133,.127,.051,STEEL);
      for(const v of [1.023,2.533]) cylinder(g,.672,v,.224,.053,.207,LID,8);
    });
    const ux=-8.106, z=-3+s*2.725;
    for(const y of [1.043,3.425])
      beam(g,[ux,y,z],[ux-.131,y+.359,z+s*.965],.081,FRAME,0);
    for(const u of [3.024,4.822]){
      const a=u*s;
      sheet(g,a,0,.094,[[1.986,2.859],[2.899,3.273],[2.853,3.401],[2.029,3.031]],DEEP);
      stud(g,a,3.162,2.787,.068,SIGNAL);
    }
  }
  sheet(g,0,rear,15.351,[[.107,4.724],[-.316,4.718],[-.472,4.676],[-.411,4.582],[.117,4.588]],FRAME);
}
