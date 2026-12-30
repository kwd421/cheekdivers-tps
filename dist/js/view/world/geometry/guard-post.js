// Firing position, roadblock and facing walls. The platform top, not
// the canopy, is the foot plane of the rifleman assigned by site-squads.
import * as THREE from "three";
import { box, cylinder, beam, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { facade } from "./factory-paint.js";
import { shell, sheet, panel, plate } from "./citadel.js";
import { face, grille, hatch, inset, pressing, stud, RIGHT } from "./field-cladding.js";
import { R41 as P } from "./garrison-paint.js";

const threshold=2.003, run=2.202;

function stair(g,lower,upper,z,sign,last) {
  const count=Math.ceil((upper-lower)/.205), rise=(upper-lower)/count, step=run/count;
  const edge=sign*run/2, hand=z-sign*.374;
  for(let k=0;k<count;k++) {
    const x=((k+.5)/count-.5)*run*sign,y=lower+(k+1)*rise;
    // Open between folded tread noses. Light under the flights exposes
    // the return flight rather than a pair of opaque diagonal slabs.
    box(g,x,y-.031,z,step+.009,.062,.763,P.grey,0).userData.keepAtRange=true;
    box(g,x-sign*(step*.5-.021),y-.062,z,.036,.101,.723,P.armour,0);
  }
  for(const s of [-1,1]) beam(g,[-edge,lower+.038,z+s*.371],[edge,upper-.089,z+s*.371],.092,P.carbon,0);
  const stop=last ? .527 : 1;
  for(const t of [0,stop*.5,stop])
    box(g,edge*(2*t-1),lower+(upper-lower)*t+.398,hand,.041,.997,.051,P.hinge,0);
  beam(g,[-edge,lower+.883,hand],[edge*(2*stop-1),lower+(upper-lower)*stop+.883,hand],.057,P.zinc,0);
  // Intermediate landings connect BOTH lanes. The last landing sits
  // just below the closed hatch rather than passing through the deck.
  const x=sign*1.392;
  box(g,x,upper-.056,last ? z : .776,.57,.112,last ? .789 : 1.66,P.housing,0);
  if(last) return;
  // The landing bears on the outside truss and on the chase, not
  // just the two flights. The angle both ties down and hides the weld.
  box(g,sign*1.674,upper-.146,.706,.224,.187,2.226,P.carbon,0);
  box(g,sign*1.665,upper-.113,1.63,.266,.322,.262,P.hinge,0);
  for(const k of [-1,1]) {
    beam(g,[sign*1.661,upper-.321,.776+k*.371],[sign*1.133,upper-.089,.776+k*.371],.091,P.armour,0);
    const u=.776+k*.781;
    box(g,x,upper+.883,u,.628,.062,.053,P.zinc,0);
    box(g,sign*1.677,upper+.433,u,.063,.942,.061,P.hinge,0);
  }
  box(g,sign*1.681,upper+.886,.783,.062,.058,1.582,P.zinc,0);
}

function stairCage(g,h) {
  const end=h-.062, rise=end-threshold;
  const runs=Math.max(2,Math.round(rise/2.08)), pitch=rise/runs;
  const y=(threshold+h-.419)*.5;
  // A narrow cable chase leaves a clear stair well in front. Its rear
  // sheet and conduit saddles land on the same nodes as the truss.
  panel(g,0,1.917,-.946,3.196,1.463,h-2.391,.158,P.carbon);
  plate(g,0,y,-1.69,2.991,h-2.552,Math.PI,P.housing);
  for(const x of [-1.146,-.907,.898,1.184]) {
    cylinder(g,x,y,-.136,.055,h-2.245,P.hinge,7);
    for(let j=0;j<runs;j++) cylinder(g,x,threshold+.433+pitch*j,-.139,.084,.14,P.seal,7);
  }
  for(let i=0;i<runs;i++){
    const lower=threshold+pitch*i, upper=lower+pitch, sign=i%2===0?1:-1;
    grille(g,.017,lower+.826,-.189,.985,.581,4);
    stair(g,lower,upper,.776-sign*.414,sign,i===runs-1);
  }
  for(let j=0;j<4;j++) face(g,0,0,0,j*RIGHT,()=>{
    // The columns have a single shared top datum, inside the splayed
    // deck skirt. Alternate braces, leaving the front stairs visible.
    box(g,1.739,y,1.748,.271,h-2.27,.282,P.armour,0);
    box(g,1.714,y,1.873,.092,h-2.384,.078,P.grey,0);
    if(j%2) plate(g,.941,y,1.609,1.246,h-2.532,0,P.armour);
    for(let i=0;i<runs;i++) {
      const first=threshold+i*pitch, sign=(i+j)%2===0?1:-1;
      const top=i===runs-1 ? h-.664 : first+pitch;
      box(g,0,first,1.796,3.381,.152,.164,P.carbon,0);
      box(g,0,first+.028,1.877,3.411,.047,.059,P.hinge,0);
      if(!j) {
        for(const s of [-1,1])
          pressing(g,0,0,1.792,[[s*1.713,first+.053],[s*.965,first+.053],
            [s*1.623,first+.496],[s*1.725,first+.473]],.127,P.housing);
        continue;
      }
      const depth=1.796+sign*.012;
      beam(g,[sign*1.611,first,depth],[-sign*1.626,top,depth],.134,P.grey,0);
      for(const k of [-1,1]) {
        const x=k*sign*1.506,b=k>0 ? first+.117 : top-.143;
        hatch(g,x,b,1.873,.327,.259,.084,.041,P.carbon);
        stud(g,x,b,1.928,.052);
      }
    }
    // Tapered corner knees transfer the wider lookout to the 4 m base.
    for(const k of [-1,1])
      pressing(g,0,h,1.773,[[k*1.589,-1.123],[k*1.841,-1.086],[k*2.158,-.507],
        [k*1.633,-.461]],.235,P.grey);
  });
  return .776-(runs%2 ? .414 : -.414);
}

// A real through-opening, with the access lid closed at foot level.
// The lift of the skirt flares the perimeter only. The stair well is
// straight through all three layers, independent of the tower height.
function landing(g,h,z) {
  for(const [a,b,cut,lo,hi,flare,paint] of [[1.982,1.982,.407,-.701,-.318,.416,P.carbon],
    [2.431,2.426,.445,-.318,-.105,0,P.housing],[2.394,2.368,.421,-.105,0,0,P.grey]]) {
    const v=(x,y)=>new THREE.Vector2(x,y);
    const outline=new THREE.Shape([v(cut-a,-b),v(a-cut,-b),v(a,cut-b),v(a,b-cut),
      v(a-cut,b),v(cut-a,b),v(-a,b-cut),v(-a,cut-b)]);
    outline.holes.push(new THREE.Path([v(-1.707,-z-.425),v(-1.707,.425-z),
      v(1.707,.425-z),v(1.707,-z-.425)]));
    const form=new THREE.ExtrudeGeometry(outline,{depth:hi-lo,bevelEnabled:false});
    form.rotateX(-RIGHT);
    if(flare) {
      const p=form.attributes.position;
      for(let i=0;i<p.count;i++) {
        if(p.getY(i)<.001 || Math.max(Math.abs(p.getX(i)),Math.abs(p.getZ(i)))<1.827) continue;
        p.setX(i,p.getX(i)*(1+flare/a));
        p.setZ(i,p.getZ(i)*(1+flare/b));
      }
      form.computeVertexNormals();
    }
    mesh(form,material(paint),g,[0,h+lo,0]);
  }
  box(g,0,h-.029,z,3.422,.066,.857,P.seal,0);
  for(const sign of [-1,1]) {
    panel(g,sign*.846,h+.001,z,1.661,.798,.022,.053,P.armour);
    box(g,sign*1.202,h+.023,z-.322,.341,.037,.087,P.hinge,0);
  }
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

function platform(g,h,z) {
  landing(g,h,z);
  shell(g,4.943,4.912,h+2.198,h+2.341,.438,P.seal,-.227);
  shell(g,5.412,5.357,h+2.315,h+2.461,.613,P.armour,.197);
  shell(g,4.626,4.565,h+2.403,h+2.574,.513,P.housing,.177);
  shell(g,2.945,2.823,h+2.532,h+2.653,.307,P.carbon,.077);
  ears(g,1.819,h+2.411);
  // Seen first from the road: ceiling stiffeners, cable trunking and
  // two caged task lights. Keep the lookout's central sight line clear.
  for(const s of [-1,1]){
    box(g,0,h+2.177,s*1.882,3.917,.124,.123,P.housing,0);
    box(g,s*1.891,h+2.162,0,.141,.13,3.706,P.housing,0);
    beam(g,[s*1.796,h+2.171,-1.741],[0,h+2.166,-.266],.097,P.armour,0);
    panel(g,s*1.271,h+2.067,.256,.257,1.516,.143,.069,P.carbon);
    box(g,s*1.271,h+2.052,.256,.136,.047,1.282,P.ceramic,0);
    for(const z of [-.196,.689])
      box(g,s*1.271,h+2.041,z,.219,.059,.051,P.hinge,0);
  }
  panel(g,0,h+2.121,-.363,1.294,.937,.126,.166,P.housing);
  panel(g,0,h+2.104,-.363,1.035,.757,.049,.108,P.carbon);
  for(let j=0;j<4;j++) face(g,0,h,0,j*RIGHT,()=>{
    const edge=j%2 ? 2.434 : 2.429;
    pressing(g,0,0,1.953,[[1.783,-.124],[2.016,-.124],[2.027,1.879],
      [2.074,2.276],[1.664,2.277],[1.831,1.746],[1.831,.521]],.22,P.carbon);
    box(g,1.955,1.294,2.067,.082,1.844,.044,P.grey,0);
    // Recess the rails and corner plates. Keep the muzzle free at the centre.
    box(g,0,.067,2.147,4.022,.222,.215,P.armour,0);
    if(j===2){
      for(const y of [.343,.677]) box(g,0,y,2.136,3.883,.053,.057,P.hinge,0);
      box(g,0,.319,2.127,.042,.694,.053,P.carbon,0);
    }
    for(const s of [-1,1]) {
      pressing(g,0,0,2.149,[[.786*s,.11],[1.147*s,.585],[2.012*s,.585],
        [2.017*s,.025]],.206,P.housing,.022);
      pressing(g,0,0,2.264,[[.956*s,.162],[1.217*s,.51],[1.91*s,.51],
        [2.002*s,.154]],.051,P.armour);
      if(!j) inset(g,1.513*s,.348,2.301,.529,.098,.166*s);
      pressing(g,0,0,edge,[[.826*s,-.103],[1.184*s,-.249],[1.685*s,-.249],
        [1.799*s,-.103]],.034,P.ceramic);
      pressing(g,0,0,2.559,[[.144*s,2.21],[.432*s,2.426],[1.711*s,2.426],
        [1.865*s,2.327],[1.68*s,2.21]],.156,P.armour);
      pressing(g,0,0,2.637,[[.45*s,2.253],[.61*s,2.359],[1.685*s,2.359],
        [1.553*s,2.253]],.028,P.ceramic);
      if(s>0) hatch(g,s*1.909,2.069,1.954,.417,.306,.389,.085,P.housing);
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
  platform(g,h,stairCage(g,h));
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
// A pair of concentric loops forms the sloped mouth of each tie
// recess. A recessed plug faces out, below the warm cast shoulder.
const socket=new THREE.RingGeometry(.023,.048,9);
for(let i=0;i<socket.attributes.position.count;i++)
  socket.attributes.position.setZ(i,i<10 ? -.011 : .005);
socket.computeVertexNormals();
const plug=new THREE.CircleGeometry(.024,9);
export function revetment(g,w,h,d) {
  const high=h>1.2, toe=d/2-.066, neck=high?.218:.187, seat=high?1.115:.682;
  const count=Math.max(1,Math.round(w/2.8)), pitch=(w-.272)/count;
  // Sloping precast foot, thin upper web and a folded steel coping.
  // The bearing surface stays buried on both sides of a graded lane.
  shell(g,w-.18,d-.042,-1.19,.199,.091,P.toe,.054,h).userData.footing=true;
  const faceAt=y=>toe-(toe-neck)*(y-.158)/(seat-.158);
  const skirt=(a,b,c,e)=>[[a,c],[b,e],[-b,e],[-a,c]];
  facade(sheet(g,0,0,w-.26,skirt(toe,neck,.158,seat),P.toe),h);
  facade(sheet(g,0,0,w-.285,skirt(neck+.001,neck,seat-.015,h-.059),P.concrete),h);
  sheet(g,0,0,w-.269,skirt(neck+.044,neck+.025,h-.148,h-.076),P.carbon);
  shell(g,w-.192,2*neck+.058,h-.082,h,.062,P.housing,.034);
  const tilt=Math.atan2(neck-toe,seat-.158);
  const ties=h-seat<.9 ? [seat+(h-seat)*.42] : [seat+.268,h-.502];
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
        if(high) for(const y of ties) {
          mesh(socket,material(P.toe),g,[x,y,neck+.018]);
          mesh(plug,material(P.seal),g,[x,y,neck+.006]);
        }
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
