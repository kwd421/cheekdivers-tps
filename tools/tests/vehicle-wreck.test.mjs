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

import { loadPhysics } from '../../dist/js/engine/physics.js';
import { stationShell } from "../../dist/js/view/world/geometry/station-roofs.js";
import { intersectVolumeSegmentT } from "../../dist/js/engine/lib/geometry/volume-query.js";
import { breachHeight } from "../../dist/js/content/combat/support-pod.js";
import { Ragdolls } from '../../dist/js/view/actors/ragdolls.js';

async function prepare(t,scene,floor){
  await loadPhysics();
  const stage=new Ragdolls({records:[],dynamic:[]},{root:scene,width:80,depth:80,height:floor});
  stage.prepare();
  assert.ok(stage.physics);
  t.after(()=>stage.onDestroy());
  return stage;
}

test("the moving door and actual sheets enter Jolt, impacts shake and dust the floor", async t => {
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
  const send=(type,b,d)=>applyCombatEvent(combat,{type,values:{a:7,b,d}});
  const before=model.children.length, meshes=model.children.filter(o=>o.visible);
  const stage=await prepare(t,scene,floor), f=model.fracture;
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
  const open=door.matrixWorld.clone();
  assert.ok(!open.equals(shut));
  const impact={u:3.25,v:2.55,height:1.4,pressure:9};
  assert.equal(f.batch.visible,false);
  send("cover.hide",-1,impact);
  send("cover.open",3);
  assert.equal(view.opening.size,0);
  assert.equal(door.visible,false);
  assert.equal(whole.visible,false);
  const base=model.children.find(o=>o.isMesh&&o.visible);
  assert.ok(base);
  assert.equal(f.panels.filter(p=>p.node===door).length,1);
  const leaf=f.panels.find(p=>p.node===door), mat=new THREE.Matrix4();
  f.batch.getMatrixAt(leaf.index,mat);
  assert.ok(mat.elements.every((x,i)=>Math.abs(x-open.elements[i])<1e-5),"no jump when an open door tears away");
  assert.ok(f.panels.every(p=>p.handle && p.pinned && f.batch.getVisibleAt(p.index)));
  // Each draw must keep the same vertices and pose up close. Shadow and
  // distant passes discard complete fittings only, without a second batch.
  const vertices=(z,camera)=>{
    const ranges=f.panels.map(({index,geometry})=>({z,index,count:geometry.attributes.position.count}));
    f.batch.customSort(ranges,camera);
    assert.ok(ranges.every((d,i)=>d.count%3===0 && d.count<=f.panels[i].geometry.attributes.position.count));
    return ranges.reduce((sum,d)=>sum+d.count,0);
  };
  const near=vertices(6,{zoom:1}), coarse=vertices(72,{zoom:1});
  assert.ok(coarse>0 && coarse<near);
  assert.equal(vertices(72,{zoom:2}),near);
  assert.equal(vertices(2,{isOrthographicCamera:true}),coarse);
  const count=scene.children.length;
  assert.equal(view.falling.size,1);
  view.animate(1/60);
  assert.deepEqual(sounds.map(([id])=>id),["plant:open","plant:open","plant:strain"]);
  const hit=new THREE.Vector3(impact.u,impact.height,impact.v).applyMatrix4(model.matrixWorld);
  assert.ok(sounds.at(-1)[1].distanceTo(hit)<.001);
  assert.ok(plumes.length && plumes.every(c=>c.stage===0));
  assert.equal(kicks.length,0);
  for(let i=0;i<480 && view.falling.size;i++) {
    stage.fixedUpdate(1/60);
    view.animate(1/60);
    if(i===10) {
      assert.ok(f.panels.some(p=>p.pinned)&&f.panels.some(p=>!p.pinned));
      assert.equal(model.fallApart(-1,impact),false,"the same material cannot be released twice");
    }
  }
  assert.ok(kicks.length>0 && plumes.some(c=>c.stage===1));
  assert.ok(dust.length>1 && dust.slice(1).every(([p,n])=>p.y===floor(p.x) && n>0));
  assert.ok(kicks.every(([at,power])=>power>0 && sounds.some(([s,p])=>(s==="plant:land"||s==="plant:settle")&&at.equals(p))));
  assert.ok(f.finished && f.panels.every(p=>!p.handle && f.batch.getVisibleAt(p.index)));
  assert.equal(stage.falling.size,0);
  const index=f.panels[0].index, matrix=new THREE.Matrix4();
  f.batch.getMatrixAt(index,matrix);
  const settling=matrix.elements[13];
  view.animate(.8);
  f.batch.getMatrixAt(index,matrix);
  assert.ok(matrix.elements[13]<settling && f.batch.getVisibleAt(index));
  for(let i=0;i<90;i++) view.animate(1/60);
  assert.ok(f.panels.every(p=>!f.batch.getVisibleAt(p.index)));
  assert.equal(view.falling.size,0);
  assert.equal(scene.children.length,count);
  assert.equal(model.children.length,before);
  assert.ok(base.visible && base.matrix.equals(new THREE.Matrix4()));
});

test("breach side, pressure and second hits change the fall, render rate does not", async t=>{
  async function run(u,pressure,rate,extra=false) {
    const scene=new THREE.Group(),view=new CoverView(scene),floor=()=>0;
    const breakable={collapse:"building",id:"frame"}, record={breakable};
    const spec={kind:"barracks",w:12,d:6,x:3,z:5,height:4.65,breakable};
    const model=fortification(scene,spec,0,floor);
    model.userData.breakable=breakable.id;
    view.bind([],[record]);finalizeStaticMatrices(scene);
    const stage=await prepare(t,scene,floor);
    view.hide(record,-1,false,{u,v:2.5,height:1.25,pressure});
    const f=model.fracture, released=f.panels.find(p=>p.delay===0);
    for(let i=0,draws=0;i<68;i++) {
      if(extra&&i===20)view.pressure(new THREE.Vector3(0,1,7),{pushSpeed:16,radius:9});
      stage.fixedUpdate(1/60);
      while(draws<Math.floor((i+1)*rate/60)) {view.animate(1/rate);draws++}
    }
    return {side:Math.sign(released.center.x),poses:f.panels.flatMap(p=>[...p.current])};
  }
  const left=await run(-3.6,8,60), right=await run(3.6,8,60);
  assert.deepEqual([left.side,right.side],[-1,1]);
  assert.deepEqual((await run(-3.6,8,144)).poses,left.poses);
  const moved=other=>Math.max(...other.poses.map((v,i)=>Math.abs(v-left.poses[i])));
  assert.ok(moved(right)>.5);
  assert.ok(moved(await run(-3.6,18,60))>.5);
  assert.ok(moved(await run(-3.6,8,30,true))>.5);
});

test("roof rays hit the high arch or the cab only where each rises over the street",()=>{
  for(const [kind,w,d,height,yTop] of [["command",14,8,8.14,11.98],["service",12,6,5.6,7.402]]) {
    for(const angle of [0,Math.PI,.37]) {
      const r={x:-39,z:15,angle,w,d,minY:-5,height};
      stationShell(r,kind);
      r.maxY=r.height+r.minY;
      const pt=(u,y,v)=>({x:r.x+Math.cos(angle)*u+Math.sin(angle)*v,y:r.minY+y,z:r.z-Math.sin(angle)*u+Math.cos(angle)*v});
      const top=(u,v)=>14*(1-intersectVolumeSegmentT(r,pt(u,14,v),pt(u,0,v),0));
      const shoot=(u,y)=>intersectVolumeSegmentT(r,pt(u,y,-10),pt(u,y,10),0);
      const high=kind==="command"?2.68:0,low=kind==="command"?-3:-5.87;
      assert.ok(Math.abs(top(high,.57)-yTop)<.001);
      assert.ok(Math.abs(top(low,.57)-(kind==="command"?height:5.701))<.001);
      assert.equal(shoot(low,height+.35),null);
      assert.ok(shoot(high,height+.35)>.25);
      assert.ok(shoot(low,2)>.25);
    }
  }
});

test("a falling pod releases the garage header at first contact even if its columns still stand",async t=>{
  const floor=()=>-2.585, scene=new THREE.Group(), view=new CoverView(scene);
  const breakable={id:"bay",collapse:"building"}, record={breakable};
  const spec={kind:"service",x:3,z:12,w:12,d:6,height:5.6,breakable};
  const model=fortification(scene,spec,floor(),floor);
  model.userData.breakable=breakable.id;
  model.rotation.y=Math.PI;
  view.bind([],[record]);
  finalizeStaticMatrices(scene);
  const stage=await prepare(t,scene,floor), f=model.fracture;
  const impact={u:-1.3,v:2.81,height:5.6,vertical:true,drop:5.555,pressure:0};
  view.hide(record,-1,false,impact);
  const affected=f.panels.filter(p=>Math.abs(p.center.x-impact.u)<p.half[0]+.5 &&
    Math.abs(p.center.z-impact.v)<p.half[2]+.5);
  assert.ok(affected.some(p=>p.type==="front") && affected.some(p=>p.type==="roof"));
  let touched=false;
  for(let i=0;i<30;i++) {
    stage.fixedUpdate(1/60);
    const bottom=impact.height-impact.drop+breachHeight(impact.drop,f.age);
    for(const p of affected) {
      if(bottom<=p.center.y+p.half[1]) assert.equal(p.pinned,false,p.type);
      touched ||= stage.physics.sys.WereBodiesInContact(f.drop.ids[0],p.handle.ids[0]);
    }
    view.animate(1/60);
  }
  assert.ok(touched);
});

test("tall platforms and the checkpoint lose their frame, keeping a static base", async t=>{
  const scene=new THREE.Group(),floor=()=>0,view=new CoverView(scene),records=[];
  for(const [kind,w,d,height,x,z] of [
    ["guardDeck",4,4,9.6,-14,-14],["command",14,8,8.14,14,-14],
    ["inspection",8,6,16.2,16,14],["forkRelay",4,4,11.28,-14,14],["booth",4,4,3.32,0,0]
  ]){
    const breakable={id:kind,collapse:"building"};
    const model=fortification(scene,{kind,w,d,x,z,height,breakable},0,floor);
    model.userData.breakable=kind;
    records.push({breakable});
  }
  view.bind([],records);finalizeStaticMatrices(scene);
  const stage=await prepare(t,scene,floor);
  const batch=records[0].object.fracture.batch;
  for(const record of records) {
    const f=record.object.fracture;
    assert.equal(f.batch,batch);
    assert.ok(f.panels.length>=5);
    view.hide(record,-1,false,{u:-1.55,v:1.8,height:1.35,pressure:11});
  }
  for(let i=0;i<640&&view.falling.size;i++){
    stage.fixedUpdate(1/60);
    if(i%5===0)view.animate(5/60);
  }
  assert.equal(view.falling.size,0);
  for(const {object} of records) {
    const f=object.fracture;
    const top=f.panels.reduce((a,b)=>a.center.y>b.center.y?a:b);
    assert.ok(top.current[1] < top.center.y*.8);
    for(const p of f.panels) {
      assert.ok(p.current[1]>=-.02, f.spec.kind+" "+p.type+" fell through the ground");
      const matrix=new THREE.Matrix4();
      batch.getMatrixAt(p.index,matrix);
      assert.ok(matrix.elements.every(Number.isFinite));
      assert.ok(!p.handle);
    }
  }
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
    assert.equal(model.advanceFall(1.4),true);
    const bed=draws();
    assert.equal(bed.length,1,kind);
    assert.equal(size(bed),intact.count);
    if(kind==="skid") assert.ok(new THREE.Vector3(0,1,0).applyQuaternion(bed[0].getWorldQuaternion(new THREE.Quaternion()))
      .distanceTo(new THREE.Vector3(-.07,1,.09).normalize())<1e-6);
    assert.equal(model.advanceFall(5),true);
    assert.ok(bed[0].position.y<0);
    assert.equal(model.advanceFall(3.5),false);
    assert.equal(draws().length,0);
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
