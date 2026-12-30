import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { AmbientField } from "../../dist/js/view/game/ambient-field.js";

test("simultaneous breaches refresh only affected AO rows and match a full bake", t => {
  const doc = globalThis.document;
  globalThis.document = {createElement:()=>createCanvas(32,32)};
  t.after(()=>{ if(doc) globalThis.document=doc; else delete globalThis.document; });
  const floor = (x,z) => 2 + .003*x - .004*z;
  const wall = (x,z,w=7,d=2,angle=0) => ({
    kind:"wall",x,z,w,d,angle,minY:floor(x,z),maxY:floor(x,z)+3,
  });
  const map = {width:552,depth:414};
  const records = [wall(-7,-7),wall(-1,-5),wall(-7,-3,2,4),wall(254,13,8,3,.63),
    wall(2,1,7,4,.51),wall(-276,37,2,3),wall(0,207,12,5)];
  const world = {records, doors:[{entryRecord:wall(-5,-6,2,1)}], staticRevision:0,
    floorAt:(x,z)=>({y:floor(x,z)}), floorHeightAt:floor};
  const live = new AmbientField(map,world);
  t.after(()=>live.dispose());
  const working = live.field.open, gpu = live.values.slice(), {nx} = live.field;
  live.texture.onUpdate();
  for(const touched of [[0,1,3,5],[2,4,6]]) {
    for(const i of touched) records[i].disabled = true;
    world.staticRevision+=touched.length;
    live.refresh();
    assert.equal(live.field.open,working);
    const fresh = new AmbientField(map,world);
    const rows = live.texture.updateRanges;
    assert.ok(rows.length > 0 && rows.length < 120);
    for (const {start,count} of rows) {
      assert.ok(start % (nx*4) + count <= nx*4);
      gpu.set(live.values.subarray(start,start+count),start);
    }
    assert.ok(Buffer.from(gpu.buffer).equals(Buffer.from(fresh.values.buffer)));
    fresh.dispose();
    live.texture.clearUpdateRanges();
    live.refresh();
    assert.equal(live.texture.updateRanges.length,0);
  }
});
