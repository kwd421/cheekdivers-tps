import * as THREE from "three";

const CAPACITY = 4, RADIUS = 0.85, NEAR_SQ = 20 ** 2;
const PRESSES = 2;
const RELAX_SECONDS = 0.14, RESET_DISTANCE_SQ = 3 ** 2;
export const GRASS_BEND_PADDING = 0.8; // max tip displacement in tuft space
const fields = new WeakMap();

const VERTEX_PARS = `
attribute vec2 grassBladeRoot;
uniform int grassActorCount;
uniform vec4 grassHeads[${CAPACITY + PRESSES}], grassTails[${CAPACITY + PRESSES}], grassBounds;
`;

// A moving front crosses the field in world space. The root supplies its
// response time so a flower and its stem always agree as the wind passes.
const WIND = `
uniform float grassTime;
vec3 grassFront(vec2 at, float curl, float seed, float delay) {
  float phase = dot(at, vec2(.32,.21)) - grassTime * 1.47 + curl * .94 + seed * .44 + delay;
  float sweep = smoothstep(-.12,.98,sin(phase));
  float ripple = sin(phase * 2.21 - grassTime * 1.29 + seed * 2.8);
  vec2 heading = vec2(.84,.54) + vec2(-.16,.24) * curl;
  return vec3(heading * (.177 * sweep - .043 + .035 * ripple), sweep);
}
`;
const VERTEX = `
vec2 grassFoot = grassBladeRoot;
#include <begin_vertex>
#ifdef USE_INSTANCING
  if (grassActorCount > 0 && (transformed.y > 0.0 || grassHeads[0].w > 0.0)) {
    vec3 root = (modelMatrix * (instanceMatrix * vec4(grassFoot.x, 0.0, grassFoot.y, 1.0))).xyz;
    if (all(greaterThanEqual(root.xz, grassBounds.xy)) && all(lessThanEqual(root.xz, grassBounds.zw))) {
      vec2 push = vec2(0.0);
      float lean = 0.0, fold = 0.0;
      for (int i = 0; i < grassActorCount; ++i) {
        vec3 head = grassHeads[i].xyz;
        if (grassHeads[i].w < 0.) {
          // A travelling pressure front bends tips away from the source.
          // The last part of the wake rises again behind the front.
          vec3 away = root - head;
          float d = length(away);
          float front = grassTails[i].x - d, depth = grassTails[i].y;
          float strength = -grassHeads[i].w * smoothstep(-.6, .0, front) * (1. - smoothstep(0., depth, front));
          push += away.xz * (strength / max(d, .08));
          lean = max(lean, strength);
          continue;
        }
        vec3 trail = grassTails[i].xyz - head;
        float t = clamp(dot(root.xz - head.xz, trail.xz) * grassTails[i].w, 0.0, 1.0);
        vec3 away = root - (head + trail * t);
        float d2 = dot(away.xz, away.xz);
        float contact = 1.0 - smoothstep(0.2, 0.65, abs(away.y));
        if (grassHeads[i].w > 0.0) {
          // A disc stores its plane normal and negative radius instead of
          // a trail. Keep a flower and its stem on the same side of the rim.
          float radius = -grassTails[i].w;
          if (radius > 0.) {
            vec3 delta = root - head;
            float height = dot(delta, grassTails[i].xyz);
            float reach = dot(delta, delta) - height * height;
            float rim = 1. - smoothstep(radius * radius, (radius + .23) * (radius + .23), reach);
            float level = 1. - smoothstep(.2, .65, abs(height));
            fold = max(fold, grassHeads[i].w * level * rim);
          } else fold = max(fold, grassHeads[i].w * contact * (1.0 - smoothstep(.08, .25, d2)));
          continue;
        }
        float weight = (1.0 - smoothstep(0.03, ${RADIUS ** 2}, d2)) * contact * (1.0 - t * 0.68);
        push += away.xz * (weight * inversesqrt(max(d2, 0.0064)));
        lean = max(lean, weight);
      }
      if (lean > 0.0 && transformed.y > 0.0) {
        mat3 basis = mat3(modelMatrix) * mat3(instanceMatrix);
        vec2 offset = push * (transformed.y * length(basis[1]) * 1.25 / max(1.0, length(push)));
        transformed.x += dot(basis[0].xz, offset) / dot(basis[0], basis[0]);
        transformed.z += dot(basis[2].xz, offset) / dot(basis[2], basis[2]);
        transformed.y *= 1.0 - lean * 0.55;
      }
      // Fold both bottom corners too, or the flat cards still hide the soil.
      transformed.xz = mix(transformed.xz, grassFoot, fold);
      transformed.y *= 1.0 - fold;
    }
  }
#endif
`;

const slots = () => Array.from({ length: CAPACITY }, () => ({ key: null, position: null, distance: 0,
  head: new THREE.Vector3(), tail: new THREE.Vector3() }));

// Keep the local actor and the nearest three candidates. An eased trailing
// point keeps contact behind a moving actor and collapses when it stops.
export class GrassBend {
  static forRoot(root) { return fields.get(root); }

  constructor(root) {
    this.enabled = true;
    this.next = slots();
    this.previous = slots();
    this.count = this.previousCount = this.discs = 0;
    this.uniforms = {
      grassTime: { value: 0 }, grassActorCount: { value: 0 }, grassBounds: { value: new THREE.Vector4() },
      grassHeads: { value: Array.from({ length: CAPACITY + PRESSES }, () => new THREE.Vector4()) },
      grassTails: { value: Array.from({ length: CAPACITY + PRESSES }, () => new THREE.Vector4()) },
    };
    fields.set(root, this);
  }
  apply(material, { allSides = false } = {}) {
    material.customProgramCacheKey = () => allSides ? "grass-bend-both" : "grass-bend";
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = VERTEX_PARS + shader.vertexShader.replace("#include <begin_vertex>", VERTEX);
      if (allSides) {
        // Two-sided blades use one upward normal even when seen from behind.
        shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>",
          "#include <normal_fragment_begin>\nnormal *= faceDirection;");
        shader.vertexShader = WIND + shader.vertexShader
          .replace("#include <begin_vertex>", "vec3 grassWind = vec3(0.,0.,-1.);\n#include <begin_vertex>")
          .replace("#include <project_vertex>", `
          #ifdef USE_INSTANCING
            vec3 tuft = (modelMatrix * instanceMatrix[3]).xyz - cameraPosition;
            vec2 sway = grassWind.xy * max(transformed.y, 0.);
            if (grassWind.z < 0.) {
              float phase = dot((modelMatrix * instanceMatrix[3]).xz, vec2(.68, .42)) - grassTime * 2.1;
              float breeze = sin(phase) * .083 + sin(phase * .37 - grassTime) * .046;
              sway = vec2(.86, .52) * (breeze * transformed.y);
            }
            transformed.xz += vec2(dot(instanceMatrix[0].xz, sway), dot(instanceMatrix[2].xz, sway));
            // Fold whole fans to their roots at either end of the view.
            // Even an unlit petal can hide the lens on a low landing shot.
            float rangeToEye = length(tuft);
            float growth = smoothstep(1.25, 2.72, rangeToEye) - smoothstep(44.0, 72.0, rangeToEye);
            transformed.xz = mix(grassBladeRoot, transformed.xz, growth);
            transformed.y *= growth;
          #endif
          #include <project_vertex>`);
      }
    };
  }
  setEnabled(enabled) {
    if (this.enabled === enabled) return false;
    this.enabled = enabled;
    this.clear(true);
    return true;
  }
  clear(keepDiscs = false) {
    if (!keepDiscs) this.discs = 0;
    this.uniforms.grassActorCount.value = this.discs;
    this.count = this.previousCount = 0;
    for (let i = 0; i < CAPACITY; ++i) {
      this.next[i].key = this.next[i].position = null;
      this.previous[i].key = this.previous[i].position = null;
    }
  }
  // Hard surface contacts can also arrive while walking and wind are
  // paused. Keep them at the front of the same six slots until released.
  clearDiscs() {
    if (this.discs) this.uniforms.grassActorCount.value = this.discs = 0;
  }
  pressDisc(at, normal, radius, strength) {
    if (!(strength > 0) || this.discs >= CAPACITY) return;
    if (!this.discs) this.resetContacts();
    this.segment(at, at, strength, radius + .3);
    this.uniforms.grassTails.value[this.discs++].set(normal.x, normal.y, normal.z, -radius);
  }
  resetContacts() {
    this.uniforms.grassActorCount.value = this.discs;
    if (!this.discs) this.uniforms.grassBounds.value.set(Infinity, Infinity, -Infinity, -Infinity);
  }
  begin(key, position) {
    this.resetContacts();
    this.count = 1;
    this.setSlot(0, key, position, 0);
  }
  offer(key, position) {
    const local = this.next[0].position;
    const dx = position.x - local.x, dz = position.z - local.z, distance = dx * dx + dz * dz;
    if (distance > NEAR_SQ) return;
    if (this.count < CAPACITY) { this.setSlot(this.count++, key, position, distance); return; }
    let farthest = 1;
    for (let i = 2; i < CAPACITY; ++i)
      if (this.next[i].distance > this.next[farthest].distance) farthest = i;
    if (distance < this.next[farthest].distance) this.setSlot(farthest, key, position, distance);
  }
  setSlot(i, key, position, distance) {
    const slot = this.next[i];
    slot.key = key;
    slot.position = position;
    slot.distance = distance;
  }
  // Hard contacts go first so the vertex shader can skip ground-level
  // vertices whenever only walkers are present. Reserve two tyre slots.
  press(head, tail, strength) {
    if (strength > 0 && this.uniforms.grassActorCount.value < PRESSES + this.discs) this.segment(head, tail, strength);
  }
  wave(at, radius, width, strength) {
    const n = this.uniforms.grassActorCount.value;
    if (!(strength > 0) || n >= CAPACITY + PRESSES - 1) return;
    this.segment(at, at, -strength, radius + .6);
    this.uniforms.grassTails.value[n].set(radius, width, 0, 0);
  }
  segment(head, tail, strength, reach = RADIUS) {
    const u = this.uniforms, bounds = u.grassBounds.value;
    const i = u.grassActorCount.value++;
    const dx = tail.x - head.x, dz = tail.z - head.z;
    u.grassHeads.value[i].set(head.x, head.y, head.z, strength);
    u.grassTails.value[i].set(tail.x, tail.y, tail.z, 1 / Math.max(0.0001, dx * dx + dz * dz));
    bounds.x = Math.min(bounds.x, head.x - reach, tail.x - reach);
    bounds.y = Math.min(bounds.y, head.z - reach, tail.z - reach);
    bounds.z = Math.max(bounds.z, head.x + reach, tail.x + reach);
    bounds.w = Math.max(bounds.w, head.z + reach, tail.z + reach);
  }
  step(dt) {
    this.uniforms.grassTime.value += dt;
    const relax = 1 - Math.exp(-dt / RELAX_SECONDS);
    this.count = Math.min(this.count, CAPACITY + PRESSES - this.uniforms.grassActorCount.value);
    for (let i = 0; i < this.count; ++i) {
      const { key, position, head, tail } = this.next[i];
      head.copy(position);
      tail.copy(head);
      for (let j = 0; j < this.previousCount; ++j) {
        const last = this.previous[j];
        if (last.key !== key) continue;
        if (last.head.distanceToSquared(head) <= RESET_DISTANCE_SQ) tail.copy(last.tail).lerp(head, relax);
        break;
      }
      this.segment(head, tail, 0);
    }
    this.previousCount = this.count;
    const previous = this.previous;
    this.previous = this.next;
    this.next = previous;
  }
}
