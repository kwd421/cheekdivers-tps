import { sampleVisionFloor, visionFloorChanged } from "./vision-floor-rules.js";
import * as THREE from "three";

// A visibility receiver follows walkable elevation, not each rendered surface.
// Sampling the actual floor fragment would project point-light-like shadows.
export class VisionFloor {
  constructor(map, world) {
    this.world = world;
    this.width = map.width;
    this.depth = map.depth;
    this.size = 512;
    this.values = new Float32Array(this.size * this.size);
    this.texture = new THREE.DataTexture(
      this.values,
      this.size,
      this.size,
      THREE.RedFormat,
      THREE.FloatType,
    );
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.surfaceState = [];
    this.uniforms = {
      viewFloor: { value: this.texture },
      viewFloorExtent: { value: new THREE.Vector2(this.width, this.depth) },
      viewEyeOffset: { value: 1.7 },
    };
    this.refresh();
  }
  refresh() {
    sampleVisionFloor(this.values, this.size, this.width, this.depth, (x, z) => this.world.floorHeightAt(x, z));
    this.texture.needsUpdate = true;
    this.surfaceState = this.world.surfaces.map(
      (surface) => !surface.enabled || Boolean(surface.enabled()),
    );
  }
  update(eyeOffset) {
    this.uniforms.viewEyeOffset.value = eyeOffset;
    // Repairing a bridge changes its enabled floor, without changing sunlight.
    if (!visionFloorChanged(this.surfaceState, this.world.surfaces)) return false;
    this.refresh();
    return true;
  }
  dispose() {
    this.texture.dispose();
  }
}

export const VISION_FLOOR_SHADER = `
uniform sampler2D viewFloor;
uniform vec2 viewFloorExtent;
uniform float viewEyeOffset;
float viewFloorHeight(vec2 xz){
 vec2 uv=clamp(xz/viewFloorExtent+.5,vec2(.5/512.),vec2(1.-.5/512.));
 vec2 pixel=uv*512.-.5,cell=floor(pixel),f=fract(pixel);
 vec2 a=(cell+.5)/512.,b=min(a+1./512.,vec2(1.-.5/512.));
 float h00=texture2D(viewFloor,a).r;
 float h10=texture2D(viewFloor,vec2(b.x,a.y)).r;
 float h01=texture2D(viewFloor,vec2(a.x,b.y)).r;
 float h11=texture2D(viewFloor,b).r;
 return mix(mix(h00,h10,f.x),mix(h01,h11,f.x),f.y);
}
`;
