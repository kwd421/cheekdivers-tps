// node --import ./tools/tests/register-assets.mjs tools/porting/export-audio.mjs --out <empty folder>
// Offline handoff. Library assets remain references into dist. Stand-alone
// synthesis recipes and underlays ship as rendered, mono PCM alongside the JSON.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { SFX, SFX_VARIANTS, SFX_LIMITS, SORTIE_CLIPS } from "../../dist/js/content/audio/sfx-sounds.js";
import { CUE_SOUNDS, MACHINE_LOOPS } from "../../dist/js/content/audio/cue-sounds.js";
import { GUN_SOUNDS, shotGroup } from "../../dist/js/content/audio/gun-sounds.js";
import { HIT_SOUNDS } from "../../dist/js/content/audio/hit-sounds.js";
import { ACTOR_HUMS } from "../../dist/js/content/audio/actor-hums.js";
import { VEHICLE_SOUNDS } from "../../dist/js/content/audio/vehicle-sounds.js";
import { VOICE_MEDIA } from "../../dist/js/content/media.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { SFX_LOOPS } from "../../dist/js/view/audio/sfx-sounds.js";
import * as mix from "../../dist/js/content/audio/mix.js";
import { inverseShare, wallCutoff, airCutoff } from "../../dist/js/engine/audio/acoustics.js";
import { OUTPUT } from "../../dist/js/engine/audio/output-mix.js";
import { VOICES, LAYERS_PER_VOICE } from "../../dist/js/engine/audio/voice-pool.js";
import { LISTENER_GLIDE } from "../../dist/js/engine/audio/listener.js";

const rate = 48000;
const root = fileURLToPath(new URL("../../dist/", import.meta.url));
function wav(samples) {
  const bytes = Buffer.alloc(44 + 2*samples.length);
  bytes.write("RIFF"); bytes.writeUInt32LE(bytes.length - 8,4); bytes.write("WAVEfmt ",8);
  bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(rate,24); bytes.writeUInt32LE(2*rate,28);
  bytes.writeUInt16LE(2,32); bytes.writeUInt16LE(16,34);
  bytes.write("data",36); bytes.writeUInt32LE(bytes.length-44,40);
  for (let i=0;i<samples.length;i++) {
    const x = samples[i];
    if (!Number.isFinite(x)) throw Error("Invalid synthesizer output");
    bytes.writeInt16LE(Math.round(32767 * Math.min(1,Math.max(-1,x))), 44+2*i);
  }
  return bytes;
}

export function exportAudio(out) {
  fs.mkdirSync(out,{recursive:true});
  if (fs.readdirSync(out).length) throw Error("Choose an empty output directory");
  const recipes = new Map(), groups = new Map();
  function source(file, key) {
    if (typeof file === "function") {
      if (!recipes.has(file)) {
        const name = key.replace(/[^a-z0-9_-]/gi,"_")+".wav";
        fs.writeFileSync(path.join(out,name),wav(file(rate)),{flag:"wx"});
        recipes.set(file,name);
      }
      return recipes.get(file);
    }
    const actual = fileURLToPath(file);
    const rel = path.relative(root,actual).split(path.sep).join("/");
    if (!rel.startsWith("assets/") || !fs.statSync(actual).isFile()) throw Error(rel);
    return rel;
  }
  function bank(entries, id) {
    const result = {};
    for (const [name,set] of Object.entries(entries)) result[name] = set.map((entry,i)=>{
      const tag = id+"-"+name+"-"+(i+1);
      const {url,under,...meta} = entry.url ? entry : {url:entry};
      return {file:source(url,tag), ...meta, ...(under && {under:source(under, tag+"-under")})};
    });
    return result;
  }
  const banks = {sfx:bank(SFX,"sfx"),gun:bank(GUN_SOUNDS,"gun"),hit:bank(HIT_SOUNDS,"hit"),
    deck:bank(SORTIE_CLIPS,"deck"),line:bank(VOICE_MEDIA.lines,"line")};
  for (const [key,cue] of Object.entries(CUE_SOUNDS))
    if (cue.bank && !banks[cue.bank]?.[cue.sample]) throw Error("Missing sample for "+key);
  const limits = {};
  // A shared object identifies an energy budget at runtime. Preserve that
  // grouping even in engines that load identical JSON rows by value.
  for (const [key,{mix:shared,...limit}] of Object.entries(SFX_LIMITS)) {
    if (shared && !groups.has(shared)) groups.set(shared,key);
    limits[key] = shared ? {...limit,mix:shared,group:groups.get(shared)} : limit;
  }
  const shotGroups = {};
  for (const key of Object.keys(GUN_SOUNDS)) {
    const set = shotGroup(key);
    if (!/:(in|out)$/.test(key)) continue;
    if (!groups.has(set)) groups.set(set,key);
    shotGroups[key] = groups.get(set);
  }
  const listener = SHOULDER_GAME.rules.listening;
  const {landscapeMix, ...levels} = mix;
  const probes = {
    distance: [0,6,10,25,50,100,160].map(m=>({m,gain:inverseShare(m,listener.near,listener.rolloff),
      cutoffHz:airCutoff(m,listener.near,0)})),
    obstacle: [1,.93,.57,.18].map(energy=>({energy,gain:Math.sqrt(energy),cutoffHz:wallCutoff(energy)})),
    habitats: [[0,0,false],[1,0,false],[1,1,false],[1,1,true]].map(([trees,water,inside])=>{
      const gains = {};
      landscapeMix(gains,trees,water,inside);
      return {trees,water,inside,gains};
    }),
  };
  const motors = {};
  for (const [id,{music,...rest}] of Object.entries(VEHICLE_SOUNDS))
    motors[id] = music && SFX[music.sample] ? { ...rest, music } : rest;
  const data = {version:1, units:{distance:"m",time:"s",frequency:"Hz",gain:"linear"},
    listener,glide:LISTENER_GLIDE,voices:VOICES,layers:LAYERS_PER_VOICE,output:OUTPUT,levels,lineGain:VOICE_MEDIA.level,
    banks,cues:CUE_SOUNDS,limits,shotGroups,loops:[...SFX_LOOPS],variants:SFX_VARIANTS,
    motors,machines:MACHINE_LOOPS,hums:ACTOR_HUMS,probes};
  const json = JSON.stringify(data,(k,v)=>{
    if (typeof v==="function" || typeof v==="number" && !Number.isFinite(v)) throw Error("Invalid field "+k);
    return v;
  },2);
  fs.writeFileSync(path.join(out,"audio.json"),json+"\n");
  return {cues:Object.keys(data.cues).length, clips:Object.values(banks).reduce((n,b)=>n+Object.keys(b).length,0),
    generated:recipes.size};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {values:{out}} = parseArgs({options:{out:{type:"string"}}});
  if (!out) throw Error("--out <empty folder> required");
  console.log(exportAudio(out));
}
