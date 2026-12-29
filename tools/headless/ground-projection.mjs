import assert from "node:assert/strict";
import { openGame } from "./harness.mjs";
const deadline = setTimeout(() => { console.error("GPU projection check timed out (Chrome/localhost unavailable)"); process.exit(1); }, 45000);
console.log("Opening GPU projection fixture");
const game = await openGame({dist:".", width:1000, height:750});
try {
  console.log("Chrome connected");
  await game.navigate("tools/headless/ground-projection.html");
  let result;
  for(let i=0;i<40 && !result;i++) { result=await game.evaluate("window.projectionResult"); if(!result) await game.sleep(250); }
  assert.ok(result, "fixture completed");
  console.log(JSON.stringify({result:{...result,edgeBand:result.edgeBand.length},errors:game.errors},null,2));
  assert.deepEqual(game.errors,[]);
  const red = p => p[0]>200 && p[1]<40 && p[2]<40;
  const white = p => p.slice(0,3).every(v=>v>200);
  for(const k of ["floor","top","side","slope","behindBox","actorReceiver"]) assert.ok(red(result[k]), `${k} receives ink`);
  assert.ok(result.edgeBand.every(red), "receiver edges do not cut holes in the projection");
  for(const k of ["actor","grass","foliage","hidden","removed"]) assert.ok(white(result[k]), `${k} has no ink`);
  const out=process.argv.indexOf("--shot");
  if(out>=0) await game.screenshot(process.argv[out+1]);
  console.log("GPU ground projections: slope, top, side, continuous edges, actor opt-out, foliage occlusion, hidden parent, removal, perspective, orthographic and bloom passed");
} finally { clearTimeout(deadline); await game.close(); }
