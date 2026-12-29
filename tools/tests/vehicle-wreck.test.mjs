import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { VEHICLES } from '../../dist/js/content/world/vehicles.js';
import { installPartLods } from '../../dist/js/engine/render/model-lod.js';
import { vehicleRecord } from '../../dist/js/rules/game/vehicle-drive.js';
import { celShade } from '../../dist/js/view/actors/sd-toon.js';
import { WreckPart } from '../../dist/js/view/world/wreck-part.js';
import { WorldVisibility } from '../../dist/js/view/game/visibility.js';
import { finishMaterial } from '../../dist/js/view/world/machine-finish.js';
import { rigVehicle, animateVehicles } from '../../dist/js/view/world/vehicle-rig.js';
import { fortification } from '../../dist/js/view/world/geometry/props.js';
import { finalizeStaticMatrices } from '../../dist/js/engine/core/static-world.js';
import { CoverView } from '../../dist/js/view/combat/cover-view.js';
import { applyCombatEvent } from '../../dist/js/view/combat/view-events.js';

test("a frozen barracks opens on cue and drops its open door with one grounded impact", () => {
  const scene=new THREE.Group(), view=new CoverView(scene), sounds=[], dust=[];
  const breakable={id:"bed",collapse:"building",door:{u:3.645,v:3}};
  const spec={kind:"barracks",w:10,d:6,x:8,z:12,height:4.05,breakable};
  const floor=scene.userData.groundSurfaceHeight=x=>.03*x;
  const model=fortification(scene,spec,floor(8),floor), record={breakable};
  model.rotation.y=Math.PI/2;
  model.userData.breakable=breakable.id;
  view.bind([],[record]);
  finalizeStaticMatrices(scene);
  const particles={dust:(at,up,n)=>dust.push([at.clone(),n]),fragments(){}};
  const cue=(id,{at})=>sounds.push([id,at.clone()]);
  const combat={cover:{view},eventObjects:new Map([[7,record]]),grenades:{view:{fx:{particles}}},ai:{audioView:{cue}}};
  const send=(type,b)=>applyCombatEvent(combat,{type,values:{a:7,b}});
  const before=model.children.length, meshes=model.children.filter(o=>o.visible);
  assert.equal(meshes.length,2);
  const [whole,door]=meshes, shut=door.matrixWorld.clone();
  const [wall,far]=whole.levels.map(level=>level.object);
  assert.equal(far.geometry.attributes.position,wall.geometry.attributes.position);
  assert.ok(far.geometry.index.count < wall.geometry.attributes.position.count*.7);
  send("cover.open",3);
  view.animate(.213);
  assert.ok(!shut.equals(door.matrixWorld) && door.rotation.y < -1.55);
  assert.ok(sounds[0][1].distanceTo(new THREE.Vector3(11,1.26,8.355))<.0001);
  for(let i=0;i<180;i++) view.animate(1/60);
  assert.ok(shut.equals(door.matrixWorld));
  send("cover.open",3);
  view.animate(.22);
  send("cover.hide",-1);
  send("cover.open",3);
  view.animate(.133);
  const bays=model.children.filter(o=>o.visible && o.isMesh && o.geometry.attributes.position===wall.geometry.attributes.position);
  assert.equal(bays.length,3);
  assert.equal(bays.reduce((count,o)=>count+o.geometry.drawRange.count,0),wall.geometry.attributes.position.count);
  assert.equal(view.opening.size,0);
  assert.equal(dust.length,0);
  for(let i=0;i<90;i++) view.animate(1/60);
  send("cover.hide",1);
  assert.deepEqual(sounds.map(([id])=>id),["plant:open","plant:open","plant:land"]);
  assert.equal(view.falling.size,0);
  assert.ok(dust.length===3 && dust.every(([p,n])=>p.y===floor(p.x) && n>0));
  assert.ok(!whole.visible && door.visible && door.position.y<.3);
  assert.equal(model.children.length,before);
  const camera=new THREE.PerspectiveCamera();
  function remains(distance) {
    camera.position.copy(model.position).x+=distance;
    camera.updateMatrixWorld();
    const visible=[];
    model.traverseVisible(o=>{
      if(o.isLOD) o.update(camera);
      if(o.isMesh) visible.push(o);
    });
    return visible;
  }
  const near=remains(9), distant=remains(84);
  assert.ok(distant.includes(door) && distant.length===2 && near.length>distant.length);
  assert.deepEqual(remains(9),near);
});

test("long wreck parts follow the ground once and stay put when the chassis slides away", () => {
  const root = new THREE.Group(), joint = new THREE.Group(), node = new THREE.Group();
  root.add(joint); joint.add(node);
  root.position.set(8, 2, -4);
  root.rotation.y = Math.PI / 2;
  joint.position.y = 1.1;
  node.position.set(.5, .6, -.1);
  node.rotation.set(.2, .1, .3);
  const start = node.getWorldPosition(new THREE.Vector3()), facing = node.quaternion.clone();
  const part = new WreckPart(node, { at: [2, 0, -1], rotation: [0, 0, Math.PI], reach: 3, flight: 1 });
  let hits = 0;
  const height = x => (x - 7) * .15;
  const probe = x => { hits++; return height(x); };
  part.pose(0, root, probe);
  assert.ok(node.getWorldPosition(new THREE.Vector3()).distanceTo(start) < 1e-6);
  part.pose(1.3, root, probe);
  const rest = node.getWorldPosition(new THREE.Vector3());
  assert.ok(rest.distanceTo(new THREE.Vector3(7, 0, -6)) < 1e-6);
  const tip = node.localToWorld(new THREE.Vector3(0, 0, 3));
  assert.ok(Math.abs(tip.y - height(tip.x)) < 1e-6);
  assert.ok(tip.x > 9.9);
  joint.position.z += 3;
  root.rotation.y += 1.35;
  for (let i = 0; i < 60; ++i) part.pose(2 + i / 60, root, probe);
  assert.equal(hits, 2);
  assert.ok(node.localToWorld(new THREE.Vector3(0, 0, 3)).distanceTo(tip) < 1e-6);
  part.restore();
  assert.ok(node.position.equals(new THREE.Vector3(.5, .6, -.1)));
  assert.equal(node.quaternion.equals(facing), true);
  part.pose(0, root, probe);
  assert.equal(hits, 4, "recycled chassis gets its own landing");
});

for (const spec of [VEHICLES.porter2, VEHICLES.grandeur]) test(spec.body + ' wreck across both levels and visibility copies', () => {
  const scene = new THREE.Scene(), group = new THREE.Group();
  const paints = [0, 1].map(() => new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
  if (spec === VEHICLES.porter2) paints.forEach(m => finishMaterial(m, true));
  const node = (name, at = [0, 0, 0]) => {
    const part = new THREE.Group();
    part.name = name;
    part.position.set(...at);
    group.add(part);
    for (const [level, paint] of paints.entries()) {
      const mesh = new THREE.Mesh(undefined, paint);
      mesh.name = name + '_LOD' + level;
      part.add(mesh);
    }
    return part;
  };
  const body = node(spec.body), door = node(spec.doors[0].node), wheel = node(spec.wheels[0].node, spec.wheels[0].at);
  const meshes = [body, door, wheel].flatMap(p => p.children);
  scene.add(group);
  celShade(group);
  installPartLods(group, [0, 45]);
  rigVehicle(group, spec);
  const state = group.userData.vehicleState = vehicleRecord(spec, 0, 0, 0, 0);
  state.displayPose = { steer: 0, lifts: [.025], doors: [.25] };
  animateVehicles(1/60);
  scene.updateMatrixWorld();
  const rest = [group, body, door, wheel].map(o => o.matrix.clone());
  const originals = meshes.map(m => m.material);
  const visibility = new WorldVisibility({ root: scene });
  const copies = meshes.map(m => m.material);
  const shader = { ...THREE.ShaderLib.toon, uniforms: {} };
  copies[0].onBeforeCompile(shader);
  if (spec === VEHICLES.porter2) assert.match(shader.fragmentShader, /if \(vehicleBurnt\) \{\s*outgoingLight = max\(reflectedLight\.directDiffuse/);
  const keys = copies.map(m => [m.version, m.customProgramCacheKey()]);
  const clean = new THREE.Color(0xffffff);
  for (const broken of [true, false, true]) {
    state.broken = broken;
    for (let i = 0; i < 30; i++) animateVehicles(1/60);
    scene.updateMatrixWorld();
    assert.ok(group.matrix.equals(rest[0]));
    for (const [i, o] of [body, door, wheel].entries()) assert.equal(o.matrix.equals(rest[i + 1]), !broken);
    for (const [i, mesh] of meshes.entries()) {
      assert.equal(mesh.material, copies[i]);
      assert.equal(broken ? mesh.material.color.r < .1 : mesh.material.color.equals(clean), true);
    }
    assert.deepEqual(copies.map(m => [m.version, m.customProgramCacheKey()]), keys);
    if (spec === VEHICLES.porter2) assert.equal(shader.uniforms.vehicleBurnt.value, broken);
    assert.ok(paints.every(m => m.color.equals(clean)));
  }
  visibility.dispose();
  assert.ok(meshes.every((m, i) => m.material === originals[i] && m.material.color.r < .1));
  state.broken = false;
  animateVehicles(1/60);
  assert.ok(meshes.every(m => m.material.color.equals(clean)));
  scene.clear();
});
