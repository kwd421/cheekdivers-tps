import * as THREE from "three";
import { localPoint } from "../engine/lib/geometry/rotated-rect.js";
import { VISION_DEPTH_SIZE } from "../view/game/vision-depth-shader.js";

// Actual scene triangles, not angular ray bins or movement collider boxes.
// The cube is aligned to world axes, so turning in place reuses the same depth.
export class VisionDepth {
  constructor(map, sight, render, radius, onRestored) {
    this.render = render;
    this.scene = new THREE.Scene();
    this.dynamic = [];
    this.meshes = [];
    this.eye = new THREE.Vector3();
    this.lastEye = new THREE.Vector3(Infinity, Infinity, Infinity);
    this.radius = radius;
    this.invalidated = false;
    this.primed = false;
    this.onContextRestored = null;
    this.disposed = false;
    this.far = 64;
    this.onRestored = onRestored;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        eye: { value: this.eye },
        depthFar: { value: this.far },
      },
      vertexShader: `varying vec3 depthWorld;
void main(){
 vec4 p=vec4(position,1.0);
 #ifdef USE_INSTANCING
 p=instanceMatrix*p;
 #endif
 depthWorld=(modelMatrix*p).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(depthWorld,1.0);
}`,
      fragmentShader: `#include <packing>
varying vec3 depthWorld;
uniform vec3 eye;
uniform float depthFar;
void main(){gl_FragColor=packDepthToRGBA(clamp(length(depthWorld-eye)/depthFar,0.0,1.0));}`,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const options = {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: true,
      stencilBuffer: false,
    };
    this.target = new THREE.WebGLCubeRenderTarget(VISION_DEPTH_SIZE, options);
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.camera = new THREE.CubeCamera(0.06, this.far, this.target);
    this.build(map, sight);
    this.uniforms = {
      viewDepthCube: { value: this.target.texture },
      viewEye: { value: this.eye },
      viewDepthFar: { value: this.far },
    };
  }
  build(map, sight) {
    map.root.updateWorldMatrix(true, true);
    const roofRoots = new Set(
      (map.buildings || []).map((b) => b.userData.roof).filter(Boolean),
    );
    const movingRoots = new Set(
      (sight.world.doors || []).map((d) => sight.world.doorViews.get(d).object).filter(Boolean),
    );
    // Darkness comes from substantial cover, not every mesh that casts sunlight.
    // Use collision metadata only to select real scenery triangles; do not render
    // collision boxes as opaque silhouettes or fill door/window openings.
    const majorRecords = new Set(sight.world.records.filter((record) => {
      if (record.occludes === false || ["tree", "post", "mast", "fence", "wire-fence", "railing", "grating", "glass"].includes(record.kind)) return false;
      if (["wall", "lintel", "locked-door", "cliff"].includes(record.kind)) return true;
      return record.maxY - record.minY >= 1.65 && Math.max(record.w, record.d) >= 2;
    }));
    const coversMajor = (a, b, c) => {
      const x = (a.x + b.x + c.x) / 3,
        y = (a.y + b.y + c.y) / 3,
        z = (a.z + b.z + c.z) / 3;
      for (const record of sight.world.nearby(x, z, .4)) {
        if (!majorRecords.has(record) || y < record.minY - .18 || y > record.maxY + .18) continue;
        const point = localPoint(record, x, z);
        if (Math.abs(point.x) <= record.w / 2 + .18 && Math.abs(point.z) <= record.d / 2 + .18) return true;
      }
      return false;
    };
    this.roofRoots = roofRoots;
    const buckets = new Map(),
      a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3();
    const instance = new THREE.Matrix4(),
      world = new THREE.Matrix4();
    const opaque = (m) => m && !m.transparent && m.opacity > 0.95;
    // Sight passes over anything whose top is below standing eye height above
    // the floor under it (crates, fences, low walls); taller things occlude.
    const EYE_HEIGHT = 1.7, top = new THREE.Box3();
    const belowEye = (object, transform) => {
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      top.copy(object.geometry.boundingBox).applyMatrix4(transform);
      const floor = sight.world.floorAt((top.min.x + top.max.x) / 2, (top.min.z + top.max.z) / 2).y;
      return top.max.y - floor < EYE_HEIGHT;
    };
    const bake = (object, transform, structural = false) => {
      if (!structural && belowEye(object, transform)) return;
      const geometry = object.geometry,
        positions = geometry.attributes.position,
        index = geometry.index;
      const groups = Array.isArray(object.material)
        ? geometry.groups
        : [
            {
              start: 0,
              count: index?.count ?? positions.count,
              materialIndex: 0,
            },
          ];
      for (const group of groups) {
        const mat = Array.isArray(object.material)
          ? object.material[group.materialIndex]
          : object.material;
        if (!opaque(mat)) continue;
        const end = Math.min(
          group.start + group.count,
          index?.count ?? positions.count,
        );
        for (let i = group.start; i + 2 < end; i += 3) {
          a.fromBufferAttribute(
            positions,
            index ? index.getX(i) : i,
          ).applyMatrix4(transform);
          b.fromBufferAttribute(
            positions,
            index ? index.getX(i + 1) : i + 1,
          ).applyMatrix4(transform);
          c.fromBufferAttribute(
            positions,
            index ? index.getX(i + 2) : i + 2,
          ).applyMatrix4(transform);
          if (!structural && !coversMajor(a, b, c)) continue;
          const key = `${Math.floor((a.x + b.x + c.x) / 48)},${Math.floor((a.z + b.z + c.z) / 48)}`;
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        }
      }
    };
    const walk = (object, moving = false, visible = true, structural = false) => {
      if (
        object.userData.foliage ||
        object.userData.water ||
        object.userData.visionOccluder === false
      )
        return;
      moving ||= movingRoots.has(object);
      structural ||= roofRoots.has(object) || object.userData.visionTerrain === true;
      visible &&= object.visible || roofRoots.has(object);
      if (
        object.isMesh &&
        object.castShadow &&
        (!object.isInstancedMesh || object.userData.collisionInstances)
      ) {
        if (moving) {
          if (
            (Array.isArray(object.material)
              ? object.material
              : [object.material]
            ).every(opaque)
          ) {
            const proxy = new THREE.Mesh(object.geometry, this.material);
            proxy.matrixAutoUpdate = false;
            proxy.matrix.copy(object.matrixWorld);
            this.scene.add(proxy);
            this.dynamic.push({ source: object, proxy, wasVisible: visible });
            this.meshes.push(proxy);
          }
        } else if (visible) {
          if (object.isInstancedMesh)
            for (let i = 0; i < object.count; i++) {
              object.getMatrixAt(i, instance);
              world.multiplyMatrices(object.matrixWorld, instance);
              bake(object, world, structural);
            }
          else bake(object, object.matrixWorld, structural);
        }
      }
      for (const child of object.children) walk(child, moving, visible, structural);
    };
    walk(map.root);
    // A closed door seals its whole doorway: the leaf alone leaves slits at
    // the frame that let vision through. Shown only while fully closed.
    this.doorSeals = (sight.world.doors || []).map((door) => {
      const r = door.entryRecord || door.record,
        geometry = new THREE.BoxGeometry(r.w + 0.3, r.maxY - r.minY + 0.15, Math.max(0.18, r.d));
      const proxy = new THREE.Mesh(geometry, this.material);
      proxy.position.set(r.x, (r.minY + r.maxY) / 2, r.z);
      proxy.rotation.y = r.angle;
      proxy.updateMatrix();
      proxy.matrixAutoUpdate = false;
      proxy.userData.visionOwnedGeometry = true;
      proxy.userData.visionHidden = door.progress > 0;
      this.scene.add(proxy);
      this.meshes.push(proxy);
      return { door, proxy };
    });
    // A record marked sightBox (a wall or fence modelled with low parts, slats
    // or wire) blocks sight as its whole collision box: the eye-height test
    // would otherwise see over and between its pieces.
    for (const r of sight.world.records) {
      if (!r.sightBox) continue;
      const proxy = new THREE.Mesh(new THREE.BoxGeometry(r.w, r.maxY - r.minY, r.d), this.material);
      proxy.position.set(r.x, (r.minY + r.maxY) / 2, r.z);
      proxy.rotation.y = r.angle;
      proxy.updateMatrix();
      proxy.matrixAutoUpdate = false;
      proxy.userData.visionOwnedGeometry = true;
      this.scene.add(proxy);
      this.meshes.push(proxy);
    }
    for (const values of buckets.values()) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(values, 3),
      );
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.userData.visionOwnedGeometry = true;
      this.scene.add(mesh);
      this.meshes.push(mesh);
    }
    this.sphere = new THREE.Sphere();
  }
  // Loading-only draw inputs; obtaining them never refreshes live depth caches.
  getWarmupPass() {
    return { scene: this.scene, camera: this.camera.children[0] };
  }
  // Explicitly refresh the live depth without inventing player movement.
  invalidate() {
    this.invalidated = true;
  }
  covers(sphere, eye) {
    return Math.hypot(sphere.center.x - eye.x, sphere.center.z - eye.z) <= this.radius + sphere.radius &&
      Math.abs(sphere.center.y - eye.y) <= this.far + sphere.radius;
  }
  update(eye) {
    this.lastPassCount = 0;
    let occluderChanged = false;
    for (const record of this.dynamic) {
      const { source, proxy } = record;
      source.updateWorldMatrix(true, false);
      let visible = true;
      for (let o = source; o; o = o.parent)
        if (!o.visible && !this.roofRoots.has(o)) visible = false;
      if (
        !proxy.matrix.equals(source.matrixWorld) ||
        visible !== record.wasVisible
      ) {
        if (!source.geometry.boundingSphere)
          source.geometry.computeBoundingSphere();
        const oldSphere = source.geometry.boundingSphere
          .clone()
          .applyMatrix4(proxy.matrix);
        const newSphere = source.geometry.boundingSphere
          .clone()
          .applyMatrix4(source.matrixWorld);
        occluderChanged ||= this.covers(oldSphere, eye) || this.covers(newSphere, eye);
      }
      proxy.matrix.copy(source.matrixWorld);
      proxy.matrixWorldNeedsUpdate = true;
      record.wasVisible = visible;
      proxy.userData.visionHidden = !visible;
    }
    for (const { door, proxy } of this.doorSeals) {
      const hidden = door.progress > 0;
      if (hidden === proxy.userData.visionHidden) continue;
      proxy.userData.visionHidden = hidden;
      const d = Math.hypot(proxy.position.x - eye.x, proxy.position.z - eye.z);
      occluderChanged ||= d <= this.radius + 2;
    }
    const moved = this.lastEye.distanceToSquared(eye) > 1e-10;
    if (!(this.invalidated || moved || occluderChanged)) return;
    this.invalidated = true;
    this.eye.copy(eye);
    this.scene.updateMatrixWorld(true);
    const renderer = this.render.renderer;
    const target = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(),
      level = renderer.getActiveMipmapLevel();
    const color = renderer.getClearColor(new THREE.Color()),
      alpha = renderer.getClearAlpha();
    const sceneAutoUpdate = this.scene.matrixWorldAutoUpdate;
    const autoClear = renderer.autoClear,
      shadows = renderer.shadowMap.enabled;
    for (const mesh of this.meshes) {
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      this.sphere.copy(mesh.geometry.boundingSphere).applyMatrix4(mesh.matrixWorld);
      mesh.visible = !mesh.userData.visionHidden && this.covers(this.sphere, eye);
    }
    const passes = this.primed ? 6 : 12;
    try {
      // All six faces share the refreshed proxy matrices.
      this.scene.matrixWorldAutoUpdate = false;
      renderer.shadowMap.enabled = false;
      renderer.autoClear = true;
      renderer.setClearColor(0xffffff, 1);
      this.camera.position.copy(eye);
      this.camera.update(renderer, this.scene);
      // The first capture into a fresh cube may only write its +X face.
      if (!this.primed) {
        this.camera.update(renderer, this.scene);
        this.primed = true;
      }
    } finally {
      this.scene.matrixWorldAutoUpdate = sceneAutoUpdate;
      renderer.setRenderTarget(target, face, level);
      renderer.setClearColor(color, alpha);
      renderer.autoClear = autoClear;
      renderer.shadowMap.enabled = shadows;
    }
    this.lastEye.copy(eye);
    this.lastPassCount = passes;
    this.invalidated = false;
    if (!this.onContextRestored) {
      // Install only after capture inputs exist. Three registered its restore
      // handler first, so its new GPU state is ready before this listener runs.
      this.onContextRestored = () => {
        if (this.disposed) return;
        this.invalidate();
        this.primed = false;
        if (renderer.getContext().isContextLost() ||
            this.target.width <= 0 || this.target.height <= 0 ||
            !Number.isFinite(this.lastEye.x) || !Number.isFinite(this.lastEye.y) ||
            !Number.isFinite(this.lastEye.z)) return;
        // Restore the last completed depth and mask even in a frozen mode.
        this.update(this.lastEye);
        this.onRestored();
      };
      renderer.domElement.addEventListener("webglcontextrestored", this.onContextRestored);
    }
  }
  dispose() {
    this.disposed = true;
    if (this.onContextRestored)
      this.render.renderer.domElement.removeEventListener("webglcontextrestored", this.onContextRestored);
    for (const mesh of this.meshes)
      if (mesh.userData.visionOwnedGeometry) mesh.geometry.dispose();
    this.material.dispose();
    this.target.dispose();
    this.scene.clear();
  }
}
