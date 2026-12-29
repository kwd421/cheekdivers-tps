// Three uses for the existing freight plots. A high, narrow bay carries
// the yard office. Wide spans take north lights. The low shed keeps a
// continuous vent over its loading doors. Build each as one painted batch.
import * as THREE from "three";
import { box, cylinder, beam, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { plate, panel, pipe, shell, sheet, standingSeam, alongWall } from "./citadel.js";
import { INSET, RIM, SIGNAL, STEEL, IVORY, BASE, GLASS, LAMP, WARN, COIL, RIB,
  LID, TIP, DEEP, PLATE, YARD } from "./factory-paint.js";

const RIGHT=Math.PI/2, {PINE,FLAX}=YARD;

// One long, open-sided folding above a sloped lower sheet. Both ends
// return under the roof so that the ridge has a thickness against the sky.
function ridge(g,l,t,base,h) {
  const a=t/2+.214, b=.272*t;
  const roof=[[-a,base-.063],[-b,base+.423],[b,base+.423],[a,base-.063]];
  sheet(g,0,0,l+.415,[...roof,[a,base-.207],[-a,base-.207]],TIP);
  standingSeam(g,0,0,l+.39,roof.map(([z,y])=>[z,y+.019]),TIP,PLATE.iron);
  panel(g,0,base+.382,0,l-.491,2*b-.068,h-base-.564,.209,INSET);
  for(const s of [-1,1]) {
    const z=s*(b-.032);
    for(let i=0;i<4;i++)
      box(g,0,base+.493+i*.136,z,l-.67,.059,.131,STEEL,0).rotation.x=.355*s;
    for(let i=-2;i<=2;i++) {
      box(g,i*(l-.778)/4,base+.693,z,.096,.629,.19,TIP,0);
      beam(g,[i*(l-.778)/4,base+.453,z],[i*(l-.778)/4,base-.045,a*s],.054,RIM,0);
    }
  }
  const top=[[-b-.174,h-.137],[-b+.093,h-.034],[b-.139,h-.034],[b+.174,h-.137]];
  sheet(g,0,0,l-.126,[...top,[b+.174,h-.215],[-b-.174,h-.215]],DEEP);
  standingSeam(g,0,0,l-.154,top.map(([z,y])=>[z,y+.017]),TIP);
}

// Fold the steep glass face into a short crown and a long enamel back.
// A row of these ridges breaks up the skyline and catches light from the
// same direction on every bay. Carry the standing seams over the slope.
function northLights(g,l,t,base,h) {
  const n=Math.max(2,Math.round(l/4)), pitch=l/n, edge=t*.5+.164;
  const first=g.children.length;
  for(let i=0;i<n;i++){
    const q=(i-n/2)*pitch, a=q+.397, b=a+.424, end=q+pitch;
    const high=h-.141, low=base+.046;
    sheet(g,0,0,t+.126,[[q,base-.141],[a,high],[b,high],[end,base-.038],
      [end,base-.184],[q,base-.184]],RIB);
    const face=[[q-.017,low],[a-.03,high],[b,high],[end,low]];
    standingSeam(g,0,0,t+.208,face,COIL,PLATE.iron);
    const glass=box(g,0,(high+low)*.5,(a+q)*.5-.043,t-.537,high-low-.099,.095,GLASS,0);
    glass.rotation.x=Math.atan2(a-q,high-low);
    box(g,0,h-.076,(a+b)/2,t+.368,.141,b-a+.192,STEEL,0);
    box(g,0,low,q,t+.381,.16,.211,RIM,0);
    for(let j=-2;j<=2;j++){
      const u=(t-.49)*j/4;
      beam(g,[u,low,q-.062],[u,high,a-.089],.085,LID,0);
      if(j%2===0) beam(g,[u,high,b],[u,low,end],.081,RIB,0);
    }
    for(const s of [-1,1]){
      const x=s*edge;
      beam(g,[x,base,q],[x,h-.078,a],.14,TIP,0);
      beam(g,[x,h-.073,b],[x,base,end],.147,STEEL,0);
      beam(g,[x,base+.064,q+.37],[x,high-.251,a+.042],.09,STEEL,0);
      box(g,x,base+.406,q+pitch*.368,.211,.417,.891,INSET,0);
      for(let k=0;k<3;k++) box(g,x+s*.107,base+.284+k*.117,q+pitch*.368,.108,.057,.776,STEEL,0);
      beam(g,[x,base+.217,q+pitch*.785],[x,base+.892,q+pitch*.337],.086,STEEL,0);
    }
  }
  const turn=new THREE.Matrix4().makeRotationY(RIGHT);
  for(const part of g.children.slice(first)) part.applyMatrix4(turn);
}

// Projecting cab with raked windows. Its lower apron and the sill spread
// the overhang onto the four inclined steel brackets underneath.
function signalRoom(g,l,t,base,h) {
  shell(g,l-.137,t-.136,base-.218,base+.279,.469,RIB,-.374);
  shell(g,l+.922,t+.874,base+.252,base+.454,.654,INSET);
  shell(g,l+.868,t+.833,base+.451,base+.601,.63,TIP);
  shell(g,l+.449,t+.415,base+.591,h-.584,.469,GLASS,-.194,h,[base+.606,h-.568]);
  const top=h-.634;
  shell(g,l+1.214,t+1.175,top,top+.163,.618,RIM);
  shell(g,l+1.175,t+1.139,top+.149,h-.094,.617,COIL,.398);
  shell(g,l+.425,t+.39,h-.109,h,.457,STEEL);
  for(const s of [-1,1]){
    for(const k of [-1,1]){
      const u=k*(l/2-.53), z=s*t/2;
      beam(g,[u,base-.731,z-.054*s],[u,base+.29,z+.353*s],.191,TIP,0);
      const x=k*(l/2-.212), a=s*(t/2-.247);
      beam(g,[x,base+.587,a+.477*s],[x,top,a+.68*s],.17,RIB,0);
      beam(g,[x+.451*k,base+.58,a],[x+.655*k,top,a],.159,RIB,0);
    }
    for(let i=-1;i<=1;i++){
      const u=i*(l-.67)/4;
      beam(g,[u,base+.596,s*(t/2+.224)],[u,top,s*(t/2+.436)],.103,IVORY,0);
    }
    beam(g,[s*(l/2+.249),base+.586,0],[s*(l/2+.452),top,0],.124,IVORY,0);
    box(g,0,base+.447,s*(t/2+.432),1.378,.129,.099,LAMP,0);
    box(g,0,top+.167,s*(t/2+.552),l+.127,.104,.097,SIGNAL,0);
  }
  // Directional aerial and cable entry under a flashed waterproof collar.
  const x=-l*.292, z=-t*.254;
  cylinder(g,x,h+.059,z,.339,.182,RIM,10,.202);
  cylinder(g,x,h+.828,z,.071,1.597,STEEL,7,.048);
  cylinder(g,x,h+1.607,z,.088,.199,TIP,7);
  beam(g,[x-.279,h+1.158,z+.148],[x+.948,h+1.158,z-.474],.076,STEEL,0);
  for(let j=0;j<4;j++) {
    const a=x+.361*j-.214, b=z-.181*j+.113;
    box(g,a,h+1.174,b,.056,.053,1.185-.131*j,LID,0).rotation.y=.464;
  }
  for(const side of [-1,1])
    beam(g,[x,h+.792,z],[x+.517,h+.031,z+.493*side],.042,RIB,0);
  panel(g,l*.193,h,.14,1.783,1.199,.216,.131,INSET);
  panel(g,l*.193,h+.195,.14,1.986,1.328,.114,.151,COIL);
  for(let i=0;i<5;i++) box(g,l*.193,h+.317,i*.204-.268,1.667,.043,.094,STEEL,0);
  pipe(g,[[x,h+.065,z],[x+.813,h+.076,z+.093],[x+1.059,h+.08,z+.706],
    [-.462,h+.064,.103],[l*.173,h+.083,.103]],.046,RIM);
  for(const s of [-1,1]) box(g,0,h+.024,s*t*.349,l-.362,.064,.081,RIM,0);
}

// Bent blades behind a raised guard. The radius is tied to the width
// of this end wall, including when the entire hall is turned on its lot.
function extractor(g,x,y,r,side) {
  const first=g.children.length;
  const ring=(rad,offset,depth,paint,inner=rad)=>{
    cylinder(g,0,0,offset,r*rad,depth,paint,16,r*inner).rotation.x=RIGHT;
  };
  ring(1.019,.046,.185,RIM,.942);
  ring(.934,.13,.11,FLAX,.919);
  ring(.861,.183,.061,INSET);
  const blade=new THREE.Shape();
  blade.moveTo(-.078*r,.098*r);
  blade.lineTo(-.18*r,.456*r);
  blade.lineTo(-.037*r,.748*r);
  blade.lineTo(.177*r,.769*r);
  blade.lineTo(.242*r,.38*r);
  blade.lineTo(.056*r,.115*r);
  const foil=new THREE.ExtrudeGeometry(blade,{depth:.054,bevelEnabled:false});
  for(let i=0;i<6;i++) {
    const part=mesh(foil,material(i%2 ? STEEL : LID),g,[0,0,.223]);
    part.rotation.set(.139,0,i*Math.PI/3,"ZXY");
  }
  ring(.236,.288,.172,RIB,.193);
  ring(.103,.387,.076,TIP);
  // The steel cage stands clear of the blades. Keep the guard thin
  // enough to see the dark mouth of the casing beneath it.
  for(let i=0;i<4;i++) box(g,0,0,.409+.008*i,r*1.739,.041,.044,STEEL,0).rotation.z=i*Math.PI/4;
  mesh(new THREE.TorusGeometry(.864*r,.048,4,20),material(RIM),g,[0,0,.39]);
  for(const s of [-1,1]) beam(g,[s*r*.841,0,.137],[s*r*.868,0,.394],.074,RIM,0);
  const turn=new THREE.Matrix4().makeRotationY(side*RIGHT).setPosition(x,y,0);
  for (const part of g.children.slice(first)) part.applyMatrix4(turn);
}

function gable(g,l,t,base,side,high,paint) {
  const x=(l/2-.059)*side, span=t-.936;
  plate(g,x,base/2+.235,0,span,base-.928,side*RIGHT,paint,PLATE.iron);
  for (const j of [-1,1]) {
    const z=j*span*.492;
    box(g,x+side*.053,base/2-.083,z,.198,base-.213,.134,RIM,0);
    box(g,x+side*.086,.67,z,.243,.632,.204,STEEL,0);
  }
  if(high && side===1){
    // Hot exhaust returns into the wall below the cab, separate from
    // the fresh air intake. The elbow has collars and support feet.
    const upper=base-.788, pipeAt=x+side*.193;
    const edge=span*.287;
    for(const s of [-1,1]){
      const z=s*edge;
      pipe(g,[[x-.237,.646,z],[pipeAt,.778,z],[pipeAt,1.546,z],
        [pipeAt,upper-.81,z],[pipeAt,upper,z],[x-.27,upper+.222,z]],.181,s===1?RIB:TIP);
      for(const y of [1.29,upper-.56]) cylinder(g,pipeAt,y,z,.228,.123,STEEL,10);
    }
    for(const y of [1.947,upper-1.193]){
      box(g,pipeAt-.117,y,0,.134,.206,span*.728,INSET,0);
      for(const s of [-1,1]) cylinder(g,pipeAt,y,s*edge,.201,.131,SIGNAL,9);
    }
    extractor(g,x,base*.534,Math.min(.985,span*.237),side);
  } else {
    const radius=Math.min(.305*span,(base-1.863)*.369);
    const by=high ? base*.628 : base*.569;
    extractor(g,x,by,radius,side);
    const y=by-radius-.219;
    box(g,x+side*.191,y,0,.569,.142,2*radius+.34,RIB,0);
    for(const j of [-1,1]){
      const z=j*radius*.77;
      beam(g,[x+.027*side,y-.317,z],[x+side*.467,y-.053,z],.091,RIM,0);
      if(y>2.3) beam(g,[x+(.031+.045*j)*side,.792,z],[x+(.048+.045*j)*side,y-.037,-z],.129,PINE,0);
      if(span>4.4){
        const u=j*(span*.5-.237);
        const height=base-.751;
        box(g,x+.074*side,(height+.609)/2,u,.213,height-.617,.235,STEEL,0);
        box(g,x+.119*side,height,u,.309,.312,.388,TIP,0);
        beam(g,[x+.156*side,by,u],[x+.068*side,by+radius*.639,z*.849],.145,RIB,0);
        beam(g,[x+.156*side,by,u],[x+.039*side,y,z],.145,RIB,0);
      }
    }
  }
}

function shutter(g,l,t,base,s,high) {
  const z=t/2, door=Math.min(3.425,base-.795);
  box(g,0,door/2-.134,s*z,3.661,door+.397,.31,RIM,0);
  box(g,0,door/2-.113,s*(z+.167),3.086,door+.031,.114,LID,0);
  const rows=Math.round(door/.278);
  for(let j=1;j<rows;j++) box(g,0,j*door/rows,s*(z+.231),3.165,.03,.048,STEEL,0);
  box(g,0,.145,s*(z+.244),3.181,.228,.12,INSET,0);
  box(g,0,.614,s*(z+.251),.561,.086,.125,STEEL,0);
  for(const a of [-1,1]){
    const x=a*1.652;
    box(g,x,door*.493,s*(z+.151),.162,door,.131,COIL,0);
    box(g,x,.86,s*(z+.215),.152,1.353,.094,WARN,0);
    beam(g,[x,door-.264,s*(z+.149)],[x,door+.145,s*(z+.731)],.081,STEEL,0);
  }
  const lip=[[0,door+.449],[.323,door+.451],[.861,door+.304],[.881,door+.172],
    [.811,door+.167],[.786,door+.221],[.303,door+.362],[0,door+.355]];
  sheet(g,0,s*z,4.042,lip.map(([u,y])=>[u*s,y]),TIP);
  cylinder(g,0,door+.163,s*(z+.247),.196,3.739,DEEP,10).rotation.z=RIGHT;
  box(g,0,door+.178,s*(z+.568),1.11,.109,.194,LAMP,0);
  if(l>4.71) {
    // Roller chain and guide shoe follow the handwheel axle.
    const x=s*1.911;
    box(g,x,door+.015,s*(z+.19),.325,.393,.339,STEEL,.042);
    pipe(g,[[x-.078,door+.112,s*(z+.343)],[x-.078,.799,s*(z+.34)],
      [x,.609,s*(z+.347)],[x+.082,.767,s*(z+.343)],[x+.081,door+.112,s*(z+.348)]],.019,SIGNAL);
    box(g,x,.755,s*(z+.196),.291,.087,.297,RIM,0);
  }
  if(!high || l<8) return;
  const span=l/2-3.164, level=door+.331;
  for(const j of [-1,1]){
    const x=j*(2.574+span*.5);
    box(g,x,2.071,s*(z+.024),span,2.072,.126,INSET,0);
    for(let k=0;k<7;k++)
      box(g,x,1.199+.286*k,s*(z+.125),span-.113,.179,.207,STEEL,0).rotation.x=s*.372;
    box(g,x,3.103,s*(z+.133),span+.163,.122,.363,RIB,0);
    box(g,x,1.041,s*(z+.104),span+.143,.139,.267,RIM,0);
    const u=x+j*(span-.137)*.5;
    beam(g,[u,level+.518,s*(z+.087)],[u-j*span*.769,base-1.799,s*(z+.097)],.154,RIB,0);
  }
}

// An enamel shift clock above the hoist. The two hands share a raised
// brass pivot. A shallow rim shades the face under the gallery's steel.
function shiftClock(g,z,y) {
  const face=(radius,offset,thick,paint,n=20)=>{
    const disc=cylinder(g,0,y,z+offset,radius,thick,paint,n);
    disc.rotation.x=RIGHT;
    disc.userData.keepAtRange=true;
  };
  for(const s of [-1,1]){
    box(g,s*1.451,y,z+.064,1.722,.173,.287,PINE,0);
    for(const i of [-1,0,1]){
      const x=s*(1.176+i*.322);
      box(g,x,y,z+.193,.158,.353-.069*i,.122,STEEL,0);
      box(g,x,y,z+.247,.096,.245-.058*i,.049,FLAX,0);
    }
  }
  face(1.054,.067,.259,RIB);
  face(.982,.208,.114,STEEL);
  face(.887,.255,.086,YARD.CREAM);
  for(let j=0;j<12;j++){
    const a=j*Math.PI/6;
    box(g,Math.sin(a)*.745,y+Math.cos(a)*.745,z+.304,.081,j%3 ? .143:.218,.049,RIM,0).rotation.z=-a;
  }
  beam(g,[-.394,y+.271,z+.349],[0,y,z+.349],.115,INSET,0);
  beam(g,[0,y,z+.361],[.501,y+.382,z+.361],.096,INSET,0);
  face(.11,.399,.061,TIP,10);
}

function platform(g,l,t,base,s,cab) {
  const z=t/2;
  const ledge=base-(cab?.043:1.83);
  if(!cab) {
    box(g,0,base-.921,s*z,l-.968,1.273,.164,INSET,0);
    box(g,0,base-.914,s*(z+.091),l-1.088,1.057,.133,GLASS,0);
    for(let j=-2;j<=2;j++) box(g,j*(l-1.183)/6,base-.929,s*(z+.154),.114,1.223,.119,LID,0);
  }
  const n=Math.ceil(l/2.841), width=l-1.224;
  const walk=ledge-(cab?.198:.023);
  box(g,0,walk,s*(z+.357),width+.416,.169,.967,PINE,0);
  box(g,0,walk-.043,s*(z+.836),width+.481,.111,.079,RIB,0);
  for(let i=0;i<=n;i++){
    const a=width*(i/n-.5);
    beam(g,[a,walk-.588,s*(z-.033)],[a,walk-.104,s*(z+.736)],.093,RIM,0);
    box(g,a,walk+.475,s*(z+.759),.067,.94,.073,STEEL,0);
  }
  for(const y of [.451,.949]) box(g,0,walk+y,s*(z+.761),width+.111,.062,.073,FLAX,0);
  if(cab) {
    // A narrow maintenance gate, with a ladder landing at the upper sill.
    if(s>0) shiftClock(g,z,(walk+3.864)/2);
    else {
      const x=s*(l/2-.857);
      box(g,.048,5.203,s*(z+.041),2.771,.864,.146,RIB,0);
      box(g,.048,5.203,s*(z+.126),2.562,.727,.071,INSET,0);
      for(let i=-2;i<=2;i++) box(g,.048,5.203+i*.131,s*(z+.207),2.466,.067,.177,STEEL,0).rotation.x=-.368;
      pipe(g,[[1.167,5.641,-z],[1.742,5.804,-z-.142],[2.338,5.63,-z-.172],
        [2.303,.984,-z-.17],[2.178,.677,-z+.066]],.064,RIB);
      for(const j of [-1,1]){
        const u=x+.341*j;
        cylinder(g,u,(walk+.732)/2,s*(z+.926),.046,walk+.699,STEEL,7);
        for(const y of [.904,walk*.553,walk]) beam(g,[u,y,s*(z-.072)],[u,y,s*(z+.916)],.071,RIM,0);
      }
      for(let i=.39;i<walk+.341;i+=.328) box(g,x,i,s*(z+.927),.683,.051,.044,LID,0);
    }
  } else {
    const level=ledge-.664;
    box(g,0,level,s*(z+.081),l-.367,.23,.282,TIP,0);
    pipe(g,[[-l/2+.261,level-.089,s*z],[-l/2+.711,level-.367,s*(z+.163)],
      [0,level-.357,s*(z+.184)],[l/2-.783,level-.372,s*(z+.166)],[l/2-.187,level-.091,s*z]],.115,RIB);
    for(const i of [-1,0,1]) box(g,l*i*.33,level-.303,s*(z+.133),.136,.411,.33,STEEL,0);
    for (const a of [-1,1]) {
      const x=a*l*.305;
      box(g,x,3.854,s*(z+.072),l*.232,.664,.174,PINE,0);
      for(let j=-1;j<=1;j++) {
        box(g,x+j*l*.067,3.853,s*(z+.154),l*.058,.52,.076,GLASS,0);
      }
      box(g,x,4.221,s*(z+.105),l*.253,.069,.431,TIP,0);
    }
  }
}

// A small projecting observation deck. The cable from the searchlight
// returns under the nose and runs down the side opposite the ladder.
export function observationDeck(g,w,h,d) {
  const y=h-1.638, z=d/2, edge=z+.743;
  const width=w+.345;
  box(g,0,y,z+.393,width,.121,.831,RIB,0);
  box(g,0,y-.018,edge+.051,width+.105,.087,.081,FLAX,0);
  for(const s of [-1,1]){
    const x=(width/2-.105)*s;
    beam(g,[x*.611,y-.824,z-.119],[x,y-.054,edge],.141,RIM,0);
    box(g,x,y+.318,edge,.073,.703,.073,STEEL,0);
    beam(g,[x,y+.663,z+.147],[x,y+.663,edge],.067,RIM,0);
  }
  for(const v of [.292,.648]) box(g,0,y+v,edge,width-.156,.06,.061,PINE,0);
  const x=w*.202, level=y-.38;
  box(g,x,y-.198,edge-.226,.143,.389,.129,STEEL,0);
  cylinder(g,x,level,edge-.145,.187,.398,COIL,10,.289).rotation.x=RIGHT+.384;
  cylinder(g,x,level-.067,edge+.046,.243,.064,IVORY,10).rotation.x=RIGHT+.384;
  pipe(g,[[x,level,edge-.251],[x+.342,level+.152,z+.213],[x+.153,level-.321,z+.105],
    [x+.172,1.434,z+.084],[x+.069,1.355,z-.023]],.031,RIB);
  box(g,x+.129,1.317,z+.038,.264,.377,.151,STEEL,0);
  box(g,x+.129,1.317,z+.124,.138,.134,.044,TIP,0);
}

export function hall(g,w,h,d) {
  const l=Math.max(w,d),t=Math.min(w,d),first=g.children.length;
  const high=h>7, cab=high && l<8;
  const base=h-(cab ? 2.712 : high ? 1.814 : 1.27);
  const paint=high ? SIGNAL : IVORY;
  shell(g,l,t,-1.33,.767,.379,BASE,.042,h);
  shell(g,l-.218,t-.213,.696,base-.034,.333,paint,0,h);
  shell(g,l+.257,t+.193,base-.258,base+.019,.298,RIM);
  shell(g,l-.06,t-.058,.663,.816,.37,STEEL);
  if(cab) signalRoom(g,l,t,base,h);
  else if(high) northLights(g,l,t,base,h);
  else ridge(g,l,t,base,h);
  for(const s of [-1,1]){
    const z=s*(t/2-.064);
    plate(g,0,(base+.544)/2,z,l-.924,base-.936,s>0?0:Math.PI,paint);
    gable(g,l,t,base,s,high,paint);
    if(high) platform(g,l,t,base,s,cab);
    shutter(g,l,t,base,s,high);
    for(const k of [-1,1]){
      const u=k*(l/2-.342);
      box(g,u,base*.5,z,.267,base-.247,.184,TIP,0);
      box(g,u,1.113,z+s*.052,.293,.533,.197,RIM,0);
      box(g,u,base-.399,z+s*.069,.331,.286,.178,RIM,0);
    }
    if(!cab && l>4.71) {
      const u=s*(l/2-.565);
      pipe(g,[[u,base+.031,z],[u,base-.432,z+s*.212],[u,.533,z+s*.194],
        [u-.131*s,.217,z+s*.231],[u-.252*s,.159,z+s*.293]],.079,RIB);
      for(const y of [.816,base-.581]) cylinder(g,u,y,z+s*.216,.11,.107,STEEL,9);
    }
  }
  alongWall(g,first,w,d);
}
