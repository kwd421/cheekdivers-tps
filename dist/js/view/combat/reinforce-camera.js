import * as THREE from "three";
import { VirtualCameraBrain } from "../../engine/render/virtual-camera.js";
import { RibbonEffectBatch } from "../../engine/render/effect-batch.js";
import { animeRealism } from "../../engine/core/scene-look.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { random, smooth, angleDelta } from "../../engine/lib/math/scalar.js";
import { markedMaterials } from "../../engine/ui/actors/name-label.js";
import { CinematicAtmosphere } from "../../engine/render/cinematic-atmosphere.js";
import { REINFORCE_CAMERA, REINFORCE_DESCENT } from "../../content/camera/reinforce-cinematic.js";
import { thirdPersonView } from "../game/tps-camera.js";
import { cameraShakeScale } from "../game/camera-framing.js";
import { settings } from "../../rules/settings/settings.js";

// A sparse ring of condensation, in world metres. Each wisp stays at
// its altitude while the lens goes by. Rebuild from height, not frame
// count, so catching up to a co-op snapshot never leaves a long trail.
class Slipstream {
  constructor(scene, { streaks, span }) {
    this.span = span;
    const next = random(348);
    this.lanes = Array.from({ length: streaks }, (_, i) => {
      const angle = i * 2.4, r = 3.6 + next() * 4.2;
      return { x: r * Math.cos(angle), z: r * Math.sin(angle), phase: next(),
        length: .65 + next() * .7, width: .012 + next() * .023 };
    });
    this.path = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.batch = RibbonEffectBatch.wake(scene, this.path.length, streaks, "Descent air", false);
    // Both transparent sea sheets (orders 0 and 3) are below the mist.
    this.batch.mesh.renderOrder = 4;
    // First strips pass through lower cloud. Sample the sky's own density
    // in metres so small eddies stay put as the lens passes a bank.
    const { geometry, material } = this.batch.mesh;
    const coords = new Float32Array(geometry.attributes.position.count * 2);
    for (let i = 0; i < coords.length / 2; i++) {
      coords[i * 2] = i % 2 === 0 ? -1 : 1;
      coords[i * 2 + 1] = Math.floor(i / 2) % this.path.length - 1;
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(coords, 2));
    material.onBeforeCompile = shader => {
      shader.uniforms.airField = { value: cloudField().texture };
      const pass = "varying vec4 air;\n";
      shader.vertexShader = pass + shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        air = vec4(uv, position.xz + vec2(.27, -.16) * position.y);
      `);
      shader.fragmentShader = pass + "uniform sampler2D airField;\n" +
        shader.fragmentShader.replace("#include <color_fragment>", `
          #include <color_fragment>
          if (vColor.a >= 2.) {
            vec2 base = texture2D(airField, air.zw * .028).rg;
            float curl = texture2D(airField, air.zw * .075 + .09*base.gr).g;
            float edge = dot(air.xy, air.xy);
            float gas = .49*base.g + .26*base.r + .25*curl;
            float mist = smoothstep(.19,.72,gas - .39*edge);
            diffuseColor.rgb = mix(vec3(.58,.77,.96),vec3(1.32,1.29,1.21),gas);
            diffuseColor.a = (vColor.a-2.) * mist * (1.-smoothstep(.58,.99,edge))
              * smoothstep(.55,3.,1./gl_FragCoord.w);
          } else {
            diffuseColor.a *= (1.-.65*abs(air.x))*smoothstep(-1.,-.83,air.y);
          }
        `);
    };
    material.customProgramCacheKey = () => "descent-air";
  }
  draw(pod, altitude, descent, yaw) {
    const speed = .29 + .71 * (1 - descent);
    const strength = .4 + .47 * speed;
    const { batch, path, span } = this;
    batch.clear();
    const fog = animeRealism.value ? smooth(30, 84, altitude) : 0;
    const driftX = .26 * Math.sin(yaw), driftZ = .26 * Math.cos(yaw);
    let index = 0;
    for (const lane of this.lanes) {
      if (fog && index++ < 14) {
        const u = lane.phase - altitude / 49;
        const t = u - Math.floor(u), y = (t - .78) * 49;
        const h = altitude + y;
        const alpha = fog * smooth(0, .48, t) * (1 - smooth(.83, 1, t))
          * (.19 + .81 * smooth(0, 1, .5 + .5 * Math.cos((h - 185) * .059)));
        if (alpha > .01) {
          const x = lane.x, z = lane.z, r = Math.hypot(x, z);
          for (let i = 0; i < path.length; i++) {
            const a = (i - 1) * lane.length;
            path[i].set(x - a*z - y*driftX, y + .7*a, z + a*x - y*driftZ);
          }
          batch.add(path, pod, x/r, z/r, r*.81, 2 + .72*alpha);
        }
        continue;
      }
      const phase = lane.phase - altitude / span, u = phase - Math.floor(phase);
      const y = (u - .42) * span;
      const alpha = strength * smooth(0, .32, u) * (1 - smooth(.73, 1, u));
      if (alpha < .01) continue;
      const length = lane.length * (2.2 + 4.6 * speed);
      for (let i = 0; i < path.length; i++)
        path[i].set(pod.x + lane.x, pod.y + y - length * i / 2, pod.z + lane.z);
      batch.addFacing(path, pod, lane.width, alpha);
    }
    batch.flush();
  }
}

// Gameplay films only the local rider. Keep the staged preview opt-in.
export function reinforceCameraSpec(map, search = globalThis.location?.search ?? "") {
  if (new URLSearchParams(search).has("reinforce-cam")) return REINFORCE_CAMERA;
  return thirdPersonView(map, search) ? REINFORCE_DESCENT : null;
}
export class ReinforceCamera {
  constructor(render, spec, ground) {
    this.spec = spec;
    this.camera = new VirtualCameraBrain(spec, { hideLayers: spec.hideLayers, far: spec.far,
      ground, groundClearance: spec.groundClearance,
      hideMaterials: spec.staging ? () => markedMaterials(render.scene) : undefined });
    this.camera.point("pod");
    this.camera.point("rider");
    if (spec.dip) this.chase = this.camera.point("chase");
    if (spec.wind && render.scene) this.wind = new Slipstream(render.scene, spec.wind);
    this.atmosphere = spec.atmosphere ? new CinematicAtmosphere(spec.atmosphere) : null;
    this.time = 0;
    this.render = render;
    this.air = null;
    this.driven = false;
    this.shown = false;
    render.cinematic = this.camera;
    if (this.atmosphere) {
      render.atmosphere = this.atmosphere;
      render.scene.add(...this.atmosphere.parts);
    }
  }
  // The pod at `at` is `descent` (1..0) down its fall of `fall` s, or has
  // stood `stood` s; `pod` its body, `rider` the one coming out (the shots' targets).
  // Only the preview faces the doors. Gameplay keeps the shoulder rig's yaw.
  drive(at, descent, stood, fall, pod = at, rider = at, yaw = 0) {
    fall = this.spec.descentSeconds ?? fall;
    const time = descent > 0 ? (1 - descent) * fall : fall + stood, end = this.camera.length;
    if (time >= end + this.spec.out) return; // an older empty shell can still be on the field
    this.camera.point("pod").copy(pod);
    this.camera.point("rider").copy(rider);
    const weight = 1 - smooth(end, end + this.spec.out, time);
    // Visibility's regular player update is suspended while the rider is down.
    this.canopyFocus?.set(pod.x, pod.y + this.spec.shots[0].lookAt[1], pod.z, weight);
    this.time = time;
    this.camera.motionScale = cameraShakeScale();
    if (this.chase) {
      const steady = settings.general.motionSicknessRelief, { dip } = this.spec;
      this.camera.shots = steady ? this.spec.steady : this.spec.shots;
      this.chase.copy(pod);
      if (stood > 0 && !steady)
        this.chase.y -= this.camera.motionScale * dip.amp * Math.exp(-dip.decay * stood) * Math.sin(dip.rate * stood);
      if (this.wind) {
        if (descent > 0 && !steady) this.wind.draw(pod, pod.y - at.y, descent, yaw);
        else this.wind.batch.mesh.visible = false;
      }
    }
    let heading = this.spec.staging ? yaw : this.riderYaw ?? this.render.yaw;
    if (this.spec.dive) {
      // The local +Z axis follows the actual flight path, also for a
      // reinforcement halfway across the map. Aim just ahead of the feet.
      if (!settings.general.motionSicknessRelief) {
        heading = yaw + angleDelta(yaw, heading) * smooth(.82, end - fall + .5 * this.spec.out, stood);
        const close = 1 - smooth(.11, .62, time);
        this.camera.point("pod").y += 1.04 * close;
        const lag = .1 * close + .65 * smooth(.13, .46, time) * (1 - smooth(.46, .88, time));
        this.camera.point("pod").x -= Math.sin(yaw) * lag;
        this.camera.point("pod").z -= Math.cos(yaw) * lag;
      }
      const lead = smooth(0, 9, pod.y - at.y);
      this.camera.point("pod").y -= 1.28 * lead;
      // Ground-level fog treats a steep downward view as twice the range.
      // Discount the clear column above the canopy, not the mist below it.
      const fog = this.render.scene?.fog, clear = Math.max(0, pod.y - at.y - 12);
      if (fog && clear > 0) {
        this.air ??= { near: fog.near, far: fog.far };
        const depth = smooth(55, 205, clear);
        fog.near = this.air.near + clear * (.91 + .74 * depth);
        fog.far = this.air.far + clear * (1.32 + 1.21 * depth);
      } else this.restoreAir();
    }
    this.camera.aim(at, this.spec.heading + heading, Math.min(time, end), weight);
    this.atmosphere?.aim(Math.min(time, end), weight, at);
    this.driven = true;
    return true;
  }
  restoreAir() {
    if (this.air) Object.assign(this.render.scene.fog, this.air);
    this.air = null;
  }
  release() {
    this.restoreAir();
    this.camera.weight = 0;
    if (this.canopyFocus) this.canopyFocus.w = 0;
    if (this.wind) this.wind.batch.mesh.visible = false;
  }
  // After the frame's pods: no reinforcement pod out, no shot.
  end() {
    if (!this.driven && this.camera.weight) this.release();
    this.driven = false;
    // Only the preview hides all HUD and menus. A rider can still pause.
    if (!this.atmosphere) return;
    this.atmosphere.weight = this.camera.weight;
    const on = this.camera.weight > 0;
    if (on !== this.shown) document.body.classList.toggle("reinforce-cam", this.shown = on);
  }
  dispose() {
    this.release();
    this.wind?.batch.dispose();
    this.camera.apply(this.render.camera, this.render);
    if (this.render.cinematic === this.camera) this.render.cinematic = null;
    if (!this.atmosphere) return;
    document.body.classList.remove("reinforce-cam");
    this.atmosphere.weight = 0;
    this.atmosphere.apply(this.render);
    if (this.render.atmosphere === this.atmosphere) this.render.atmosphere = null;
    for (const part of this.atmosphere.parts) part.removeFromParent();
  }
}
