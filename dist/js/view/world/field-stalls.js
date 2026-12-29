import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../engine/world/geometry/primitives.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { material } from "../../engine/world/materials.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { print as plate, reflector } from "./geometry/fortifications.js";
import { PLATE, INSET, COIL, STEEL, EDGE, SIGNAL, DEEP, LAMP, IVORY, WARN, GLASS } from "./geometry/factory-paint.js";
import { assembly, panel, fortification, workGrip } from "./geometry/props.js";
import elfriday from "../../../assets/ui-art/elfriday.webp";
import { pressRoof, canopy } from "./geometry/shop-fronts.js";
import { receiverBed, relayBackplane, breakerBox, dispatchConsole } from "./geometry/workshop-tools.js";
import { movingPress, pressFront, plateUV, PRESS_CROPS, marquee } from "./newspaper-press.js";
import { CUTOFF_LANES, DISH, LINKS, NEWS_TOWER } from "../../content/campaign/field-jobs.js";

const WHITE = "#fff7dc", CHERRY = "#d04e46";
const HALF = Math.PI/2;

export function substation(root, r, y) {
  const g = new THREE.Group();
  g.position.set(r.x,y,r.z);
  g.rotation.y = r.rotation ?? 0;
  root.add(g);
  fortification(g, { ...r, kind: "depot", x:0, z:0 }, 0);
  const z = r.d / 2;
  panel(g,"경보 전원",0,2.16,z+.36,2,.56,DEEP,WHITE);
  const p = new THREE.Group();
  box(p,0,1.08,z+.17,1.04,1.52,.48,INSET);
  box(p,0,1.115,z+.43,.97,1.33,.18,STEEL);
  box(p,0,1.125,z+.515,.85,1.19,.05,EDGE,.016);
  for (const side of [-1,1]) {
    for (const y of [.586,1.664])
      cylinder(p,side*.37,y,z+.541,.027,.019,STEEL,6).rotation.x=HALF;
    for (let j=0;j<4;j++)
      box(p,side*(.35-j*.068),.4,z+.413,.047,.062,.018,SIGNAL,0).rotation.z=side*.57;
  }
  for (const lane of CUTOFF_LANES) {
    const x=(lane-1)*.26;
    box(p,x,1.125,z+.545,.232,.96,.047,INSET,.012);
    for (const side of [-1,1])
      box(p,x+.083*side,1.125,z+.57,.023,.91,.028,STEEL,0);
    // The cover reveals a red or ivory tab at the opposite end of the slot.
    for (const y of [.746,1.504])
      box(p,x,y,z+.57,.107,.037,.011,y<1?DEEP:IVORY,0);
  }
  breakerBox(p,z);
  assembly(g,p,2.4);
  const live = g.userData.workLive = new THREE.Group();
  g.add(live);
  const breakers = CUTOFF_LANES.map(lane=>{
    const grip = new THREE.Group();
    box(grip,0,1,-.04,.121,.124,.099,INSET,0);
    box(grip,0,1,.032,.226,.129,.092,"#ff713f",.022);
    box(grip,0,1.038,.078,.173,.014,.012,IVORY,0);
    box(grip,0,.964,.078,.168,.012,.012,DEEP,0);
    const part=assembly(live,grip,1.34);
    // Keep the grip high in the mesh. Factory paint bakes the ground's
    // contact shadow on vertices at local y=0, even on moving parts.
    part.position.set((lane-1)*.26,.49,z+.62);
    part.updateMatrix();
    return part;
  });
  const slider = box(live,0,1.49,z+.703,.156,.041,.018,WARN,0);
  g.userData.handles = { cutoff: workGrip(slider,.125) };
  g.userData.workUpdate = (clock,mask,turn,progress,pose) => {
    const stage = (pose.cutoff ?? 0)*3;
    breakers.forEach((part,i)=>{
      part.position.y = .49 - .73*smooth(i,i+1,stage);
      part.updateMatrix();
    });
    slider.position.copy(breakers[Math.min(2,Math.floor(stage))].position);
    slider.position.y += 1;
    slider.position.z += .083;
    slider.visible = stage < 3;
    slider.updateMatrix();
  };
  return g;
}

// One working counter is recessed into the broader public frontage. The
// rear edge and the side aisles use the same measurements as the walk box.
function front(parent, map, trim, { w, d, height:h }) {
  const p = new THREE.Group();
  const front = 2.4, rear = front-d, mid = (front+rear)/2, wing = (w-10)/2;
  const block = (x,y,z,a,b,c,color) => box(p,x,y,z,a,b,c,color,0);
  block(0,1.77,(rear+1.22)/2,w,3.94,1.22-rear,IVORY);
  block(0,.22,mid-.54,w+.06,.72,d-1.05,trim);
  block(0,.27,1.63,10,.74,1.48,trim);
  block(0,1.91,1.41,9.48,2.87,.42,INSET);
  block(0,(h+3.74)/2,mid,w,h-3.74,d,EDGE);
  block(0,h-.82,mid,w+.23,1,d+.18,trim);
  pressRoof(p,w,d,h,rear);
  block(0,4.16,mid,w+.38,.69,d+.36,trim);
  block(0,4.55,mid,w+.37,.11,d+.39,SIGNAL);
  const nw = 4;
  // Service bay, louvres and a continuous upper gallery on all four faces.
  block(0,1.65,rear-.04,4.48,3.41,.13,INSET);
  for (let i=0;i<10;i++) block(0,.19+i*.31,rear-.117,4.1,.301,.06,STEEL);
  block(0,3.31,rear-.23,4.9,.26,.94,trim);
  for (let j=0;j<nw;j++) {
    const x = (j+.5)*w/nw-w/2;
    block(x,2.07,rear-.089,.25,4.14,.21,trim);
    if (Math.abs(x) < 3) continue;
    plate(p,PLATE.louvre,x+1,2.16,rear-.016,1.38,1.53,Math.PI);
  }
  for (const side of [-1,1]) {
    const x = side*(5+wing/2);
    block(x,1.79,1.81,wing,3.9,1.18,trim);
    block(x,1.98,2.405,wing-.44,2.93,.035,INSET);
    const bays = Math.round(wing/1.68);
    for (let j=0;j<bays;j++) {
      const bx = x+(j+.5-bays*.5)*(wing-.55)/bays;
      block(bx,1.98,2.45,(wing-.55)/bays-.10,2.69,.065,GLASS);
      block(bx,2.78,2.504,(wing-.55)/bays,.082,.053,EDGE);
      block(bx,1.33,2.51,(wing-.55)/bays,.17,.046,LAMP);
    }
    for (const edge of [-1,1]) {
      block(x+edge*(wing/2-.17),1.9,2.41,.33,3.93,.39,trim);
      block(x+edge*(wing/2-.17),.39,2.43,.4,.84,.48,STEEL);
    }
    block(x,4.085,2.617,wing-.34,.23,.046,WHITE);
    const span = h-5.95;
    for (let j=0;j<nw;j++) {
      const px = (j+.5)*w/nw-w/2;
      block(px,4.66+span*.5,mid+side*d*.5,w/nw-.3,span,.12,GLASS);
      block(px,4.62+span*.81,mid+side*(d*.5+.082),w/nw-.26,.097,.09,trim);
    }
    for (let j=0;j<5;j++) {
      const z = mid+(j-2)*d/5;
      block(side*(w*.5+.06),3.77,z,.21,7.64,.22,trim);
      for (const k of [-1,1]) {
        block(side*(w*.5+.02),4.66+span*.5,z+k*d*.05,.12,span,d/10-.27,GLASS);
        block(side*(w*.5+.02),2.24,z+k*d*.05,.12,1.68,d/10-.29,GLASS);
      }
    }
    block(side*(w*.5+.13),3.4,mid,.31,.17,d+.23,SIGNAL);
    block(side*(w*.5+.14),1.34,mid,.34,.12,d+.25,trim);
    box(p,side*4.76,1.8,1.68,.58,3.63,1.42,trim,.08);
    box(p,side*3.82,1.92,1.691,1.46,2.64,.132,GLASS);
    for (const x of [3,3.53,4.06,4.59]) box(p,side*x,2,1.78,.083,2.76,.071,WHITE,0);
    box(p,side*3.8,2.18,1.81,1.62,.102,.062,WHITE,0);
    cylinder(p,side*4.76,2.62,2.405,.15,.185,LAMP,12).rotation.x = HALF;
  }
  box(p,0,4.11,2.55,10.1,.83,.47,trim,.059);
  box(p,0,3.56,2.36,10.37,.19,.79,INSET,.048);
  for (let k=-8;k<=8;k++) {
    const paint = (k & 1) ? WHITE : trim;
    canopy(p,k,paint);
  }
  for (let i=-2;i<=2;i++) box(p,i*2,3.28,2.53,.73,.069,.17,WARN,.031);
  pressFront(parent,p,map,h,rear);
  return p;
}
export function handWheel(live,x) {
  const p = new THREE.Group();
  mesh(new THREE.TorusGeometry(.31,.049,7,24),material(CHERRY),p);
  cylinder(p,0,0,0,.084,.094,EDGE,12).rotation.x = HALF;
  for (let i=0;i<6;i++) {
    const a = Math.PI*i/3;
    box(p,.18*Math.cos(a),.18*Math.sin(a),0,.225,.047,.045,SIGNAL,0).rotation.z = a;
  }
  cylinder(p,.298,0,.1,.062,.21,EDGE,9).rotation.x = HALF;
  cylinder(p,.298,0,.205,.058,.021,SIGNAL,9).rotation.x = HALF;
  box(p,0,.302,.044,.112,.073,.021,WHITE,.008);
  const wheel = assembly(live,p);
  wheel.position.set(x,1.04,2.66);
  return wheel;
}
// The target on each mast faces its own feed horn. An amber search pulse
// gives way to one solid return at the far end, the mount and the console.
function receiver(fixed, live, point, handles) {
  const { x, mast:m }=point, head=new THREE.Group(), reply=new THREE.Group(), blink=new THREE.Group();
  const side=Math.sign(x), z=m.z;
  box(fixed,m.x,.6,z,1.8,1.42,1.8,INSET,.08);
  box(fixed,m.x,1.18,z,1.82,.19,1.82,SIGNAL,0);
  plate(fixed,PLATE.louvre,m.x,.68,z+.904,1.29,.58);
  cylinder(fixed,m.x,(1.22+m.y)/2,z,.61,m.y-1.22,COIL,10,.32);
  for (const s of [-1,1]) {
    beam(fixed,[m.x+s*.73,1.23,z],[m.x+s*.36,m.y-.69,z],.103,EDGE);
    box(fixed,m.x+s*.81,m.y-.2725,z,.14,1.075,.17,CHERRY,0);
    box(fixed,m.x+s*.81,m.y+.4,z,.16,.27,.19,IVORY,0);
  }
  for (let k=0;k<3;k++) cylinder(fixed,m.x,m.y-1.04-k*.37,z,.53,.168,k===1?IVORY:CHERRY,12);
  box(fixed,m.x,m.y-.61,z,1.78,.19,.66,STEEL,0);
  const face=(parts,r,d,paint)=>{
    const disc=cylinder(parts,m.x,m.y,z,r,d,paint,20);
    disc.rotation.set(HALF+DISH.rest-point.targetY*DISH.pitch,-point.targetX,0,"YXZ");
  };
  face(fixed,.69,.43,STEEL);
  face(fixed,.57,.49,INSET);
  face(blink,.385,.53,WARN);
  face(reply,.565,.54,LAMP);
  const beacon=assembly(live,blink,m.y);
  box(reply,side*.45,2.155,2.246,.36,.109,.043,LAMP,0);
  for (const s of [-1,1]) box(reply,x+s*.575,1.05,.775,.088,.67,.059,LAMP,0);
  const answer=assembly(live,reply,m.y);

  receiverBed(fixed,head,x);
  box(fixed,x,.98,.728,.38,.67,.061,INSET,0);
  for (const s of [-1,1]) {
    box(fixed,x+s*.575,1.03,.69,.15,.87,.135,SIGNAL,.024);
    box(fixed,x+s*.146,.98,.752,.042,.59,.049,EDGE,0);
  }
  cylinder(fixed,x,1.54,0,.64,.18,STEEL,16);
  cylinder(fixed,x,2.12,.13,.23,1.18,COIL,12,.17);
  cylinder(fixed,x,1.84,.13,.256,.114,SIGNAL,12);
  cylinder(fixed,x,DISH.y,.11,.22,.43,STEEL,12).rotation.x=HALF;
  const profile=[[.001,-.08],[.38,-.025],[.73,.134],[1,.348],[1,.433],[.73,.216],[.38,.055],[.001,0]];
  mesh(new THREE.LatheGeometry(profile.map(v=>new THREE.Vector2(...v)),20),material(IVORY),head);
  mesh(new THREE.TorusGeometry(1,.052,6,24),material(SIGNAL),head,[0,.42,0]).rotation.x=HALF;
  for(let i=0;i<3;i++) {
    const a=i*2*Math.PI/3;
    beam(head,[Math.sin(a),.42,Math.cos(a)],[0,1.03,0],.041,STEEL);
  }
  cylinder(head,0,1.04,0,.115,.265,CHERRY,12,.174);
  cylinder(head,0,1.195,0,.143,.053,WARN,12);
  const dish=assembly(live,head);
  dish.position.set(x,DISH.y,0);
  const wheel=handWheel(live,x);
  wheel.position.set(x,.98,.829);
  const grip=handles[point.motion]=workGrip(wheel,.283,.059);
  return (clock,mask,pose) => {
    const pan=pose[point.pan] ?? 0, tilt=pose[point.tilt] ?? 0;
    const locked=!!(mask&point.bit);
    wheel.position.y=.98-.196*tilt;
    wheel.rotation.z=-.94*pan;
    grip.gun.rotation.z=-wheel.rotation.z;
    dish.rotation.set(HALF-DISH.rest+tilt*DISH.pitch,Math.PI-pan,0,"YXZ");
    answer.visible=locked;
    beacon.visible=!locked && clock*1.16%1<.46+.42*(pose[point.motion] ?? 0);
  };
}

export function radioDesk(root, r, y, paired) {
  const station=fortification(root,r,y);
  const live=station.userData.workLive=new THREE.Group();
  live.position.set(r.x,y,r.z);
  root.add(live);
  const head=new THREE.Group();
  const normal=new THREE.Vector3(0,1,0).transformDirection(reflector(head));
  const forward=new THREE.Vector3(0,0,1), ray=new THREE.Vector3();
  const aerial=assembly(live,head);
  aerial.position.y=r.height+4.25;
  if (!paired) {
    handWheel(live,0).position.set(0,.84,r.d/2+.49);
    box(live,-.605,1.6,r.d/2+.26,.038,.66,.04,LAMP,0);
    return station;
  }
  const fixed=new THREE.Group(), pull=new THREE.Group(), carrier=new THREE.Group();
  // Slide the insulated handle between its two stops. The packets climb
  // the roof feed while the operator is already free to leave the panel.
  for(const s of [-1,1]) {
    box(fixed,s*.294,.78,2.433,.086,.667,.11,INSET,.026);
    box(fixed,s*.294,.78,2.49,.045,.538,.04,EDGE,0);
    box(pull,s*.294,0,0,.118,.147,.172,SIGNAL,.023);
    box(pull,s*.294,0,.094,.077,.093,.165,STEEL,0);
  }
  cylinder(pull,0,0,.167,.072,.683,CHERRY,12).rotation.z=HALF;
  const lever=assembly(live,pull);
  lever.position.set(0,1.054,2.539);
  const handles=station.userData.handles={ crank:workGrip(lever,.173,.167) };
  const dishes=LINKS.map(p=>receiver(fixed,live,p,handles));
  // The two receiver banks are visible from the lever. A needle seeks
  // each beacon, then holds centre while the tape counts off the upload.
  box(fixed,0,3.514,1.922,2.986,1.04,.25,STEEL,.068);
  box(fixed,0,3.514,2.046,2.855,.93,.066,INSET,.032);
  const meters=LINKS.map(({x})=>{
    const s=Math.sign(x), dial=new THREE.Group();
    plate(fixed,PLATE.dial,s*.949,3.504,2.086,.822,.822);
    box(dial,0,.146,0,.045,.331,.02,WARN,0);
    cylinder(dial,0,0,.017,.061,.05,CHERRY,10).rotation.x=HALF;
    const needle=assembly(live,dial);
    needle.position.set(s*.949,3.464,2.104);
    return needle;
  });
  for (const s of [-1,1]) {
    box(fixed,s*.434,3.52,2.09,.043,.767,.058,EDGE,0);
    for (let j=0;j<6;j++) box(fixed,s*.356,3.197+j*.127,2.092,.072,.031,.05,SIGNAL,0);
  }
  // Alternating rows of cells sit in front of the gauge and mask the fill.
  for (let i=0;i<9;i++) box(fixed,0,3.129+i*.096,2.133,.595,.029,.025,INSET,0);
  const tape=box(live,0,3.129,2.096,.574,.768,.031,LAMP,0);
  relayBackplane(fixed);
  assembly(root,fixed,9).position.copy(live.position);
  // A wave travels from each locked station back to the console on
  // acquisition, then successive bursts climb the mast during transmission.
  const returns=LINKS.map(link=>{
    const signal=new THREE.Group();
    cylinder(signal,0,0,0,.14,.6,LAMP,8).rotation.x=HALF;
    const pulse=assembly(live,signal,.62);
    pulse.rotation.set(-Math.atan2(DISH.y-link.mast.y,Math.hypot(link.x-link.mast.x,link.mast.z)),
      -link.targetX,0,"YXZ");
    pulse.userData.bearing=pulse.quaternion.clone();
    return pulse;
  });
  cylinder(carrier,0,0,0,.69,.226,LAMP,12);
  const wave=assembly(live,carrier,.22);
  const scan=box(live,0,1.6,2.258,.042,.765,.041,LAMP,0);
  const receipt=panel(live,"빵주 수신",0,1.58,2.261,1.27,.323,COIL,WHITE);
  station.userData.workUpdate=(clock,mask,turn,progress,pose)=>{
    for(const update of dishes) update(clock,mask,pose);
    const sync=Math.min(1,progress*2), sent=Math.max(0,progress*2-1);
    // One physical stop, then eight groups of packets on the modem's
    // clock. The incoming confirmation runs back down the same feed.
    const age=sent*30, reply=pose.finish??0;
    const kick=Math.sin(age*37)*Math.exp(-age*10);
    lever.position.y=1.054-.52*(pose.crank ?? 0)-.071*kick;
    const cycle=(sent*8)%1;
    const burst=cycle<.79 ? (cycle/.79)**1.46*5 : 5;
    const pulse=burst%1;
    const inbound=smooth(.48,.91,reply);
    const catchAt=Math.max(0,reply-.84);
    const spring=Math.sin(catchAt*28)*Math.exp(-catchAt*6);
    const sending=!!(mask&8);
    for (let i=0;i<meters.length;i++) {
      const sweep=smooth(.2+i*.2,.4+i*.2,sync);
      const seeking=Math.cos(sweep*5*Math.PI)*(1-sweep);
      const twitch=Math.sin(6.28*pulse)*(1-pulse)*.39;
      meters[i].rotation.z=1.04*seeking+(i?-1:1)*(.34*kick+twitch-.72*spring);
    }
    const lift=smooth(.6,.96,sync);
    aerial.rotation.set(-.61*lift,-Math.PI*(smooth(0,.36,sync)-smooth(.36,.64,sync)+.31*lift)+.47*sent,.56*lift,"YZX");
    aerial.position.y=r.height+4.25-.18*kick+.27*smooth(.58,.8,cycle)*(1-smooth(.8,1,cycle))+
      .39*Math.sin(inbound*Math.PI)-.26*spring;
    // Once both dishes lock, their two travelling lights become the
    // outgoing packet and its tail. Reverse the trip on acknowledgement.
    if(sending) ray.copy(normal).applyQuaternion(aerial.quaternion);
    for(let i=0;i<returns.length;i++) {
      const part=returns[i];
      if(!sending) {
        const {x,mast}=LINKS[i], t=(sync*10+i*.5)%1;
        part.visible=sync>0 && sync<1 && (sync<.2 || sync>=.6 || (sync<.4)===(i===0));
        if(!part.visible) continue;
        part.quaternion.copy(part.userData.bearing);
        part.scale.setScalar(1);
        part.position.set(mast.x+(x-mast.x)*t,mast.y+(DISH.y-mast.y)*t,mast.z*(1-t));
        continue;
      }
      const out=sent<1, t=(out ? (cycle-.78)/.22 : reply/.49)-i*.113;
      part.visible=t>=0 && t<1;
      if(!part.visible) continue;
      const travel=out ? t*t : (1-t)**2;
      const thick=(i ? .94 : 1.64)*(1+.57*Math.sin(Math.PI*t))*(1-smooth(.68,1,travel));
      part.position.copy(aerial.position).addScaledVector(ray,2.78+travel*14);
      part.quaternion.setFromUnitVectors(forward,ray);
      part.scale.set(thick,thick,thick*(.65+2.6*travel));
    }
    tape.visible=progress>0;
    tape.scale.y=sending ? Math.max(.01,sent) : .08+.89*sync*(.71+.28*Math.cos(sync*19*Math.PI));
    tape.position.y=3.129+.384*tape.scale.y;
    scan.visible=progress>0 && progress<1;
    wave.visible=sending && (sent<1 ? burst<5 : reply>=.42 && reply<.94);
    scan.position.x=1.24*(sending ? sent : .5-.5*Math.cos(sync*Math.PI*10))-.62;
    wave.position.y=r.height+1+2.45*(sent<1?pulse:1-inbound);
    wave.scale.x=wave.scale.z=sent<1?.52+.58*pulse:1.04+.57*Math.sin(inbound*Math.PI);
    receipt.visible=reply>.8;
    receipt.scale.set(1+.08*spring,.02+.98*smooth(.8,.95,reply)+.38*spring,1);
    for(const part of live.children) part.updateMatrix();
  };
  station.userData.workUpdate(0,0,0,0,{});
  return station;
}

// The carried bundle goes up the delivery lift. Feed the same edition
// through the print rollers, the crown of the mast and the entire square.
export function fieldStall(root,r,y,cargo,origin,site) {
  const g = new THREE.Group(), live = g.userData.workLive = new THREE.Group();
  g.position.set(r.x,y,r.z+r.d*.5-2.4);
  root.add(g);
  g.add(live);
  const map = new THREE.TextureLoader().load(elfriday);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const fixed = front(g,map,DEEP,r);
  const drive = movingPress(g,fixed,live,cargo,map,site?.h);
  const broadcast = relayTower(g,live,map);
  const wheel = handWheel(live,-1.34);
  const grip = g.userData.handles.crank = workGrip(wheel,.266,.092);
  assembly(g,fixed,r.height);
  g.userData.workUpdate = (time,mask,turn,progress,pose) => {
    const amount = mask & 4 ? 1 : pose.crank ?? 0;
    wheel.rotation.z = -4*Math.PI*amount;
    grip.gun.rotation.z = -.67*Math.sin(amount*4*Math.PI);
    drive(time,mask,pose,progress,amount);
    broadcast(pose,mask);
    for (const part of live.children) part.updateMatrix();
  };
  g.userData.workUpdate(0,0,0,0,{});
  return g;
}

// All twelve outdoor screens and the three return monitors share one draw.
function relayTower(parent,live,map) {
  const p = new THREE.Group(), monitors = [];
  const bar = (x,y,z,w,h,d,c) => box(p,x,y,z,w,h,d,c,0);
  // From the plate at the press: picture, two lines of type, entire issue.
  // Match the actual openings to the crop, including the desk's return video.
  const formats = PRESS_CROPS.map(([,,w=1,h=1])=>w*16/(h*9));
  const faces = marquee(p,formats);
  // The guarded transmitter switch sits below the three programme monitors.
  const desk=10.35, top=1.235, switchX=1.06;
  dispatchConsole(p,desk);
  bar(0,top,desk+.41,3.36,1.04,.18,STEEL);
  bar(0,2.12,desk,3.5,.86,.78,INSET);
  bar(0,2.56,desk,3.54,.09,.88,SIGNAL);
  bar(switchX,top,desk+.533,1.06,.83,.093,EDGE);
  bar(switchX,top,desk+.583,.9,.72,.044,INSET);
  for(const side of [-1,1]) {
    const vent=-.574+side*.52;
    bar(switchX+side*.47,top,desk+.666,.096,.82,.24,SIGNAL);
    bar(vent,top,desk+.53,.82,.726,.078,COIL);
    for(let i=-2;i<=2;i++) bar(vent,top+i*.112,desk+.581,.642,.054,.041,INSET);
  }
  const rocker=new THREE.Group();
  box(rocker,0,0,0,.65,.61,.21,CHERRY,.051);
  box(rocker,0,.18,.108,.32,.048,.014,IVORY,0);
  for(let i=-1;i<=1;i++) box(rocker,i*.11,-.144,.115,.04,.128,.025,SIGNAL,.011);
  for (let i=-1;i<=1;i++) {
    bar(i*1.13,2.12,desk+.4,1.1,.69,.09,STEEL);
    const w=Math.min(1.02,formats[i+1]*.574), h=w/formats[i+1];
    bar(i*1.13,2.12,desk+.45,1.05,.625,.026,INSET);
    bar(i*1.13,2.12,desk+.464,w,h,.012,GLASS);
    monitors.push(new THREE.PlaneGeometry(w,h).translate(i*1.13,2.12,desk+.478));
  }
  assembly(parent,p,NEWS_TOWER.crown).position.set(NEWS_TOWER.x,0,-3.35);

  const button=assembly(live,rocker);
  button.position.set(NEWS_TOWER.x+switchX,top,7.64);
  parent.userData.handles.switch=workGrip(button,.16,.12);
  // Four faces on each level. The pressroom sign and the old edition
  // stay on air until the new plates arrive, one floor at a time.
  const geo=mergeGeometries([...faces,...monitors]);
  const tint=new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count*3),3);
  geo.setAttribute("color",tint);
  const screens=mesh(geo,new THREE.MeshBasicMaterial({map,toneMapped:false,vertexColors:true}),live,[NEWS_TOWER.x,0,-3.35]);
  screens.castShadow=screens.receiveShadow=false;
  const uv=geo.attributes.uv, deskStart=faces.length*4;
  let previous, active, seen;
  return (pose,mask) => {
    const page=pose.edition ?? 4, t=pose.finish ?? 0;
    const press=mask&8 ? 1 : pose.switch ?? 0;
    // Pressure builds before the spring flips past the detent.
    button.rotation.x=.43+.045*smooth(.15,.4,press)-1.024*smooth(.4,.72,press)+.119*smooth(.72,.98,press);
    button.position.z=7.64-.083*(smooth(.19,.72,press)-smooth(.72,1,press));
    const banks=Number(t>=1.49)+Number(t>=1.783)+Number(t>=2.082);
    geo.setDrawRange(0,(faces.length+(mask&16 ? 3 : 0))*6);
    // The return monitors lose power, then relight in sync with the banks.
    // A shorter brownout travels back down the mast as the valves release.
    if (seen!==t && (seen===undefined || seen<NEWS_TOWER.stop+.5 || t<NEWS_TOWER.stop+.5)) {
      for (let j=0;j<tint.count;j+=4) {
        const bank=j>=deskStart ? (j-deskStart)/4 : Math.floor(j/16);
        const wake=t-1.49-bank*.296;
        let gain=1-.93*(smooth(.11+.101*bank,.178+.101*bank,t)-smooth(-.02,.056,wake))
          +1.43*(smooth(0,.052,wake)-smooth(.052,.31,wake));
        const d=t-NEWS_TOWER.start-.041*(2-bank), end=NEWS_TOWER.stop-NEWS_TOWER.start;
        gain+=.86*(smooth(-.023,.041,d)-smooth(.041,.206,d));
        gain+=(.14+.062*Math.sin(d*11))*(smooth(.04,.28,d)-smooth(end,end+.33,d));
        for(let k=0;k<4;k++) tint.setXYZ(j+k,gain,gain,gain);
      }
      tint.needsUpdate=true;
    }
    seen=t;
    if (previous===page && active===banks) return;
    for (let i=0;i<3;i++) {
      plateUV(uv,deskStart+4*i,page,1,...PRESS_CROPS[i]);
      for (let j=0;j<4;j++) {
        const at=(4*i+j)*4;
        if (i<banks) plateUV(uv,at,page,1,...PRESS_CROPS[i]);
        else if (i===0) plateUV(uv,at,(1+j)%3*3,1,...PRESS_CROPS[0]);
        else if (i===1) plateUV(uv,at,10,1,.005,.205,.99,.584);
        else plateUV(uv,at,11);
      }
    }
    previous=page;
    active=banks;
  };
}
