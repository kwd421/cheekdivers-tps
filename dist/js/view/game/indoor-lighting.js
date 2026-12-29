import { indoorLightColor, indoorLightBlend } from "./indoor-lighting-rules.js";
import * as THREE from "three";

// Indoor maps: the light takes the colour of the room the player is in
// (building.userData.light, else map.roomLightDefault) and eases toward it on
// room changes. Only colours change: no lights are added, so no shader
// recompiles. A Lifecycle object (update/onDestroy).
export class IndoorLighting {
  constructor(map, visibility, render) {
    this.map = map;
    this.visibility = visibility;
    this.render = render;
    this.target = new THREE.Color(map.roomLightDefault ?? "#ffffff");
    this.key = new THREE.Color();
  }

  awake() {
    this.original = { sky: this.render.sky.color.clone(), sun: this.render.sun.color.clone() };
    this.render.sky.color.copy(this.target);
  }

  update(dt) {
    this.target.set(indoorLightColor(this.visibility.roofs, this.map.roomLightDefault));
    const k = indoorLightBlend(dt);
    this.render.sky.color.lerp(this.target, k);
    // The key light keeps half its own colour so walls still read as grey.
    this.render.sun.color.lerp(this.key.set("#ffffff").lerp(this.target, 0.5), k);
  }

  onDestroy() {
    this.render.sky.color.copy(this.original.sky);
    this.render.sun.color.copy(this.original.sun);
  }
}
