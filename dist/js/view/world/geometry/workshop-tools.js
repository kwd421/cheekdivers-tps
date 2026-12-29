// Stationary castings are baked into the parent machine. Moving fittings
// travel with their own existing shaft, dish or toothed rack.
import * as THREE from "three";
import { mesh, box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { pipe, sheet, panel } from "./citadel.js";
import { print } from "./fortifications.js";
import { INSET, RIM, EDGE, SIGNAL, COIL, RIB, LAMP, STEEL, BLUE, LID, TIP,
  FRAME, IVORY, DEEP, PLATE, YARD } from "./factory-paint.js";

const half=Math.PI/2;
const polygon=points=>new THREE.Shape(points.map(([x,y])=>new THREE.Vector2(x,y)));

function casting(g,path,x,y,z,d,paint) {
  const shape=new THREE.ExtrudeGeometry(path,{depth:d,bevelEnabled:false,curveSegments:4});
  return mesh(shape,material(paint),g,[x,y,z-d/2]);
}

function collar(g,x,y,z,r,paint,bolt=true) {
  cylinder(g,x,y,z,r,.076,paint,20).rotation.x=half;
  mesh(new THREE.TorusGeometry(.836*r,.088*r,5,20),material(STEEL),g,[x,y,z+.041]);
  if (bolt) {
    cylinder(g,x,y,z+.062,.46*r,.088,INSET,14).rotation.x=half;
    cylinder(g,x,y,z+.116,.346*r,.056,SIGNAL,6).rotation.x=half;
  }
}

// Two pierced webs, a rolled lower flange with cable slots and a central
// brake. The underside of both runners stays above the tool's home stop.
export function gantry(g) {
  const shape=polygon([[-5.48,5.026],[-5.48,5.351],[-5.28,5.543],[-2.493,5.606],
    [-2.178,5.808],[2.178,5.808],[2.493,5.606],[5.28,5.543],[5.48,5.351],[5.48,5.026]]);
  for(const sign of [-1,1]) {
    for(const [x,w,h] of [[1.19,.623,.424],[3.071,.585,.273],[4.479,.561,.236]]) {
      const a=sign*x, y=5.196, cutout=polygon([[a-w,y+.08],[a-w+.069,y],[a+w-.155,y],
        [a+w,y+.113],[a+w,y+h-.068],[a+w-.079,y+h],[a-w+.252,y+h]]);
      shape.holes.push(cutout);
    }
  }
  for(const z of [.383,1.361]) {
    casting(g,shape,0,0,z,.144,COIL);
    box(g,0,5.041,z,10.99,.161,.227,RIB,0);
    box(g,0,5.066,z,10.826,.056,.247,SIGNAL,0);
  }
  panel(g,0,5.774,.872,4.45,1.259,.106,.109,BLUE,.047);
  for(const sign of [-1,1]) {
    const x=sign*2;
    panel(g,x,5.147,.87,.285,1.194,.65,.068,BLUE);
    for(const a of [x,sign*3.793,sign*5.289]) {
      cylinder(g,a,5.324,.87,.065,1.218,STEEL,8).rotation.x=half;
      cylinder(g,a,5.324,1.492,.069,.046,SIGNAL,6).rotation.x=half;
    }
    const beamCap=box(g,sign*3.889,5.574,.874,2.889,.086,1.248,BLUE,0);
    beamCap.rotation.z=-sign*.0217;
    beam(g,[sign*5.343,4.21,.21],[sign*4.487,5.01,.41],.154,COIL,0);
    // Oil feed on the back of the runners, clear of the moving saddle.
    pipe(g,[[x,.749,-.449],[x+.36*sign,1.022,-.506],[x+.378*sign,1.511,-.49],
      [x+.378*sign,4.105,-.49],[x+.291*sign,4.496,-.396],[x,4.715,-.374]],.047,RIB);
    for(const y of [1.184,2.32,4.192]) {
      box(g,x+.273*sign,y,-.481,.26,.049,.113,STEEL,0);
      cylinder(g,x+.373*sign,y,-.49,.069,.086,SIGNAL,8);
    }
    for(const k of [-1,1]) {
      const a=sign*4.8+.329*k;
      collar(g,a,5.178,.493,.157,INSET);
      box(g,a,5.293,.341,.116,.347,.186,STEEL,0);
    }
    beam(g,[sign*5.34,2.19,.197],[sign*5.12,1.518,-.219],.11,STEEL,0);
    print(g,PLATE.louvre,sign*2.319,.461,.793,.962,.366,sign*half);
  }
  collar(g,0,5.435,1.468,.441,RIB);
  for(let k=0;k<8;k++) {
    const a=k*Math.PI/4;
    box(g,.284*Math.sin(a),5.435+.284*Math.cos(a),1.535,.047,.109,.041,SIGNAL,0).rotation.z=-a;
  }
}

// Eccentric bearing plates leave the nip visible. The backing peels off
// the take-up roll where the actual foil starts moving at z=.413.
export function gildingBed(g,x,wood) {
  const side=Math.sign(x);
  panel(g,x,-.03,0,1.55,1.65,.322,.232,INSET,.06);
  panel(g,x,.291,0,1.465,1.489,.242,.186,BLUE,.076);
  sheet(g,x,0,1.242,[[-.641,.485],[-.595,1.147],[-.422,1.398],[-.154,1.54],[.161,1.457],[.034,.468]],COIL);
  sheet(g,x,0,1.334,[[.326,.485],[.642,.464],[.652,.539],[.483,.657],[.167,.664]],STEEL);
  sheet(g,x,0,.973,[[.275,.627],[.346,.549],[.385,.692],[.385,1.586],[.345,1.715],
    [.199,1.744],[.123,1.699],[.301,1.601],[.318,.68]],wood);
  for (const sign of [-1,1]) {
    const u=x+sign*.609;
    sheet(g,u,0,.177,[[-.61,.52],[-.462,1.237],[-.137,1.686],[.076,1.838],[.292,1.834],
      [.453,1.705],[.476,1.584],[.39,1.32],[.443,.764],[.349,.529]],LID);
    for(const y of [.72,1.57]) {
      cylinder(g,u,y,.21,.24,.192,BLUE,16).rotation.z=half;
      cylinder(g,x+sign*.727,y,.21,.177,.054,INSET,16).rotation.z=half;
      cylinder(g,x+sign*.762,y,.21,.103,.067,SIGNAL,6).rotation.z=half;
      cylinder(g,x+sign*.499,y,.21,.181,.055,STEEL,16).rotation.z=half;
    }
    // Keepers, three matching graduation marks and a stop at each end.
    cylinder(g,u,1.144,.456,.034,.616,STEEL,8);
    for (const y of [.828,1.104,1.38]) {
      box(g,u,y,.493,.127,.038,.04,INSET,0);
      box(g,u-sign*.041,y,.519,.059,.024,.016,SIGNAL,0);
    }
    for (const y of [.671,1.631]) collar(g,u,y,.451,.111,COIL);
    box(g,u,.475,.417,.221,.193,.307,COIL,.032);
  }
  pipe(g,[[x+.631*side,.82,-.278],[x+.748*side,.997,-.355],[x+.668*side,1.462,-.326],
    [x+.528*side,1.668,-.124],[x+.53*side,1.676,.215]],.038,RIB);
  for(const y of [.72,1.57]) cylinder(g,x,y,.21,.171,1.477,INSET,20).rotation.z=half;
  // Embossed stalk and two leaves on the idle platen. The incoming
  // animated sheet covers the crest as soon as the operator polishes it.
  const leaf=polygon([[.001,.015],[.031,.201],[.211,.331],[.245,.222],[.161,.079]]);
  for(const sign of [-1,1]) {
    const m=casting(g,leaf,x,1.018,.397,.012,YARD.CREAM);
    if(sign<0) m.geometry.rotateY(Math.PI);
    beam(g,[x+.011*sign,1.054,.404],[x+.177*sign,1.247,.404],.015,wood,0);
    for(const y of [.835,1.468]) {
      box(g,x+.216*sign,y,.393,.343,.019,.019,SIGNAL,0);
      cylinder(g,x+.42*sign,y,.391,.026,.024,STEEL,6).rotation.x=half;
    }
    for(const y of [.724,1.57]) cylinder(g,x+.447*sign,y,.207,.19,.042,INSET,18).rotation.z=half;
    cylinder(g,x+sign*.462,.599,.499,.014,.067,RIM,6);
    box(g,x+.395*sign,1.158,.394,.019,.471,.017,SIGNAL,0);
  }
  cylinder(g,x,1.056,.393,.013,.346,YARD.CREAM,7);
  print(g,PLATE.louvre,x,.85,-.653,.918,.379,Math.PI);
}

// A corrugated rear spider with each rib following the actual parabola.
// The front stays open between the original three feed struts.
export function receiverBed(fixed,head,x) {
  const side=Math.sign(x);
  panel(fixed,x,-.04,0,1.64,1.64,.473,.253,INSET,.109);
  panel(fixed,x,.371,0,1.47,1.463,.887,.174,COIL,.054);
  panel(fixed,x,1.239,0,1.399,1.422,.202,.161,BLUE,.084);
  cylinder(fixed,x,1.451,0,.677,.087,RIM,20);
  // Bushed sector and pitch adjuster immediately behind the handwheel.
  const cheek=polygon([[-.294,.526],[.294,.526],[.342,1.058],[.207,1.357],
    [0,1.415],[-.207,1.357],[-.342,1.058]]);
  casting(fixed,cheek,x,0,.689,.086,STEEL);
  for(const s of [-1,1]) {
    const u=x+s*.319;
    for(const y of [.569,1.17]) cylinder(fixed,x+s*.221,y,.746,.038,.051,SIGNAL,6).rotation.x=half;
    for(let k=0;k<5;k++) box(fixed,u,.706+k*.106,.744,.068,.031,.027,LID,0);
    print(fixed,PLATE.louvre,x+s*.726,.863,0,.842,.504,s*half);
    beam(fixed,[x+s*.471,1.437,0],[x+s*.163,2.069,.133],.113,STEEL,0);
  }
  pipe(fixed,[[x+.17*side,2.396,.09],[x+.406*side,2.126,.117],[x+.44*side,1.818,.222],
    [x+.266*side,1.553,.35]],.044,INSET);
  for(let k=0;k<10;k++) {
    const a=k*Math.PI/5, c=Math.cos(a), s=Math.sin(a);
    const web=polygon([[.172,-.161],[.184,-.025],[.405,-.014],[.728,.162],[.991,.389],
      [.992,.302],[.718,.061],[.391,-.119]]);
    const rib=casting(head,web,-.025*s,0,-.025*c,.05,k%2 ? LID : STEEL);
    rib.rotation.y=a;
    cylinder(head,.96*c,.337,-.96*s,.036,.079,COIL,6);
  }
  for(const [y,r,w,c] of [[-.111,.269,.133,COIL],[-.192,.276,.065,SIGNAL],
    [-.24,.19,.071,STEEL],[.98,.124,.051,COIL],[1.122,.182,.036,LID]]) cylinder(head,0,y,0,r,w,c,20);
  for(const [y,r] of [[.059,.671],[-.133,.33]]) {
    mesh(new THREE.TorusGeometry(r,.025,5,30),material(RIB),head,[0,y,0]).rotation.x=half;
  }
  pipe(head,[[0,-.047,-.257],[.119,.046,-.57],[.342,.24,-.803],[.411,.498,-.798],
    [.231,.75,-.512],[0,.936,-.104]],.019,INSET);
}

export function relayBackplane(g) {
  sheet(g,0,1.928,3.187,[[-.173,4.06],[.344,3.97],[.431,3.903],[.407,4.014],[-.173,4.142]],RIB);
  for(const s of [-1,1]) {
    // Rubber grommets carry the two separate signal returns to the meters.
    pipe(g,[[s*1.315,3.083,1.981],[s*1.291,2.801,2.068],[s*1.12,2.617,2.133],
      [s*1.067,2.273,2.14],[s*1.011,1.884,2.083]],.049,RIB);
    for(const y of [2.01,2.336,2.746]) cylinder(g,s*(y>2.6 ? 1.246 : 1.058),y,2.119,.069,.086,LID,8);
    mesh(new THREE.TorusGeometry(.412,.016,5,24),material(SIGNAL),g,[s*.949,3.507,2.097]);
    const a=s*.77;
    box(g,a,.951,2.292,.272,.51,.148,INSET,.04);
    print(g,PLATE.level,a,.965,2.368,.236,.409);
    for(let i=0;i<4;i++) cylinder(g,s*(.526+i*.096),1.136,2.437,.032,.103,i===0?TIP:STEEL,10);
    panel(g,s*.767,1.056,2.335,.512,.216,.068,.046,COIL);
  }
}

export function breakerBox(g,z) {
  sheet(g,0,z,1.282,[[-.051,1.953],[.491,1.872],[.635,1.787],[.604,1.733],[.47,1.785],[-.087,1.86]],RIB);
  for(const s of [-1,1]) {
    pipe(g,[[s*.324,.4,z+.17],[s*.41,.181,z+.219],[s*.682,.19,z+.174],
      [s*.767,.409,z+.128],[s*.766,1.243,z+.128],[s*.81,1.429,z-.012]],.044,INSET);
    for (const y of [.55,1.123]) cylinder(g,s*.766,y,z+.128,.066,.066,STEEL,8);
    for (const y of [.816,1.54]) cylinder(g,s*.497,y,z+.46,.056,.163,SIGNAL,8);
    box(g,s*.494,1.168,z+.448,.093,.26,.142,COIL,.018);
  }
}

// Ink reservoirs kept outside the width of the web and a shielding lip
// behind each selector. The shafts, flanges and pins rotate as a unit.
export function inkTrain(g,shaft) {
  for(const s of [-1,1]) {
    const x=s*3.85, colour=s<0 ? COIL : FRAME;
    panel(g,x,.291,2.037,1.586,.935,1.153,.147,colour,.092);
    panel(g,x,1.422,2.023,1.492,.953,.207,.135,STEEL);
    for(const k of [-1,1]) {
      const at=x+k*.596;
      box(g,at,.993,2.481,.142,.83,.118,RIB,.024);
      for(const y of [.646,1.302]) cylinder(g,at,y,2.554,.047,.067,SIGNAL,6).rotation.x=half;
      for(let j=0;j<5;j++) box(g,at,.838+j*.082,2.548,.092,.032,.046,LID,0);
    }
    for(const a of [-.249,0,.249]) {
      cylinder(g,x+a,.632,2.544,.078,.043,STEEL,16).rotation.x=half;
      cylinder(g,x+a,.632,2.574,.043,.022,IVORY,8).rotation.x=half;
    }
    const u=s*2.868;
    for(const [y,r,h,c] of [[1.943,.145,.252,RIB],[2.382,.12,.749,INSET],
      [2.748,.149,.092,STEEL],[2.826,.108,.07,s===1 ? BLUE : TIP]]) cylinder(g,u,y,2.083,r,h,c,12);
    print(g,PLATE.level,u,2.36,2.214,.128,.476);
    pipe(g,[[u,1.932,2.084],[s*2.911,1.701,2.121],[s*2.809,1.58,2.142],
      [s*2.597,1.543,2.083],[s*2.596,1.448,1.93]],.036,INSET);
    for(const y of [1.906,2.672]) {
      mesh(new THREE.TorusGeometry(.344,.019,6,21),material(SIGNAL),g,[s*1.96,y,2.079]);
    }
    for (const j of [.86,1.784,2.314]) {
      cylinder(shaft,s*j,0,0,.213,.082,RIB,18).rotation.z=half;
      cylinder(shaft,s*(j+.047),0,0,.209,.029,EDGE,18).rotation.z=half;
    }
    for (let k=0;k<12;k++) {
      const t=k*Math.PI/6;
      box(shaft,s*2.336,.221*Math.cos(t),.221*Math.sin(t),.115,.067,.06,STEEL,0).rotation.x=t;
    }
    pipe(g,[[s*1.671,.444,2.14],[s*1.875,.373,2.216],[s*1.956,.641,2.246],
      [s*1.929,1.001,2.23],[s*1.713,1.236,2.155]],.04,RIB);
    box(g,s*1.339,1.713,2.439,.814,.117,.289,COIL,.052);
    for(let k=0;k<4;k++) box(g,s*(1.108+k*.157),1.731,2.582,.104,.034,.016,k===1?LAMP:SIGNAL,0);
  }
}

// The toothed rods move with the panel; guides, bearings and the
// transfer shaft stay on the lintel. Leave the eight-stop lift free.
export function sluiceWinch(g,gate,x,z,h,handle) {
  const top=2.41+h;
  sheet(g,x,z,4.204,[[-.283,top+.192],[-.314,top+.261],[-.121,top+.308],[.256,top+.272],
    [.39,top+.224],[.373,top+.181],[.163,top+.222],[-.155,top+.244]],COIL);
  cylinder(g,x,top,z+.302,.065,3.32,STEEL,10).rotation.z=half;
  for(const s of [-1,1]) {
    const a=x+s*1.516;
    collar(g,a,top,z+.299,.214,RIB);
    for(const y of [2.113,2.262,2.411]) box(g,a,h+y,z+.174,.281,.064,.082,SIGNAL,0);
    for(let k=0;k<7;k++) box(gate,s*1.52,2.017+k*.086,.066,.116,.028,.046,LID,0);
    for(const y of [.183,.401]) {
      const b=x+s*1.846;
      box(g,b,y,z+.311,.415,.108,.077,BLUE,0);
      for(const t of [-1,1]) cylinder(g,b+t*.123,y,z+.358,.037,.036,STEEL,6).rotation.x=half;
    }
    const plate=polygon([[-.097,.174],[.097,.174],[.063,.783],[.041,1.527],
      [.127,1.822],[-.083,1.822],[-.042,1.255]]);
    casting(gate,plate,s*1.462,0,.101,.043,RIB);
    for(let k=0;k<4;k++) cylinder(gate,s*1.462,.299+k*.427,.14,.028,.039,LID,6).rotation.x=half;
  }
  const side=Math.sign(handle-x);
  // The back chain runs through a guard, from the large gear up along
  // the guide. The wheel itself must keep its full travel in front.
  const u=handle+side*.319;
  pipe(g,[[handle,1.068,z+.229],[u,1.231,z+.307],[u,top-.275,z+.32],
    [u-.114*side,top-.056,z+.324],[u-.258*side,top,z+.299]],.051,RIB);
  for(let i=0;i<5;i++) cylinder(g,u,1.47+.147*i,z+.324,.066,.054,LID,8);
  collar(g,handle,1.098,z+.324,.318,INSET,false);
}

export function paddleCollars(g) {
  for(const sign of [-1,1]) {
    const z=sign*.802;
    mesh(new THREE.TorusGeometry(2.594,.053,5,32),material(INSET),g,[0,0,z]);
    mesh(new THREE.TorusGeometry(1.976,.069,5,32),material("#8f6042"),g,[0,0,z*.931]);
  }
  for(let k=0;k<16;k++) {
    const a=k*Math.PI/8, ca=Math.cos(a), sa=Math.sin(a);
    const bucket=polygon([[2.741,-.089],[2.881,-.064],[2.791,.287],[2.681,.391],[2.563,.394],
      [2.685,.299],[2.747,.135]]);
    casting(g,bucket,0,0,0,1.53,"#8f6042").rotation.z=a;
    box(g,2.784*ca-.285*sa,2.784*sa+.285*ca,0,.059,.068,1.553,STEEL,0).rotation.z=a+.384;
    if(k%4===0) collar(g,.397*ca,.397*sa,.911,.081,STEEL,false);
  }
}

export function powerHouse(g,feed) {
  // Stone courses on the damp side of the race. Shallow battered returns
  // come up over the cast lip; the wheel clears them on the front.
  for(let j=0;j<2;j++) for(let k=-3;k<=3;k++) {
    const x=k*.741+(j===0?.093:0);
    for(const s of [-1,1]) panel(g,x,.021+j*.278,s*1.845-.47,.718,.142,.263,.048,
      (j+2*k)%3 ? YARD.STONE : IVORY,.013);
  }
  for(const s of [-1,1]) {
    // Folded rainwater channels, swan neck and drain shoe.
    pipe(g,[[s*2.706,3.207,1.661],[s*2.761,3.119,.391],[s*2.76,3.1,-2.267],
      [s*2.669,2.947,-2.432],[s*2.347,2.641,-2.492],[s*2.297,.436,-2.492],
      [s*2.268,.122,-2.621]],.079,COIL);
    for (const y of [.427,2.289]) cylinder(g,s*2.31,y,-2.498,.108,.092,LID,9);
    for(const z of [-2.447,1.546]) {
      beam(g,[s*2.441,3.143,z],[s*.193,4.589,z],.119,FRAME,0);
      beam(g,[s*2.241,3.097,z],[s*1.327,3.735,z],.085,IVORY,0);
      for(let i=0;i<3;i++) {
        const u=s*(1.43+.44*i);
        cylinder(g,u,3.091,z,.063,.081,SIGNAL,6).rotation.x=half;
      }
    }
    // Working side facing the courtyard and service hatch to the rear.
    box(g,s*.982,1.698,-2.283,.129,2.249,.138,FRAME,0);
    box(g,s*.437,1.991,-2.29,.789,.963,.102,COIL,0);
    box(g,s*.437,1.994,-2.348,.684,.834,.047,LID,0);
    print(g,PLATE.louvre,s*1.685,1.722,-2.278,.951,.93,Math.PI);
    box(g,s*.426,1.241,-2.338,.733,.303,.053,DEEP,0);
    beam(g,[s*.797,2.323,-2.291],[s*.797,2.608,-2.741],.056,COIL,0);
    pipe(g,[[s*1.341,1.451,1.34],[s*1.354,2.024,1.406],[s*1.344,2.668,1.445],
      [s*.962,2.818,1.44]],.047,RIM);
  }
  sheet(g,0,-2.3,2.202,[[.141,2.839],[-.563,2.713],[-.581,2.601],[.125,2.74]],TIP);
  panel(g,0,.642,-2.312,2.057,.229,.413,.07,RIB);
  panel(g,0,.93,-2.312,2.103,.277,.097,.05,LID);
  for(let i=-2;i<=2;i++) {
    const x=i*.363;
    box(g,x,1.992,-2.396,.052,.938,.049,STEEL,0);
  }
  // Curved cast chute forms a lip over the first bucket. A rolled seam
  // faces the operator, offset from the flowing water surface.
  const trough=polygon([[1.037,2.803],[1.175,3.21],[1.44,3.373],[feed+.206,3.363],
    [feed+.294,3.043],[1.584,3.062],[1.36,3.001],[1.291,2.757]]);
  casting(g,trough,0,0,1.811,.761,RIB);
  beam(g,[1.178,3.222,2.199],[1.46,3.393,2.199],.046,SIGNAL,0);
  beam(g,[1.46,3.393,2.205],[feed+.187,3.38,2.205],.046,SIGNAL,0);
  for(let j=0;j<5;j++) cylinder(g,1.519+.315*j,3.229,2.207,.041,.053,EDGE,6).rotation.x=half;
  collar(g,-1.94,1.097,1.918,.305,INSET);
  pipe(g,[[-2.111,1.849,1.811],[-2.283,1.713,1.871],[-2.312,1.013,1.89],[-2.207,.896,1.779]],.042,LID);
}

export function pressBands(g,colour) {
  for(const s of [-1,1]) {
    const x=s*.561;
    // A crimp, the free tab and the two visible returns under the tray.
    sheet(g,x,0,.044,[[-.371,-.195],[-.367,.205],[-.344,.231],[.345,.231],[.37,.21],[.371,-.196],
      [.354,-.218],[.334,-.23],[-.343,-.23],[-.361,-.218]],colour);
    box(g,x,.042,.369,.068,.059,.017,STEEL,0);
    box(g,x,.005,.376,.039,.087,.014,colour,0).rotation.x=.071;
  }
}

export function dispatchConsole(g,z) {
  panel(g,0,.078,z,3.537,.996,.213,.14,INSET,.047);
  panel(g,0,.29,z,3.433,.917,1.446,.119,COIL,.076);
  sheet(g,0,z,3.632,[[-.432,2.49],[.48,2.479],[.658,2.55],[.614,2.607],[-.226,2.679],[-.452,2.566]],RIB);
  for(const s of [-1,1]) {
    const x=s*1.731;
    pipe(g,[[x,1.996,z+.148],[x+.155*s,1.827,z+.193],[x+.176*s,1.218,z+.13],
      [x+.156*s,.771,z+.089],[x-.184*s,.509,z]],.063,RIM);
    for(const y of [1.157,1.639]) cylinder(g,x+.155*s,y,z+.165,.079,.107,LID,8);
  }
  for(let j=0;j<3;j++) {
    const x=j*1.13-1.13;
    box(g,x,.518,z+.46,.978,.274,.091,RIB,.035);
    for(let k=0;k<5;k++) box(g,x+(k-2)*.16,.532,z+.511,.094,.076,.023,j===k?LAMP:STEEL,0);
  }
}
