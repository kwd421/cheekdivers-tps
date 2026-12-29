import * as THREE from "three";
import { RIG_LOOK } from "./rig-look.js";

// Parts of a rig actor that shine through a shot's dust like a lit thing
// (user 2026-12-09: in the dust only her eyes shine; body, brows, lashes,
// blush stay as they are, in the dust like everything else). Each matched
// part gets a copy drawn after the particles (renderOrder above theirs), out
// of the haze, in a brighter `tint`; RIG_LOOK's glowK (written by a
// CinematicAtmosphere's eyeGlow channel) fades it in and out. Nothing shows
// while glowK is 0.
const ORDER = 160;
export class RigGlow {
  // actor: a RigActor; spec: { match: a part-name pattern ("^iris"), tint: [r,g,b] }.
  constructor(actor, { match, tint }) {
    const pattern = new RegExp(match), look = RIG_LOOK.uniforms;
    this.copies = [];
    for (const part of actor.parts) {
      if (!pattern.test(part.m.k)) continue;
      const src = part.meshes[0], material = src.material.clone();
      material.uniforms = { ...src.material.uniforms, ...look, // (clone() copied them: hers again)
        hazeK: { value: 0 }, lookTint: { value: new THREE.Vector3(...tint) } };
      material.fragmentShader = "uniform float glowK;\n" + material.fragmentShader.replace(/(gl_FragColor=vec4\(.*?),(ac|al|1\.)\)/g, "$1,($2)*glowK)");
      material.uniforms.glowK = look.glowK;
      Object.assign(material, { transparent: true, depthWrite: false, alphaToCoverage: false });
      const copy = new THREE.Mesh(src.geometry, material);
      copy.frustumCulled = false; copy.renderOrder = ORDER; copy.visible = false;
      copy.matrixAutoUpdate = src.matrixAutoUpdate;
      src.add(copy);
      this.copies.push(copy);
    }
  }
  dispose() { for (const copy of this.copies) copy.material.dispose(); }
  update() {
    const on = RIG_LOOK.uniforms.glowK.value > 0;
    for (const copy of this.copies) copy.visible = on;
  }
}
