// A single cut at cloud level. Keep the landing, its shadow and the player's
// first input on the same deck, rig and camera as the next sortie.
import * as THREE from "three";
import { groundDistance } from "../../engine/areas.js";
import { NAME_LABEL_LAYER } from "../../engine/ui/actors/name-label.js";
import { CinematicCamera } from "../../engine/render/cinematic-camera.js";
import { lerp, smooth } from "../../engine/lib/math/scalar.js";
import { settings } from "../../rules/settings/settings.js";
import { uiSound } from "../../ui/audio/ui-audio.js";
import { box, cylinder } from "../../engine/world/geometry/primitives.js";
import { modelProp } from "../world/model-props.js";
import { assembly } from "../world/geometry/props.js";
import { INSET, DEEP, STEEL, SIGNAL, LAMP, EDGE } from "../world/geometry/factory-paint.js";
import { LaunchSeat, SEAT, seatHeight } from "../combat/apostle-dive.js";
import { cameraShakeScale } from "./camera-framing.js";
import { drawGate, returnGate } from "../combat/warp-gate.js";

// 24 mm lens, full-frame 24 mm image height. Three uses vertical degrees.
const SEAT_FOV = 2 * Math.atan(12/24) * 180/Math.PI;
const gentle = () => settings.general.motionSicknessRelief || matchMedia("(prefers-reduced-motion: reduce)").matches;

// The four seats belong to one launcher, including empty places in a
// short crew. Its clock stops at the latch until the final field result.
export class LaunchRing {
  constructor(scene, pad) {
    this.pad = pad;
    const core = new THREE.Group();
    cylinder(core,0,.47,0,.426,.78,INSET,16);
    cylinder(core,0,.90,0,.461,.16,STEEL,16,.388);
    cylinder(core,0,1,0,.38,.061,LAMP,16);
    cylinder(core,0,1.06,0,.406,.082,SIGNAL,16,.32);
    cylinder(core,0,1.11,0,.30,.05,DEEP,16,.26);
    this.seats = Array.from({length:4}, (_,i)=>{
      const seat = new LaunchSeat(scene,true);
      const a = seat.heading = i*Math.PI/2, s=Math.sin(a), c=Math.cos(a);
      seat.dock = new THREE.Vector3(s*1.28,.54,c*1.28).add(pad.position);
      seat.base.position.copy(seat.dock);
      seat.base.position.y = pad.position.y;
      // Load-bearing yoke and the hinge behind the pilot's back.
      box(core,.64*s,.28,.64*c,.42,.24,.76,STEEL,0).rotation.y=a;
      box(core,.48*s,.63,.48*c,.35,.50,.32,DEEP,0).rotation.y=a;
      box(core,.55*s,.74,.55*c,.48,.14,.31,EDGE,0).rotation.y=a;
      box(core,.46*c,.31,-.46*s,.17,.10,.46,SIGNAL,0).rotation.y=a+Math.PI/4;
      return seat;
    });
    this.hub = assembly(scene,core,1.1);
    this.hub.visible = false;
    this.pivot = new THREE.Vector3();
  }
  pose(t) {
    const { hub, pad, pivot } = this;
    const { seated, kick, ignite, gone } = SEAT;
    const dip = smooth(seated,kick-.016,t)-smooth(kick-.016,kick+.073,t);
    const spring = smooth(kick,kick+.084,t)-smooth(kick+.084,kick+.54,t);
    const burn = smooth(ignite,ignite+.119,t);
    const h = seatHeight(t)-.144*dip;
    const pitch = .145*dip - .214*spring + .076*burn;
    const roll = -.128*spring + .045*burn*Math.sin(17*t);
    if (t >= kick && this.time < kick) pad.userData.hit = pad.material.uniforms.time.value;
    this.time = t;
    hub.visible = t < gone;
    hub.position.copy(pad.position);
    hub.position.y += .54 + h;
    for (const seat of this.seats) {
      seat.base.visible = true;
      pivot.copy(seat.dock);
      pivot.y += h;
      if (hub.visible) seat.rise(pivot, seat.heading, t, pitch, roll);
      else seat.root.visible = false;
    }
    this.dip = dip;
    this.spring = spring;
    this.burn = burn;
  }
  dispose() {
    this.hub.removeFromParent();
    this.hub.geometry.dispose();
    for (const seat of this.seats) seat.dispose();
  }
}

export function leaveField(render, traversal, album, members, live=false) {
  const view=traversal.mission?.view;
  const ring=view?.launch, gate=ring?.pad;
  const riders=ring ? view.gates.filter((r,i)=>{
    const member=members[r.actor.playerIndex ?? i];
    if (member?.result!=="extracted") return false;
    // The reliable final message may beat the last pose snapshot.
    r.seat=ring.seats[member.seat];
    r.boardedFor=r.exitMotion.dive.time ?? 0;
    return !!r.seat;
  }) : [];
  const own=riders.find(r=>r.actor===traversal.player) ?? riders[0];
  const launch=!!own, entered=own?.boardedFor ?? 0;
  const anchor=(own?.seat.dock ?? traversal.player.root.position).clone();
  const reduced=gentle(), yaw=render.yaw, start=performance.now();
  if (launch && !ring.hub.visible) ring.pose(0);
  if (live) {
    if (!launch) return;
    uiSound("readyLatch",.27);
  } else if (launch) uiSound("seat", reduced ? .21 : .48);
  else if(!reduced) uiSound("ascent",.43);
  const key={t:0,at:[0,0,0],look:[0,0,0],fov:61};
  // A spectator may have been watching someone on the other side of
  // a hill. Cut to the pad in that case, never fly sideways across it.
  const remote=groundDistance(render.target,anchor)>18;
  const ground=traversal.map.root?.userData.groundSurfaceHeight;
  const prev=render.cinematic, shot=new CinematicCamera([key],{
    far:1000,ground,groundClearance:.32,hideLayers:[NAME_LABEL_LAYER]
  });
  const clock=gate ? gate.material.uniforms.time.value : 0;
  render.cinematic=shot;
  const heading=own?.seat.heading ?? yaw;
  const release=()=>{
    if(shot.active)shot.release(render.camera,render);
    if(render.cinematic===shot)render.cinematic=prev;
  };
  const lift=now=>{
    const t=Math.max(0,(now-start)*.001);
    // During the wait the world still ticks. Only a terminal team report
    // advances the common spring, payload and boosters on this same clock.
    const phase=live ? 0 : t;
    if(!reduced || live) {
      if(launch) {
        const {kick,ignite}=SEAT;
        // The angle and lens hold through compression. Track the ballistic
        // rise from above for two seconds before swinging under the nozzles.
        const flight=phase-kick, burn=Math.max(0,phase-ignite);
        const snap=smooth(0,.118,flight), coast=smooth(.03,2.16,flight);
        const swing=smooth(2,ignite-kick+.07,flight), thrust=smooth(0,.15,burn);
        const delay=(snap-smooth(.118,.39,flight))*.79;
        const elevation=lerp(Math.PI/4+.23*coast,-.14,swing);
        const radius=Math.max(4.82,5.55/(render.camera.aspect || 1))+.79*coast+.57*thrust;
        const y=.83+seatHeight(Math.min(phase,ignite))+burn*(3+49*burn);
        const catchUp=smooth(.53,1.35,burn);
        key.at[1]=y+radius*Math.sin(elevation)-delay;
        key.at[2]=radius*Math.cos(elevation);
        key.look[1]=y+2*smooth(.04,.62,burn)+5.71*catchUp;
        key.fov=lerp(SEAT_FOV,83,snap)-19*coast+22*thrust-17*catchUp;
        key.shake=cameraShakeScale()*(.076*snap*(1-smooth(.118,.32,flight))+.061*thrust*(1-smooth(.11,.43,burn)));
        shot.aim(anchor,heading+Math.PI/4-.32*coast-.13*swing,phase,
          remote || reduced ? 1 : smooth(0,.36,t+entered));
        if (live) return false;
        ring.pose(phase);
        drawGate(gate,clock+t,1-smooth(.8,1.49,phase),1-smooth(.85,1.46,phase));
        for (const r of riders) r.depart(phase<SEAT.seated ? Math.min(SEAT.seated,phase+r.boardedFor) : phase);
      } else {
        const rise=Math.exp(2.17*Math.max(0,t-.81))-1;
        key.at[1]=3.35+6.07*smooth(0,1.19,t)+5.4*rise;
        key.at[2]=5.8*(1-smooth(.2,1.04,t))+.53+.029*rise;
        key.look[1]=1.16*(1-smooth(0,.9,t));
        key.fov=58+23*smooth(.73,2.59,t);
        shot.aim(anchor,yaw,t,remote?1:smooth(0,.56,t));
      }
      render.render(anchor);
    }
    const veil=reduced?smooth(0,.26,t):launch?smooth(.96,1.35,phase-SEAT.ignite):smooth(2.12,2.64,t);
    album.mist(remote && !reduced ? Math.max(1-smooth(0,.26,t),veil) : veil);
    if(veil<1)return false;
    release();
    return true;
  };
  lift.release=release;
  return lift;
}

export class Homecoming {
  constructor(render,root,album) {
    this.album=album;
    album.playScore();
    this.render=render;
    this.steady=gentle();
    this.time=0;
    this.origin=new THREE.Vector3();
    this.key={t:0,at:[0,0,0],look:[0,0,0],fov:60};
    this.camera=new CinematicCamera([this.key],{far:788});
    this.ark=modelProp(root,"bbangju3000",11,4.9,-54,-.97);
    this.gate=returnGate(root,1.62);
    this.gate.position.set(0,1.7,7.41);
    this.gate.rotation.set(0,Math.PI,0);
    this.motion={dive:{width:.385,edge:.614,palm:.14}};
    this.prev=render.cinematic;
    render.cinematic=this.camera;
  }
  board() {
    this.time=0;
    this.boarding=true;
    uiSound("arrival",.37);
  }
  tick(dt,seat) {
    const {album,steady,gate,camera,key,boarding}=this;
    this.time+=dt;
    const t=this.time;
    if(!boarding) {
      // stagedPrepare warms the skin with sub-pixel draws. The deck is
      // behind this camera, so keep only those draws inside its frustum.
      if(seat?.actor) {
        const body=seat.actor.root;
        if(seat.work?.miniature) {
          body.position.set(0,0,-13).applyMatrix4(this.render.camera.matrixWorld);
          body.updateMatrixWorld(true);
        } else body.visible=false;
      }
      // Clear the forward glass, then lift our gaze from the planet to
      // the same satellite and sun we see through the deck windows.
      const sweep=steady?1:1-Math.exp(-t*2.28);
      const pan=steady?1:smooth(.61,1.96,t);
      const drift=steady?1:1-Math.exp(-t*.19);
      key.at[0]=lerp(-8,1.6,sweep)+drift*2;
      key.at[1]=lerp(12,6.6,sweep);
      key.at[2]=lerp(-47,-24,sweep)+drift*4;
      key.look[0]=key.at[0]+lerp(21,6,sweep)+16*pan;
      key.look[1]=key.at[1]+lerp(-48,3,sweep)-5.3*pan;
      key.look[2]=key.at[2]-53;
      this.ark.position.x=lerp(16,8,pan)-2*drift;
      this.ark.rotation.y=-.94+.22*pan;
      this.ark.rotation.z=.084+.107*(1-pan);
      key.fov=lerp(79,48,sweep)+12*pan;
      camera.aim(this.origin,0,t,1);
      album.mist(1-smooth(0,.32,t));
      if(t>(steady?.18:1.97))album.reveal(steady);
      album.advance(dt,seat?.shown);
      return false;
    }
    // The same veil hides a change of side at the pressure glass.
    album.mist(smooth(.14,.38,t)*(1-smooth(.39,.63,t)));
    if(t<.38) {
      if(seat?.actor)seat.actor.root.visible=false;
      if(!steady)key.at[2]+=65*dt*smooth(.02,.38,t);
      return false;
    }
    if (this.ark.parent) this.ark.removeFromParent();
    const opened=smooth(.39,1.03,t)*(1-smooth(1.37,1.63,t));
    drawGate(gate,t,opened,smooth(.38,.82,t)*(1-smooth(1.26,1.71,t)));
    // One rattle at contact, then arc back behind the player before handoff.
    const slip=steady?1:smooth(2.04,3.35,t), fall=smooth(1.03,1.57,t);
    const yaw=2.56*(1-slip), arm=4.5+.89*slip;
    const jolt=steady||!settings.general.cameraShake?0:Math.max(0,t-1.535);
    const shake=.089*Math.sin(63*jolt)*Math.exp(-14*jolt);
    key.look[0]=0;
    key.look[1]=lerp(1.46-.745*fall,1.533,slip)+shake;
    key.look[2]=lerp(6.65-2.43*fall,3.32,slip);
    key.at[0]=arm*Math.sin(yaw);
    key.at[1]=key.look[1]+.337+.48*smooth(.88,1.76,t)-.38*slip;
    key.at[2]=key.look[2]+arm*Math.cos(yaw);
    key.fov=lerp(47+6*smooth(1.27,1.6,t),66,slip);
    camera.aim(this.origin,0,t,steady?0:1-smooth(3.04,3.48,t));
    if(seat?.shown)this.land(seat,dt);
    return t>=(steady?2.84:3.49);
  }
  land(seat,dt) {
    const t=this.time, {root}=seat.actor;
    if(t<1.018){root.visible=false;return;}
    const d=this.motion.dive;
    const flight=Math.min(1,(t-1.018)/.517);
    const age=Math.max(0,t-1.535);
    const getUp=smooth(2.123,2.717,t), ease=smooth(2.495,2.84,t);
    const hop=.33*Math.sin(Math.min(1,age/.26)*Math.PI);
    const pop=Math.sin(age*24)*Math.exp(-5.7*age);
    const pitch=lerp(.69+.75*flight-.15*pop,0,getUp)-.11*Math.sin(ease*Math.PI);
    d.time=t-1.535;
    d.enter=d.dt==null;
    d.depth=0;
    d.dt=dt;
    d.air=1-smooth(1.27,1.578,t);
    d.toss=pop;
    d.wince=smooth(1.458,1.534,t)*(1-smooth(1.94,2.12,t));
    d.tuck=.43*smooth(1.49,1.72,t)*(1-smooth(2.32,2.61,t));
    d.effort=smooth(1.97,2.16,t)*(1-smooth(2.33,2.59,t));
    d.lean=.27*d.effort;
    d.plant=smooth(1.85,2.06,t)*(1-smooth(2.19,2.48,t));
    d.left=smooth(1.08,1.345,t);d.right=smooth(1.12,1.386,t);
    d.reach=1-smooth(2.035,2.61,t);
    d.stand=ease;
    d.palm=.86;
    d.edge=.52+.17*d.effort;
    const height=.97*(1-flight*flight)+.452*(1-getUp)+hop;
    d.support=-height;
    root.position.set(0,.023+height,
      9.65-4.73*flight-.96*(1-(1-smooth(1.536,2.32,t))**2));
    const clip=root.userData.fallPlane;
    if(clip){
      if(t<1.69)clip.set(0,0,-1,this.gate.position.z);
      else clip.set(0,0,0,1);
    }
    root.rotation.set(pitch,Math.PI,-.17*d.air+.11*pop,"YXZ");
    if(t<2.84)seat.actor.setPose("idle",seat.phase,this.motion);
    else {
      root.rotation.set(0,Math.PI,0,"XYZ");
      seat.actor.setPose("idle",seat.phase);
    }
    root.updateMatrixWorld(true);
  }
  dispose() {
    const {render,gate,camera}=this;
    this.ark.removeFromParent();
    gate.removeFromParent();
    gate.geometry.dispose();
    gate.material.dispose();
    if(camera.active)camera.release(render.camera,render);
    render.cinematic=this.prev;
  }
}
