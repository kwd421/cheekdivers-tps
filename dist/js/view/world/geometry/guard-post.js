// Firing position, roadblock and facing walls. The platform top, not
// the canopy, is the foot plane of the rifleman assigned by site-squads.
import * as THREE from "three";
import { box, cylinder, beam, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { facade } from "./factory-paint.js";
import { shell, sheet, panel, plate } from "./citadel.js";
import { face, grille, hatch, inset, pressing, stud, RIGHT } from "./field-cladding.js";
import { R41 as P } from "./garrison-paint.js";

function stair(g,lower,upper,z,sign) {
  const rise=(upper-lower)/10, span=.231;
  for(let k=0;k<10;k++){
    const x=(k-4.5)*sign*span,y=lower+(k+1)*rise;
    box(g,x,y-.042,z,.239,.074,.782,P.grey,0);
    box(g,x-sign*.093,y-.12,z,.043,.194,.75,P.armour,0);
    if((k===0 && sign>0) || k===9 || k===5)
      box(g,x,y+.322,z+.343,.042,.762,.052,P.hinge,0);
  }
  box(g,sign*1.442,upper-.054,z,.604,.118,.912,P.housing,0);
  for(const k of [-1,1])
    beam(g,[-sign*1.209,lower-.033,z+k*.382],[sign*1.207,upper-.118,z+k*.382],.103,P.seal,0);
  beam(g,[-sign*1.104,lower+.861,z+.342],[sign*1.089,upper+.691,z+.342],.063,P.zinc,0);
}

function stairCage(g) {
  // The faces of the stair are visible past the cross-braces, with an
  // equipment shaft behind them. The entry is sealed, no invisible tunnel.
  panel(g,0,1.719,-.508,3.327,2.333,4.115,.181,P.housing);
  grille(g,.138,3.19,.691,1.082,.676,5);
  for(const x of [-1.226,-.89,.863,1.139]) {
    cylinder(g,x,3.661,.754,.057,3.994,P.hinge,7);
    for(const y of [2.439,4.833]) cylinder(g,x,y,.756,.096,.173,P.carbon,8);
  }
  stair(g,2.05,3.961,1.256,1);
  stair(g,3.961,5.852,1.259,-1);
  for (let j=0;j<4;j++) face(g,0,0,0,j*RIGHT,()=>{
    if (j) {
      plate(g,0,3.764,1.698,3.107,3.757,0,P.seal);
      for(const x of [-1.47,1.47]) box(g,x,3.826,1.686,.141,3.81,.158,P.armour,0);
    }
    for(const y of [1.98,3.935,5.748]) {
      box(g,0,y,1.801,3.407,.179,.176,P.carbon,0);
      box(g,0,y+.037,1.879,3.427,.058,.069,P.hinge,0);
    }
    for(const y of [2.01,3.957]) for(const s of [-1,1]) {
      const z=1.807+s*.083;
      beam(g,[s*1.574,y,z],[-s*1.577,y+1.796,z],.153,P.zinc,0);
      for(const u of [-1,1]) {
        const x=s*u*1.506,b=y+(u===1?.092:1.716);
        hatch(g,x,b,z+.045,.332,.242,.069,.057,P.carbon);
        stud(g,x,b,z+.087,.053);
      }
    }
    box(g,1.741,3.869,1.747,.261,4.206,.276,P.armour,0);
  });
}

function ears(g,x,y) {
  // Outer armour, slotted face and a silver return. Raked away from
  // the centre so the roof reads over the perimeter from the side too.
  for(const s of [-1,1]) face(g,x*s,y,.067,s*.21,()=>{
    pressing(g,0,0,0,[[-.334*s,0],[.364*s,0],[.241*s,.935],[.156*s,1.042],
      [.052*s,.986]],.436,P.carbon,.033);
    for(const k of [-1,1]) {
      pressing(g,0,0,k*.244,[[-.186*s,.128],[.217*s,.128],[.144*s,.861]],
        .031,P.rubber);
      pressing(g,0,0,k*.261,[[-.122*s,.181],[.173*s,.181],[.141*s,.737]],
        .023,P.lamp);
    }
    box(g,.282*s,.419,0,.052,.777,.158,P.grey,0).rotation.z=.124*s;
  });
}

function platform(g,h) {
  shell(g,3.78,3.78,h-.701,h-.292,.377,P.carbon,-.345);
  shell(g,4.477,4.49,h-.318,h-.069,.421,P.housing);
  shell(g,4.411,4.391,h-.105,h,.398,P.grey);
  shell(g,4.561,4.492,h+2.198,h+2.341,.438,P.seal,-.227);
  shell(g,5.018,4.957,h+2.315,h+2.461,.613,P.armour,.197);
  shell(g,4.252,4.197,h+2.403,h+2.574,.513,P.housing,.177);
  shell(g,2.57,2.41,h+2.532,h+2.653,.307,P.carbon,.077);
  ears(g,1.684,h+2.411);
  for(let j=0;j<4;j++) face(g,0,h,0,j*RIGHT,()=>{
    const z=j%2?2.239:2.246;
    box(g,1.774,.936,1.774,.141,2.757,.181,P.carbon,0);
    box(g,1.774,1.284,1.867,.088,1.824,.046,P.grey,0);
    // Recess the rails and corner plates. Keep the muzzle free at the centre.
    box(g,0,.067,1.966,3.695,.222,.215,P.armour,0);
    if(j===2){
      for(const y of [.343,.677]) box(g,0,y,1.947,3.501,.053,.057,P.hinge,0);
      box(g,0,.319,1.933,.042,.694,.053,P.carbon,0);
    }
    for(const s of [-1,1]) {
      pressing(g,0,0,1.981,[[.689*s,.11],[1.018*s,.585],[1.842*s,.585],
        [1.851*s,.025]],.206,P.housing,.022);
      if(!j) inset(g,1.423*s,.348,2.116,.529,.098,.166*s);
      pressing(g,0,0,z,[[.826*s,-.103],[1.184*s,-.249],[1.685*s,-.249],
        [1.799*s,-.103]],.034,P.ceramic);
      pressing(g,0,0,2.362,[[.144*s,2.21],[.432*s,2.426],[1.711*s,2.426],
        [1.865*s,2.327],[1.68*s,2.21]],.156,P.armour);
      pressing(g,0,0,2.444,[[.45*s,2.253],[.61*s,2.359],[1.685*s,2.359],
        [1.553*s,2.253]],.028,P.ceramic);
      if(s>0) hatch(g,s*1.728,2.069,1.788,.417,.306,.389,.085,P.housing);
    }
  });
  // A shaded rear hatch with a folding observation console at the rail.
  hatch(g,-1.472,h+.51,-1.735,.529,.862,.297,.093,P.carbon);
  hatch(g,-1.322,h+.938,-1.699,.874,.151,.609,.053,P.housing);
  hatch(g,-1.331,h+1.117,-1.818,.547,.307,.084,.038,P.rubber).rotation.x=-.24;
  inset(g,-1.341,h+1.092,-1.748,.284,.051);
}

export function guardDeck(g,w,h,d) {
  shell(g,w,d,-.664,.382,.284,P.concrete,.074,h).userData.footing=true;
  shell(g,3.884,3.87,.332,.551,.216,P.toe,.117);
  shell(g,3.602,3.619,.497,2.003,.235,P.armour);
  for(let j=1;j<=3;j++) face(g,0,0,0,j*RIGHT,()=>{
    hatch(g,0,1.251,1.821,2.981,1.243,.069,.12,P.housing);
    grille(g,.432,1.325,1.873,1.818,.721,6);
    hatch(g,-.986,1.539,1.878,.51,.127,.045,.026,P.grey);
    for(const x of [-1.31,1.31]) stud(g,x,.749,1.864);
  });
  stairCage(g);
  platform(g,h);
  hatch(g,-.827,1.114,1.821,1.326,1.827,.191,.137,P.rubber);
  hatch(g,-.842,1.113,1.92,1.136,1.797,.052,.119,P.grey);
  hatch(g,-.852,1.646,1.952,.749,.239,.051,.067,P.seal);
  hatch(g,-.851,1.646,1.982,.557,.133,.052,.033,P.window);
  box(g,-.429,1.125,1.969,.066,.301,.08,P.zinc,0);
  grille(g,.789,1.267,1.814,1.081,.883,6);
  panel(g,-.821,-.091,1.979,1.44,.531,.322,.086,P.toe);
}

// Form-tie impressions. The lower rim catches sky light, the upper lip
// darkens. Bake these into the near wall, never into the distant mesh.
const socket=new THREE.CircleGeometry(.038,8);
socket.attributes.position.setZ(0,-.019);
socket.computeVertexNormals();
export function revetment(g,w,h,d) {
  const high=h>1.2, toe=d/2-.066, neck=high?.218:.187, seat=high?1.115:.682;
  const count=Math.max(1,Math.round(w/2.8)), pitch=(w-.272)/count;
  // Sloping precast foot, thin upper web and a folded steel coping.
  // The bearing surface stays buried on both sides of a graded lane.
  shell(g,w-.18,d-.042,-.698,.199,.091,P.toe,.054,h);
  const faceAt=y=>toe-(toe-neck)*(y-.158)/(seat-.158);
  const skirt=(a,b,c,e)=>[[a,c],[b,e],[-b,e],[-a,c]];
  facade(sheet(g,0,0,w-.26,skirt(toe,neck,.158,seat),P.toe),h);
  facade(sheet(g,0,0,w-.285,skirt(neck+.001,neck,seat-.015,h-.059),P.concrete),h);
  sheet(g,0,0,w-.269,skirt(neck+.044,neck+.025,h-.148,h-.076),P.carbon);
  shell(g,w-.192,2*neck+.058,h-.082,h,.062,P.housing,.034);
  const tilt=Math.atan2(neck-toe,seat-.158);
  for(let i=0;i<=count;i++) {
    const x=(i-count*.5)*pitch;
    // A continuous clamp wrapped over the shoulder of both adjoining bays.
    sheet(g,x,0,.229,[[-toe-.045,.027],[toe+.045,.027],[toe+.045,.178],
      [neck+.032,seat+.04],[neck+.032,h-.019],[-neck-.032,h-.019],
      [-neck-.032,seat+.04],[-toe-.045,.178]],P.armour);
    for(const s of [-1,1]) {
      const z=s*(neck+.036);
      box(g,x,(seat+h)*.5,z,.071,h-seat-.109,.023,P.rubber,0);
      box(g,x,seat,z,.197,.149,.081,P.grey,0);
      stud(g,x,seat,z+s*.052,.038);
    }
  }
  for(const s of [-1,1]) {
    // Lifting eyes and reflector film at the ends only. The long runs
    // stay quiet so the driver can distinguish a bend from a gate.
    face(g,s*(w/2-.021),0,0,s*RIGHT,()=>{
      pressing(g,0,0,0,[[-toe+.164,.224],[toe-.164,.224],[.084,seat-.093],[-.084,seat-.093]],.015,P.seal);
      box(g,0,(seat+h)*.5,0,.133,h-seat-.121,.013,P.rubber,0);
    });
    face(g,0,0,0,s>0?0:Math.PI,()=>{
      for(const k of [-1,1]) {
        const x=(w/2-.148)*k;
        pressing(g,x,h,neck+.049,[[k*.098,-.027],[-k*.824,-.027],[-k*.588,-.301],[k*.098,-.301]],.037,P.carbon);
        for(const dx of [.194,.431]) {
          const tab=pressing(g,x-k*dx,h-.164,neck+.072,[[0,.076],[k*.123,.076],[k*.251,-.076],[k*.128,-.076]],.009,P.film);
          tab.userData.keepAtRange=true;
        }
      }
      for(let i=0;i<count;i++) for(const k of [-1,1]) {
        const x=(i+.5-count*.5+k*.277)*pitch, z=faceAt(.354);
        box(g,x,.354,z,.357,.105,.046,P.armour,0).rotation.x=tilt;
        plate(g,x,.354,z+.037,.289,.065,0,P.rubber,null).rotation.x=tilt;
        if(high) for(const y of [seat+.268,h-.502]) mesh(socket,material(P.toe),g,[x,y,neck+.022]);
      }
    });
  }
}

// A steel shoe and gearbox remain on each side. Parts 1 and 2 are
// separated at a bolted sleeve so the arm shears when a vehicle hits it.
export function barrier(g,w) {
  const a=w/2;
  for (const s of [-1,1]) {
    const x=s*(a-(s<0?.418:.208)), b=s<0?.76:.338;
    panel(g,x,-.286,0,b+.055,.548,.396,.054,P.concrete);
    panel(g,x,.085,0,b,.488,.835,.054,s<0?P.housing:P.armour,.039);
    panel(g,x,.839,0,b+.025,.502,.148,.073,P.rubber,-.021);
    panel(g,x,.961,0,b+.032,.531,s<0?.346:.078,.073,P.carbon,.034);
    for(const k of [-1,1]){
      if(s<0) {
        grille(g,x,.411,k*.262,.492,.387,3);
        inset(g,x,.761,k*.256,.312,.061);
        cylinder(g,x+.107,1.114,.194*k,.152,.241,P.hinge,10).rotation.x=RIGHT;
        cylinder(g,x+.107,1.114,.318*k,.088,.083,P.seal,9).rotation.x=RIGHT;
      } else {
        box(g,x,.659,.221*k,.174,.228,.061,P.reflector,0);
        box(g,x,1.089,.137*k,.252,.16,.067,P.hinge,0);
      }
    }
  }
  const left=.606-a, joint=w*.12, end=a-.159;
  for(let bay=1;bay<3;bay++) {
    const first=g.children.length;
    const lo=bay===1 ? left : joint+.013, hi=bay===1 ? joint : end;
    const x=(lo+hi)/2,width=hi-lo;
    hatch(g,x,1.113,0,width,.223,.166,.033,P.ceramic);
    for(const s of [-1,1]){
      for(let p=lo+.321;p<hi-.159;p+=.508)
        pressing(g,p,1.113,s*.085,[[-.112,-.104],[.079,-.104],[.211,.104],[.018,.104]],.012,P.carbon);
      box(g,x,1.214,s*.09,width-.082,.031,.027,P.lamp,0).userData.keepAtRange=true;
    }
    if(bay===1) {
      hatch(g,joint-.057,1.116,0,.179,.261,.204,.021,P.armour);
      for(const s of [-1,1]) stud(g,joint-.066,1.111,.103*s);
    }
    for(let k=first;k<g.children.length;k++) g.children[k].userData.section=bay;
  }
}
