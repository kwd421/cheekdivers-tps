import * as THREE from "three";
import { ambientField, contactReach } from "./ambient-field-rules.js";
import { groundArtwork } from "../core/generated-artwork.js";

let contactTile;
function contactArtwork() {
  if (contactTile) return contactTile;
  contactTile = groundArtwork.reserve(64, 64);
  contactTile.paint(ctx => {
    const fade = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    fade.addColorStop(0, "#000");
    fade.addColorStop(1, "#0000");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 64, 64);
  });
  return contactTile;
}

// Record-driven ambient occlusion. Screen-space AO (GTAO) has to rediscover
// the scene from the depth buffer every frame (~16 ms at 2880x1440 on a
// Radeon 780M). REEDLINE already knows every static occluder as a collision
// box, so the occlusion they cast is computed once, on the CPU, into a
// top-down field (4 texels per metre): occlusion, floor height, and a corner
// term. Shading then costs one texture read per pixel:
// - ground reads the occlusion directly; walls read it just in front of their
//   face and fade it over 0.6 m above that floor (dark wall bases);
// - concave wall corners (two long wall faces both facing the point) darken
//   the full wall height; convex outer corners do not;
// - actors get a soft contact disc under their feet instead (a shader loop over
//   actor positions on every floor pixel cost ~1.4 ms; a disc costs only the
//   pixels it covers).
// Upward faces higher than a foundation ledge (crate tops) skip it. What it
// cannot see: decorative meshes without colliders (window and door frames).
export class AmbientField {
  constructor(map, world) {
    const width = map.width, depth = map.depth;
    this.world = world;
    this.compute = (region) => ambientField(width, depth, world.records,
      world.doors.map(door => door.entryRecord || door.record), (x, z) => world.floorAt(x, z).y, region, this.field);
    const field = this.compute();
    const { nx, nz } = field;
    this.field = field;
    // RGBA half float (8 bytes a texel, read on every pixel): occlusion, floor
    // height (metres), corner (what two or more walls add beyond the strongest
    // one), unused.
    this.values = new Uint16Array(nx * nz * 4);
    this.write(field, { x0: 0, x1: nx - 1, z0: 0, z1: nz - 1 });
    this.revision = world.staticRevision;
    this.cleared = new Set();
    this.texture = new THREE.DataTexture(this.values, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.uploaded = false;
    this.texture.onUpdate = () => { this.uploaded = true; };
    this.texture.needsUpdate = true;
    this.uniforms = {
      viewAmbient: { value: this.texture },
      viewAmbientExtent: { value: new THREE.Vector2(width, depth) },
      viewAmbientStrength: { value: 1 },
    };
    this.contactTexture = contactArtwork().view();
    this.contactGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.contactMaterial = new THREE.MeshBasicMaterial({
      map: this.contactTexture, transparent: true, opacity: 0.32,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  }
  // Reuse the foot disc under the chassis. Its parent already follows
  // the suspension, so it needs no terrain sampling or decal projection.
  attachContact(root, width = 1.1, depth = width) {
    const disc = new THREE.Mesh(this.contactGeometry, this.contactMaterial);
    disc.scale.set(width, 1, depth);
    disc.position.y = 0.02;
    disc.renderOrder = 2;
    disc.castShadow = disc.receiveShadow = false;
    disc.userData.visionOccluder = false;
    disc.userData.noOutline = true;
    disc.userData.groundProjectionReceiver = false;
    disc.userData.noReceiveShadow = true;
    root.add(disc);
    return disc;
  }
  // The floor only matters where there is occlusion: sample it there and one
  // texel around (filtering blends neighbours), not over the whole map.
  write({ nx, nz, open, cornerOpen, cornerMax, sx, sz }, { x0, x1, z0, z1 }) {
    const values = this.values, half = THREE.DataUtils.toHalfFloat, world = this.world,
      width = nx * sx, depth = nz * sz;
    for (let iz = z0; iz <= z1; iz++)
      for (let ix = x0; ix <= x1; ix++) {
        const i = iz * nx + ix;
        values[i * 4] = half(1 - open[i]);
        values[i * 4 + 2] = half(Math.max(0, 1 - cornerOpen[i] - cornerMax[i]));
        let near = false;
        for (let dz = -1; dz <= 1 && !near; dz++)
          for (let dx = -1; dx <= 1 && !near; dx++) {
            const x = ix + dx, z = iz + dz;
            near = x >= 0 && z >= 0 && x < nx && z < nz && open[z * nx + x] < 1;
          }
        values[i * 4 + 1] = near ? half(world.floorHeightAt((ix + 0.5) * sx - width / 2, (iz + 0.5) * sz - depth / 2)) : 0;
      }
  }
  // Cover shot down (world.staticRevision moves): recompute the patch it
  // darkened, or the ground under it stays dark after it is gone.
  refresh() {
    if (this.revision === this.world.staticRevision) return;
    this.revision = this.world.staticRevision;
    const { nx, nz, sx, sz } = this.field, width = nx * sx, depth = nz * sz;
    const patches = [];
    for (const r of this.world.records) {
      if (!r.disabled || this.cleared.has(r)) continue;
      this.cleared.add(r);
      // Include the large-map penumbra and a texel for height filtering.
      const margin = Math.max(.6, contactReach(sx, sz) + Math.max(sx, sz));
      const c = Math.abs(Math.cos(r.angle || 0)), s = Math.abs(Math.sin(r.angle || 0)),
        hx = (r.w * c + r.d * s) / 2 + margin, hz = (r.w * s + r.d * c) / 2 + margin,
        region = {
          x0: Math.max(0, Math.floor((r.x - hx + width / 2) / sx)),
          x1: Math.min(nx - 1, Math.ceil((r.x + hx + width / 2) / sx)),
          z0: Math.max(0, Math.floor((r.z - hz + depth / 2) / sz)),
          z1: Math.min(nz - 1, Math.ceil((r.z + hz + depth / 2) / sz)),
        };
      if (region.x0 > region.x1 || region.z0 > region.z1) continue;
      // One blast can take down a whole row of buildings. Join touching
      // patches without forcing two distant fights into one huge upload.
      for (let i = patches.length - 1; i >= 0; i--) {
        const p = patches[i];
        if (p.x1 < region.x0 || p.x0 > region.x1 || p.z1 < region.z0 || p.z0 > region.z1) continue;
        region.x0 = Math.min(p.x0, region.x0);
        region.x1 = Math.max(p.x1, region.x1);
        region.z0 = Math.min(p.z0, region.z0);
        region.z1 = Math.max(p.z1, region.z1);
        patches.splice(i, 1);
      }
      patches.push(region);
    }
    for (const p of patches) this.compute(p);
    // The height filter reads adjacent texels. Finish *all* patches
    // before encoding any one edge. Three accepts one RGBA row per range.
    for (const p of patches) {
      this.write(this.field, p);
      if (this.uploaded) for (let z = p.z0; z <= p.z1; z++)
        this.texture.addUpdateRange(4 * (z * nx + p.x0), 4 * (p.x1 - p.x0 + 1));
    }
    if (patches.length) this.texture.needsUpdate = true;
  }
  setEnabled(on) {
    this.uniforms.viewAmbientStrength.value = on ? 1 : 0;
    this.contactMaterial.visible = on;
  }
  dispose() {
    this.texture.dispose();
    this.contactTexture.dispose();
    this.contactGeometry.dispose();
    this.contactMaterial.dispose();
  }
}

export const AMBIENT_FIELD_SHADER = `
uniform sampler2D viewAmbient;
uniform vec2 viewAmbientExtent;
uniform float viewAmbientStrength;
float viewAmbientAt(vec3 world){
 vec3 n=normalize(cross(dFdx(world),dFdy(world)));
 if(viewAmbientStrength<=0.)return 0.;
 if(dot(n,cameraPosition-world)<0.)n=-n;
 vec3 field=texture2D(viewAmbient,clamp((world.xz+n.xz*.1)/viewAmbientExtent+.5,0.,1.)).rgb;
 if(field.x==0. && field.z==0.)return 0.;
 float lift=world.y-field.y, ao=0.;
 // Upward faces: the floor and low ledges (building foundations) take it,
 // crate and table tops do not.
 bool top=n.y>.6 && lift>.35;
 if(!top && lift<.6)ao=field.x*(1.-smoothstep(0.,.6,lift));
 // Concave wall corners run the full wall height.
 if(n.y<.5)ao=1.-(1.-ao)*(1.-min(1.,field.z*2.)*(1.-smoothstep(2.6,3.6,lift)));
 return ao*viewAmbientStrength;
}
`;
