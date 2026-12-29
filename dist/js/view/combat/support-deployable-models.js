import * as THREE from "three";
import { box, cylinder, mesh } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { INSET, DEEP, STEEL, EDGE, LAMP, SIGNAL, IVORY } from "../world/geometry/factory-paint.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { celShade } from "../actors/sd-toon.js";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { createModelLod, mergePainted, paintPiece } from "../../engine/render/model-lod.js";
import { BORE_HEIGHT, mortarParts, MUZZLE, TRUNNION } from "./mortar-model.js";
import { createMortarCrew } from "./mortar-crew.js";
import { createMortarMascot, createMortarRound } from "./mortar-mascot.js";
import { animateMortar } from "./mortar-motion.js";
import { AMMO_RULES } from "../../rules/combat/ammunition.js";
import { sentryGunRules } from "../../rules/simulation/weapon-rules.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { createGunFlash } from "../fx/muzzle-flashes.js";
import { sweets, sugarCoat, kingSugar } from "../fx/candy-rounds.js";
import { finishMaterial, finishUv } from "../world/machine-finish.js";

function mortar({ angle, elevation, aimSeconds, volley, crew }, greybox) {
  const root = new THREE.Group(), head = root.aimPivot = new THREE.Group();
  const rest = -(elevation?.min ?? angle) * Math.PI / 180;
  const parts = mortarParts();
  if (greybox) {
    // The inspection map turns a single merged head at its rest elevation.
    const { stand, cradle, barrel } = parts[1];
    const tube = barrel.geometry.clone().rotateX(rest).translate(...TRUNNION);
    const paint = new THREE.MeshBasicMaterial({ map: barrel.material.map, vertexColors: true, fog: false, toneMapped: false });
    const line = new THREE.LineBasicMaterial({ color: 0x382526, fog: false, toneMapped: false });
    const wire = (group, geometry) => {
      const fill = new THREE.Mesh(geometry, paint);
      fill.castShadow = fill.receiveShadow = true;
      group.add(fill, new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 38), line));
    };
    wire(root, stand.geometry);
    wire(head, mergeGeometries([cradle.geometry, tube]));
    tube.dispose();
    root.add(head);
    return root;
  }
  const level = key => createModelLod(parts.map(p => p[key].clone()), [0, 22]);
  const stand = level("stand"), cradle = level("cradle"), barrel = root.elevationPivot = level("barrel");
  const mount = new THREE.Group();
  root.add(stand, head);
  head.add(mount);
  mount.add(cradle, barrel);
  barrel.position.fromArray(TRUNNION);
  barrel.rotation.x = rest;
  root.muzzle = new THREE.Object3D();
  root.muzzle.position.set(0, BORE_HEIGHT, MUZZLE);
  barrel.add(root.muzzle);
  const team = new THREE.Group(), gunner = createMortarCrew(crew);
  const round = createMortarRound(), octopus = createMortarMascot(round);
  const stack = [round];
  for (let i = 1; i < (volley?.rounds ?? 1); i++) {
    const ball = round.clone();
    ball.name += " " + (i + 1);
    octopus.add(ball);
    stack.push(ball);
  }
  // Keep the glove in front of the yoke through recoil and low elevation.
  gunner.position.set(.625, 0, .37);
  gunner.scale.setScalar(.72); // The player skeleton in the smaller support role.
  gunner.rotation.y = -.28;
  team.add(gunner, octopus);
  team.userData.keepWreckColor = true;
  head.add(team);
  attachOutlines(root);
  for (const lod of [stand, cradle, barrel]) lod.levels[1].object.visible = false;
  animateMortar(root, { stand, mount, cradle, team, gunner, octopus, stack, aimSeconds, volley });
  return root;
}

// A gun sentry (the armed truck's: content/world/vehicles.js sentry) from its
// GLB (spec.model, a model prop), as the support pod rigs its doors
// (pod-body.js): the parts named in model.head turn with the head
// (aimPivot) on the pedestal's axis, those in model.gun tilt with the gun
// (elevationPivot) on the trunnion, model.base (default: the rest) stands.
// Each of the three is one mesh, painted its GLB material's colour (vertex
// colours under one toon material: three draws). The root stands at the pivot's x, z on the mount's
// floor, the GLB's trunnion (model.at) at the pivot. root.muzzle and
// root.eject: points on the gun (model.muzzle, model.eject); root.ejectDir:
// which way a wrapper leaves, in the gun's frame (model.ejectDir).
// root.loadRound(ammo): the parts in model.round (the belt's candies) take
// that round's wrapper colour, as its spent wrappers have (its gun's own
// round at first; a shot of another kind repaints them).
// root.feed() (each shot) and root.feedStep(dt) (each frame): the belt
// (model.feed) moves one link toward the gun over a shot's interval.
function gunTurret(spec) {
  const { at, floor, model, rest = 0 } = spec;
  const height = at[1] - floor, root = new THREE.Group(), head = new THREE.Group(), gun = new THREE.Group();
  const slot = new THREE.Group(), [tx, ty, tz] = model.at;
  head.position.y = height;
  root.aimPivot = head;
  root.elevationPivot = gun;
  root.add(head, slot);
  head.add(gun);
  gun.rotation.x = -rest * Math.PI / 180;
  const point = ([x, y, z]) => { const o = new THREE.Object3D(); o.position.set(x - tx, y - ty, z - tz); gun.add(o); return o; };
  root.muzzle = point(model.muzzle);
  if (globalThis.document) {
    root.flash = createGunFlash();
    root.muzzle.add(root.flash.root);
  }
  root.eject = point(model.eject);
  root.ejectDir = new THREE.Vector3(...(model.ejectDir ?? [1, 1, 0])).normalize();
  slot.position.set(-tx, height - ty, -tz);
  root.round = sentryGunRules(spec).ammoKind;
  root.loadRound = (ammo) => {
    if (ammo === root.round && root.painted) return;
    root.round = ammo;
    root.painted = !!root.paintMesh;
    const color = roundColor.set(AMMO_RULES[ammo]?.wrapper ?? 0xffffff);
    for (const name of model.round ?? []) paintPiece(root.paintMesh, name, color);
  };
  let fed = 1, belt = null;
  root.feed = () => { fed = 0; };
  root.feedStep = (dt) => {
    if (fed >= 1) return;
    fed = Math.min(1, fed + dt / spec.interval);
    belt ??= root.paintMesh && feedBelt(root.paintMesh, model.feed);
    belt?.to(fed);
    root.flash?.show(fed * spec.interval);
    // A short rearward stroke, then a longer return. Both hands follow
    // this pivot. aimDeployable restores the shot angle before each step.
    const pulse = 9.48 * fed * (1 - fed) ** 3;
    gun.position.set(0, 0, -.065 * pulse).applyQuaternion(gun.quaternion);
    gun.rotation.x -= .021 * pulse;
    gun.updateMatrix();
  };
  slot.userData.modelSlot = { id: model.id, filled: () => rigTurret(root, slot, spec) };
  fillModelSlots(slot);
  return root;
}
// The turret's one material: vertex colours, the game's toon (celShade, as a GLB's).
const roundColor = new THREE.Color();
const turretPaint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
turretPaint.userData.shared = true;
let finished;
// The open pintle replaces the head's motor and optics. The new pieces
// borrow the loaded model's materials, then bake into its three meshes.
// Footboard on the yaw pivot, spade grips on the elevation pivot.
function pintleParts(slot, { model, at, floor }) {
  const { pintle, grips } = model;
  const [steel, light, dark, accent] = [pintle.steel, pintle.light, pintle.dark, pintle.accent]
    .map(name => slot.getObjectByName(name).material);
  const gun = [], head = [], base = [];
  function piece(group, material, pos, geometry, surface, name, tilt = 0) {
    finishUv(geometry, () => surface);
    const part = new THREE.Mesh(geometry, material);
    part.position.fromArray(pos);
    part.rotation.x = tilt;
    part.name = name ?? "Mount_" + group.length;
    group.push(part);
  }
  const box = (group, material, pos, size, surface, name) =>
    piece(group, material, pos, new THREE.BoxGeometry(...size), surface, name);
  const pin = (group, material, pos, r, length, surface, name, tilt) =>
    piece(group, material, pos, new THREE.CylinderGeometry(r,r,length,8), surface, name, tilt);
  // Fixed post from the existing pedestal foot up to the swivel bearing.
  const top = at[1]-floor-.405;
  pin(base,steel,[0,(top+.42)/2,0],.086,top-.42,"steel");
  pin(base,dark,[0,top-.049,0],.124,.098,"blued");
  pin(base,light,[0,top-.106,0],.103,.032,"enamel");
  const y = pintle.feet[1]-at[1], z = pintle.feet[2]-at[2];
  pin(head,light,[0,y-.051,0],.154,.133,"enamel");
  for (const s of [-1,1]) {
    box(head,steel,[s*.094,y-.084,z/2],[.07,.066,-z],"steel");
    box(head,dark,[s*.126,y-.008,z],[.207,.016,.291],"rubber","Tread_"+s);
  }
  box(head,light,[0,y-.036,z],[.556,.046,.335],"enamel","Footboard");
  // Short cooling jacket. Dark insets sit on three flat facets, with
  // the original barrel exposed all the way from the jacket to the muzzle.
  piece(gun,steel,[0,0,.464],new THREE.CylinderGeometry(.082,.082,.292,8).rotateY(Math.PI/8),
    "steel","Jacket",Math.PI/2);
  for (const a of [-Math.PI/2,0,Math.PI/2]) for (const z of [.364,.431,.498,.565]) {
    const vent = new THREE.CircleGeometry(.021,8).rotateX(-Math.PI/2).rotateZ(a);
    piece(gun,dark,[-.077*Math.sin(a),.077*Math.cos(a),z],vent,"iron");
  }
  // Short breech with two outboard arms. Leave the centre behind the
  // sight clear for the gunner's face throughout the elevation arc.
  const [x,gy,gz] = grips[0];
  box(gun,dark,[0,-.006,-.153],[.187,.15,.086],"blued");
  box(gun,steel,[0,-.029,-.198],[.194,.211,.026],"steel");
  box(gun,steel,[0,gy+.087,-.21],[2*x+.032,.033,.054],"steel");
  for (const s of [-1,1]) {
    box(gun,dark,[s*.029,.10,-.165],[.022,.065,.027],"blued");
    box(gun,steel,[s*x,gy+.087,(gz-.21)/2],[.04,.027,-gz-.17],"steel");
    box(gun,accent,[s*x,gy+.109,gz+.018],[.052,.02,.067],"enamel");
  }
  grips.forEach((pos,i) => pin(gun,dark,pos,.03,.182,"rubber","Spade_"+i));
  return [gun,head,base];
}

function rigTurret(root, slot, spec) {
  const { model } = spec;
  const extras = model.pintle && pintleParts(slot,spec);
  // Fit the selected pieces about their own centres, before moving
  // them onto the pivots. Keep the shared prop's geometry untouched.
  for (const [name, { scale, move }] of Object.entries(model.fit ?? {})) {
    const part = slot.getObjectByName(name);
    if (scale) {
      if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
      const center = part.geometry.boundingBox.getCenter(new THREE.Vector3());
      part.scale.fromArray(scale);
      part.position.add(center).sub(center.multiply(part.scale));
    }
    if (move) part.position.add(new THREE.Vector3(...move));
  }
  // The foot stays on the bed when the pivot height changes.
  for (const name of model.base ?? []) slot.getObjectByName(name).position.y -= slot.position.y;
  root.updateMatrixWorld(true);
  const parts = [[root.elevationPivot, model.gun], [root.aimPivot, model.head], [root, model.base]].map(([pivot, names], i) => {
    const part = new THREE.Group();
    pivot.add(part);
    part.updateMatrixWorld(true);
    const meshes = [];
    if (names) for (const name of names) meshes.push(slot.getObjectByName(name));
    else slot.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const mesh of meshes) if (mesh) part.attach(mesh);
    if (extras) part.add(...extras[i]);
    const coated = meshes.length && meshes.every(m => m?.material?.userData.packedSurface);
    if (coated) finished ??= finishMaterial(turretPaint.clone());
    mergePainted(part, coated ? finished : turretPaint);
    if (extras) for (const mesh of extras[i]) mesh.geometry.dispose();
    celShade(part);
    return part;
  });
  slot.removeFromParent();
  root.paintMesh = parts[1].children[0];
  // The belt moves in its vertices: the outline takes the same ones (not a hull copy).
  if (model.feed) root.paintMesh.userData.ownHull = true;
  root.loadRound(root.round);
  // Filled after its mount took its outlines (the GLB parsed late): its own now.
  let outlined = root;
  while (outlined && !outlined.userData.outlineSkip) outlined = outlined.parent;
  if (outlined) for (const part of parts) attachOutlines(part, outlined.userData.outlineSkip);
}

// A belt of feed.links links, the same vertices each, in its pieces
// (feed.parts) one link after another from the box to the gun: at(f) puts
// each link f of the way from the one behind's place to its own (1: as
// built; the first comes from as far behind it as the second is).
function feedBelt(mesh, feed) {
  if (!feed) return { to() {} };
  const position = mesh.geometry.attributes.position, array = position.array, spans = [];
  for (const name of feed.parts) {
    const [start, count] = mesh.userData.pieces.get(name) ?? [0, 0], per = count / feed.links;
    if (!count || per % 1) continue;
    const base = array.slice(start * 3, (start + count) * 3), step = new Float32Array(base.length), link = per * 3;
    for (let i = 0; i < base.length; i++) step[i] = i < link ? base[i + link] - base[i] : base[i] - base[i - link];
    spans.push({ at: start * 3, base, step });
  }
  return {
    to(f) {
      for (const { at, base, step } of spans) {
        for (let i = 0; i < base.length; i++) array[at + i] = base[i] + (f - 1) * step[i];
        position.addUpdateRange(at, base.length);
      }
      position.needsUpdate = true;
    },
  };
}

// Opposed wheels and feed chute (JUGS BP2, figure 1). The five rigid
// parts are baked once. Rubber, enamel and turned metal use the same
// surface atlas and lighting as the mounted gun.
let pitcherParts;
function makePitcher(spec) {
  const blade = new THREE.Group(), stand = new THREE.Group(), fork = new THREE.Group();
  const chute = new THREE.Group(), feed = new THREE.Group(), round = new THREE.Group();
  const candy = AMMO_RULES[sentryGunRules(spec).ammoKind].wrapper;
  const h=spec.at[1], half=Math.PI/2;
  const axle = (part,x,y,z,r,w,tint,n=16) => {
    const pin=cylinder(part,x,y,z,r,w,tint,n);
    pin.rotation.z=half;
    return pin;
  };
  const rim = (part,x,y,z,r,t,tint) =>
    mesh(new THREE.TorusGeometry(r,t,4,r<.1?12:20),material(tint),part,[x,y,z]);
  // Three telescoping legs with broad rubber feet, braces and a yaw bearing.
  for(let i=0;i<3;i++) {
    const leg=new THREE.Group();
    leg.rotation.y=i*2*Math.PI/3;
    stand.add(leg);
    cylinder(leg,0,.043,.51,.13,.081,INSET,10,.11);
    cylinder(leg,0,.098,.51,.102,.059,STEEL,10,.09);
    box(leg,0,.20,.40,.105,.38,.098,EDGE,.01).rotation.x=-.74;
    box(leg,0,.408,.225,.139,.412,.122,DEEP,.02).rotation.x=-.74;
    box(leg,0,.305,.32,.146,.054,.126,SIGNAL,0).rotation.x=-.74;
    axle(leg,0,.5,.118,.044,.183,SIGNAL,10);
    box(leg,0,.219,.174,.045,.042,.43,STEEL,0).rotation.x=.44;
  }
  cylinder(stand,0,.36,0,.076,.39,STEEL);
  cylinder(stand,0,.488,0,.19,.146,INSET,16,.24);
  cylinder(stand,0,.576,0,.235,.049,SIGNAL,20);
  cylinder(fork,0,.622,0,.215,.073,STEEL,20,.184);
  for(const k of [-1,1]) {
    box(fork,.208*k,.65,0,.38,.09,.198,INSET,.025);
    box(fork,.372*k,(h+.645)*.5,0,.104,h-.60,.146,IVORY,.031);
    box(fork,.372*k,.839,.075,.054,.192,.016,DEEP,0);
    axle(fork,k*.326,h,0,.105,.216,STEEL);
    axle(fork,k*.438,h,0,.087,.031,INSET);
    axle(fork,k*.455,h,0,.069,.023,SIGNAL,6);
  }
  // A pale enamel hub, three rotating scallops and a flush centre bolt.
  axle(blade,0,0,0,.205,.205,INSET,24);
  for(const k of [-1,1]) {
    rim(blade,k*.088,0,0,.174,.032,INSET).rotation.y=half;
    axle(blade,k*.109,0,0,.147,.042,IVORY,24);
    axle(blade,k*.134,0,0,.079,.02,DEEP,16);
    axle(blade,k*.151,0,0,.04,.019,SIGNAL,8);
    for(let i=0;i<3;i++) {
      const a=i*2*Math.PI/3;
      axle(blade,k*.131,Math.cos(a)*.109,Math.sin(a)*.109,.021,.008,STEEL,10);
    }
    // Cast motor housing and a curved guard over the outer edge of each tyre.
    const y=k*.254;
    axle(chute,-.179,y,0,.132,.16,DEEP);
    axle(chute,-.249,y,0,.111,.102,INSET);
    axle(chute,-.301,y,0,.087,.016,EDGE);
    axle(chute,-.312,y,0,.04,.014,SIGNAL);
    const guard=new THREE.LatheGeometry([[.217,-.127],[.241,-.115],[.246,-.101],[.246,.10],[.24,.115],
      [.218,.129],[.217,-.127]].map(([r,x])=>new THREE.Vector2(r,x)),14,-1.17,2.34);
    guard.rotateZ(-half).rotateX(-half*k);
    mesh(guard,material(candy),chute,[0,y,0]);
    box(chute,-.193,k*.188,-.064,.104,.253,.09,STEEL,.021);
    box(chute,k*.196,0,-.035,.115,.156,.14,DEEP,.022);
    box(chute,k*.196,.015,-.027,.12,.043,.093,LAMP,0);
  }
  // Rolled muzzle lip and the dark bore, with the same exit as the rules.
  box(chute,0,0,.178,.301,.112,.36,STEEL,.032);
  const tube = (z,r,w,color,tip=r) => {
    cylinder(chute,0,0,z,r,w,color,20,tip).rotation.x=half;
  };
  tube(.351,.081,.205,IVORY,.11);
  tube(.467,.116,.075,DEEP,.125);
  tube(spec.barrel-.03,.135,.056,SIGNAL,.145);
  tube(spec.barrel,.112,.007,INSET,.105);
  rim(chute,0,0,spec.barrel+.003,.091,.009,STEEL);
  // Rounded confectionery hopper. The top layer jumps on each feed stroke.
  // An open throat exposes the next round between the hopper and tyres.
  box(chute,0,-.131,-.321,.314,.104,.363,INSET,.025);
  for(const k of [-1,1]) {
    box(chute,k*.107,-.072,-.282,.037,.029,.317,SIGNAL,.009);
    box(chute,k*.077,-.016,-.413,.042,.187,.08,DEEP,.013);
  }
  const paint=sugarCoat(sweets.candy), ball=sweets.candy.geometry;
  mesh(ball,paint,round).scale.setScalar(.158);
  cylinder(chute,0,.056,-.414,.126,.238,DEEP,18,.225);
  cylinder(chute,0,.159,-.414,.232,.044,SIGNAL,20);
  cylinder(chute,0,.267,-.414,.219,.19,IVORY,20,.234);
  // Six red lozenges around the canister read from either side of the mount.
  for(let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    const tag=box(chute,.226*Math.sin(a),.267,-.414+.226*Math.cos(a),.077,.077,.014,candy,0);
    tag.rotation.set(0,a,Math.PI/4);
  }
  cylinder(chute,0,.364,-.414,.249,.045,DEEP,24);
  cylinder(chute,0,.38,-.414,.228,.017,INSET,24);
  const lip = new THREE.LatheGeometry([[.248,.374],[.243,.394],[.236,.408],[.222,.407],[.214,.399],
    [.21,.38]].map(([r,y])=>new THREE.Vector2(r,y)),24);
  mesh(lip,material(SIGNAL),chute,[0,0,-.414]);
  const stack=[], pellet=kingSugar(14);
  for (let i=0;i<11;i++) {
    const a=i<3 ? 2*Math.PI*i/3 : 2*Math.PI*(i-3)/7, r=i<3 ? .075 : i===10 ? 0 : .15;
    stack.push(pellet.clone().scale(.131,.131,.131).rotateZ(1.27*Math.sin(a)).rotateX(.35+.36*Math.cos(a))
      .rotateY(a).translate(r*Math.cos(a),i<3 ? .506 : .406,-.414+r*Math.sin(a)));
  }
  mesh(mergeGeometries(stack),paint,feed).geometry.userData.shared=true;
  finished ??= finishMaterial(turretPaint.clone());
  for (const group of [stand,fork,chute,blade]) {
    group.traverse(o=>{
      if(!o.isMesh)return;
      if(o.geometry.userData.shared) o.geometry=o.geometry.clone();
      const ink=o.material.color.getHex();
      const surface=ink===INSET ? "rubber" : ink===STEEL || ink===EDGE ? "steel" : "enamel";
      finishUv(o.geometry,()=>surface);
    });
    mergePainted(group,finished);
    celShade(group);
    group.children[0].geometry.userData.shared=true;
  }
  return { stand,fork,chute,blade,feed,round };
}
function pitcher(spec) {
  const parts = pitcherParts ??= makePitcher(spec);
  const root = new THREE.Group(), pivot = root.aimPivot = parts.fork.clone();
  const head = root.elevationPivot = new THREE.Group(), body = parts.chute.clone(), feed=parts.feed.clone();
  const stand=parts.stand.clone();
  root.add(stand,pivot);
  pivot.add(head);
  head.position.y=spec.at[1];
  head.add(body);
  const top=parts.blade.clone(), bottom=parts.blade.clone();
  top.position.y=.254; bottom.position.y=-.254;
  const round=parts.round.clone();
  body.add(feed,top,bottom,round);
  root.muzzle=new THREE.Object3D();
  root.muzzle.position.z=spec.barrel;
  body.add(root.muzzle);
  attachOutlines(root);
  if(globalThis.document) {
    root.flash=createGunFlash(.7);
    root.muzzle.add(root.flash.root);
  }
  let age=1, wheel=0, spin=0, broken=false, landing=1;
  root.fire=()=>{ age=0; spin=1; };
  root.collapse=(down,ground)=>{
    // Fit just the legs to the three contact points, once at touchdown.
    // The bearing stays level so the gun and its simulated bore agree.
    if (!down && ground) {
      let x=0, z=0, y=0;
      for (let i=0;i<3;i++) {
        const a=i*2*Math.PI/3, w=a+root.rotation.y;
        const h=ground(root.position.x+.51*Math.sin(w),root.position.z+.51*Math.cos(w))-root.position.y;
        if (!Number.isFinite(h) || Math.abs(h)>.32) continue;
        x+=Math.sin(a)*h; z+=Math.cos(a)*h; y+=h;
      }
      stand.matrixAutoUpdate=false;
      stand.matrix.makeShear(x/(1.5*.51),0,0,0,0,z/(1.5*.51));
      stand.matrix.elements[13]=Math.max(-.04,Math.min(.04,y/3))-.014;
      stand.matrixWorldNeedsUpdate=true;
    }
    else if (!down) {
      stand.matrix.identity();
      stand.matrixWorldNeedsUpdate=true;
    }
    broken=down;
    age=1; spin=0; landing=ground ? 0 : 1;
    pivot.rotation.z=down ? -.56 : 0;
    pivot.position.y=down ? -.24 : 0;
    body.rotation.x=down ? .49 : 0;
    if(down) root.flash?.show(1);
  };
  root.animate=dt=>{
    if(broken)return;
    age+=dt; landing+=dt;
    pivot.position.y=-.108*Math.sin(landing*29)*Math.exp(-landing*9);
    spin*=Math.exp(-dt*2.37);
    wheel+=dt*(1.68+18*spin);
    top.rotation.x=-wheel; bottom.rotation.x=wheel;
    const f=Math.min(1,age/spec.interval);
    body.position.z=-.063*9.48*f*(1-f)**3;
    feed.position.y=.073*Math.sin(Math.PI*f);
    const load=f*f*(3-2*f);
    round.position.set(0,.085*(1-load),-.407+.229*load);
    round.rotation.x=load*2.9;
    round.updateMatrix();
    root.flash?.show(age);
    top.updateMatrix(); bottom.updateMatrix(); body.updateMatrix(); feed.updateMatrix(); pivot.updateMatrix();
  };
  return root;
}

const DEPLOYABLE_MODELS = { carrotMortar: mortar, gunTurret, pitcher };
export const supportDeployableModel = (look, spec, greybox = false) => DEPLOYABLE_MODELS[look](spec, greybox);
// A sentry's model to where it points: yaw (rad, about its mount), elevation (degrees).
export function aimDeployable(object, yaw, elevation) {
  if (object.aimPivot) {
    object.aimPivot.rotation.y = yaw;
    object.aimPivot.updateMatrix();
  }
  if (object.elevationPivot && elevation !== undefined) {
    object.elevationPivot.rotation.x = -elevation * Math.PI / 180;
    object.elevationPivot.updateMatrix();
  }
}
