import * as THREE from "three";
import { PodBody } from "./pod-body.js";
import { REINFORCE_LOOK } from "../../content/fx/reinforce-pod.js";

// The reinforcement pod's shot staged like the trailer's first frames
// (content/camera/reinforce-cinematic.js `staging`; `?reinforce-cam` only):
// the squad's other pods falling out of the same sky, real pods (view/combat/
// pod-body.js: the same fridge, fall, landing squash) that land round it, and
// the heavy dust where they land (the grenade burst's emitters, view/fx/
// grenade-burst.js: dust, slam). No fire trail (user 2026-12-09: it read as
// the pod blowing up as it fell). Made beforehand, shown only while the shot runs.
export class ReinforceStaging {
  // faces: { material, geometries } of the pods' screens.
  constructor(scene, spec, faces) {
    this.spec = spec;
    this.decoys = spec.decoys.map(({ at, land, tilt = 0 }) => {
      const pod = new PodBody(REINFORCE_LOOK, faces);
      pod.group.visible = false;
      scene.add(pod.group);
      return { pod, at, land, tilt, landed: false };
    });
    this.spot = new THREE.Vector3();
  }
  // The shot at `time` (s into the sequence), the main pod's ground spot `anchor`.
  update(particles, time, anchor, fall, on) {
    if (particles) particles.film = on;
    for (const d of this.decoys) {
      const left = d.land - time, shown = on && left <= fall;
      d.pod.group.visible = shown;
      if (!shown) { if (!on) d.landed = false; continue; }
      this.spot.set(anchor.x + d.at[0], anchor.y, anchor.z + d.at[1]);
      const descent = Math.max(0, left / fall), stood = Math.max(0, -left);
      const lean = descent > 0 ? d.tilt : 0; // a little askew in the air, upright once down
      d.pod.body.rotation.set(lean, 0, lean * .6);
      d.pod.pose(this.spot, descent, stood, descent > 0 ? REINFORCE_LOOK.faces.falling : REINFORCE_LOOK.faces.landed);
      if (!d.landed && descent === 0) {
        d.landed = true;
        particles?.dust(this.spot);
        particles?.slam(this.spot);
      }
    }
  }
  dispose() {
    for (const { pod } of this.decoys) pod.group.removeFromParent();
  }
}
