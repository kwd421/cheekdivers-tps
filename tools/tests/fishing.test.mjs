import assert from "node:assert/strict";
import { test } from "node:test";
import { fieldDeepWater, fieldWater } from "../../dist/js/content/maps/map-field-rules.js";
import { WORLD_RECIPES } from "../../dist/js/content/maps/world-recipes.js";
import { decodeValue, encodeValue, constant } from "../../dist/js/engine/world/recipes.js";
import { CAST, FISH, FIGHT, PAIL } from "../../dist/js/content/anim/fishing.js";
import { fishingPrompt } from "../../dist/js/rules/simulation/fishing.js";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { dt, raid, types } from "./lib/field-raid.mjs";

test("a float stays on the water surface above a wading shelf, even after worker transfer", () => {
  const stream = fieldWater([{p:[[-9,4,0],[9,4,1]], w:6, deep:1.3}]);
  const water = fieldDeepWater(stream.deepLevelAt,constant(0),20,20,1);
  const blobs = [], moved = decodeValue(encodeValue(water,blobs),blobs,WORLD_RECIPES);
  for (const at of [water,moved]) {
    assert.equal(at(0,4),false);
    assert.equal(at.surfaceAt(0,4,.21),.5);
    assert.equal(at.surfaceAt(0,4,.6),undefined);
    assert.equal(at.surfaceAt(0,0),undefined);
  }
});

test("shore interaction, false bite, strike, catch, recast, damage and release reach both players", async t => {
  const sim = await raid(t,{id:"shoulder-random",players:[{},{}],height:(_x,z)=>z<1 ? 0 : -2});
  const { player, input, combat } = sim.playerStates[0];
  input.active = true;
  input.camera = {yaw:Math.PI};
  const guest = new WorkerViewState(sim,1,true);
  const step = () => sim.step(dt);
  const interact = () => { input.pressed.add("KeyF"); return step(); };
  for (let i=0; i<60; i++) step();
  interact();
  assert.ok(!player.fishing);
  const w = fieldWater([{p:[[-12,5,-.25],[12,5,-.25]], w:6, deep:1.3}]);
  sim.query.space.waterAt = fieldDeepWater(w.deepLevelAt,sim.query.space.height,300,300,1);
  const marker = types(step(),"game.interactions").some(e=>e.marks.some(m=>m.label==="낚시하기"));
  assert.ok(marker);
  const gun = combat.active, ammo = gun.instance.rounds;
  input.keys.add("KeyW");
  interact();
  for(let i=0; i<9; i++) step();
  input.keys.delete("KeyW");
  const f = player.fishing;
  assert.equal(f.level,-.25);
  const until = test => { for(let i=0;i<12/dt && !test();i++) step(); assert.ok(test()); };
  const click = () => { input.singleFire = true; return step(); };
  until(()=>f.age>=2);
  assert.ok(f.cast<0 && fishingPrompt(f).includes("던지기"));
  input.camera.yaw += .2;
  input.camera.elevation=.05;
  step();
  assert.ok(f.turn>.19 && f.d>5);
  input.camera.elevation=.28;
  step();
  assert.ok(f.d<4);
  click();
  const cast = [f.d, f.turn];
  input.camera.yaw -= .2;
  until(()=>f.cast>=f.splash+.31);
  assert.deepEqual([f.d, f.turn],cast);
  interact();  // false strike
  assert.ok(f.pull>=0 && f.hook<0 && !f.caught);
  until(()=>f.cast<0);
  interact();
  f.flee=true;
  const first=f.kind;
  until(()=>!f.flee);
  assert.ok(f.kind!==first && f.pull<0 && f.hook<0);
  until(()=>f.cast>=f.bite+.08);
  input.buttons.add(0);
  click();
  until(()=>f.cast-f.hook>.7);
  assert.equal(f.wound,0); // held button isn't repeated
  input.cancelButtons();
  until(()=>f.pull>=0); // unopposed escape
  assert.ok(!f.caught && f.hook>=0);
  until(()=>f.cast<0);
  interact();
  f.kind=2;
  f.flee=false;
  until(()=>f.cast>=f.bite+.08);
  click();
  until(()=>f.cast-f.hook>=f.tempo);
  click();
  assert.ok(guest.fill().players[0].fishing.stress>.52);
  until(()=>f.cast-f.lastTap>.16);
  click();
  assert.ok(!f.caught && f.pull>=0 && f.stress>=1);
  until(()=>f.cast-f.pull>.45);
  assert.ok(guest.fill().players[0].fishing.hook>=0);
  until(()=>f.cast<0);
  for (let kind=0; kind<FISH.length; kind++) {
    interact();
    f.kind=kind;
    f.flee=false;
    until(()=>f.cast>=f.bite+.08);
    interact();
    assert.ok(f.hook>=0 && !f.caught);
    let lettingGo=false, runs=0;
    until(()=>{
      if (f.pull>=0) return true;
      const release=fishingPrompt(f).includes("힘 빼기");
      if (release && !lettingGo) runs++;
      lettingGo=release;
      if (!release && f.cast-f.lastTap>.258) input.pressed.add("KeyF");
      return false;
    });
    assert.ok(f.caught && guest.fill().players[0].fishing.caught);
    assert.equal(f.wound,FIGHT[kind].turns);
    assert.equal(runs,FIGHT[kind].runs.length);
    until(()=>f.cast-f.pull>CAST.show);
    assert.ok(fishingPrompt(f).includes(FISH[kind]));
    until(()=>f.cast<0);
  }
  assert.equal(combat.active,gun);
  assert.equal(gun.instance.rounds,ammo);
  combat.vitals.health--;
  step();
  assert.equal(guest.fill().players[0].fishing,null);
  // A little inlet around one chair leg. The rod can reach open water,
  // but the original tackle position would put the case in the inlet.
  const water = sim.query.space.waterAt, at = water.surfaceAt;
  water.surfaceAt = (x,z,depth) => z > player.position.z+.12 && Math.abs(x-player.position.x)>.3
    ? -.01 : at(x,z,depth);
  interact();
  assert.ok(player.fishing);
  const site = PAIL.layouts[guest.fill().players[0].fishing.kit];
  assert.equal(site,PAIL.layouts[player.fishing.kit]);
  for (const [x,z] of [[site.x,site.z],[site.boxX,site.boxZ]]) {
    assert.equal(water.surfaceAt(player.position.x+x,player.position.z+z),undefined);
  }
  input.keys.add("KeyS");
  step();
  assert.ok(!player.fishing && !player.operating);
});
