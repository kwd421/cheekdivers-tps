// R41 bent plate stock, vents, lamps and the barracks door. Build in the
// local XY plane with +Z pointing out of the gate. Everything bakes into
// the normal field batch, except the one moving door.
import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { plate, pipe, panel, sheet } from "./citadel.js";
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

// Folded weather hoods are set above the throw opening (1.104–2.49).
// The mess has further reach for its serving counter. A fixed strip of
// clerestory glass admits light above the lockers of the taller rooms.
export function windowHood(g,x,z,pitch,h,room) {
  const high=h-.82, width=pitch-.123;
  const serving=room==="mess" || room==="galley", lip=serving?.786:.329;
  const folds=[[-.112,2.979],[lip-.089,2.747],[lip,2.657],[lip,2.563],
    [lip-.064,2.561],[lip-.109,2.695],[-.148,2.852]];
  if(serving) {
    // Stretched, scalloped serving awning. The counter and stays are
    // below the throw opening and clear of the door.
    const hem=[[-.11,3.193],[.217,3.028],[.623,2.947],[.794,2.817],[.831,2.561],
      [.771,2.551],[.739,2.771],[.57,2.873],[.19,2.954],[-.115,3.108]];
    const seam=width/5;
    for(let i=-2;i<=2;i++) {
      const coat=i%2?P.cloth:P.plum;
      sheet(g,x+seam*i,z,seam-.006,hem,coat);
      pressing(g,x+i*seam,2.574,z+.827,[[-seam*.5,.061],[-seam*.47,-.017],
        [-.16*seam,-.063],[seam*.23,-.059],[seam*.47,-.006],[seam*.5,.063]],.041,coat);
    }
    panel(g,x,.931,z+.242,pitch-.11,.677,.123,.089,P.zinc);
    for(const s of [-1,1]) beam(g,[x+s*width*.417,.423,z+.061],
      [x+s*width*.417,.958,z+.489],.099,P.seal,0);
  } else {
    sheet(g,x,z,width,folds,room==="kit"?P.carbon:P.housing);
    if(room==="kit") {
      hatch(g,x,.569,z+.127,width-.174,.684,.196,.088,P.armour);
      hatch(g,x,.581,z+.24,width-.317,.512,.056,.097,P.seal);
      for(let i=-2;i<3;i++) inset(g,x+i*.369,.564,z+.287,.379,.102,.978,i===0?P.lamp:P.grey);
    }
  }
  box(g,x,2.593,z+lip-.021,width+.018,.046,.052,P.grey,0);
  const top=(high+2.91)/2;
  if(high>3.44) {
    hatch(g,x,top,z-.014,width-.241,high-3.02,.122,.081,P.seal);
    hatch(g,x,top,z+.043,width-.412,high-3.137,.046,.051,room==="kit"?P.armour:P.window);
    for(const side of [-1,1]) box(g,x+side*width*.162,top,z+.072,.06,high-3.074,.058,P.hinge,0);
  } else hatch(g,x,top,z-.018,width-.263,.159,.147,.067,P.armour);
  for(const s of [-1,1]) {
    const u=x+s*width*.477;
    beam(g,[u,2.942,z-.043],[u,2.619,z+lip-.027],.07,P.hinge,0);
    pressing(g,u,0,z+.038,[[.073*s,.245],[.11*s,.852],[-.146*s,.992],[-.102*s,.273]],.127,P.armour);
  }
}

// The gable projects over the steps, not the windows. The folded visor
// still clears the opening leaf on the hinge side.
export function quarterPorch(g,x,z,h,room) {
  const serving=room==="mess" || room==="galley", kit=room==="kit";
  const y=h-.574, base=2.58-y;
  const edge=[[-1.248,-.257],[-1.092,.231],[-.176,.789],[.149,.789],[1.052,.227],[1.247,-.253]];
  const trough=dy=>edge.map(([u,v])=>[u,v+dy]);
  pressing(g,x,y,z+.242,[[-1.006,base],[-1.193,base+.177],...edge,[1.174,base+.186],[.994,base]],.812,P.armour);
  pressing(g,x,y,z+.101,[...trough(.133),...trough(-.107).reverse()],1.699,P.seal);
  pressing(g,x,y,z+.984,[...trough(.099),...trough(.021).reverse()],.061,P.zinc);
  hatch(g,x,y+base+.172,z+.642,2.22,.174,.211,.081,P.grey);
  for(const s of [-1,1]) {
    const u=x+(s<0?-.873:1.021);
    pressing(g,u,0,z+.288,[[s*-.038,.143],[s*.195,.113],[s*.152,1.091],
      [s*.061,2.128],[s*.104,2.921],[-.117*s,2.884],[-.137*s,.466]],.217,P.armour,.031);
    beam(g,[u,2.026,z+.28],[u,2.709,z+.746],.119,P.hinge,0);
    inset(g,u,1.75,z+.446,.678,.062,RIGHT,P.lamp);
    stud(g,u,.536,z+.446,.078,P.zinc);
  }
  const v=(y+2.98)/2;
  hatch(g,x,v,z+.665,1.596,1.029,.111,.202,P.seal);
  if(serving) {
    pressing(g,x,v,z+.751,[[-.541,.012],[-.328,-.278],[-.136,-.325],[.192,-.325],
      [.348,-.264],[.549,.012]],.088,P.ceramic);
    box(g,x,v-.364,z+.768,.478,.071,.106,P.grey,0);
    for(let i=-1;i<=1;i++) pipe(g,[[x+.248*i,v+.115,z+.768],
      [x+.248*i+.054,v+.26,z+.766],[x+.248*i,v+.411,z+.769]],.043,P.lamp);
  } else if(kit) {
    for(let i=-1;i<=1;i++) inset(g,x+i*.396,v,z+.761,.634,.172,1.019,i?P.grey:P.lamp);
  } else {
    for(const s of [-1,1])
      pressing(g,x,v,z+.749,[[0,-.294],[s*.57,-.089],[s*.489,.269],[s*.231,.063],[0,-.048]],.087,P.ceramic);
    inset(g,x,v+.187,z+.772,.226,.154,0,P.lamp);
  }
}

// Condenser access is on the opposite end from the wall breaker. A
// shroud, curved blades and a strapped guard sit behind a folded rim.
export function cooler(g,high,d) {
  const y=.917, w=Math.min(1.93,d-.962);
  hatch(g,0,y,.037,w,1.214,.227,.119,P.seal);
  hatch(g,.007,y,.153,w-.113,1.106,.082,.094,P.housing);
  const x=-.314;
  cylinder(g,x,y,.198,.479,.078,P.grey,14,.441).rotation.x=RIGHT;
  cylinder(g,x,y,.238,.411,.036,P.rubber,14).rotation.x=RIGHT;
  for(let i=0;i<5;i++){
    const blade=pressing(g,x,y,.26,[[.053,.082],[.161,.137],[.232,.273],[.149,.349],
      [.019,.386],[.057,.261],[-.031,.121]],.021,P.armour);
    blade.rotation.z=i*Math.PI*.4;
  }
  for(const sign of [-1,1])
    beam(g,[x-sign*.324,y-.317,.3+sign*.013],[x+sign*.324,y+.321,.3+sign*.013],.034,P.hinge,0);
  cylinder(g,x,y,.291,.133,.073,P.hinge,8,.097).rotation.x=RIGHT;
  grille(g,.494,.949,.216,.546,.839,6);
  sheet(g,0,0,w+.161,[[-.107,1.564],[.296,1.553],[.352,1.478],[.327,1.417],
    [.272,1.494],[-.103,1.495]],P.carbon);
  const floor=high-.415, run=Math.min(1.491,d*.22+.179);
  pipe(g,[[.898,.719,.104],[run-.18,.704,.117],[run,1.53,.071],
    [run,floor-.203,.063],[run-.073,floor,-.084]],.046,P.rubber);
  for(const y of [1.065,floor-.553]) box(g,run-.018,y,.016,.17,.067,.23,P.grey,0);
  for(const s of [-1,1]) {
    const x=s*(d/2-.809);
    pressing(g,x,0,.007,[[.081*s,.239],[.081*s,high-.263],[-.164*s,high-.399],
      [-.071*s,2.177],[-.118*s,.287]],.127,P.housing);
  }
}

// Rear power inlet with a drip canopy, two keyed doors, a guarded
// return under the grilles and the feed passing up behind the eaves.
export function backFeed(g,w,h,z,service) {
  const a=w*.5, header=h-.793;
  face(g,0,0,-z,Math.PI,()=>{
    const half=service?.647:.823;
    hatch(g,0,1.134,.047,2*half,1.801,.18,.117,P.carbon);
    sheet(g,0,0,2*half+.139,[[-.057,2.118],[.259,2.079],[.314,1.953],
      [.265,1.945],[.225,2.004],[-.063,2.055]],P.grey);
    for(const s of [-1,1]){
      const u=s*half*.485;
      hatch(g,u,1.137,.152,half-.069,1.66,.063,.07,P.housing);
      box(g,s*.092,1.119,.203,.059,.278,.079,P.hinge,0);
      for(const y of [.621,1.587]) hatch(g,s*(half-.044),y,.183,.082,.201,.076,.024,P.grey);
      for(let i=0;i<3;i++)
        box(g,u,.542+i*.105,.199,half*.61,.043,.05,P.seal,0).rotation.x=.32;
      const centre=s*(a*.5+.188), width=a-1.497;
      sheet(g,centre,0,width,[[-.063,.927],[.174,.898],[.231,.829],[.231,.669],
        [.067,.632],[.053,.741],[-.068,.783]],P.armour);
      for(const k of [-1,1])
        box(g,centre+k*width*.39,.793,.097,.097,.392,.283,P.hinge,0);
      // Kick the outer leg into a socket on the wall. In particular
      // the raised kitchen and motor pool need a return above the vent.
      const shoulder=s*(a-.873);
      pressing(g,shoulder,0,.02,[[.118*s,.181],[.18*s,header-.017],
        [-.264*s,header-.253],[-.073*s,.348]],.193,P.carbon);
      hatch(g,shoulder,.437,.125,.391,.427,.14,.067,P.grey);
      if(service) {
        const x=s*a*.48;
        sheet(g,x,0,a*.711,[[.011,3.747],[.222,3.568],[.227,3.492],
          [.167,3.496],[-.114,3.653]],P.carbon);
      }
    }
    const x=service? -.187:.129;
    pipe(g,[[x,2.01,.089],[x,2.276,.094],[x-.254,2.414,.103],
      [x-.317,header-.089,.089],[x-.289,header+.117,-.049]],.058,P.hinge);
    box(g,x-.313,header-.283,.086,.206,.116,.176,P.armour,0);
  });
}

// On the mess and kitchen the exhaust rises out of a pitched hood.
// The kit room instead has a caged compressor and roof access rails.
export function hoodPlant(g,x,h,room) {
  const cook=room==="galley", kit=room==="kit";
  face(g,x,h,-.869,0,()=>{
    sheet(g,0,0,1.917,[[-.709,-.253],[-.558,.27],[-.38,.383],
      [.432,.383],[.676,-.163],[.671,-.238]],P.carbon);
    for(const s of [-1,1]) {
      const u=s*.863;
      sheet(g,u,0,.116,[[-.728,-.163],[-.571,.361],[-.371,.44],
        [.513,.44],[.73,-.131],[.637,-.176],[.419,.372],[-.36,.37],[-.497,.26]],P.grey);
    }
    grille(g,.014,.161,.576,1.474,.338,3);
    if(kit) {
      // Rounded carry hoops and slatted guard over the compressor.
      for(const s of [-1,1]) pipe(g,[[s*.78,.37,-.345],[s*.78,.693,-.347],
        [s*.78,.756,.047],[s*.78,.68,.323],[s*.78,.31,.32]],.052,P.hinge);
      for(let i=-1;i<=1;i++) box(g,0,.55,i*.182,1.538,.146,.144,P.housing,0);
      return;
    }
    for(const s of [-1,1]){
      const u=s*.391, rise=cook? (s>0?.936:1.317):.611;
      cylinder(g,u,(rise+.282)*.5,-.031,.236,rise-.198,P.grey,10,.212);
      cylinder(g,u,rise,-.032,.296,.091,P.carbon,10,.271);
      cylinder(g,u,rise+.066,-.031,.191,.119,P.seal,10);
      if(cook) {
        for(const k of [-1,1]) box(g,u+k*.163,rise+.113,-.031,.051,.224,.116,P.hinge,0);
        cylinder(g,u,rise+.258,-.031,.327,.108,P.housing,10,.153);
      }
    }
  });
}

// Shop glazing is continuous even above the raised roller door.
// Aerial on the low end of the radio shed.
export function shopHead(g,w,h,z,span,radio) {
  const top=h-.69, base=3.611;
  hatch(g,0,(top+base)/2,z-.156,span+.605,top-base,.451,.115,P.housing);
  grille(g,0,3.903,z+.084,span-.357,.357,3);
  if(h>5.12) {
    const width=span+.106;
    hatch(g,0,4.402,z+.103,width,.419,.184,.079,P.carbon);
    hatch(g,0,4.416,z+.191,width-.21,.303,.054,.046,P.window);
    for(let n=-2;n<=2;n++) {
      const x=span*n*.187;
      box(g,x,4.391,z+.218,.097,.55,.127,P.hinge,0);
    }
  }
  if(!radio) return;
  const x=.411*w;
  panel(g,x,h-.296,-.58,.769,.774,.597,.139,P.carbon,.172);
  cylinder(g,x,h+.823,-.585,.065,1.363,P.hinge,8,.047);
  face(g,x,h+1.463,-.583,1.18,()=>{
    box(g,0,0,0,1.397,.064,.071,P.grey,0);
    for(let i=-2;i<=2;i++) cylinder(g,i*.303,.046,0,.023,.871-.092*i,P.hinge,6).rotation.x=RIGHT;
    pipe(g,[[.169,.056,.145],[.247,-.237,.202],[.09,-.712,.088],[.016,-.934,.013]],.025,P.rubber);
  });
}

// Protect the kiosk glazing beneath the fascia. The jambs rake over the
// broad glass ends instead of replacing the window with a solid panel.
export function boothHood(g,span,z) {
  const drop=2.495;
  // Turned lower sill with separate inspection drawers on either side
  // of the intake. The corner seals sit above the concrete collar.
  sheet(g,0,z,2*span-.741,[[-.169,.491],[.016,.478],[.062,.41],
    [.013,.342],[-.153,.348]],P.carbon);
  for(const s of [-1,1]) {
    const u=s*(span-.994);
    hatch(g,u,.815,z-.054,.638,.561,.125,.097,P.housing);
    hatch(g,u,.979,z+.023,.461,.069,.042,.026,P.carbon);
    stud(g,u,.669,z+.034,.046,P.hinge);
  }
  sheet(g,0,z,2*span-.537,[[-.321,drop+.204],[.328,drop+.169],[.408,drop+.087],
    [.398,drop+.013],[.321,drop+.039],[-.31,drop+.118]],P.carbon);
  for(const s of [-1,1]) {
    const x=s*(span-.451);
    pressing(g,x,0,z-.032,[[s*.171,.398],[s*.191,2.627],[-s*.341,2.589],
      [-s*.061,2.32],[-s*.037,1.431],[-s*.125,1.059]],.201,P.carbon);
    beam(g,[x,2.312,z+.024],[x,2.598,z+.334],.074,P.grey,0);
    const u=x-s*.425;
    stud(g,u,1.39,z+.04,.077,P.carbon);
    beam(g,[u,1.39,z+.049],[x-s*.229,2.127,z-.052],.043,P.hinge,0);
    beam(g,[x-s*.362,1.726,z-.011],[x-s*.157,2.411,z-.106],.056,P.rubber,0);
    pressing(g,x,0,z+.092,[[s*.091,.667],[s*.112,2.341],
      [s*.014,2.256],[-s*.041,1.111]],.037,P.grey);
  }
}

// Splayed side fairings hold the edge of the detachable wall sheet.
// The two lines from the breaker enter sealed ferrules at the skirting.
export function switchgear(g,high,d) {
  const centre=high*.462;
  sheet(g,0,0,1.787,[[-.067,centre+1.079],[.248,centre+.99],[.362,centre+.852],
    [.304,centre+.811],[.192,centre+.91],[-.051,centre+.973]],P.carbon);
  hatch(g,0,.266,.037,1.724,.29,.236,.068,P.armour);
  for(const s of [-1,1]) {
    const x=s*(d*.5-.963);
    cylinder(g,s*.654,.376,.083,.088,.117,P.hinge,8);
    pressing(g,x,0,.027,[[-.276*s,.236],[.282*s,.236],[.224*s,high-.039],
      [-.133*s,high-.428],[-.021*s,centre],[-.226*s,.477]],.148,P.carbon);
    beam(g,[x+s*.067,.417,.136],[x+s*.135,high-.373,.106],.091,P.grey,0);
    const w=d/2-1.974;
    if(w>.38) {
      const span=s*(.922+w*.473);
      hatch(g,span,centre,.021,w*.787,1.641,.142,.092,P.armour);
      for(let i=0;i<3;i++)
        box(g,span,centre+.503-i*.131,.105,w*.557,.047,.057,P.hinge,0).rotation.x=.39;
      hatch(g,span,centre-.348,.103,w*.348,.564,.068,.037,P.seal);
      box(g,span,centre-.397,.155,.094,.192,.055,P.grey,0);
    }
  }
  box(g,0,high-.306,.036,d-1.371,.139,.14,P.carbon,0);
}

export function handover(g,z) {
  // Slide tray, sealed call station and handset at the road window.
  const x=-.718;
  sheet(g,x,z,1.401,[[-.131,1.207],[.418,1.207],[.472,1.159],[.442,1.092],
    [.196,1.073],[-.091,.844]],P.armour);
  hatch(g,x,1.00,z+.047,1.11,.357,.18,.07,P.carbon);
  hatch(g,x,1.028,z+.156,.86,.167,.066,.034,P.rubber);
  box(g,x,1.009,z+.189,.626,.055,.044,P.hinge,0);
  hatch(g,.839,1.071,z+.105,.483,.914,.247,.086,P.carbon);
  grille(g,.846,1.269,z+.236,.349,.331,3);
  cylinder(g,.859,.899,z+.242,.085,.048,P.hinge,9).rotation.x=RIGHT;
  pipe(g,[[.671,.859,z+.197],[.631,.492,z+.177],[.482,.418,z+.175],
    [.411,.593,z+.139],[.459,.879,z+.122]],.028,P.rubber);
  hatch(g,.464,.994,z+.047,.147,.577,.179,.071,P.housing);
  for(const y of [.797,1.19]) hatch(g,.463,y,z+.13,.224,.18,.187,.052,P.seal);
}

// Three nested pressings carry the roller guide, the removable drive
// shield and its silver folded edge. Depth starts in front of the
// bevel of the cheek casting (0.214 + 0.036), not inside that bevel.
export function jamb(g,a,b,s,radio) {
  const l=a+.496, r=b+.059, width=r-l, x=s*(l+.479*width);
  pressing(g,0,0,.279,[[s*l,.495],[s*(r+.026),.523],[s*(r-.195),2.874],
    [s*(r-.299),3.399],[s*(l+.139),3.734],[s*l,3.518]],.083,P.housing,.009);
  pressing(g,0,0,.335,[[s*(l+.061),.713],[s*(r-.1),.801],[s*(r-.207),2.406],
    [s*(l+.169),2.689]],.064,P.armour);
  pressing(g,0,0,.317,[[s*(l+.091),2.83],[s*(r-.271),2.71],
    [s*(r-.31),3.312],[s*(l+.099),3.61]],.101,P.carbon);
  const blade=(width-.443)*.418;
  pressing(g,0,0,.374,[[s*(l+.123),.737],[s*(l+.163+blade),.886],
    [s*(l+.262+blade*.29),2.543],[s*(l+.162),2.62]],.075,P.seal,.009);
  pressing(g,0,0,.423,[[s*(l+.169),1.048],[s*(l+.236+blade*.316),1.19],
    [s*(l+.228),2.379],[s*(l+.176),2.451]],.021,P.lamp);
  // Folded louvre returns under the shoulder. Broader bays fit an
  // additional service cover rather than stretching the vent blades.
  for(let i=0;i<4;i++) {
    const u=s*(r-.365-.015*i);
    box(g,u,1.038+i*.184,.389,Math.min(.549,width*.31),.071,.079,P.grey,0).rotation.x=.52;
  }
  for(const k of [-1,1]) {
    const x=l+.5*width-.098+k*(width-.469)*.444;
    stud(g,s*x,3.221-k*.122,.385,.049,P.grey);
    stud(g,s*(l+.5*width+k*(width-.267)*.5),.602,.336,.044,P.carbon);
  }
  const y=3.007;
  if(s<0 || !radio) {
    const r=Math.min(.66,(width-.457)*.776);
    box(g,x-.139*s,y,.386,r,.056,.073,P.hinge,0).rotation.z=-.16*s;
    box(g,x-.133*s,y-.107,.384,r*.646,.044,.068,P.grey,0).rotation.z=-.16*s;
  } else {
    hatch(g,x-.123,y,.398,width-.483,.288,.096,.039,P.armour);
    for(const k of [-1,0,1]) stud(g,x-.123+.102*k,y,.446,.035,k>0?P.film:P.zinc);
  }
  // The cable enters a sealed switch head on the aisle side.
  if(s>0 && width>1.114) {
    const u=r-.493;
    hatch(g,u,2.111,.395,.388,.592,.139,.076,P.carbon);
    hatch(g,u,2.129,.464,.259,.424,.054,.049,P.housing);
    box(g,u,2.212,.497,.166,.061,.031,P.window,0);
    stud(g,u,2.029,.506,.055,P.hinge);
    pipe(g,[[u,1.866,.434],[u+.291,1.669,.451],[u+.406,1.256,.416],
      [u+.312,.762,.326],[u+.224,.711,.167]],.035,P.rubber);
  }
  pressing(g,0,0,.216,[[s*(a+.268),.241],[s*(b+.194),.241],
    [s*(b+.12),.449],[s*(l-.039),.472]],.157,P.hinge);
}

// A pressed end with a recessed lift handle. The visible shafts pass
// through two keeper ears, not a bar hovering in front of a flat box.
export function grab(g,x,y,z,sign,width) {
  face(g,x,y,z,sign<0 ? Math.PI : 0,()=>{
    const span=width*.389;
    hatch(g,0,0,.014,span,.291,.066,.077,P.seal);
    for(const s of [-1,1])
      hatch(g,s*span*.424,.019,.066,.061,.149,.089,.02,P.hinge);
    box(g,0,.059,.096,span*.893,.065,.064,P.grey,0);
  });
}
