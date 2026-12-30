import { gatesOf } from "../../dist/js/content/maps/mapgen/hd2/sites10.js";
import test from "node:test";
import assert from "node:assert/strict";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { hd2FieldDocument, hd2Map } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { OUTPOST_VARIANTS, TEMPLATES, rotateRows, SOLID, visitParts } from "../../dist/js/content/maps/mapgen/hd2/stamps.js";
import { Field, fieldFromDocument, walkGrid } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { stampParts } from "../../dist/js/content/maps/mapgen/hd2-field-parts.js";
import { clear } from "../../dist/js/content/maps/mapgen/field-checks.js";
import { patrolRegion } from "../../dist/js/rules/ai/spawn-placement.js";

test("outposts reserve their own footprint and approaches without manufacturing rocks", () => {
  assert.ok(!OUTPOST_VARIANTS.includes("outpost_fort"));
  for (const [name, stamp] of Object.entries(TEMPLATES)) {
    if (stamp.kind === "outpost" && !stamp.keep) {
      assert.ok(stamp.rows.every(r=>r.length===stamp.rows[0].length), name);
      assert.ok(stamp.floor && stamp.flat && stamp.grade, name);
      assert.match(stamp.rows.join(""), /[pVwq]/, name);
    }
    assert.doesNotMatch(stamp.rows.join(""), /[nr]/, name);
  }
  const map = hd2Map(3, { planet: "temperate", difficulty: 5, preview: false });
  assert.equal(map.stamps.filter(s => s.type === "outpost_fort").length, 1);
  const small = map.stamps.filter(s => OUTPOST_VARIANTS.includes(s.type));
  assert.equal(new Set(small.map(s => s.type)).size, small.length);
  for (const site of map.stamps.filter(s => s.role === "outpost")) {
    assert.ok(site.gates.length>=2 && site.gates.length<=3,site.type);
    assert.ok(map.stampId.includes(site.id),site.type);
  }
  const doc = hd2FieldDocument(3);
  assert.equal(doc.generator.seed, map.seed);
  const rocks = doc.entities.filter(e => e.look === "stones").flatMap(e => e.parts.filter(p => p[5]));
  assert.equal(rocks.length, map.props.filter(p => p.alive && p.kind === "rock" && p.blocker).length);
});

for (const [planet, difficulty] of [["temperate", 5], ["desert", 1], ["frozen", 10]]) {
  test(planet + ": only site guards start on the map and their beats fit the finished floor", () => {
    const doc = hd2FieldDocument(3, { planet, difficulty });
    const field = fieldFromDocument(doc), grid = walkGrid(field), reached = patrolRegion(rulesOf(doc).patrolWaves);
    const actors = field.of("enemySpawn"), posts = field.of("landmark");
    assert.ok(actors.length && actors.every(e => e.patrolArea));
    assert.ok(posts.every(p => p.siteKind !== "nest"));
    assert.deepEqual(doc.patrolWaves.posts, posts.map(({ x, z }) => ({ x, z })));
    for (const e of actors) {
      for (const [i, a] of e.patrol.entries()) {
        const b = e.patrol[(i + 1) % e.patrol.length], dx = b.x - a.x, dz = b.z - a.z;
        const n = Math.ceil(Math.hypot(dx, dz) * 4);
        assert.ok(n > 0);
        for (let k = 0; k <= n; k++) {
          const x = a.x + dx * k / n, z = a.z + dz * k / n;
          assert.ok(clear(grid, x, z) && reached({ x, z }), e.id);
          assert.ok(Math.hypot(x - doc.spawn.x, z - doc.spawn.z) > 36);
        }
      }
    }
  });
}

test("the fort and relay gate markings track the actual openings after rotation and reflection", () => {
  for (const [type, count] of [["objective", 3], ["objective_yard", 3], ["objective_shelf", 2],
    ["extract", 3], ["compound", 3], ["citadel", 3],
    ["motor_pool",3], ["outpost_fort",3], ["sentry",2], ["weighbridge",2],
    ["outpost_pump",2], ["outpost_watch",2], ["outpost_workshop",2], ["outpost_depot",2]]) {
    for (const mirror of [true, false]) for (let turn = 0; turn < 4; turn++) {
      const grid = rotateRows(TEMPLATES[type].rows, turn, mirror), h = grid.length, w = grid[0].length;
      const gates = gatesOf({ grid, w, h, x0: 0, y0: 0 });
      assert.equal(gates.length, count, type);
      for (const { x, y, dx, dy } of gates) {
        assert.equal(grid[Math.floor(y / 2)][Math.floor(x / 2)], "g");
        assert.ok(x + dx * 2 < 0 || x + dx * 2 >= w * 2 || y + dy * 2 < 0 || y + dy * 2 >= h * 2);
      }
      // The usable terminal always faces world +z.
      if (type.startsWith("objective")) {
        assert.equal(grid[8].slice(6, 9).join(""), "OOO");
        assert.equal(grid[9].slice(6, 9).join(""), "...");
      }
    }
  }
});

test("turning a post preserves each breakable bay, its footprint and the way out of the barracks", () => {
  for(const [type,t] of Object.entries(TEMPLATES)) {
    if(!t.grade && !t.wire) continue;
    let expected;
    for(const mirror of [false,true]) for(let quarter=0;quarter<(t.grade?4:1);quarter++){
      const grid=rotateRows(t.rows,quarter,mirror),h=grid.length,w=grid[0].length;
      const name=[type,quarter,mirror].join(" ");
      const s={type,grade:t.grade,wire:t.wire,quarter,mirror,grid,w,h,cx:300,cy:300,x0:300-w,y0:300-h};
      const covered=grid.map(row=>row.map(()=>null));
      visitParts(s,(ch,x,y,a,b)=>{
        for(let i=y;i<y+b;i++) for(let j=x;j<x+a;j++){
          assert.equal(covered[i][j],null,name);
          covered[i][j]=ch;
        }
      });
      assert.deepEqual(covered,grid.map(row=>row.map(ch=>SOLID.has(ch)?ch:null)),name);
      const field=new Field({id:"post",width:600,depth:600});
      stampParts(field,{stamps:[s]});
      const pieces=field.entities.map(b=>[b.look,b.w,b.d,b.room]);
      expected??=pieces;
      assert.deepEqual(pieces,expected,name);
      // Clear a 2.4 m wide service bay behind the checkpoint. Its
      // detached leaf can lie crosswise here without meeting wire.
      for(const b of field.entities) if(b.look==="booth"){
        const side=Math.abs(Math.sin(b.rotation))>.5, step=b.d/2+1.1;
        const x=b.x-step*Math.sin(b.rotation),z=b.z-step*Math.cos(b.rotation);
        for(const p of field.entities) if(p!==b && p.kind==="block"){
          const turn=Math.abs(Math.sin(p.rotation))>.5;
          const dx=Math.abs(p.x-x)-(turn?p.d:p.w)/2, dz=Math.abs(p.z-z)-(turn?p.w:p.d)/2;
          assert.ok(side ? dx>.81 || dz>1.2 : dz>.81 || dx>1.2,name+" door hits "+p.look);
        }
      }
      for(const b of field.entities) if(b.breakable?.door){
        const {u,v}=b.breakable.door, a=b.rotation;
        const x=b.x+u*Math.cos(a)+(v+1)*Math.sin(a), z=b.z-u*Math.sin(a)+(v+1)*Math.cos(a);
        assert.ok(":+.".includes(grid[Math.floor((z+h)/2)][Math.floor((x+w)/2)]),name);
      }
    }
  }
});

test("workshop pads stay level within the terraces and each marked or roadside post retains guards and cover", () => {
  const doc=hd2FieldDocument(930,{job:"press",faction:"machine"});
  const f=fieldFromDocument(doc), buildings=f.of("block");
  assert.equal(doc.generator.seed,930);
  const store=doc.mission.second;
  assert.ok(store.departure.length && store.warp);
  for (const {origin:o} of [doc.mission,store]) {
    const y=f.h(o.x,o.z);
    for (const part of buildings) {
      if (part.y!=null || !["fixture","market","press"].includes(part.look) ||
          Math.hypot(part.x-o.x,part.z-o.z)>27) continue;
      assert.equal(part.breakable,undefined);
      for (const u of [-1,1]) for (const v of [-1,1])
        assert.ok(Math.abs(f.h(part.x+u*part.w/2,part.z+v*part.d/2)-y)<.03,part.look);
    }
  }
  const posts=doc.patrolWaves.posts.filter(p=>!f.of("landmark").some(l=>l.type==="objective" && l.x===p.x && l.z===p.z));
  assert.equal(posts.length,5);
  for (const place of posts) {
    assert.ok(f.of("enemySpawn").some(e=>e.patrolArea?.x===place.x && e.patrolArea.z===place.z));
    assert.ok(buildings.some(b=>b.breakable && !b.wire && Math.hypot(b.x-place.x,b.z-place.z)<10));
  }
  const decks=buildings.filter(b=>b.look==="guardDeck"), watch=f.of("enemySpawn").filter(e=>e.watch);
  assert.equal(decks.length,5);
  assert.equal(watch.length,decks.length);
  for(const deck of decks) {
    assert.equal(watch.filter(e=>e.watch===deck.id && e.profile.unit==="trooper").length,1);
    assert.equal(deck.breakable.collapse,"building");
  }
  const fort=f.of("landmark").find(e=>e.siteKind==="fort");
  assert.ok(f.h(fort.x,fort.z-32)-f.h(fort.x,fort.z+32)>3);
});
