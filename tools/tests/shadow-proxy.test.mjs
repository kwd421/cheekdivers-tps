import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { clusteredIndex, shadowProxy, SHADOW_LAYER, shadowReaches, seeShadowProxies } from "../../dist/js/engine/render/shadow-proxy.js";
import { hideBehindRidges, ridgeBounds } from "../../dist/js/engine/core/actor-shadows.js";
import { LiveInstances } from "../../dist/js/engine/render/live-instances.js";

test("an offscreen tower still casts across a valley, including with no second tower to batch", () => {
  const scene = new THREE.Scene(), batches = new LiveInstances(scene);
  const eye = new THREE.OrthographicCamera(-5,5,5,-5,1,70);
  const sun = new THREE.OrthographicCamera(-80,80,80,-80,1,250);
  sun.position.set(100,0,0);
  sun.lookAt(0,0,0);
  sun.updateMatrixWorld();
  seeShadowProxies(sun,eye);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
  tower.castShadow = true;
  scene.add(tower);
  const shadow = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(sun.projectionMatrix,sun.matrixWorldInverse));
  for(const [x,y,z,reaches] of [[38,1,-35,true],[-38,1,-35,false],[38,15,-35,false],[38,1,-35,true]]) {
    tower.position.set(x,y,z);
    scene.updateMatrixWorld();
    batches.begin(eye,shadow,null,sun);
    assert.equal(shadowReaches(batches.frustum,new THREE.Sphere(tower.position,1),sun),reaches);
    assert.equal(tower.layers.test(sun.layers),reaches);
    batches.end();
    assert.equal(tower.layers.mask,1);
  }
  batches.dispose();
});

test("upright posts on different inclines keep an inverse-transpose normal and restore the original layers", () => {
  const scene = new THREE.Scene(), batches = new LiveInstances(scene);
  const eye = new THREE.OrthographicCamera(-5,5,5,-5,1,70);
  const shape = new THREE.BoxGeometry(3,2,.09), paint = new THREE.MeshToonMaterial();
  shape.userData.instanceShear = true;
  for(const x of [-2,2]) {
    const mesh = new THREE.Mesh(shape,paint);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeTranslation(x,0,-3).elements[1] = x*.075;
    scene.add(mesh);
  }
  scene.updateMatrixWorld(true);
  batches.prepare();
  batches.begin(eye);
  const [{mesh}] = batches.batches;
  assert.equal(mesh.count,2);
  const shader = {...THREE.ShaderLib.toon};
  mesh.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader,/transpose\(inverse\(mat3\(instanceMatrix\)\)\)/);
  batches.end();
  assert.ok(scene.children.every(o=>o.layers.mask===1));
  batches.dispose();
});

test("a dense sphere clusters to far fewer triangles, keeping its cover", () => {
  const geometry = new THREE.SphereGeometry(0.5, 96, 64);
  const index = clusteredIndex(geometry, 0.05);
  assert.ok(index && index.count < geometry.index.count * 0.3);
});

test("vertices facing apart never merge (a sheet's two sides)", () => {
  const front = new THREE.PlaneGeometry(1, 1, 40, 40), back = front.clone().rotateY(Math.PI);
  const both = new THREE.BufferGeometry();
  const merged = [front, back].map(g => g.toNonIndexed());
  both.setAttribute("position", new THREE.Float32BufferAttribute([...merged[0].attributes.position.array, ...merged[1].attributes.position.array], 3));
  both.setAttribute("normal", new THREE.Float32BufferAttribute([...merged[0].attributes.normal.array, ...merged[1].attributes.normal.array], 3));
  both.setIndex([...Array(both.attributes.position.count).keys()]);
  const index = clusteredIndex(both, 0.1, 1, 0);
  const n = both.attributes.normal;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1);
    assert.equal(Math.sign(n.getZ(a)), Math.sign(n.getZ(b)));
  }
});

test("the proxy casts on the shadow layer and the original stops", () => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 96, 64), new THREE.MeshBasicMaterial());
  mesh.castShadow = true;
  const proxy = shadowProxy(mesh, 0.05);
  assert.ok(proxy.castShadow && !mesh.castShadow);
  assert.equal(proxy.layers.mask, 1 << SHADOW_LAYER);
  assert.equal(proxy.geometry.attributes.position, mesh.geometry.attributes.position);
});

test("distant fixtures outside the camera keep nearby shadows and moving fragments", () => {
  const camera = new THREE.PerspectiveCamera(65, 1, .1, 400);
  const render = { camera, shadowCenter: new THREE.Vector3(), offView: [],
    actorView: new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix),
    sun: { shadow: { camera: { right: 40 } } },
    staticShadow: { fade: true, behindRidge: () => false, sites: [] } };
  function fixture(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4)));
    render.staticShadow.sites.push(ridgeBounds(group));
    return group;
  }
  const far = fixture(180, -18), near = fixture(29, -5), shown = fixture(0, -120);
  const moved = fixture(150, 10), warm = fixture(155, -20);
  moved.userData.siteMoved = true;
  warm.frustumCulled = false;
  hideBehindRidges(render);
  assert.equal(render.offView.length, 1);
  assert.equal(render.offView[0], far);
  assert.equal(far.visible, false);
  assert.ok(near.visible && shown.visible && moved.visible && warm.visible);
  far.visible = true;
  render.staticShadow.suspended = true;
  hideBehindRidges(render);
  assert.equal(far.visible, true);
});
