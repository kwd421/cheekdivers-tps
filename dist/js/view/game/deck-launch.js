// The bridge GLB's Iris is the turntable. Nothing in this room moves the
// walking avatars on a peer's deck. The room start gives the common release.
import * as THREE from "three";
import { smooth } from "../../engine/lib/math/scalar.js";
import { box, cylinder } from "../../engine/world/geometry/primitives.js";
import { assembly } from "../world/geometry/props.js";
import { INSET, DEEP, STEEL, SIGNAL, EDGE, LAMP } from "../world/geometry/factory-paint.js";
import { uiSound } from "../../ui/audio/ui-audio.js";
import { settings } from "../../rules/settings/settings.js";
import { returnGate, drawGate } from "../combat/warp-gate.js";
import { LaunchRing } from "./homecoming.js";
import { SEAT } from "../combat/apostle-dive.js";

const RISE = .21, LOCK = 1.43, SHOT = 1.7;
const pulse = (t,a,b,c) => smooth(a,b,t) - smooth(b,c,t);
const insert = (parent) => {
  const group = new THREE.Group();
  parent.add(group);
  return group;
};

// Pair of outboard hydraulic lifts. Axle and pins are on the same centre
// line as the turntable. The lower collar never rotates through the plate.
function elevators(root, axle) {
  const boots = new THREE.Group(), ends = new THREE.Group(), jacks = new THREE.Group();
  for (const side of [-1, 1]) {
    const x = side * 3.038;
    cylinder(boots,x,.069,0,.373,.115,INSET,12,.325);
    cylinder(boots,x,.151,0,.297,.073,STEEL,12,.274);
    cylinder(boots,x,.197,0,.241,.026,SIGNAL,16);
    cylinder(jacks,x,.5,0,.157,1,EDGE,12);
    for (const z of [-.171,.171]) cylinder(jacks,x,.5,z,.043,1,INSET,8);
    const pin=(offset, radius, depth, color)=>{
      const m=cylinder(ends,x+offset*side,0,0,radius,depth,color,16);
      m.rotation.z=Math.PI/2;
    };
    box(ends,x,-.19,0,.36,.46,.458,STEEL,.065);
    for (const z of [-.21,.21]) box(ends,x,-.27,z,.328,.052,.037,SIGNAL,.009);
    pin(-.29,.135,.29,EDGE);
    pin(0,.296,.388,INSET);
    pin(.213,.24,.06,SIGNAL);
    pin(.254,.178,.038,DEEP);
    pin(.277,.096,.027,LAMP);
  }
  return [assembly(root,boots,.24), assembly(axle,ends,.4), assembly(root,jacks,1)];
}

export class DeckLaunch {
  constructor(parent, pad) {
    this.root = insert(parent);
    this.root.position.set(pad.x,.034,pad.z);
    this.root.visible=false;
    this.axis=insert(this.root);
    this.plate=insert(this.axis);
    this.floor=insert(this.plate);
    this.floor.position.set(-pad.x,-.034,-pad.z);
    this.frame=insert(this.plate);
    this.ring=new LaunchRing(this.frame,{position:new THREE.Vector3(0,.078,0)});
    this.ring.pose(SEAT.seated);
    this.parts=elevators(this.root,this.axis);
    for (const piece of this.parts) piece.rotation.y=Math.PI/2;
    // The deck only had an iris top skin. Close the underside with a
    // pressurised pan, a toothed rim, and four return cylinders.
    const pan=new THREE.Group();
    cylinder(pan,0,-.076,0,2.804,.162,INSET,64,2.811);
    cylinder(pan,0,-.181,0,2.71,.063,STEEL,64,2.8);
    cylinder(pan,0,-.231,0,2.36,.092,INSET,48,2.525);
    cylinder(pan,0,-.285,0,.473,.162,SIGNAL,24,.636);
    for(let i=0;i<32;i++){
      const a=i*Math.PI/16, x=Math.sin(a), z=Math.cos(a);
      box(pan,2.79*x,-.064,2.79*z,.217,.088,.054,i%4?STEEL:LAMP,.014).rotation.y=a;
      if (i%8) continue;
      cylinder(pan,1.28*x,-.392,1.28*z,.462,.293,STEEL,16,.514);
      cylinder(pan,1.28*x,-.54,1.28*z,.317,.125,SIGNAL,12,.337);
      cylinder(pan,1.28*x,-.627,1.28*z,.24,.28,INSET,12);
    }
    this.parts.push(assembly(this.plate,pan,1));
    this.gate=returnGate(this.root,2.76);
    this.gate.position.y=.087;
    this.time=this.arrival=0;
    this.lift=this.roll=this.impact=this.release=0;
    this.reduced=settings.general.motionSicknessRelief || matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  tick(dt, lineup, iris, canFire) {
    const {root, axis, plate, ring, gate, frame}=this;
    root.visible=lineup;
    if (!lineup) {
      this.arrival=0;
      this.time=0;
      return;
    }
    this.arrival+=dt;
    const start=this.time;
    const t=this.time+=(start>0 || canFire && this.arrival>.48) ? dt : 0;
    // The seats rise from the iris. The actual plating leaves the bridge
    // only after the room has committed, so backing out needs no reset.
    if (t>0 && iris && iris.parent!==this.floor) {
      this.mount=iris.parent;
      this.floor.add(iris);
    }
    const jack=smooth(RISE,.95,t);
    const settle=pulse(t,.815,.945,1.113);
    const rotate=smooth(.751,LOCK,t);
    const recoil=pulse(t,SHOT,SHOT+.072,SHOT+.32);
    this.impact=pulse(t,LOCK-.058,LOCK+.018,LOCK+.12);
    this.lift=axis.position.y=3.435*jack+.078*settle+.124*recoil;
    this.roll=plate.rotation.z=Math.PI*rotate-.061*pulse(t,.54,.78,.96)+.062*this.impact-.017*pulse(t,1.456,1.54,1.635);
    const emerge=smooth(0,.353,this.arrival);
    frame.position.y=-2.015*(1-emerge)+.057*pulse(this.arrival,.232,.346,.524);
    const release=this.release=Math.max(0,t-SHOT);
    const dip=.16*pulse(t,1.445,1.68,1.779);
    frame.position.y-=dip;
    this.parts[2].scale.y=Math.max(.001,this.lift);
    this.parts[1].visible=this.lift>.08;
    const drop=release*(12+81*release);
    for(const seat of ring.seats) {
      seat.root.position.y=seat.dock.y+drop;
      seat.root.visible=drop<3.86;
      seat.ram.position.y=.39+Math.min(.42,drop) - .42*smooth(.048,.216,release);
    }
    const open = smooth(.14,.663,t);
    drawGate(gate,t,open,open*(.41+.59*rotate));
    if (start===0 && t>0) uiSound("readyLatch",.205);
    if (start < RISE && t>=RISE) uiSound("lift",.293);
    if (start < .719 && t>=.719) uiSound("turn",.24);
    if (start < LOCK && t>=LOCK) uiSound("fitGear",.267);
    if (start < SHOT && t>=SHOT) uiSound("launch",.465);
    this.done=release>.264;
    this.drive=drop;
    frame.updateWorldMatrix(true,false);
  }
  ride(seat, i, ready, dt) {
    const {root}=seat.actor, {frame, time:t, arrival, drive, impact}=this;
    // Our own seat is always the nearest. Slots wrap in the same order
    // as the room's windows. The camera sees the two far seats over it.
    const chair=this.ring.seats[i], settle=pulse(arrival,.16,.302,.53);
    const brace=pulse(t,.67,.956,1.395)+.64*pulse(t,1.412,1.63,1.819);
    const gasp=smooth(1.3,1.625,t), wind=smooth(1.67,1.94,t);
    const motion=seat.board ??= {dive:{stand:0,depth:0,reach:0,plant:0}};
    const d=motion.dive;
    d.takeoff=!gasp;
    d.dt=dt;
    d.time=gasp?t-3:arrival;
    d.seated=smooth(.04,.32,arrival);
    d.tuck=.124*settle+.15*brace;
    d.gasp=gasp;
    d.air=.12*wind;
    d.toss=.074*Math.sin(3*seat.phase)+.24*impact+.16*wind;
    d.lean=.032*Math.sin(2.5*seat.phase)+.12*settle+.223*brace-.145*impact-.24*wind;
    d.spread=-.113+.19*impact+.25*wind;
    d.left=d.right=d.spread;
    d.follow=.33*brace+.19*gasp;
    d.wince=.41*brace+.38*settle;
    d.effort=brace;
    d.support=-this.lift;
    motion.joy=ready ? .37 : .035;
    root.position.copy(chair.dock);
    root.position.y+=drive+.255*settle;
    root.position.applyMatrix4(frame.matrixWorld);
    root.quaternion.copy(this.plate.quaternion).multiply(chair.root.quaternion);
    // The loader owns visibility until its last staging paint.
    if (drive >= 3.92) root.visible = false;
    seat.actor.setPose("idle",seat.phase,motion);
  }
  reset() {
    if (this.mount) this.mount.add(this.floor.children[0]);
    this.mount=null;
    this.time=0;
    this.done=false;
  }
  dispose() {
    this.reset();
    this.ring.dispose();
    this.gate.geometry.dispose();
    this.gate.material.dispose();
    for (const part of this.parts) part.geometry.dispose();
    this.root.removeFromParent();
  }
}
