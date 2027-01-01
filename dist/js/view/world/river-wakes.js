import * as THREE from "three";
import { CURRENT, CONTACT_CAPACITY, WAKE_CAPACITY } from "../../content/look/paint.js";
import { NETWORK_GAIT_SCALE } from "../../rules/simulation/coop-snapshot.js";
export { CONTACT_CAPACITY, WAKE_CAPACITY };

// All visible squad members share a small list of recent plants. A ring
// belongs to the place the foot landed, even while the actor keeps going.
export class RiverWakes {
  constructor(surfaceAt) {
    this.surfaceAt = surfaceAt;
    this.tracks = [];
    const rings = [], contacts = [];
    for (let i = 0; i < CONTACT_CAPACITY; i++) {
      contacts.push(new THREE.Vector4());
      this.tracks.push({ actor: null, plant: 0, wet: false, x: NaN, z: NaN, level: undefined });
    }
    for (let i = 0; i < WAKE_CAPACITY; i++) rings.push(new THREE.Vector4());
    this.uniforms = {
      riverWakes: { value: rings }, riverWakeCount: { value: 0 },
      riverContact: { value: contacts }, riverContactCount: { value: 0 },
    };
  }
  step(dt, raid) {
    if (!(dt > 0)) return;
    const { riverWakes: { value: rings }, riverWakeCount: count, riverContact, riverContactCount } = this.uniforms;
    riverContactCount.value = 0;
    const party = raid?.players;
    if (!party?.length) {
      count.value = 0;
      for (const track of this.tracks) track.actor = null;
      return;
    }
    let n = 0;
    for (let i = 0; i < count.value; i++) {
      const ring = rings[i];
      ring.z += dt / CURRENT.lifetime;
      if (ring.z < 1) rings[n++].copy(ring);
    }
    for (let i = 0; i < this.tracks.length; i++) {
      const actor = party[i], track = this.tracks[i];
      if (!actor?.root?.visible || actor.vehicle || actor.dead || actor.disconnected || actor.extracted) {
        track.actor = null;
        continue;
      }
      // PlayerView.sync has already decoded the gait used by the visible
      // body (including a remote player). Never advance a pose from here.
      const frame = actor.viewFrame ?? actor, pos = actor.root.position;
      const phase = frame.gaitPhase ?? frame.phase ?? 0;
      // Resting exactly on PI reaches the guest as 3.14. In a squad both
      // views count the bin containing a landing as planted, so resuming
      // from that foot cannot emit an extra wave on just one screen.
      const plant = party.length > 1
        ? Math.floor((Math.round(phase * NETWORK_GAIT_SCALE) + .5) / (Math.PI * NETWORK_GAIT_SCALE))
        : Math.floor(phase / Math.PI);
      if (pos.x !== track.x || pos.z !== track.z) {
        track.level = this.surfaceAt(pos.x, pos.z);
        track.x = pos.x;
        track.z = pos.z;
      }
      const depth = track.level - pos.y;
      const wet = depth > CURRENT.wetMin && depth < CURRENT.wetMax;
      const walking = frame.moving && !actor.rolling;
      if (wet) riverContact.value[riverContactCount.value++].set(pos.x, pos.z, depth, walking ? 1 : 0);
      if (wet && track.actor === actor && walking && (!track.wet || track.plant !== plant)) {
        if (n === rings.length) {
          for (let j = 1; j < n; ++j) rings[j-1].copy(rings[j]);
          n--;
        }
        const side = plant % 2 ? -CURRENT.footOffset : CURRENT.footOffset, yaw = actor.root.rotation.y;
        rings[n++].set(pos.x + side * Math.cos(yaw), pos.z - side * Math.sin(yaw), 0,
          frame.sprinting ? CURRENT.sprint : frame.crouched ? CURRENT.crouch : CURRENT.walk);
      }
      track.actor = actor;
      track.plant = plant;
      track.wet = wet;
    }
    count.value = n;
  }
}
