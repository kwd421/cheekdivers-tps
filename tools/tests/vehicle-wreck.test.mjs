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

test("a barracks sheds the open door, buckles under load and lands in two distinct blows", () => {
  const scene=new THREE.Group(), view=new CoverView(scene), sounds=[], dust=[], plumes=[];
  const breakable={id:"bed",collapse:"building",door:{u:3.645,v:3}};
  const spec={kind:"barracks",w:10,d:6,x:8,z:12,height:4.05,breakable};
  const floor=scene.userData.groundSurfaceHeight=x=>.03*x;
  const model=fortification(scene,spec,floor(8),floor), record={breakable};
  model.rotation.y=Math.PI/2;
  model.userData.breakable=breakable.id;
  view.bind([],[record]);
  finalizeStaticMatrices(scene);
  const particles={dust:(at,up,n)=>dust.push([at.clone(),n]),fragments(){},
    crush:(p,x,z,power,stage)=>plumes.push({p:p.clone(),x,z,power,stage})};
  const cue=(id,{at})=>sounds.push([id,at.clone()]);
  const combat={cover:{view},eventObjects:new Map([[7,record]]),grenades:{view:{fx:{particles}}},ai:{audioView:{cue}}};
  const kicks=[],eye=new THREE.Vector3(14,2,17);
  combat.view={render:{camera:{position:eye}},blastKick(p,hit,at){
    assert.equal(at,eye);
    kicks.push([p.clone(),hit.cameraPower]);
  }};
  const send=(type,b)=>applyCombatEvent(combat,{type,values:{a:7,b}});
  const before=model.children.length, meshes=model.children.filter(o=>o.visible);
  const warmed = new Set(model.children.filter(o=>o.isMesh).map(o=>o.geometry));
  assert.equal(meshes.length,2);
  const [whole,door]=meshes, shut=door.matrixWorld.clone();
  const glass=door.geometry.attributes.uv;
  assert.ok(Array.from({length:glass.count},(_,i)=>glass.getX(i)).some(u=>Math.floor(u)===86), "wired glass is on the moving door");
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
  assert.equal(bays.length,5); // four walls, one roof
  let pane,base;
  model.traverseVisible(o=>{
    if(o.geometry?.attributes.position.array.buffer!==wall.geometry.attributes.position.array.buffer || bays.includes(o)) return;
    if(o.parent===model) base=o;
    else pane=o;
  });
  assert.ok(pane && pane.parent.position.y>1.6);
  const slab=base.geometry.attributes.position, level=new THREE.Box3().setFromBufferAttribute(slab).max.y;
  assert.ok(level>0 && base.matrix.equals(new THREE.Matrix4()));
  const corners=pane.geometry.attributes.position.count;
  assert.ok(corners>0 && corners<256);
  assert.equal(bays.reduce((count,o)=>count+o.geometry.drawRange.count,corners+slab.count),wall.geometry.attributes.position.count);
  assert.equal(view.opening.size,0);
  assert.equal(dust.length,0);
  assert.ok(plumes.length>0 && plumes.every(c=>c.stage===0));
  const standing=wall.geometry.attributes.position;
  const roof=bays[2].geometry.drawRange.count;
  // The roof peels into several sheets without losing or replacing the
  // standing skin. Their last pose survives in the single rubble batch.
  view.animate(.48);
  assert.ok(bays.every(p=>p.visible) && !kicks.length);
  assert.equal(sounds.at(-1)[0],"plant:strain");
  view.animate(.64);
  assert.ok(!kicks.length);
  assert.equal(dust.length,1);
  assert.ok(dust[0][0].y>2,"the first powder leaks through a high joint");
  assert.notEqual(bays[0].rotation.z,bays[1].rotation.z);
  assert.notEqual(bays[3].rotation.x,bays[4].rotation.x);
  for(let i=0;i<35 && !kicks.length;i++) view.animate(1/60);
  assert.equal(kicks.length,1);
  assert.ok(!bays[2].visible && plumes.every(p=>p.stage!==2));
  assert.ok(base.visible && base.matrix.equals(new THREE.Matrix4()));
  const moving=model.children.filter(o=>o.visible && o.isMesh && o!==base && o!==door && o.geometry.attributes.position!==standing);
  const pile=moving.find(p=>p.scale.x>1), sheets=moving.filter(p=>p!==pile);
  const fragments=sheets.reduce((n,o)=>n+o.geometry.attributes.position.count,0);
  const lodged=pile.geometry.attributes.position.count;
  assert.ok(sheets.length>1 && fragments>=roof);
  for(let i=0;i<90;i++) view.animate(1/60);
  send("cover.hide",1);
  assert.deepEqual(sounds.map(([id])=>id),["plant:open","plant:open","plant:strain","plant:land","plant:settle"]);
  assert.equal(kicks.length,2);
  assert.ok(kicks[1][1]>0 && kicks[0][1]>kicks[1][1]);
  assert.ok(kicks[1][0].distanceTo(kicks[0][0])>5);
  for(let i=0;i<2;i++) assert.deepEqual(kicks[i][0],sounds[3+i][1]);
  assert.equal(view.falling.size,0);
  assert.ok(dust.length===4 && dust.slice(1).every(([p,n])=>p.y===floor(p.x) && n>0));
  assert.ok(!whole.visible && door.visible && door.position.y<.3);
  assert.ok(pane.parent.position.z>spec.d/2+1.9 && pane.parent.position.y<.3);
  assert.ok(door.position.z>spec.d/2);
  const settled = model.children.filter(o=>o.isMesh && o.visible && o!==door);
  assert.equal(settled.length,1);
  assert.ok(!pile.visible && warmed.has(settled[0].geometry));
  const resting=settled[0].geometry.attributes.position;
  assert.equal(resting.count,lodged+fragments+slab.count);
  for(let i=lodged;i<lodged+fragments;i++) assert.ok(resting.getY(i)>=level-.0001,"roof cuts through slab");
  assert.deepEqual(resting.array.subarray(-slab.count*3),slab.array);
  assert.deepEqual([...new Set(plumes.map(p=>p.stage))],[0,1,2]);
  for(const {p,x,z,power} of plumes) {
    assert.equal(p.y,floor(p.x));
    assert.ok(power>0 && (p.x-spec.x)*x+(p.z-spec.z)*z>0);
  }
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

test("a failing frame vents only its own fresh smoke once, and leaves the next blast alone", async t => {
  const { createCanvas } = await import("@napi-rs/canvas");
  globalThis.document = { createElement: () => createCanvas(128,128) };
  t.after(() => { delete globalThis.document; });
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  const { PuffBlastFX } = await import("../../dist/js/view/combat/puff-blast-fx.js");
  const fx = new PuffBlastFX(new THREE.Scene()), at = new THREE.Vector3();
  t.after(() => fx.dispose());
  const hot = x => fx.spawn(at.set(x,0,0), 6, false, undefined, null, 2, null, 0, 1);
  hot(-2);
  hot(30);
  fx.update(.54);
  const [near, far] = fx.blasts, origin = new THREE.Vector3();
  fx.vent(origin, 5, 4);
  assert.deepEqual([near.ventAt, near.ventX, near.ventZ, far.ventAt],[.54,-1,0,-1]);
  fx.update(.27);
  fx.vent(at.set(-3,0,0), 5, 4);
  assert.deepEqual([near.ventAt, near.ventX],[.54,-1], "adjacent walls cannot reverse the plume twice");
  fx.update(1);
  fx.vent(at.set(30,0,0), 5, 4);
  assert.equal(far.ventAt, -1, "leave old smoke undisturbed");
  fx.update(18);
  hot(1);
  hot(2);
  assert.ok(fx.blasts.includes(near) && near.ventAt < 0, "reused smoke drifts normally");
});

test("tower load stays over a fixed pad, and the two strikes survive slow or skipped frames", () => {
  for (const [kind,w,d,height] of [
    ["guardDeck",4,4,6.28],["command",14,8,8.14],["inspection",8,6,16.2],["forkRelay",4,4,11.28]
  ]) {
    let resting;
    for (const dt of [1/30,1/144,5]) {
      const scene=new THREE.Group(), spec={kind,w,d,height,x:0,z:0,breakable:{collapse:"building"}};
      const model=fortification(scene,spec,0,()=>0);
      finalizeStaticMatrices(scene);
      const source=model.children.find(p=>p.isLOD).levels[0].object.geometry.attributes.position;
      const slab=model.children.find(p=>p.isMesh && p.geometry.attributes.position!==source &&
        p.geometry.attributes.position.array.buffer===source.array.buffer);
      assert.ok(slab && !slab.visible);
      assert.ok(model.fallApart(-1,9));
      let t=0;
      const cues=[],plumes=[];
      const events={
        strain(){cues.push(["strain",t])},
        land(){cues.push(["floor",t])},
        settle(){cues.push(["top",t])},
        collapse(o,w,d,sign,k,stage,half){plumes.push([stage,half])}
      };
      for(let i=0;i<600;i++){
        t+=dt;
        if(!model.advanceFall(dt,events)) break;
        assert.ok(slab.visible && slab.matrix.equals(new THREE.Matrix4()),kind+" lifted its footing");
      }
      assert.equal(model.advanceFall(1,events),false);
      assert.deepEqual(cues.map(c=>c[0]),["strain","floor","top"]);
      assert.deepEqual(plumes,[[0,-1],[1,-1],[1,1],[2,undefined]]);
      if(dt<1) {
        assert.ok(cues[1][1]>1.37 && cues[2][1]-cues[1][1]>.5);
        assert.ok(t>2.5 && t<4.4);
      }
      scene.updateMatrixWorld(true);
      const bodies=[];
      model.traverseVisible(o=>{if(o.isMesh) bodies.push(o.matrixWorld.toArray())});
      assert.ok(bodies.length && bodies.flat().every(Number.isFinite));
      if(resting) assert.deepEqual(resting,bodies);
      resting=bodies;
    }
  }
});

test("the checkpoint door clears the rear wall before rolling under the falling eave", () => {
  for (const side of [-1,1]) {
    const scene=new THREE.Group(), floor=(x,z)=>side*(x*.05+z*.033);
    const view=new CoverView(scene), breakable={id:"checkpoint",collapse:"building"},record={breakable};
    const model=fortification(scene,{kind:"booth",x:0,z:0,w:4,d:4,height:3.32,rotation:0,breakable},0,floor);
    model.userData.breakable=breakable.id;
    view.bind([],[record]);
    finalizeStaticMatrices(scene);
    // From the threshold the closed leaf fills the opening. Once it
    // leaves, both the lower and upper panels must reveal the interior.
    const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,0,1));
    function sightline(x,y) {
      ray.ray.origin.set(x,y,-2.18);
      const hits=[];
      model.traverseVisible(m=>{ if(m.isMesh) ray.intersectObject(m,false,hits); });
      return hits[0]?.distance;
    }
    assert.ok(sightline(.36,1.33)<.23);
    view.hide(record,side);
    let panel;
    const bounds=new THREE.Box3();
    for(let frame=1;frame<=160;frame++) {
      view.animate(1/60);
      scene.updateMatrixWorld(true);
      if(frame<6) continue;
      if(frame===14) {
        for(const y of [.82,1.89]) {
          assert.ok(sightline(.36,y)>3,"solid wall left behind the checkpoint door");
          assert.ok(sightline(1.39,y)<.54,"rear wall fell away with the door");
        }
      }
      if(!panel) model.traverseVisible(m=>{
        if(m.isMesh && m.rotation.x===Math.PI/2) panel=m;
      });
      assert.ok(panel?.visible);
      bounds.setFromObject(panel,true);
      assert.ok(bounds.max.z < -2.14, "door swung back through the wall at frame "+frame);
    }
    assert.ok(bounds.max.y<.56 && bounds.max.x-bounds.min.x>1.95);
  }
});

test("a broken load uses its own fittings through impact and in its single resting draw", () => {
  for(const [kind,w,d,height,count] of [
    ["powerTrailer",4.4,2.18,2.44,5],["newsprint",6,2.13,2.28,4],
    ["timberBay",6,2.24,2.21,7],["penstocks",6,2.4,2.45,4],["spools",6,2.1,2.25,3],
    ["skid",2,4,2.17,5],
  ]) {
    const scene=new THREE.Group(), floor=(x,z)=>kind==="skid"?.07*x-.09*z:0;
    const model=fortification(scene,{kind,x:3,z:2,w,d,height,rotation:Math.PI/2,
      breakable:{collapse:"building"}},floor(3,2),floor);
    model.rotation.y=Math.PI/2;
    finalizeStaticMatrices(scene);
    const intact=model.children.find(o=>o.isLOD).levels[0].object.geometry.attributes.position;
    assert.ok(model.fallApart(1));
    assert.equal(model.fallApart(-1),false);
    const draws=()=>{
      scene.updateMatrixWorld(true);
      const visible=[];
      model.traverseVisible(o=>{ if(o.isMesh) visible.push(o); });
      return visible;
    };
    model.advanceFall(0);
    const flying=draws();
    assert.equal(flying.length,count,kind);
    const size=parts=>parts.reduce((n,p)=>n+p.geometry.attributes.position.count,0);
    assert.equal(size(flying),intact.count);
    const p=new THREE.Vector3(),q=new THREE.Vector3();
    let index=0;
    for(const m of flying) {
      const a=m.geometry.attributes.position;
      for(let i=0;i<a.count;i+=11) {
        p.fromBufferAttribute(a,i).applyMatrix4(m.matrixWorld);
        q.fromBufferAttribute(intact,index+i).applyMatrix4(model.matrixWorld);
        assert.ok(p.distanceTo(q)<1e-5,kind+" moved before impact");
      }
      index+=a.count;
    }
    model.advanceFall(.19);
    for(const m of flying) assert.equal(m.parent.scale.y,1,kind+" crushed in midair");
    assert.equal(model.advanceFall(1.4),false);
    const bed=draws();
    assert.equal(bed.length,1,kind);
    assert.equal(size(bed),intact.count);
    if(kind==="skid") assert.ok(new THREE.Vector3(0,1,0).applyQuaternion(bed[0].getWorldQuaternion(new THREE.Quaternion()))
      .distanceTo(new THREE.Vector3(-.07,1,.09).normalize())<1e-6);
  }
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
