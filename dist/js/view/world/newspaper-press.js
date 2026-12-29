import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../engine/world/geometry/primitives.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { FILM_GATE, NEWS_TOWER, PRESS_SECONDS } from "../../content/campaign/field-jobs.js";
import { INSET, COIL, STEEL, EDGE, SIGNAL, WARN, IVORY, RED } from "./geometry/factory-paint.js";
import { assembly, workGrip } from "./geometry/props.js";
import { delivery, leaves, newspaperFan, streetDispatch } from "./press-delivery.js";
import { inkTrain, pressBands } from "./geometry/workshop-tools.js";
import { cargoDisplay } from "./site-cargo.js";

const WHITE = "#fff7dc", CHERRY = "#d04e46";
const HALF = Math.PI/2;

// The contact prints, typewriter and tower share one picture gate and
// headline crop. The third channel uses the entire edition (plateUV defaults).
export const PRESS_CROPS = [[.031,.301,.354,.569],[.408,.351,.569,.324],[]];

function counter(p, x, wheel) {
  box(p,x,1.04,2.24,.94,1.39,.38,STEEL);
  box(p,x,1.04,2.44,.82,1.25,.08,INSET);
  if (wheel) {
    cylinder(p,x,1.04,2.49,.206,.099,STEEL,16).rotation.x=HALF;
    cylinder(p,x,1.04,2.579,.12,.119,SIGNAL,12).rotation.x=HALF;
  } else for (const dx of [-.312,.312]) {
    box(p,x+dx,1,2.496,.104,.901,.051,STEEL,0);
    cylinder(p,x+dx,1,2.537,.028,.83,EDGE,8);
    for (const y of [.565,1.429]) box(p,x+dx,y,2.549,.123,.064,.139,SIGNAL,0);
  }
}

// The press lever slides on both rails. The two selectors ride on a
// single shoe at the chosen gate. Keep the sleeve on the existing hand line.
function handle(live,x,index) {
  const parts=new THREE.Group(), span=index===2 ? .312 : .251;
  const axle=(x,r,w,c)=>cylinder(parts,x,0,.11,r,w,c,12).rotation.z=HALF;
  axle(0,.047,span*2+.088,EDGE);
  axle(0,.077,span*2-.049,index===0?SIGNAL:RED);
  for (const s of [-1,1]) {
    axle(s*(span-.022),.086,.029,INSET);
    if (index===2) {
      box(parts,s*span,0,-.02,.08,.105,.296,STEEL,0);
      box(parts,s*span,0,-.096,.125,.162,.087,SIGNAL,0);
    }
  }
  if (index!==2) {
    box(parts,0,0,-.072,.154,.17,.088,STEEL,0);
    cylinder(parts,0,0,.012,.056,.215,EDGE,10).rotation.x=HALF;
  }
  const lever=assembly(live,parts);
  lever.position.set(x,1.22,2.63);
  return lever;
}
// The same plate feeds the operator, the four tower faces, and the press.
// 0–8 = three photos × three headlines, 9 = daily, 10 = film, 11 = station.
export function plateUV(uv, start, tile, rows=1, x=.004, y=.007, w=.992, h=.986) {
  for(let k=0;k<2*(rows+1);k++) uv.setXY(start+k,
    (tile%3+x+w*(k%2))/3,1-(Math.floor(tile/3)+y+h*(k>>1)/rows)/4);
  uv.needsUpdate=true;
}

// The masthead unreels over the canopy. The negative, headline and
// back copy reference the same artwork as the plates inside the press.
export function pressFront(parent,p,map,h,rear) {
  const y=h-1.42, paper=new THREE.PlaneGeometry(9.04,1,1,16);
  const {position,uv}=paper.attributes;
  for(let i=0;i<=16;i++) {
    const t=i/16, bend=1-Math.pow(1-t,7);
    for(let j=0;j<2;j++) position.setXYZ(2*i+j,(j-.5)*9.04,
      y+.87-1.73*t+.11*Math.cos(Math.PI*(t-.5)),2.93+.47*bend+.68*t**6);
  }
  paper.computeVertexNormals();
  plateUV(uv,0,0,16,.005,.006,.99,.281);
  const back=new THREE.PlaneGeometry(5.8,.955).rotateY(Math.PI).translate(0,y,rear-.15);
  plateUV(back.attributes.uv,0,0,1,.005,.006,.99,.261);
  const film=new THREE.PlaneGeometry(3.33,.96).translate(0,4.108,2.94);
  plateUV(film.attributes.uv,0,10,1,.005,.003,.99,.984);
  for (const k of [-1,1]) {
    box(p,k*4.85,y,2.76,.44,2.28,1.13,CHERRY,.092);
    box(p,k*4.85,y,3.325,.29,1.77,.07,SIGNAL,.043);
    for(const yy of [y+.81,y-.86]){
      if(k===1) cylinder(p,0,yy,3.03,.31,9.56,IVORY,16).rotation.z=HALF;
      cylinder(p,k*4.69,yy,3.03,.401,.24,STEEL,12).rotation.z=HALF;
      cylinder(p,k*4.753,yy,3.03,.347,.121,SIGNAL,12).rotation.z=HALF;
      cylinder(p,k*4.85,yy,3.375,.19,.13,STEEL,8).rotation.x=HALF;
    }
    box(p,k*3.14,4.12,2.794,3.07,.12,.102,SIGNAL,0);
    cylinder(p,k*1.84,4.11,2.836,.243,1.16,INSET,12);
    for (const yy of [3.59,4.63]) cylinder(p,k*1.84,yy,2.836,.28,.105,SIGNAL,12);
  }
  const print=new THREE.MeshStandardMaterial({map,roughness:.93,side:THREE.DoubleSide});
  mesh(mergeGeometries([paper,back,film]),print,parent).castShadow=false;
}

// The left bench is a film winder. The other has a platen and a bank
// of type keys. The lever determines when each operator commits their half.
function typeCases(fixed,live,print) {
  const panes=[], reels=[];
  for (const side of [-1,1]) {
    const x=side*3.85;
    box(fixed,x,1.059,2.473,.96,1.16,.064,INSET,0);
    box(fixed,x,1.22,2.512,.584,.083,.053,STEEL,0);
    for (let k=-1;k<=1;k++) {
      box(fixed,x+k*.249,.926,2.512,.083,.626,.043,STEEL,0);
      box(fixed,x+k*.249,.965,2.533,.033,.51,.017,INSET,0);
      box(fixed,x+k*.249,.62,2.527,.113,.059,.063,SIGNAL,0);
    }
  }
  const x=-3.85;
  box(fixed,x,2.28,2.022,1.53,1.55,.57,"#774735",.035);
  box(fixed,x,2.28,2.317,1.452,1.46,.046,"#b77c4b",0);
  for (const k of [-1,1]) {
    // Reels sit on opposite sides of the contact print.
    const rx=x+k*.52;
    cylinder(fixed,rx,1.938,2.422,.199,.157,INSET,16).rotation.x=HALF;
    for (const z of [2.35,2.506]) cylinder(fixed,rx,1.938,z,.211,.025,STEEL,16).rotation.x=HALF;
    const face=new THREE.Group();
    for (let i=0;i<4;i++) {
      const a=i*HALF+.42;
      cylinder(face,.122*Math.sin(a),.122*Math.cos(a),0,.049,.009,INSET,8).rotation.x=HALF;
    }
    const reel=assembly(live,face);
    reel.position.set(rx,1.938,2.523);
    reels.push(reel);
    cylinder(fixed,rx,1.938,2.546,.044,.078,SIGNAL,8).rotation.x=HALF;
    box(fixed,x+k*.35,1.968,2.419,.58,.034,.071,INSET,0).rotation.z=k*.41;
  }
  box(fixed,x,1.963,2.449,.688,.682,.23,INSET,.056);
  panes.push(new THREE.PlaneGeometry(.591,.591*251/276).translate(x,1.96,2.57));
  const pins=[];
  for(let i=0;i<3;i++) {
    const a=[-.1,.146,-.128][i], px=x+(i-1)*.47, py=[2.57,2.698,2.537][i];
    const shot=new THREE.PlaneGeometry(.376,.376*251/276).rotateZ(a).translate(px,py,2.375);
    plateUV(shot.attributes.uv,0,i*3,1,...PRESS_CROPS[0]);
    panes.push(shot);
    box(fixed,px,py-.018,2.356,.413,.454,.024,WHITE,0).rotation.z=a;
    const pin=[px,py+.165,2.41];
    if (i) beam(fixed,pins[i-1],pin,.012,CHERRY);
    pins.push(pin);
    cylinder(fixed,px,pin[1],2.412,.033,.065,CHERRY,8).rotation.x=HALF;
  }
  const tx=3.85;
  box(fixed,tx,1.686,2.231,1.482,.203,.847,"#356966",.053);
  box(fixed,tx,1.851,2.151,1.352,.117,.84,INSET,.03).rotation.x=.267;
  for(let row=0;row<3;row++) for(let i=0;i<8-row;i++) {
    const key=cylinder(fixed,tx+(i-3.5+row*.5)*.139,1.933-row*.044,2.128+row*.156,.058,.089,row===2&&i===5?CHERRY:IVORY,8);
    key.rotation.x=.26;
  }
  box(fixed,tx,1.783,2.563,.727,.068,.107,SIGNAL,.02);
  box(fixed,tx,2.045,1.96,1.382,.39,.417,"#356966",.061);
  cylinder(fixed,tx,2.288,2.015,.117,1.414,INSET,12).rotation.z=HALF;
  for(const k of [-1,1]) {
    cylinder(fixed,tx+k*.72,2.288,2.015,.13,.106,SIGNAL,12).rotation.z=HALF;
    box(fixed,tx+k*.62,2.12,2.11,.088,.402,.11,STEEL,.018).rotation.x=-.31;
  }
  box(fixed,tx,2.597,2.022,1.193,.705,.046,WHITE,0).rotation.x=-.217;
  panes.splice(1,0,new THREE.PlaneGeometry(1.093,.35).rotateX(-.217).translate(tx,2.671,2.048));
  const geo=mergeGeometries(panes), {uv,position}=geo.attributes;
  const paper=position.array.slice(12,24);
  mesh(geo,print,live).castShadow=false;
  let last, from, frame, stop, change, struck;
  return (edition,handles,time,stroke)=>{
    const row=Math.floor(edition/3);
    if (last!==edition) {
      last=edition;
      handles[1].position.x=tx+(edition%3-1)*.249;
      plateUV(uv,4,edition,1,...PRESS_CROPS[1]);
    }
    if (row!==stop) {
      from=frame ?? row;
      stop=row;
      change=time;
    }
    if (frame!==stop) {
      frame=from+(stop-from)*smooth(0,.18,time-change);
      handles[0].position.x=x+(frame-1)*.249;
      for (const reel of reels) reel.rotation.z=frame*3.48;
      plateUV(uv,0,10,1,frame*.5*(1-FILM_GATE),88/432,FILM_GATE,256/432);
    }
    if (struck===stroke) return;
    struck=stroke;
    // The proof advances out of the platen along the slanted paper rest.
    const feed=.108*(stroke-1);
    for (let k=0;k<4;k++) {
      position.setY(4+k,paper[k*3+1]+feed);
      position.setZ(4+k,paper[k*3+2]-.22*feed);
    }
    position.needsUpdate=true;
  };
}

// These are the two pieces of ONE plate, at the same scale as the masthead.
// Either side can be impressed first. Retracting a handle pulls its piece back.
function composePlate(fixed,live,print) {
  const w=2.52,h=w*9/16, left=.398, head=.268, y=2.344;
  box(fixed,0,y,1.703,2.78,1.685,.121,STEEL,.05);
  box(fixed,0,y,1.778,2.63,1.55,.028,INSET,0);
  // The web comes off the front tangent of the stock roll, behind the
  // travelling pressure bar. The blank is unprinted paper from tile 11.
  const reelY=y+h/2+.128;
  cylinder(fixed,0,reelY,1.695,.113,w+.035,WHITE,18).rotation.z=HALF;
  cylinder(fixed,0,reelY,1.695,.044,w+.433,SIGNAL,10).rotation.z=HALF;
  box(fixed,0,y,1.799,w+.035,h+.066,.011,IVORY,0);
  const blank=new THREE.PlaneGeometry(w,h+.254).translate(0,.018,-.005);
  plateUV(blank.attributes.uv,0,11,1,.017,.019,.966,.124);
  const top=new THREE.PlaneGeometry(w,h*head).translate(0,(1-head)*h/2,0);
  const photo=new THREE.PlaneGeometry(w*left,h*(1-head)).translate((left-1)*w/2,-head*h/2,0);
  const article=new THREE.PlaneGeometry(w*(1-left),h*(1-head)).translate(left*w/2,-head*h/2,0);
  const sheet=mergeGeometries([top,photo,article,blank]), {uv,position}=sheet.attributes;
  sheet.computeBoundingSphere();
  position.setUsage(THREE.DynamicDrawUsage);
  const plate=mesh(sheet,print,live,[0,y,1.813]);
  plate.castShadow=false;
  plateUV(uv,0,0,1,.004,.007,.992,.986*head);
  const slide=new THREE.Group();
  cylinder(slide,0,0,-.025,.045,2.71,STEEL,10).rotation.z=HALF;
  for(const s of [-1,1]) {
    box(fixed,s*1.339,reelY,1.7,.097,.235,.218,COIL,0);
    cylinder(fixed,s*1.341,reelY,1.828,.052,.048,EDGE,8).rotation.x=HALF;
    box(fixed,s*1.33,y,1.82,.046,1.57,.084,EDGE,0);
    box(slide,s*1.33,0,0,.132,.121,.118,SIGNAL,.018);
  }
  const bar=assembly(live,slide);
  bar.position.set(0,y+h/2+.036,1.883);
  let last, a, b;
  function imprint(start,edition,x,width,t) {
    const bottom=h*(.5-head-(1-head)*t);
    position.setY(start+2,bottom);
    position.setY(start+3,bottom);
    plateUV(uv,start,edition,1,.004+.992*x,.007+.986*head,.992*width,.986*(1-head)*t);
    position.needsUpdate=true;
  }
  return (edition,subject,story,align,impression,running)=>{
    plate.visible=!running;
    if (a!==subject || last!==edition) imprint(4,edition,0,left,subject);
    if (b!==story || last!==edition) imprint(8,edition,left,1-left,story);
    a=subject; b=story; last=edition;
    // Register each half of the plate against the roller, then lock it.
    const pass=align*5, u=pass%1;
    const strike=smooth(.16,.35,u), release=smooth(.53,.94,u);
    const bounce=smooth(.35,.417,u)-smooth(.42,.516,u);
    const stroke=strike-release-.087*bounce;
    bar.position.y=y+(h+.072)*(.5-stroke-impression);
    bar.position.z=1.883-.021*stroke;
    bar.rotation.z=.021*Math.sin(Math.PI*pass)*(1-strike+release)*(1-align);
  };
}

// Above the sidewalk the four screens return around the corners. The
// compound sits 3.35 m behind the inlet, the overhang projects to the rear.
export function marquee(p,formats) {
  const {z,width,sill,roof,crown,outlet}=NEWS_TOWER;
  const faces=[], mid=z+3.35, half=width/2, w=width-.64, cap=roof-.22;
  const bar=(x,y,z,w,h,d,c)=>box(p,x,y,z,w,h,d,c,0);
  bar(0,2.22,0,7.2,4.56,7.2,COIL);
  bar(0,.31,0,7.35,.82,7.35,STEEL);
  bar(0,2.5,0,7.26,.22,7.26,WHITE);
  bar(0,4.45,0,7.31,.26,7.31,STEEL);
  bar(0,6.3,0,6.41,3.94,6.41,INSET);
  // The feed cabinet turns into the screened overhang above the lift.
  for (let i=-2;i<=2;i++) bar(0,6.31+i*.5,3.22,5.63,.18,.24,COIL);
  for (const s of [-1,1]) {
    beam(p,[s*.63,4.52,3.52],[s*2.96,7.98,3.52],.31,STEEL,0);
    bar(s*2.95,6.3,3.32,.19,3.38,.26,SIGNAL);
    cylinder(p,s*.41,6.31,3.41,.212,3.61,CHERRY,8);
  }
  for (const x of [-1,1]) for (const s of [-1,1]) {
    const edge=x*(half-.15), dz=mid+s*(half-.15);
    bar(x*3.42,2.3,s*3.42,.39,4.73,.39,STEEL);
    beam(p,[x*3.18,4.39,s*3.18],[edge,sill+.16,dz],.47,STEEL,0);
    beam(p,[x*2.99,5.88,s*1.13],[edge,sill,dz],.22,SIGNAL,0);
    bar(edge,(cap+sill)/2,dz,.32,cap-sill,.32,COIL);
  }
  bar(0,(roof+sill)/2,mid,width-.15,roof-sill,width-.15,INSET);
  // Service decks, drip edges and face openings share a datum on all sides.
  for(const y of [sill+.17,18.86,23.16,29.93,cap]) {
    bar(0,y,mid,width+.38,.34,width+.38,STEEL);
    bar(0,y+.128,mid,width+.44,.104,width+.44,y>29 ? SIGNAL : EDGE);
    bar(0,y-.228,mid,width+.18,.125,width+.18,CHERRY);
  }
  const heights=[13.49,21.01,26.55];
  for(let i=0;i<heights.length;i++) for(let j=0;j<4;j++) {
    const a=j*HALF, h=w/formats[i], y=heights[i];
    faces.push(new THREE.PlaneGeometry(w,h).translate(0,y,half+.014).rotateY(a).translate(0,0,mid));
  }
  // Two pairs of feed rollers throw the local edition over the square.
  const lip=mid+outlet.z, row=outlet.y, slot=outlet.x;
  bar(0,row,mid,width+.016,.98,width+.016,CHERRY);
  for(const s of [-1,1]) {
    bar(s*slot,row,lip-1,2.63,1.69,1.32,COIL);
    bar(s*slot,row,lip-.31,2.42,1.29,.18,IVORY);
    bar(s*slot,row,lip-.18,2.19,1.07,.14,INSET);
    for(const dy of [-.37,.37])
      cylinder(p,s*slot,row+dy,lip-.13,.184,2.08,SIGNAL,10).rotation.z=HALF;
    bar(s*slot,row-.66,lip-.21,2.46,.12,.8,STEEL);
  }
  // A pressure pipe carries the stack up the tapered steel lattice.
  const height=crown-roof;
  for(let i=0;i<6;i++) {
    const base=roof+i*height/6, y=base+height/12, side=2.86-.336*i;
    cylinder(p,0,y,mid,1.26-i*.075,height/6,i%2 ? WHITE : CHERRY,12,1.185-i*.075);
    bar(0,base+.07,mid,2*side+.21,.19,2*side+.21,i%2 ? STEEL : COIL);
    for (const s of [-1,1]) {
      const from=(i%2?1:-1)*side, to=(i%2?-1:1)*(side-.336);
      beam(p,[from,base,mid+s*side],[to,base+height/6,mid+s*(side-.336)],.105,EDGE,0);
      beam(p,[s*side,base,mid+from],[s*(side-.336),base+height/6,mid+to],.105,EDGE,0);
    }
  }
  for(const x of [-1,1]) for (const s of [-1,1])
    beam(p,[x*2.86,roof,mid+s*2.86],[x*.844,crown,mid+s*.844],.19,STEEL,0);
  cylinder(p,0,crown-.37,mid,1.29,.54,SIGNAL,12);
  cylinder(p,0,crown+.46,mid,.72,1.21,CHERRY);
  cylinder(p,0,crown+1.19,mid,.41,.27,WARN);
  return faces;
}

function distribute(parent,fixed,live,cargo,fold,print,label,ground) {
  const parcel=leaves(-.215);
  pressBands(parcel,CHERRY);
  const pack=assembly(null,parcel), inlet=cargo.handoff ?? {x:12,y:1.19,z:1.19};
  const band=mesh(label,print,pack,[0,.218,0]);
  band.rotation.x=-HALF;
  band.castShadow=false;
  cargoDisplay(parent,cargo,[pack],()=>pack.clone(),inlet,p=>p.progress>=1);
  const {x,z,width,roof,crown}=NEWS_TOWER, rail=width/2+.75, top=roof+.44;
  const inletRail=.78, length=inletRail-z;
  for (const s of [-1,1]) {
    box(fixed,12+s*.81,2.52,.44,.184,4.98,.42,STEEL,0);
    for (const y of [1.65,2.04,2.43]) box(fixed,12+s*.812,y,.677,.164,.157,.038,WARN,0).rotation.z=-s*.62;
    cylinder(fixed,x+rail+s*.32,top*.5,.57,.13,top+.33,STEEL,10);
    box(fixed,x+rail+s*.32,.41,.57,.48,.88,.58,COIL,0);
  }
  box(fixed,12,1.68,.287,1.6,2.14,.18,INSET,0);
  // The shelf and its brackets ride the
  // same two rails as the bundle until it rolls into the rooftop chute.
  const shelf=new THREE.Group();
  box(shelf,0,0,0,1.69,.15,.91,SIGNAL,.023);
  for (const s of [-1,1]) {
    box(shelf,s*.74,.091,0,.079,.139,.87,INSET,0);
    box(shelf,s*.445,-.089,-.226,.146,.158,.888,STEEL,0);
    box(fixed,x+s*.745,top+.20,z+length*.5,.115,.261,length-.08,SIGNAL,0);
  }
  const lift=assembly(live,shelf);
  box(fixed,x,top,z+length*.5,1.55,.15,length,STEEL,0);
  for (const y of [4.17,top]) box(fixed,x+rail*.5,y,inletRail,rail+.78,.21,.25,STEEL,0);
  for (const y of [8.27,18.86,23.16,29.93,32.58])
    box(fixed,x+rail-.63,y,.415,2.11,.21,.418,COIL,0);
  const ports=new THREE.Group();
  // The horn axes are also the launch vectors. The last ring sits exactly
  // on the origin of the folded copies, clear of the lattice below.
  const pitch=.451, mouth=3.34;
  for (let i=0;i<3;i++) {
    const a=i*2*Math.PI/3;
    const pipe=(r,h,bottom,top,col)=>{
      const d=r*Math.cos(pitch);
      cylinder(ports,Math.sin(a)*d,r*Math.sin(pitch),Math.cos(a)*d,bottom,h,col,12,top)
        .rotation.set(HALF-pitch,a,0,"YXZ");
    };
    pipe(.935,1.46,.45,.51,STEEL);
    pipe(1.48,.24,.58,.6,SIGNAL);
    pipe(2.39,1.77,.53,1.025,CHERRY);
    pipe(3.22,.23,1.051,1.084,IVORY);
    pipe(mouth,.023,.89,.89,INSET);
  }
  const head=assembly(live,ports,2.3);
  head.position.set(x,crown,z);
  const car=pack.clone();
  live.add(car);
  const shower=newspaperFan(parent,live,fold,print,ground,pitch,mouth);
  const dispatch=streetDispatch(fixed,live);
  let previous, loaded, placed=-1;
  return (pose,time)=>{
    const {finish:t=0,saved}=pose;
    if (saved && loaded===0) placed=time;
    if (previous===t && loaded===saved && placed<0) return;
    loaded=saved;
    const feed=smooth(2.54,3.195,t);
    const {start,stop}=NEWS_TOWER, p=t-start, q=t-stop;
    const spinning=smooth(0,.126,p)-smooth(0,.17,q);
    const kick=.12*(smooth(-.18,-.025,p)-smooth(-.025,.024,p))-.31*(smooth(-.025,.037,p)-smooth(.037,.273,p))
      +spinning*(.067*Math.sin(p*43)+.028*Math.cos(p*79))+.17*(smooth(-.06,.077,q)-smooth(.077,.28,q));
    dispatch(t,kick);
    head.position.y=crown+kick;
    head.scale.x=head.scale.z=1+kick*.38;
    car.visible=!!saved && feed<1;
    const seat=smooth(.596,.778,t)-smooth(.778,1.188,t);
    const brake=smooth(1.96,2.105,t)-smooth(2.105,2.398,t);
    const travel=t<3.21 ? t : Math.max(0,2.54-(t-3.21)*.865);
    lift.position.set(inlet.x+rail*(smooth(.778,1.188,travel)-smooth(2.105,2.54,travel)),
      inlet.y-.31+3.29*smooth(.088,.778,travel)+(top-4.17)*smooth(1.188,2.105,travel),inlet.z);
    car.position.copy(lift.position);
    const age=time-placed;
    if (age>=.431 || !saved) placed=-1;
    const give=placed<0 ? 0 : Math.sin(29*age)*Math.exp(-9*age);
    car.scale.set(1+.122*give,1-.217*give,1+.093*give);
    car.position.y+=.31+.085*seat+.145*brake-.047*give;
    car.rotation.z=.119*(brake-seat)+.051*give;
    car.position.z-=(inlet.z-z)*feed;
    if (previous===t) return;
    previous=t;
    shower(t,kick);
  };
}

export function movingPress(parent, fixed, live, cargo, map, ground) {
  for (const x of [-1.34,1.34]) counter(fixed,x,x===-1.34);
  const newsprint=new THREE.MeshStandardMaterial({map,roughness:.96});
  const setType=typeCases(fixed,live,newsprint);
  // Folded copies slide down the delivery tray between the drive wheels.
  box(fixed,0,.535,2.29,1.55,.088,.98,STEEL,.026);
  for(const s of [-1,1]) {
    // Bearing blocks carry the long drum and the short impression roller.
    const x=s*2.62;
    box(fixed,x,1.81,1.743,.286,2.59,.308,COIL,.045);
    box(fixed,s*2.062,3.009,1.75,1.38,.216,.306,COIL,0);
    box(fixed,s*2.346,2.752,1.777,.151,.675,.155,STEEL,0).rotation.z=s*.818;
    box(fixed,x,.659,1.838,.474,.203,.583,STEEL,0);
    cylinder(fixed,x,1.449,1.77,.292,.386,STEEL,16).rotation.z=HALF;
    cylinder(fixed,s*2.817,1.449,1.77,.179,.045,SIGNAL,12).rotation.z=HALF;
    for(const y of [1.449,3.009]) {
      cylinder(fixed,x,y,1.982,.122,.192,INSET,12).rotation.x=HALF;
      cylinder(fixed,x,y,2.089,.074,.052,SIGNAL,6).rotation.x=HALF;
    }
    box(fixed,s*.77,1.007,1.802,.181,.643,.4,STEEL,0);
    cylinder(fixed,s*.77,1.158,1.77,.139,.198,INSET,12).rotation.z=HALF;
    cylinder(fixed,s*.77,1.158,2.018,.067,.053,SIGNAL,6).rotation.x=HALF;
    box(fixed,.727*s,.61,2.32,.057,.19,.94,SIGNAL,.01);
    box(fixed,.685*s,.379,2.47,.118,.51,.108,STEEL,0).rotation.x=.796;
    for (const z of [1.964,2.616]) cylinder(fixed,.76*s,.619,z,.047,.047,STEEL,8).rotation.z=HALF;
  }
  for(let i=0;i<5;i++)
    cylinder(fixed,0,.619,1.964+.163*i,.071,1.415,i%2?INSET:STEEL,10).rotation.z=HALF;
  const handles = [-3.85,3.85,1.34].map((x,i)=>handle(live,x,i));
  parent.userData.handles = { subject: workGrip(handles[0]), story: workGrip(handles[1]), cord: workGrip(handles[2]) };
  const setPlate=composePlate(fixed,live,newsprint);
  const cylinderParts = new THREE.Group();
  cylinder(cylinderParts,0,0,0,.181,5.12,STEEL,16).rotation.z=HALF;
  cylinder(fixed,0,1.158,1.77,.094,1.426,STEEL,16).rotation.z=HALF;
  for (let j=0;j<3;j++) {
    const a = j*2*Math.PI/3;
    box(cylinderParts,0,.177*Math.cos(a),.177*Math.sin(a),5.14,.016,.033,SIGNAL,0).rotation.x=a;
  }
  inkTrain(fixed,cylinderParts);
  const drum = assembly(live,cylinderParts);
  drum.position.set(0,1.449,1.77);
  const ink=cylinder(live,0,1.449,1.77,.184,1.34,INSET,16);
  ink.rotation.z=HALF;
  ink.castShadow=false;
  let last;
  // Front and back stay legible even during a flip, with one instanced draw.
  const page = new THREE.PlaneGeometry(1.27,.714,1,6);
  const fold = mergeGeometries([page,page.clone().rotateY(Math.PI)]);
  const pos = fold.attributes.position;
  const curl=pos.clone();
  for (let i=0;i<pos.count;i++) {
    const y=pos.getY(i);
    pos.setZ(i,-.116*y*y);
    curl.setXYZ(i,0,0,y*(1.38*y+.336*pos.getX(i)));
  }
  fold.morphTargetsRelative=true;
  fold.morphAttributes.position=[curl];
  fold.computeVertexNormals();
  plateUV(fold.attributes.uv,page.attributes.position.count,9,6);
  page.dispose();
  const label=new THREE.PlaneGeometry(1.209,.68);
  const feed=delivery(fixed,live,newsprint,cargo.goods[0],label);
  const rain = distribute(parent,fixed,live,cargo,fold,newsprint,label,ground);
  return (time,mask,pose,progress,roll) => {
    const edit=pose.edition ?? 4;
    const subject=mask&1 ? 1 : pose.subject ?? 0, story=mask&2 ? 1 : pose.story ?? 0;
    setType(edit,handles,time,story);
    if (last!==edit) {
      plateUV(fold.attributes.uv,0,edit,6);
      plateUV(label.attributes.uv,0,edit);
      last=edit;
    }
    const align = Math.min(1,progress*3), proof = Math.max(0,Math.min(1,progress*3-1));
    const run = Math.max(0,progress*3-2);
    const impression=mask&16 ? 1 : pose.cord ?? 0;
    setPlate(edit,subject,story,align,impression,run*PRESS_SECONDS>.53 && run*PRESS_SECONDS<28.03);
    handles[0].position.y=1.22-.48*subject;
    handles[1].position.y=1.22-.48*story;
    handles[2].position.y=1.22-.48*impression;
    drum.rotation.x=-(roll*4+proof*24+run*190)*Math.PI;
    ink.visible=roll>0;
    ink.position.x=.67*(roll-1)+.89*Math.sin(8*Math.PI*proof);
    ink.scale.y=Math.max(.001,roll);
    ink.rotation.x=drum.rotation.x;
    feed(edit,smooth(.32,.93,proof),run,pose.taken);
    rain(pose,time);
  };
}
