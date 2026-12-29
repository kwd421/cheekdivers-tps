import * as THREE from "three";
import { crate } from "../world/geometry/props.js";
import { SFX } from "../audio/sfx-sounds.js";
import { actorPosition } from "../game/actor-snapshot.js";
import { deliverySlots } from "../../rules/combat/support-deliveries.js";
import { segmentDistance, smooth } from "../../engine/lib/math/scalar.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { PodBody, squash, faceGeometries, faceMaterial } from "./pod-body.js";
import { HELLPOD } from "../../content/fx/hellpod.js";
import { POD_LOOKS } from "../../content/fx/reinforce-pod.js";
import { SUPPORT_POD, packOutAt, packReadyAt } from "../../content/combat/support-pod.js";
import { ReinforceCamera, reinforceCameraSpec } from "./reinforce-camera.js";
import { APOSTLE_DESCENT } from "../../content/camera/reinforce-cinematic.js";
import { ApostleDive, SEAT } from "./apostle-dive.js";
import { ReinforceStaging } from "./reinforce-staging.js";

// Support deliveries: each slot's pod (content/fx/hellpod.js, a refrigerator)
// falls, stands shut for openDelay, then swings its doors and slides its
// drawers out and throws its packs out (content/combat/support-pod.js); its
// screen shows the falling, landed or taken face. Everything is made here,
// before the raid: a frame only moves and shows it.
function lying(parent, id) { const slot = new THREE.Group(), model = new THREE.Group();
  model.rotation.z = Math.PI / 2; model.position.y = .25; model.userData.modelSlot = { id };
  slot.add(model); parent.add(slot); fillModelSlots(model); return slot; }
const UP = new THREE.Vector3(0, 1, 0);
const CUE_GRACE = .2; // seconds to allow for a late snapshot
// Several riders can arrive on the same frame. Share each recording,
// favouring our pod, then the one the listener can hear best.
function audible(audio, held, next) {
  if (!held || next.mine) return next;
  if (held.mine || !audio?.heard) return held;
  return audio.heard(next.at) > audio.heard(held.at) ? next : held;
}
export class SupportDeliveriesView {
  constructor(combat, scene, renderer, render, reveal) { this.frame = 0; this.audio = combat.ai.audioView; this.combat = combat; this.sparkleAt = new THREE.Vector3(); this.packFrom = new THREE.Vector3();
    this.dives = [];
    const slots = deliverySlots(combat.ai.map ?? {}, combat.ai.players?.length ?? 1);
    if (!slots.length) { this.slots = []; return; }
    const spec = render && slots.some(({ call }) => call.reinforce) && reinforceCameraSpec(combat.ai.map);
    const dives = !spec?.staging && slots.some(({ call }) => call.reinforce?.dive);
    // The guest mirror puts the local player first. Delivery owners stay
    // in snapshot order, including when all four land at the same time.
    if (dives) this.riders = combat.ai.players.slice().sort((a, b) => a.snapshotRow - b.snapshotRow);
    const ground = dives ? combat.ai.map.root?.userData?.groundSurfaceHeight : undefined;
    this.cinema = spec ? new ReinforceCamera(render, dives ? APOSTLE_DESCENT : spec, ground) : null;
    // Uploaded as it arrives, not in the frame the first pod shows.
    if (slots.some(({ site, call }) => !site && !(dives && call.reinforce?.dive))) {
      this.faceTexture = new THREE.TextureLoader().load(HELLPOD.facesArt, texture => renderer?.initTexture(texture));
      this.faceTexture.colorSpace = THREE.SRGBColorSpace;
      this.faceMaterial = faceMaterial(this.faceTexture);
      this.faceGeometries = faceGeometries();
    }
    const faces = { material: this.faceMaterial, geometries: this.faceGeometries };
    this.staging = spec?.staging ? new ReinforceStaging(scene, spec.staging, faces) : null;
    this.slots = slots.map(({ call, site }) => {
      const look = POD_LOOKS[call.pod ?? "supply"];
      // The scripted shot has a low sun: the pod's shadow lies long on the ground.
      const dive = dives && call.reinforce?.dive ? new ApostleDive() : null;
      if (dive) this.dives.push(dive);
      const fade = !dive && this.cinema && call.reinforce && !this.staging ? combat.ai.graves : null;
      const pod = site || dive ? null : new PodBody(look, faces, model => {
        if (fade) {
          // The loader normally adds the remaining outlines after this
          // callback. Include the rear panel's ink in the same fade.
          attachOutlines(model);
          // Fade back to the same stencil materials the instance batches reserve.
          reveal?.registerBlockers(model.parent);
          fade.prepareBody(model.parent);
        }
        if (this.staging) model.traverse(o => { if (o.isMesh && !([].concat(o.material)[0].side === THREE.BackSide)) o.castShadow = true; });
      });
      const group = dive?.group ?? pod?.group ?? new THREE.Group(), body = dive ?? pod?.body;
      const packs = Array.from({ length: call.packs }, () => call.packModel ? lying(group, call.packModel)
        : call.restock ? crate(group, 0, 0, 0, "supply", .74) : crate(group, 0, 0, 0, "military", .55));
      for (const pack of packs) attachOutlines(pack);
      group.visible = false; scene.add(group);
      return { pod, dive, group, body, packs, look, call, fade, frame: 0, stood: 0, dropLeft: Infinity };
    }); }
  present() { for (const dive of this.dives) dive.present(); }
  update(deliveries) { const frame = ++this.frame;
    let rumble, rush, open, diving = false;
    for (const delivery of deliveries) { const slot = this.slots[delivery.slot], { group, body, packs, look } = slot, { faces: show, openDelay } = look;
      const { at, descent } = delivery; slot.frame = frame; group.visible = true;
      // Only stock that starts on the map lies on the ground.
      if (!slot.pod && !slot.dive) {
        for (let i = 0; i < packs.length; i++) {
          const pack = delivery.packs[i], mesh = packs[i];
          mesh.visible = !pack.taken;
          if (slot.placed) continue;
          mesh.position.set(pack.x, pack.y, pack.z);
          mesh.rotation.y = delivery.yaw + (i % 2 ? .09 : -.22);
        }
        slot.placed = delivery.stock;
        continue;
      }
      if (slot.recalling) {
        this.transit.cancel(body);
        slot.recalling = false;
        body.visible = true;
      }
      // Standing time from the rules (every player's update brings the same pods).
      const before = slot.stood, t = slot.stood = delivery.stood;
      let taken = 0;
      for (const pack of delivery.packs ?? []) if (pack.taken) taken++;
      const yaw = delivery.yaw ?? 0, drop = this.staging ? null : look.drop;
      if (slot.dive) slot.dive.sample(delivery, this.riders[delivery.owner], slot.call, this.combat.grenades?.view?.heightAt);
      else slot.pod.pose(at, descent, t, descent ? show.falling : taken ? show.taken : show.landed, yaw, drop?.extraHeight);
      if (this.transit && slot.pod && !slot.call.reinforce) {
        const previous = slot.dropLeft;
        slot.dropLeft = descent * slot.call.castSeconds;
        if (descent) {
          if (previous === Infinity) this.audio?.cue("pod:rush", { at });
          this.transit.fall(body.position, 1 - descent, .85);
        } else if (previous > 0 && t < CUE_GRACE) {
          this.transit.impact(at);
          this.audio?.cue("pod:land", { at });
        }
      }
      if (drop) {
        // Crossings on the same snapshot clock as the camera. Skip
        // missed phases on catch-up instead of playing them together.
        const previous = slot.dropLeft ?? Infinity, left = slot.dropLeft = descent * slot.call.castSeconds;
        if (slot.dive && delivery.mine) {
          const { emergeAt, holdSeconds } = slot.call.reinforce, ready = emergeAt + holdSeconds;
          if (left > 0 && this.audio?.running?.()) {
            diving = true;
            if (!this.wind?.playing) this.wind = SFX.loop(this.audio, "diveWind", this.audio.voiceOptions(.235));
            const drive = 1 - descent;
            this.wind?.set(.43 + .57 * drive, .73 + .65 * drive);
          }
          const ignition = slot.call.castSeconds * (1-SEAT.separate) + .225;
          if (previous > ignition && left <= ignition && left > ignition - .19) this.audio?.cue("dive:kick");
          if (previous > .85 && left <= .85 && left > .48) this.audio?.cue("dive:rush");
          if (before < 1.3 && t >= 1.3 && t < 1.3 + CUE_GRACE) this.audio?.cue("dive:pop");
          if (before < ready && t >= ready && t < ready + CUE_GRACE) this.audio?.cue("dive:ready");
        } else {
          if (previous > drop.rumble && left <= drop.rumble && left > drop.rush) rumble = audible(this.audio, rumble, delivery);
          if (previous > drop.rush && left <= drop.rush && left > drop.gust) rush = audible(this.audio, rush, delivery);
        }
        if (previous > drop.gust && left <= drop.gust && left > 0) {
          const view = this.combat.grenades?.view;
          view?.fx.particles.gust(at, view.slope(at));
        }
      }
      if (!slot.dive && before <= openDelay && t > openDelay) {
        if (t < openDelay + CUE_GRACE) open = audible(this.audio, open, delivery);
        this.sparkleAt.fromArray(look.sparkleAt).multiplyScalar(look.scale).applyAxisAngle(UP, yaw).add(body.position);
        this.combat.grenades?.view?.fx.sparkle(this.sparkleAt);
      }
      let opacity = 1;
      if (delivery.mine && slot.call.reinforce && this.cinema) {
        const rule = slot.call.reinforce, rider = t >= rule.emergeAt ? actorPosition(this.combat.player) : at;
        if (this.cinema.drive(at, descent, t, slot.call.castSeconds, body.position, rider, yaw))
          this.staging?.update(this.combat.grenades?.view?.fx.particles, this.cinema.time, at, this.cinema.spec.descentSeconds, this.cinema.time < this.cinema.camera.length);
        // The open doors can fill the shoulder view from behind. Clear only
        // this rider's empty shell while it lies between the camera and her.
        if (!slot.dive && !this.staging && t > rule.emergeAt && Math.abs(at.y - rider.y) < look.scale) {
          const eye = this.cinema.render.camera.position;
          const clear = segmentDistance(at.x, at.z, eye.x, eye.z, rider.x, rider.z) / SUPPORT_POD.reach;
          const walk = (t - rule.emergeAt) / rule.walkSeconds;
          opacity = 1 - smooth(.23, .66, walk) * (1 - smooth(.7, 1.25, clear));
          if (!slot.fade) group.visible = opacity > 0;
        }
      }
      slot.fade?.setBodyOpacity(body, opacity);
      for (let i = 0; i < packs.length; i++) { const pack = delivery.packs[i];
        packs[i].visible = !descent && !pack.taken && t >= packOutAt(i);
        if (packs[i].visible) this.flyPack(look, packs[i], pack, body.position, (t - packOutAt(i)) / SUPPORT_POD.packFlight, t - packReadyAt(i), yaw);
      } }
    // While falling, our actual listener may still be at the old position.
    if (this.wind && !diving) { this.wind.stop(); this.wind = null; }
    if (!diving && rumble) this.audio?.cue("hellpod:rumble", rumble.mine ? undefined : rumble);
    if (!diving && rush) this.audio?.cue("hellpod:rush", rush.mine ? undefined : rush);
    if (open) this.audio?.cue(this.slots[open.slot].look.openCue, open);
    for (const slot of this.slots) if (slot.frame !== frame) {
      if (slot.dropLeft === 0 && this.transit && slot.pod && !slot.call.reinforce) {
        this.transit.recall(slot.body, slot.packs);
        slot.recalling = true;
      }
      slot.group.visible = !!slot.recalling && slot.body.visible;
      slot.dive?.clear();
      slot.stood = 0;
      slot.dropLeft = Infinity;
    }
    if (this.staging && !this.cinema.driven) this.staging.update(this.combat.grenades?.view?.fx.particles, 0, this.cinema.camera.anchor, 1, false);
    this.cinema?.end(); }
  // A pack out of the pod: an arc from inside it to where it lies (k: 0..1 of
  // the flight), turning as it goes, growing to full size; landed (since s
  // ago), a squash that springs back.
  flyPack(look, mesh, pack, pod, k, since, yaw) {
    const from = this.packFrom.fromArray(look.packFrom).multiplyScalar(look.scale).applyAxisAngle(UP, yaw).add(pod);
    if (k < 1) {
      const e = 1 - (1 - k) ** 2; // out fast, slowing to its landing (slow out)
      mesh.position.set(from.x + (pack.x - from.x) * e, from.y + (pack.y - from.y) * k + 4 * look.packArc * k * (1 - k),
        from.z + (pack.z - from.z) * e);
      mesh.rotation.y = look.packSpin * Math.PI * (1 - e);
      squash(mesh, .6 + .4 * Math.min(1, k * 2), 1 + .15 * Math.sin(Math.PI * k)); // stretched in the air
      return;
    }
    mesh.position.set(pack.x, pack.y, pack.z);
    mesh.rotation.y = 0;
    const { squash: depth, decay, rate } = look.packLand;
    squash(mesh, 1, 1 - depth * Math.exp(-decay * since) * Math.cos(rate * since));
  }
  dispose() { this.wind?.stop(); this.staging?.dispose(); this.cinema?.dispose(); for (const dive of this.dives) dive.dispose();
    for (const { group } of this.slots) group.removeFromParent();
    for (const geometry of this.faceGeometries ?? []) geometry.dispose();
    this.faceMaterial?.dispose(); this.faceTexture?.dispose(); }
}
