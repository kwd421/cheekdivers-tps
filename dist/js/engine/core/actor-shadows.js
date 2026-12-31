import * as THREE from "three";

// Whether an actor's shadow can fall on screen. The sun's shadow box is a
// square around the player, wider than the ground the camera sees, so an
// actor off screen but inside it was drawn into the shadow map for a shadow
// that lands off screen too. The shadow of an actor reaches from its body
// away from the sun, as far as its top's shadow on its own floor: the body,
// that tip and the point between them are tested against the view, each a
// sphere of the actor's reach.
// center: the body's centre (world); reach: its radius (m); top: its height
// above its floor (m); sunOffset: from the lit point toward the sun. A low
// sun's shadow is taken as at most MAX_LENGTH m long.
const MAX_LENGTH = 15;
const probe = new THREE.Sphere(), step = new THREE.Vector3();
const center = new THREE.Vector3();

export function shadowInView(view, center, reach, top, sunOffset) {
  probe.radius = reach;
  probe.center.copy(center);
  if (view.intersectsSphere(probe)) return true;
  if (!(sunOffset.y > 0)) return false;
  step.copy(sunOffset).multiplyScalar(-top / sunOffset.y);
  if (step.length() > MAX_LENGTH) step.setLength(MAX_LENGTH);
  step.multiplyScalar(0.5);
  for (let i = 0; i < 2; i++) {
    probe.center.add(step);
    if (view.intersectsSphere(probe)) return true;
  }
  return false;
}

// Actor body size, as on-camera.js (REACH covers every pose).
export const ACTOR_REACH = 2.5, ACTOR_CENTRE = 0.8;

export function actorShadowInView(root, view, sunOffset, screen = null) {
  if (!root.frustumCulled) return true;
  const scale = Math.max(root.scale.x, root.scale.y, root.scale.z);
  center.copy(root.position).y += ACTOR_CENTRE * scale;
  const reach = ACTOR_REACH * scale;
  return shadowInView(view, center, reach, (ACTOR_CENTRE + ACTOR_REACH) * scale, sunOffset) &&
    !(screen && screened(screen, center, center.y + reach, reach));
}

// These fixtures have a fixed site but their parts can hinge or fly off.
// Keep three extra metres round the authored rest geometry for that motion.
export function ridgeBounds(object) {
  const box = new THREE.Box3().setFromObject(object).expandByScalar(3);
  const center = box.getCenter(new THREE.Vector3());
  return { object, center, box, top: box.max.y, radius: Math.max(box.max.x - center.x, box.max.z - center.z) };
}

function screened(render, c, top, radius, box = null) {
  // The shadow fades to zero within the sun's half width. Always keep
  // nearby bodies, including a shadow tail and the snapped focus offset.
  const keep = render.sun.shadow.camera.right + MAX_LENGTH * 2 + 2 + radius;
  return c.distanceToSquared(render.shadowCenter) > keep * keep &&
    ((box && !render.actorView.intersectsBox(box)) ||
     render.staticShadow.behindRidge(render.camera.position, c.x, top, c.z, radius));
}

export function hideBehindRidges(render) {
  const cache = render.staticShadow;
  if (!cache?.behindRidge || !render.camera.isPerspectiveCamera || !cache.fade ||
      cache.suspended || render.worldLook?.enabled) return null;
  for (const { object, center, top, radius, box } of cache.sites) {
    // A hinge or detached part may leave the box measured at load.
    if (!object.visible || !object.frustumCulled || object.userData.siteMoved) continue;
    if (screened(render, center, top, radius, box)) {
      object.visible = false;
      render.offView.push(object);
    }
  }
  return render;
}

// The live shadow pass leaves out the actors (render.actorRoots) whose
// shadow cannot reach the screen; they are hidden only while it draws.
export function installActorShadowCull(render) {
  const shadowMap = render.renderer.shadowMap, cast = shadowMap.render;
  const view = new THREE.Frustum(), matrix = new THREE.Matrix4(), hidden = [];
  shadowMap.render = function (lights, scene, camera) {
    let count = 0;
    if (render.actorRoots.size && camera) {
      view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const root of render.actorRoots) {
        // Raid warmup opts the whole hierarchy out of frustum culling.
        if (!root.visible || root.parent !== scene || actorShadowInView(root, view, render.sunOffset)) continue;
        root.visible = false;
        hidden[count++] = root;
      }
    }
    try { return cast.call(this, lights, scene, camera); }
    finally {
      for (let i = 0; i < count; i++) { hidden[i].visible = true; hidden[i] = null; }
    }
  };
}
