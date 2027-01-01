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
  until(()=>f.cast >= f.bite-CAST.nibble);
  interact();
  assert.ok(f.pull>=0 && !f.caught);
  until(()=>f.pull<0);
  f.kind=0;
  until(()=>f.cast >= f.bite+.08);
  input.buttons.add(0);
  interact();
  assert.ok(f.caught && FISH[f.kind]);
  until(()=>f.cast-f.pull>CAST.show);
  input.cancelButtons();
  const replica = guest.fill().players[0].fishing;
  assert.ok(replica.caught && replica.kind===f.kind);
  assert.equal(combat.active,gun);
  assert.equal(gun.instance.rounds,ammo);
  until(()=>f.pull<0);
  assert.ok(!f.caught && f.cast<.05);
  for (const kind of [1,2]) {
    f.kind=kind;
    until(()=>f.cast >= f.bite+.08);
    interact();
    assert.ok(f.hook>=0 && !f.caught);
    input.keys.add("KeyF");
    until(()=>f.stress>0);
    assert.ok(guest.fill().players[0].fishing.stress>0);
    // The player can see when to lift the finger. Holding straight
    // through the run loses the fish.
    until(()=>f.pull>=0);
    input.keys.delete("KeyF");
    assert.ok(!f.caught);
    until(()=>f.pull<0);
    f.kind=kind;
    until(()=>f.cast >= f.bite+.08);
    interact();
    let lettingGo=false, runs=0;
    until(()=>{
      if (f.pull>=0) return true;
      const release=fishingPrompt(f).includes("떼기");
      if (release && !lettingGo) runs++;
      lettingGo=release;
      if (release) input.keys.delete("KeyF"); else input.keys.add("KeyF");
      return false;
    });
    input.keys.delete("KeyF");
    assert.equal(runs,FIGHT[kind].runs.length);
    assert.ok(f.caught && guest.fill().players[0].fishing.caught);
    until(()=>f.pull<0);
  }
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
