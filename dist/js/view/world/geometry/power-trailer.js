// A light tower for the field apron, pinned in its daytime transport
// position. The flood racks fold over the genset, not into the road.
import { beam, box, cylinder } from "../../../engine/world/geometry/primitives.js";
import { face, grille, hatch, inset, pressing, stud, RIGHT } from "./field-cladding.js";
import { pipe } from "./citadel.js";
import { unstrap } from "./load-failure.js";
import { R41 as P } from "./garrison-paint.js";

function axle(g) {
  cylinder(g,0,0,0,.419,.263,P.rubber,18).rotation.x=RIGHT;
  for(const [rad,z,w,p] of [[.352,.125,.061,P.seal],[.286,.153,.077,P.zinc],
    [.239,.181,.05,P.armour],[.106,.202,.044,P.carbon]]) {
    cylinder(g,0,0,z,rad,w,p,14).rotation.x=RIGHT;
  }
  for(let k=0;k<6;k++) stud(g,.17*Math.cos(k*1.047),.17*Math.sin(k*1.047),.21,.031);
  // Rolled splash guard with two separate flats above the spring shackle.
  pressing(g,0,0,-.036,[[-.65,.063],[-.518,.408],[-.352,.555],[.372,.555],[.543,.391],
    [.635,.051],[.534,.051],[.396,.332],[.296,.421],[-.296,.421],[-.414,.329],[-.552,.063]],.491,P.grey);
}

function lamps(g) {
  box(g,0,0,0,1.85,.116,.315,P.rubber,0);
  for(const x of [-.424,.424]) {
    cylinder(g,x,.031,.018,.129,.536,P.hinge,8).rotation.x=RIGHT;
    hatch(g,x,.174,.142,.779,.358,.303,.08,P.armour);
    hatch(g,x,.165,.283,.628,.253,.078,.062,P.carbon);
    for(let j=-2;j<=2;j++) {
      const lens=hatch(g,x+.117*j,.168,.324,.101,.187,.037,.026,P.reflector);
      lens.userData.keepAtRange=true;
    }
  }
}

export function powerTrailer(g) {
  // Two converging rails, the hitch and a drop leg at each jack point.
  box(g,.322,.519,0,3.46,.218,1.491,P.carbon,0);
  for(const s of [-1,1]) {
    beam(g,[-2.062,.477,.063*s],[-.9,.478,.617*s],.134,P.grey,0);
    const x=s<0 ? -1.8 : 1.911;
    const z=s<0 ? 0 : .661;
    if(s>0) box(g,x,.531,0,.159,.231,1.851,P.armour,0);
    for(const k of [-1,1]) {
      if(!z && k>0) continue;
      cylinder(g,x,.294,k*z,.057,.579,P.zinc,8);
      cylinder(g,x,.555,k*z,.101,.341,P.armour,8);
      box(g,x,.034,k*z,.28,.087,.194,P.hinge,0);
    }
  }
  hatch(g,-2.065,.438,0,.254,.163,.258,.042,P.seal);
  cylinder(g,.826,.422,0,.112,1.848,P.rubber,8).rotation.x=RIGHT;
  pressing(g,0,0,0,[[-1.396,.606],[-1.352,1.364],[-1.061,1.836],[1.279,1.836],
    [1.631,1.51],[1.861,.616]],1.393,P.carbon,.024);
  pressing(g,0,0,0,[[-1.266,1.566],[-1.009,1.932],[1.334,1.932],[1.701,1.579],
    [1.498,1.507],[-1.124,1.482]],1.497,P.grey,.022);
  box(g,.096,1.989,0,2.12,.119,1.107,P.seal,0);
  for(const s of [-1,1]){
    const wheel=g.children.length;
    face(g,.826,.421,.852*s,s<0?Math.PI:0,()=>axle(g));
    unstrap(g,wheel,{move:[.628*s,.86*s],rot:[-s*1.556,.622*s,.033],flight:s>0?.676:.553});
    face(g,0,0,.719*s,s<0?Math.PI:0,()=>{
      const side=points=>points.map(([x,y])=>[s*x,y]);
      pressing(g,0,0,.041,side([[-1.254,.607],[-1.241,1.238],[-1.068,1.436],
        [-.698,1.436],[-.571,1.274],[-.561,.603]]),.097,P.plum);
      grille(g,-.928*s,.996,.097,.536,.618,5);
      pressing(g,0,0,.019,side([[-.454,.584],[-.456,1.315],[-.31,1.421],[1.471,1.421],
        [1.706,.634],[1.508,.643],[1.306,1.017],[.451,1.017],[.119,.589]]),.084,P.housing);
      pressing(g,0,0,.064,side([[.384,1.26],[.49,1.397],[1.358,1.397],[1.412,1.261]]),.025,P.ceramic);
      pressing(g,0,0,.049,side([[-1.074,1.603],[-.934,1.852],[1.278,1.852],[1.562,1.613]]),.03,P.armour);
      inset(g,1.534*s,1.121,.068,.289,.052,-s*1.309);
      hatch(g,-.121*s,1.207,.079,.336,.122,.074,.056,P.rubber);
      box(g,-.115*s,1.228,.126,.22,.038,.037,P.zinc,0);
      for(const x of [-.287,.083]) stud(g,x,.729,.067);
    });
    const rack=g.children.length;
    face(g,.048,2.072,.367*s,s<0?Math.PI:0,()=>lamps(g));
    unstrap(g,rack,{move:[s<0?-1.817:-.667,s*1.773],rot:[-.122*s,-.274*s,0],flight:s>0?.791:.739,turns:s});
  }
  g.userData.spill[0]={rot:[-.156,-.468,.04],size:[.842,.269,.875],flight:.499};
  pipe(g,[[-1.339,1.273,.136],[-1.369,1.749,.123],[-1.105,2.093,.128],[-.737,2.121,.121]],.052,P.rubber);
  face(g,-1.398,1.024,0,-RIGHT,()=>{
    hatch(g,0,0,0,.911,.622,.128,.087,P.housing);
    hatch(g,0,.036,.061,.662,.379,.087,.052,P.carbon);
    for(const x of [-.185,0,.185]) stud(g,x,.048,.098,.067,x?P.toe:P.plum);
  });
}
