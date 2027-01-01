import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { exportAudio } from "../porting/export-audio.mjs";
import { PlayerHearing } from "../../dist/js/ui/game/player-hearing.js";
import { FIELD_JOBS } from "../../dist/js/content/campaign/field-jobs.js";
import { CUE_SOUNDS, MACHINE_LOOPS } from "../../dist/js/content/audio/cue-sounds.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { airCutoff, inverseShare, wallCutoff } from "../../dist/js/engine/audio/acoustics.js";
import { OutputMix } from "../../dist/js/engine/audio/output-mix.js";
import { createSampleBank } from "../../dist/js/engine/audio/sample-bank.js";
import { placeListener } from "../../dist/js/engine/audio/listener.js";
import { WARNING, SPEECH, IMPACT, GUN_MIX } from "../../dist/js/content/audio/mix.js";
import { FieldAmbience } from "../../dist/js/view/audio/field-ambience.js";
import { ShotMix, GUN_SOUNDS } from "../../dist/js/view/audio/gun-sounds.js";
import { WorldAudio } from "../../dist/js/view/audio/world-audio.js";

test("air and obstacles narrow bandwidth without undoing source EQ or double attenuation", () => {
  assert.equal(inverseShare(1, 3, .67), 1);
  assert.equal(inverseShare(6, 3), .5);
  assert.equal(airCutoff(1, 3, 6900), 6900);
  assert.equal(wallCutoff(1), 0);
  const wall = wallCutoff(.57);
  assert.ok(wallCutoff(.18) < wall && wall < airCutoff(20, 2, 11000));
  assert.ok(airCutoff(100, 2, 11000) < wall);
  assert.equal(airCutoff(100, 2, 1100), 1100);
});

test("stationary listener writes nothing after its first orientation", () => {
  const params = [];
  const listener = new Proxy({}, {get: (_,key) => ({ setTargetAtTime: value => params.push([key, value]) })});
  const context = { listener, currentTime: 0 };
  const p = { x:4, y:1.4, z:5 }, frame = { world: {elements:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]} };
  const ear = placeListener(context,p,frame);
  for (let i=0;i<144;i++) placeListener(context,p,frame,ear);
  assert.equal(params.length, 9);
  p.z = 6;
  placeListener(context,p,frame,ear);
  assert.deepEqual(params.slice(9), [["positionZ",6]]);
});

test("overlapping warnings extend one envelope and respect the user's effect and ambience sliders", () => {
  const c = {};
  const target = () => ({
    value: 1, calls: [],
    setTargetAtTime(level, at) { this.calls.push([level,at]); },
    cancelScheduledValues(t) { this.calls = this.calls.filter(([,at]) => at < t); },
  });
  c.createGain = c.createWaveShaper = c.createConvolver = c.createDynamicsCompressor = () =>
    ({context:c, gain:target(), threshold:{}, knee:{}, ratio:{}, attack:{}, release:{}, connect(b) {return b;}});
  const m = new OutputMix(c);
  const levels = { master:.75, feedback:.6, effects:0, ambient:0 };
  m.volume(levels);
  m.accent(WARNING,0,1);
  assert.equal(m.focusBus.gain.value,0);
  assert.equal(m.world.until,0);
  m.volume({...levels, effects:.5});
  m.accent(WARNING,.1,.001);
  assert.equal(m.world.until,0);
  m.accent(IMPACT,.2,.4);
  assert.equal(m.world.until,0);
  m.accent(WARNING,.25,.45);
  m.accent(SPEECH,.28,.4);
  assert.equal(m.world.floor, WARNING.world);
  assert.equal(m.world.until,.28 + SPEECH.hold);
  assert.equal(m.bed.floor,WARNING.bed);
  assert.equal(m.ambientBus.gain.value,0);
  assert.equal(m.focusBus.gain.value,.5);
  assert.equal(m.feedbackBus.gain.value,.6);
  assert.deepEqual(m.world.gain.calls.filter(([x])=>x===1),[[1,m.world.until]]);
});

test("inaudible and rejected warnings cannot silence a nearby source", () => {
  const ranks = [], accents = [], audio = Object.assign(Object.create(WorldAudio.prototype), {
    context:{currentTime:42}, heard:at=>1/at.x,
    voices:{take(o,t,rank) {ranks.push(rank);return o.busy ? null : {};},sink:{}},
    mix:{accent(data,t,gain){if(gain>=data.threshold) accents.push(t);}},
  });
  for (const [x,busy] of [[60,false],[2,true],[3,false]]) audio.voice({at:{x}, gain:.3, mix:WARNING,busy});
  assert.deepEqual(ranks, [0, WARNING.rank, WARNING.rank]);
  assert.deepEqual(accents,[42]);
});

test("forest, stream, interior and a felled tree use the field grid only on displacement or invalidation", () => {
  let queries = 0, stopped = 0;
  const levels = {}, tree = {x:1,z:0,maxY:6,kind:"tree"};
  const world = {floorHeightAt:()=>0, staticRevision:0, space:{waterAt:{surfaceAt:x=>x>1?0:null}},
    nearbyCells(x,z,r,out) {queries++;out.add(tree);}};
  const env = new FieldAmbience(world, {job:"other", second:{job:"eldmart", origin:{x:80,z:-2}}});
  const sfx = {loop(a,name,opts) {
    assert.ok(opts.mix.rank > 0 && opts.mix.rank < 1, "keep the bed under weapon fire and below direct feedback");
    return {playing:true,place(){},set(level){levels[name]=level;},stop(){stopped++;delete levels[name];}};
  }};
  const a = {context:{currentTime:0},running:()=>true, ear:{x:0,y:1.4,z:0},ambientBus:{gain:{value:1}},
    sfx,noiseRandom:()=>.5,indoorAt:p=>env.enclosed(p)};
  env.update(a);
  assert.deepEqual(Object.keys(levels).sort(),["canopy","creek","fieldAir"]);
  assert.ok(env.bank.x>0);
  a.context.currentTime=.4;
  env.update(a);
  assert.equal(queries,1);
  tree.disabled=true;world.staticRevision++;
  a.context.currentTime=.7;
  env.update(a);
  assert.equal(queries,2);
  assert.equal(stopped,0);
  assert.equal(levels.canopy,0, "a disappearing tree fades instead of cutting the bed");
  const open = levels.fieldAir;
  a.ear.x=80;
  a.context.currentTime=1;
  env.update(a);
  assert.ok(levels.fieldAir < open / 2 && !env.enclosed({...a.ear,y:8}));
  a.ear.x=0;
  tree.disabled=false;
  a.context.currentTime=1.3;
  env.update(a);
  assert.ok(levels.canopy>0 && !stopped, "returning to the forest resumes the same bed");
  tree.disabled=true;
  world.staticRevision++;
  a.context.currentTime=1.6;
  env.update(a);
  a.context.currentTime=3.1;
  env.update(a);
  assert.equal(stopped,1, "an inaudible layer releases its voice");
  a.ambientBus.gain.value=0;
  a.context.currentTime=3.5;
  env.update(a);
  assert.deepEqual(levels,{});
});

test("one decode, late join offset, no restarts in sync, no stopping an unrelated replacement", async t => {
  let decodes=0, fades=0;
  const seeks=[], point={x:5,y:1,z:4};
  t.mock.method(globalThis,"fetch",async()=>({arrayBuffer:async()=>({duration:30})}));
  const bank=createSampleBank({motor:["a"], motorB:["a"]});
  const context = {currentTime:8,decodeAudioData:async x=>{decodes++;return x;}};
  const voice={order:1,until:38,nextTone:10,input:{gain:{setValueAtTime(){},linearRampToValueAtTime(){}}},
    place(p){assert.equal(p,point);},level:.3,fadeOut(){fades++;}};
  const audio={context,heard:()=>.5,running:()=>true,playSample(buffer,o,t,offset){seeks.push(offset);return voice;}};
  const opts = {at:point};
  assert.equal(bank.follow(audio,"motor",opts,4),null);
  await bank.preload(audio);
  assert.equal(decodes,1);
  let take=bank.follow(audio,"motor",opts,5.25);
  context.currentTime=11;
  assert.equal(bank.follow(audio,"motor",opts,8.23,take),take);
  assert.equal(voice.audible,.15);
  take=bank.follow(audio,"motor",opts,11,take);
  assert.equal(fades,1);
  voice.order++;
  take.stop();
  assert.equal(fades,1);
  assert.equal(take.playing,false);
  assert.equal(bank.follow(audio,"motor",opts,30,take),null);
  assert.deepEqual(seeks,[5.25,11]);
});

test("hearing reuses only a stationary shooter's path until movement, scenery change or expiry", () => {
  const point={x:5,y:1,z:3}, source={}, ear={x:10,y:2,z:0}, context={currentTime:1};
  const audio={ear,context}, world={staticRevision:1};
  let calls=0;
  new PlayerHearing({root:{position:ear}}, null, {world,soundTransmission(from,to){
    assert.equal(from,point);assert.equal(to,ear);
    return ++calls/10;
  }}, audio, false);
  const testPath=expected=>assert.equal(audio.transmission(point,source),expected/10);
  testPath(1);
  context.currentTime+=.1;
  testPath(1);
  world.staticRevision++;
  testPath(2);
  point.x+=.3;
  testPath(3);
  ear.z+=.4;
  testPath(4);
  assert.equal(audio.transmission(point,{}),.5);
  testPath(4);
  context.currentTime+=.16;
  testPath(6);
  assert.equal(audio.transmission(point),.7);
  assert.equal(audio.transmission(point),.8);
});

test("the selected pair of missions keeps all its takes and loops, including the second site", async t => {
  for (const {id:job,partner} of FIELD_JOBS) {
    const {unusedTracks} = new FieldAmbience({}, {job,second:{job:partner}});
    assert.ok(unusedTracks?.size>0);
    for (const {id,work} of FIELD_JOBS) {
      const active = job===id || partner===id;
      for (const cue of [work.finishCue,...work.runs.map(r=>r.cue)])
        assert.equal(!unusedTracks.has(CUE_SOUNDS[cue].sample),active,id+" "+cue);
      for (const name of MACHINE_LOOPS[id]??[]) assert.equal(!unusedTracks.has(name),active);
    }
  }
  assert.equal(new FieldAmbience({}, {job:"other"}).unusedTracks,null);
  const requested=[];
  t.mock.method(globalThis,"fetch",async file=>{requested.push(file);return {arrayBuffer:async()=>({duration:2})};});
  const audio={context:{decodeAudioData:async x=>x},running:()=>true};
  const bank=createSampleBank({press:["press"], workModem:["modem"]});
  const pair=new FieldAmbience({}, {job:"statue",second:{job:"press"}});
  await bank.preload(audio,pair.unusedTracks);
  assert.deepEqual(requested,["press"]);
  assert.equal(bank.play(audio,"workModem"),false);
  assert.equal(bank.follow(audio,"workModem",{},1),null);
});

test("the migration package resolves every clip, preserves mix budgets and bakes independent 48 kHz PCM", t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"audio-export-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const stats=exportAudio(dir), text=fs.readFileSync(path.join(dir,"audio.json"),"utf8");
  assert.doesNotMatch(text,/file:\/\/|\/Users\/|\/home\//);
  const {banks,loops,limits,probes,shotGroups,levels}=JSON.parse(text);
  assert.equal(shotGroups["smg:out"],shotGroups["carbine:out"]);
  assert.notEqual(shotGroups["smg:in"],shotGroups["smg:out"]);
  assert.equal(shotGroups["slingshot:out"],shotGroups["slingshot:in"]);
  assert.deepEqual(Object.keys(shotGroups), Object.keys(banks.gun).filter(k=>/:(in|out)$/.test(k)));
  assert.deepEqual(levels.GUN_MIX, GUN_MIX);
  for (const key of loops) assert.ok(banks.sfx[key],key);
  assert.ok(limits.blast.group && Object.values(limits).some(x=>x!==limits.blast && x.group===limits.blast.group));
  const names=new Set();
  for (const bank of Object.values(banks)) for(const clips of Object.values(bank)) for(const clip of clips)
    for (const file of [clip.file,clip.under]) {
      if (!file || file.startsWith("assets/")) continue;
      const b=fs.readFileSync(path.join(dir,file));
      assert.equal(b.toString("ascii",0,4),"RIFF");
      assert.equal(b.readUInt32LE(24),48000);
      assert.equal(b.readUInt32LE(40),b.length-44);
      names.add(file);
    }
  assert.equal(names.size,stats.generated);
  assert.ok(names.size>0);
  assert.equal(probes.obstacle.find(p=>p.energy===.57).gain,Math.sqrt(.57));
  assert.throws(()=>exportAudio(dir),/empty output/);
});

test("shared takes load once and keep the right onset at both native and device rate", async t => {
  const buffer = (channels, length, sampleRate) => {
    const data = new Float32Array(length);
    return { numberOfChannels:channels, length, sampleRate, getChannelData:()=>data,
      copyToChannel:values=>data.set(values) };
  };
  const fetch = t.mock.method(globalThis, "fetch", async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }));
  let decoded=0;
  const context = {currentTime:0, sampleRate:48000, createBuffer:buffer,
    async decodeAudioData(){
      ++decoded;
      const sheet=buffer(1,32000,32000);
      sheet.getChannelData(0)[16000+320]=.5;
      return sheet;
    }};
  const delivered = [];
  const audio = { context, running: () => true, playSample(clip, _, delay, offset) {
    assert.equal(offset, 0);
    delivered.push(clip);
  } };
  const bank = createSampleBank({cut:[{url:"take",offset:.5,duration:.25}], whole:["take"]},
    null,null,{cut:[[["cut",1,1,.01]]]});
  await bank.preload(audio);
  bank.play(audio,"cut");
  bank.play(audio,"cut",{variant:1});
  bank.play(audio,"whole");
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(decoded,1);
  assert.equal(delivered[2].length,32000);
  assert.equal(delivered[0].getChannelData(0)[320],.5);
  assert.equal(delivered[0].length,8000);
  assert.equal(delivered[1].sampleRate,48000);
  assert.equal(delivered[1].length,12480);
  assert.ok(Math.abs(delivered[1].getChannelData(0)[960]-.5) < .0001);
});

test("skip only redundant gunshot rays, retaining covered and opposite bearings", t => {
  const sent = [], mix = new ShotMix();
  let queries = 0;
  const audio = {
    ear: { x: 0, y: 0, z: 0 }, listening: {}, context: { currentTime: 1 },
    heard: () => 1, noiseRandom: () => .5,
    transmission(at, source) { queries++; return source.through; }
  };
  t.mock.method(GUN_SOUNDS, "play", (_, key, opts) => { sent.push(opts); return true; });
  const shoot = (gain, z, through) => mix.play(audio, "carbine:out",
    { gain, at: { x: 0, y: 0, z }, cutoff: 7000 }, { through });
  shoot(.5, 5, 1);
  shoot(.4, 5, .18); // quieter even with a clear path
  assert.deepEqual([queries, sent.length], [1, 1]);
  shoot(1, 5, .18); // louder only until the wall is accounted for
  assert.deepEqual([queries, sent.length], [2, 1]);
  shoot(1, 5, 1);
  shoot(.5, -5, .18);
  assert.deepEqual([queries, sent.length], [4, 3]);
  assert.equal(sent[2].cutoff, wallCutoff(.18));
  audio.listening = null;
  shoot(.5, 5, .18);
  assert.equal(sent[3].gain, .5 * Math.sqrt(.18));
  assert.equal(sent[3].cutoff, wallCutoff(.18));
});
