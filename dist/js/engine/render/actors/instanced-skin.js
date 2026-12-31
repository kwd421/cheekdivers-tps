import * as THREE from "three";
import { packedArray } from "../../lib/object-shape.js";
import { cloneSharingUniforms } from "../../core/material-clone.js";
import { prepareStreamingAttribute, uploadStreamingPrefix } from "../effect-batch.js";
import { patchInstanceLook } from "../instance-look.js";
import { posedSkeleton } from "../crowd/posed-skeleton.js";
import { multiplyAffine } from "../../lib/math/affine.js";

const PALETTE = `
attribute vec4 skinIndex;
attribute vec4 skinWeight;
uniform highp sampler2D reedBonePalette;
const mat4 bindMatrix = mat4(1.0);
const mat4 bindMatrixInverse = mat4(1.0);
mat4 getBoneMatrix(float bone) {
  int x = int(bone) * 4;
  return mat4(texelFetch(reedBonePalette, ivec2(x, gl_InstanceID), 0),
    texelFetch(reedBonePalette, ivec2(x + 1, gl_InstanceID), 0),
    texelFetch(reedBonePalette, ivec2(x + 2, gl_InstanceID), 0),
    texelFetch(reedBonePalette, ivec2(x + 3, gl_InstanceID), 0));
}
`;
const PORTABLE_TEXTURE_SIZE = 2048;
export const skinCapacity = PORTABLE_TEXTURE_SIZE;

export function instanceSkinSize(object) {
  const { skeleton, geometry } = object;
  return skeleton?.bones.length > 0 && skeleton.bones.length * 4 <= PORTABLE_TEXTURE_SIZE &&
    skeleton.bones.every(Boolean) &&
    geometry.attributes.skinIndex && geometry.attributes.skinWeight ? skeleton.bones.length : 0;
}

// One skeleton's skin transforms for a frame, shared by every mesh bound to
// it the same way (a body and its outline twin): bindMatrixInverse x bone
// world x (boneInverse x bindMatrix), the last factor kept until the bind
// changes. A posed skeleton (crowd/posed-skeleton.js) gives its bones in its
// rig's space: then bindMatrixInverse x bone world is the mesh's place in the
// rig, inverted, times the bone's rig matrix, which does not change when the
// actor moves, so the palette is worked out after a pose and only then.
const palettes = new WeakMap();
const bone = new THREE.Matrix4();
const sameMatrix = (a, b) => { for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false; return true; };
const meshInRig = new THREE.Matrix4(), unrig = new THREE.Matrix4(), product = new Float64Array(16);
function paletteRecord(mesh) {
  const { skeleton, bindMatrix } = mesh, bones = skeleton.bones, count = bones.length;
  let palette = palettes.get(skeleton);
  if (!palette || palette.count !== count) {
    palette = { count, frame: -1, revision: 0, data: new Float32Array(count * 16), bind: new Float64Array(16).fill(NaN),
      unbind: new Float64Array(16).fill(NaN), worlds: new Float64Array(count * 16).fill(NaN),
      tails: bones.map(() => new THREE.Matrix4()), tailArrays: new Float64Array(count * 16), posedRevision: -1 };
    palettes.set(skeleton, palette);
  }
  const bind = bindMatrix.elements;
  if (!sameMatrix(palette.bind, bind)) {
    palette.bind.set(bind);
    for (let i = 0; i < count; i++) {
      palette.tails[i].multiplyMatrices(skeleton.boneInverses[i], bindMatrix);
      palette.tailArrays.set(palette.tails[i].elements, i * 16);
    }
    palette.frame = -1;
    palette.posedRevision = -1;
    palette.worlds.fill(NaN);
  }
  return palette;
}

// The mesh's matrix in its rig's space (rig: the bones' parent): the local
// matrices from below the rig down to the mesh. Null when the mesh is not
// under the rig.
function placeInRig(mesh, rig, out) {
  out.identity();
  for (let o = mesh; o !== rig; o = o.parent) {
    if (!o) return null;
    out.premultiply(o.matrix);
  }
  return out;
}

function posedPalette(mesh, posed, palette) {
  posed.evaluate();
  const unbind = mesh.bindMode === THREE.AttachedBindMode && placeInRig(mesh, posed.rig, meshInRig)
    ? unrig.copy(meshInRig).invert()
    : unrig.multiplyMatrices(mesh.bindMatrixInverse, posed.rig.matrixWorld);
  const e = unrig.elements;
  if (palette.posedRevision === posed.revision && sameMatrix(palette.unbind, e)) return palette;
  palette.revision++;
  palette.posedRevision = posed.revision;
  palette.unbind.set(e);
  palette.worlds.fill(NaN);
  const { model } = posed, tails = palette.tailArrays, data = palette.data;
  for (let i = 0, n = palette.count; i < n; i++) {
    multiplyAffine(product, 0, palette.unbind, 0, model, i * 16); // its copy of e: typed arrays only (posed-skeleton.js writeWorld)
    // Bone transforms are affine but the bind tail may not be: full product.
    const at = i * 16;
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      data[at + c * 4 + r] = product[r] * tails[at + c * 4] + product[4 + r] * tails[at + c * 4 + 1] +
        product[8 + r] * tails[at + c * 4 + 2] + product[12 + r] * tails[at + c * 4 + 3];
  }
  return palette;
}

function paletteOf(mesh, frame) {
  const { skeleton, bindMatrixInverse } = mesh, bones = skeleton.bones, count = bones.length;
  const palette = paletteRecord(mesh), posed = posedSkeleton(skeleton);
  if (posed) return posedPalette(mesh, posed, palette);
  const unbind = bindMatrixInverse.elements;
  const unbound = sameMatrix(palette.unbind, unbind);
  if (palette.frame === frame && unbound) return palette;
  palette.revision++;
  palette.frame = frame;
  if (!unbound) { palette.unbind.set(unbind); palette.worlds.fill(NaN); }
  // A bone whose world matrix is as it was keeps its product: a body posed
  // at a lower rate (UpdateRate) or standing still recomputes none.
  const worlds = palette.worlds;
  for (let i = 0; i < count; i++) {
    const world = bones[i].matrixWorld, e = world.elements, at = i * 16;
    let same = true;
    for (let k = 0; k < 16; k++) if (worlds[at + k] !== e[k]) { same = false; break; }
    if (same) continue;
    worlds.set(e, at);
    bone.multiplyMatrices(bindMatrixInverse, world).multiply(palette.tails[i]).toArray(palette.data, at);
  }
  return palette;
}

// Preserve the existing skeleton and skin weights. Each row is one mesh's
// local skin transforms, so the instance matrix handles its placement.
export class InstancedSkin {
  constructor(bones, capacity, shared = new WeakMap()) {
    this.shared = shared;
    this.stride = bones * 16;
    this.uniform = { value: null };
    this.resize(capacity);
  }

  resize(capacity) {
    this.texture?.dispose();
    this.rows = packedArray(capacity, null);
    this.versions = new Float64Array(capacity);
    this.count = 0;
    this.data = new Float32Array(this.stride * capacity);
    this.uniform.value = this.texture = new THREE.DataTexture(this.data, this.stride / 4, capacity, THREE.RGBAFormat, THREE.FloatType);
    this.uniform.value.name = "reedBonePalette";
    this.uniform.value.needsUpdate = true;
  }

  // look: the colour passes read the instance look (instance-look.js);
  // depth and distance passes do not.
  material(source, transparent = source.transparent, look = true) {
    const rig = look && source.isShaderMaterial && source.userData.rigSurface;
    const material = rig ? cloneSharingUniforms(source) : source.clone();
    if (rig) material.defines.REED_RIG = 1;
    material.transparent = transparent;
    material.onBeforeCompile = (shader, renderer) => {
      source.onBeforeCompile.call(source, shader, renderer);
      shader.uniforms.reedBonePalette = this.uniform;
      // USE_SKINNING must precede the first shader chunk that inspects it.
      shader.vertexShader = "#define USE_SKINNING\n" + shader.vertexShader
        .replace("#include <skinning_pars_vertex>", PALETTE);
      if (look && !rig) patchInstanceLook(shader);
    };
    material.customProgramCacheKey = () => (look ? "reed-instanced-skin-look:" : "reed-instanced-skin:") +
      source.customProgramCacheKey();
    return material;
  }

  prepareRig(mesh, object, capacity, state) {
    if (object.morphTargetInfluences?.length) {
      mesh.geometry.morphAttributes = object.geometry.morphAttributes;
      mesh.geometry.morphTargetsRelative = object.geometry.morphTargetsRelative;
      // Three sizes this palette on the first call from mesh.count.
      mesh.count = capacity;
      mesh.setMorphAt(0, object);
      mesh.morphTexture.needsUpdate = true;
      this.face = mesh;
    }
    if (state.eyes) {
      mesh.material.defines.REED_EYES = 1;
      this.eyes = prepareStreamingAttribute(new THREE.InstancedBufferAttribute(new Float32Array(2 * capacity), 2));
      mesh.geometry.setAttribute("reedEyes", this.eyes);
    }
  }

  // frame: the caller's draw count (a skeleton's palette is worked out once a draw).
  write(row, mesh, frame, state) {
    this.face?.setMorphAt(row, mesh);
    if (this.eyes) state.eyes.toArray(this.eyes.array, row * 2);
    // A body, clothing and outline often draw the very same sequence
    // of skeletons. Match the complete prefix including binding changes.
    // A different pose, culling order or shadow row uses its own texture.
    const pose = paletteOf(mesh, frame);
    if (!row) {
      const first = this.shared.get(pose);
      this.match = first?.frame === frame && first !== this ? first : null;
      this.frame = frame;
    }
    const source = this.match;
    if (source && (source.rows[row] !== pose || source.versions[row] !== pose.revision)) this.match = null;
    this.rows[row] = pose;
    this.versions[row] = pose.revision;
    this.data.set(pose.data, row * this.stride);
  }

  upload(count) {
    if (!count) return;
    this.count = count;
    if (this.match && this.match.count >= count) {
      this.uniform.value = this.match.texture;
    } else {
      this.shared.set(this.rows[0], this);
      this.uniform.value = this.texture;
      this.texture.userData.streamRows = count;
      this.texture.needsUpdate = true;
    }
    if (this.face) {
      this.face.morphTexture.userData.streamRows = count;
      this.face.morphTexture.needsUpdate = true;
    }
    if (this.eyes) uploadStreamingPrefix(this.eyes, count);
  }
  dispose() { this.texture.dispose(); }
}
