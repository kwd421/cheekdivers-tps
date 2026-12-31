import * as THREE from "three";
import { refreshWorld } from "../../engine/core/scene-matrices.js";
import { updateStaticPlacement } from "../../engine/core/static-world.js";
import { ownOutline } from "../../engine/render/actors/outline.js";
import { dropHeight } from "./pod-body.js";
import { aimDeployable } from "./support-deployable-models.js";

const WHITE = new THREE.Color(1, 1, 1);
// Immediate cover-to-model correspondence and visibility.
export class CoverView {
  constructor(mapRoot) {
    this.mapRoot = mapRoot;
    this.contact = new THREE.Vector3();
    this.sound = {at: new THREE.Vector3()};
    this.shock = {radius: 1, cameraRange: 0, cameraPower: 0};
  }
  // A breakable's object is the map prop of its id (userData.breakable).
  bind(records, breakables = []) {
    const models = [];
    this.animated = [];
    this.falling = new Set();
    this.opening = new Set();
    this.mapRoot.updateMatrixWorld(true);
    this.mapRoot.traverse((o) => {
      // Marks recolour one cover's lines: every cover, deployable wall and
      // breakable owns its outline materials (records may not name them all:
      // a worker build sends no deploy records here).
      if (o.userData.cover || o.userData.supportCover || o.userData.breakable) o.userData.ownLines = true;
      if (o.userData.cover && !o.userData.supportCover) models.push(o);
      if (o.userData.supportCover && o.animate) this.animated.push(o);
      const r = o.userData.breakable && breakables.find((b) => b.breakable.id === o.userData.breakable);
      if (r) r.object = o;
    });
    for (const r of records) {
      if (r.deployCall) continue;
      let best = 1.5;
      for (const o of models) {
        const m = o.matrixWorld.elements,
          d = Math.hypot(m[12] - r.x, m[14] - r.z);
        if (d < best) { best = d; r.object = o; }
      }
    }
    // Marks recolour one cover's lines: its twins own their materials. Bound
    // before the map's outlines are attached, the flag asks for that; twins
    // attached already take their own copy now (both under the loading screen).
    for (const r of [...records, ...breakables]) {
      if (!r.object) continue;
      r.object.userData.ownLines = true;
      r.object.traverse((o) => { if (o.userData.outline) ownOutline(o); });
    }
  }
  prepareWrecks(graves, records) {
    this.graves = graves;
    for (const { object } of records) if (object?.collapse) graves.prepareBody(object);
  }
  open(record, seconds, combat) {
    const object=record?.object;
    if (!record?.disabled && object?.openDoor?.(seconds)) {
      object.userData.siteMoved = true;
      this.opening.add(object);
      this.sound.at.copy(object.doorway).applyMatrix4(object.matrixWorld);
      combat?.ai?.audioView?.cue?.("plant:open",this.sound);
    }
  }
  hide(record, side = 1, spent = false, impactSpeed, combat) {
    const object = record?.object;
    if (!object) return;
    if (object.fallApart) {
      if (object.fallApart(side, impactSpeed)) {
        object.userData.siteMoved = true;
        this.opening.delete(object);
        this.fx=combat?.grenades?.view?.fx;
        this.particles=this.fx?.particles;
        this.audio=combat?.ai?.audioView;
        this.impulses=combat?.view;
        this.falling.add(object);
      }
      return;
    }
    if (spent && this.transit && object.visible) return this.transit.recall(object);
    const wreck = record.hp <= 0 && record.breakable?.wreck;
    if (wreck?.hold && object.collapse && this.graves) {
      object.collapse(true);
      updateStaticPlacement(object);
      this.graves.fadeAway(object, true, wreck.hold, null, null, wreck);
    } else object.visible = false;
  }
  pressure(source,blast,launch) {
    if(!this.falling?.size || blast.overhead) return;
    for(const o of this.falling)
      o.fracture?.strike(source,blast,launch);
  }
  // The groan comes from the overloaded upper joint. Only a few chips
  // should have fallen from it before the building starts to drop.
  strain(object,w,d,sill,side,x=-w*.34,z=side*d*.368) {
    const p=this.sound.at.set(x,sill,z).applyMatrix4(object.matrixWorld);
    this.audio?.cue?.("plant:strain",this.sound);
    this.fx?.vent?.(this.contact.set(0,0,0).applyMatrix4(object.matrixWorld),w,d);
    this.particles?.fragments(p,5,this.mapRoot.userData.groundSurfaceHeight?.(p.x,p.z)??object.position.y);
    this.particles?.dust(p,undefined,3);
  }
  // Use the same distance falloff, shake options and stacked-impact
  // ceiling as explosions, without spawning a second damaging blast.
  strike(at,power) {
    const eye=this.impulses?.render?.camera?.position;
    if(!eye) return;
    const hit=this.shock;
    hit.cameraRange=16+14*power;
    hit.cameraPower=Math.min(.74,power*.397);
    this.impulses.blastKick(at,hit,eye);
  }
  settle(object,x,z,power) {
    const p=this.sound.at.set(x,0,z).applyMatrix4(object.matrixWorld);
    this.audio?.cue?.("plant:settle",this.sound);
    this.particles?.fragments(p,4,p.y);
    this.strike(p,power*.61);
  }
  punch(point,power) {
    // Impact is at the puncture. Save the broad ground cloud for the
    // first heavy sheet to hit the slab.
    this.strike(point,power*.74);
    if(!this.particles) return;
    for(let i=0; i<7; i++) {
      const a=i*2.39996;
      this.particles.crush?.(point,Math.cos(a),Math.sin(a),power*.69,0);
    }
    this.particles.fragments(point,12,this.mapRoot.userData.groundSurfaceHeight?.(point.x,point.z)??point.y);
  }
  // Hit the ground at the actual lip of the falling panel.
  land(object, span, z, wire, power=0, x=0) {
    const p=this.contact, height=this.mapRoot.userData.groundSurfaceHeight;
    for(let i=-1; i<=1; i++) {
      p.set(x+span*i,0,z).applyMatrix4(object.matrixWorld);
      if (height) p.y=height(p.x,p.z);
      if (!i) {
        this.sound.at.copy(p);
        this.audio?.cue?.(wire ? "wire:land" : power ? "plant:land" : "plant:settle",this.sound);
        if(power) this.strike(p,power);
      }
      this.particles?.dust(p,undefined,wire ? 2 : 5);
      if (!wire) this.particles?.fragments(p,2,p.y);
    }
  }
  // Push from the actual footprint on all four faces. The last wave
  // rises in the middle when the unsupported roof hits the floor.
  collapse(object, w, d, side, power, stage, half=0) {
    if (!this.particles?.crush) return;
    const floor=this.mapRoot.userData.groundSurfaceHeight, p=this.contact;
    const m=object.matrixWorld.elements;
    const all=stage===1 && half<0;
    const only=all ? 0 : half;
    const vents=Math.min(22,Math.ceil((w+d)*(stage===1?1.54:.68))+3);
    const count=only ? Math.ceil(vents/2) : vents;
    const radius=stage===0?.49:stage===1?.527:.337;
    const force=power*(stage===0?.59:stage===1?(half===1?.97:1.12):.79);
    for(let i=0;i<count;i++) {
      // Walk a rectangle, giving long runs proportionally more vents.
      const t=(w+d)*(only?1:2)*(i+.21+.58*Math.random())/count;
      const k=only || (t<w+d?1:-1), v=t<w+d ? t : t-w-d;
      const x=k*(v<w ? v/w*2-1 : 1), z=k*side*(v<w ? -1 : (v-w)/d*2-1);
      p.set(x*w*radius,0,z*d*radius).applyMatrix4(object.matrixWorld);
      if(floor) p.y=floor(p.x,p.z);
      this.particles.crush(p,m[0]*x+m[8]*z,m[2]*x+m[10]*z,all && k>0 ? .64*force : force,stage);
    }
  }
  // Borrow a hidden model until the host commits a placement. A rejected
  // beacon, or two beacons landing out of order, must never hide a live gun.
  incoming(shaft, at, seconds, yaw) {
    const fresh = shaft.cargo === undefined;
    if (fresh) {
      const o = shaft.cargo = this.animated.find(o => !o.visible && o.userData.deployLook === shaft.drop.look) ?? null;
      if (!o) return false;
      this.transit?.cancel(o);
      o.incoming = shaft;
      o.collapse?.(false);
      o.rotation.y = 0;
      aimDeployable(o, yaw, 0);
      o.visible = true;
    }
    const o = shaft.cargo;
    if (o?.incoming !== shaft) return false;
    const left = Math.max(0, Math.min(1, seconds / shaft.drop.dropSeconds));
    o.position.copy(at);
    o.position.y += dropHeight(left);
    this.transit?.fall(o.position, 1 - left, 1.1);
    o.updateMatrix();
    return fresh;
  }
  place(record, x, y, z) {
    if (!record?.object) return;
    this.transit?.cancel(record.object);
    record.object.incoming = null;
    record.object.position.set(x, y, z);
    record.object.rotation.y = record.angle;
    // The slot can be called again while the previous wreck is fading.
    if (record.object.collapse) {
      this.graves?.cancelFade(record.object);
      record.object.collapse(false, this.mapRoot.userData.groundSurfaceHeight);
    }
    record.object.visible = true;
    aimDeployable(record.object, record.aimYaw, record.aimElevation);
    updateStaticPlacement(record.object);
  }
  animate(dt) {
    for (const object of this.animated) if (object.visible) object.animate(dt);
    for (const object of this.opening) {
      if (!object.advanceDoor(dt)) this.opening.delete(object);
      if (!object.matrixWorldAutoUpdate) updateStaticPlacement(object);
    }
    for (const object of this.falling) {
      if (!object.advanceFall(dt,this)) this.falling.delete(object);
      if (!object.matrixWorldAutoUpdate) updateStaticPlacement(object);
    }
  }
  aim(record, yaw, elevation, fired) {
    const object = record?.object;
    if (!object) return;
    aimDeployable(object, yaw, elevation);
    if (fired) object.fire?.();
    // Turning pivots leave the footprint in place. Keep the bore current
    // between ticks; the usual live scene walk poses the rest before drawing.
    if (object.matrixWorldAutoUpdate && object.muzzle) refreshWorld(object.muzzle, true);
    else updateStaticPlacement(object);
  }
  // Each outline twin owns its material (actors/outline.js): only this
  // cover's lines turn white, and go back to their own
  // colour.
  mark(record, on) {
    const lit = on ? WHITE.getHex() : 0;
    if (!record.object || record.lit === lit) return;
    record.lit = lit;
    record.object.traverse((o) => {
      if (!o.userData.outline) return;
      o.userData.lineColor ??= o.material.color.clone();
      o.material.color.copy(on ? WHITE : o.userData.lineColor);
    });
  }
}
