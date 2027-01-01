import { SpatialCandidates } from "../../engine/spatial-grid.js";
import { FIELD_JOBS } from "../../content/campaign/field-jobs.js";
import { CUE_SOUNDS, MACHINE_LOOPS } from "../../content/audio/cue-sounds.js";
import { AMBIENCE, FIELD_BED, landscapeMix } from "../../content/audio/mix.js";

// One diffuse layer per habitat, one moving source for the nearby stretch
// of river. Inspect the existing collision grid only after moving half a metre.
const samples = [];
for (const r of [2, 5, 10]) for (let i = 0; i < 8; i++)
  samples.push({ x: r * Math.cos(i * Math.PI / 4), z: r * Math.sin(i * Math.PI / 4), weight: 2 / r });

// Only exclude the long machine tracks owned by other jobs. Shared cues
// and interaction foley remain loaded. Unknown or lab maps get the full bank.
const tracks = new Map(FIELD_JOBS.map(({ id, work }) => [id, [
  ...work.runs.map(run => CUE_SOUNDS[run.cue]?.sample), CUE_SOUNDS[work.finishCue]?.sample,
  ...MACHINE_LOOPS[id] ?? [],
].filter(Boolean)]));
function unusedTracks(mission) {
  const a = tracks.get(mission?.job), b = tracks.get(mission?.second?.job);
  if (!a || !b) return null;
  const unused = new Set();
  for (const list of tracks.values()) for (const id of list) unused.add(id);
  for (const id of a) unused.delete(id);
  for (const id of b) unused.delete(id);
  return unused;
}

export class FieldAmbience {
  constructor(world, mission) {
    this.world = world;
    this.unusedTracks = unusedTracks(mission);
    // A walk-in shop on a field stamp has a real roof but no cutaway
    // rooms. Resolve the authored interior only once, for either job.
    this.rooms = [];
    for (const job of [mission, mission?.second]) {
      if (!job?.origin) continue;
      const r = FIELD_JOBS.find(row => row.id === job.job)?.site.interior;
      if (!r) continue;
      const x = job.origin.x + r.x, z = job.origin.z + r.z, y = world.floorHeightAt(x,z);
      this.rooms.push({ x, z, min: y - .25, max: y + r.h, dx: r.w / 2, dz: r.d / 2 });
    }
    this.near = new SpatialCandidates();
    this.bank = { x: 0, y: 0, z: 0 };
    this.tree = { x: 0, y: 0, z: 0 };
    this.level = {};
    this.loops = {};
    this.quietSince = {};
    this.next = 0;
    this.x = this.z = Infinity;
    this.call = null;
  }
  enclosed({ x, y, z }) {
    for (const r of this.rooms) {
      if (Math.abs(x-r.x) < r.dx && Math.abs(z-r.z) < r.dz && y >= r.min && y < r.max) return true;
    }
    return false;
  }
  sample(x, z) {
    this.x = x;
    this.z = z;
    this.revision = this.world.staticRevision;
    const near = this.near;
    near.clear();
    this.world.nearbyCells(x, z, 15, near);
    let cover = 0, nearest = 225;
    for (let i = 0; i < near.count; i++) {
      const r = near.items[i];
      if (r.disabled || r.kind !== "tree") continue;
      const d2 = (r.x - x) ** 2 + (r.z - z) ** 2;
      if (d2 >= 225) continue;
      cover += 1 - d2 / 225;
      if (d2 < nearest) {
        nearest = d2;
        this.tree.x = r.x;
        this.tree.y = r.maxY ?? this.world.floorHeightAt(r.x, r.z) + 4;
        this.tree.z = r.z;
      }
    }
    this.cover = Math.min(1, cover / 4);
    const surface = this.world.space.waterAt?.surfaceAt;
    let wet = 0, bx = 0, by = 0, bz = 0;
    if (surface) for (const p of samples) {
      const h = surface(x + p.x, z + p.z);
      if (h == null) continue;
      wet += p.weight;
      bx += p.x * p.weight;
      by += h * p.weight;
      bz += p.z * p.weight;
    }
    this.water = Math.min(1, wet / 6.4);
    if (wet) {
      this.bank.x = x + bx / wet;
      this.bank.y = by / wet;
      this.bank.z = z + bz / wet;
    }
  }
  update(audio) {
    const now = audio.context.currentTime;
    if (now < this.next || !audio.running()) return;
    this.next = now + .18;
    const { x, z } = audio.ear;
    if ((x - this.x) ** 2 + (z - this.z) ** 2 >= .25 || this.revision !== this.world.staticRevision)
      this.sample(x, z);
    const inside = audio.indoorAt?.(audio.ear);
    landscapeMix(this.level, this.cover, this.water, inside);
    for (const name in this.level) {
      let loop = this.loops[name];
      const level = this.level[name];
      const enabled = audio.ambientBus.gain.value > 0;
      if (level < .003 || !enabled) {
        if (loop) {
          // The nearest tree/patch can cross the sampling radius many
          // times on a trail. Fade first, resuming at the same phase.
          this.quietSince[name] ??= now;
          if (enabled && now - this.quietSince[name] < 1.25) loop.set(0, 1, .32);
          else { loop.stop(); this.loops[name] = null; }
        }
        continue;
      }
      this.quietSince[name] = null;
      const at = name === "creek" ? this.bank : null;
      if (!loop?.playing)
        loop = this.loops[name] = audio.sfx.loop(audio, name,
          { gain: .16, at, bus: audio.ambientBus, mix: FIELD_BED, fadeIn: 0, rolloff: .6 }, 0, audio.noiseRandom());
      else if (at) loop.place(at);
      loop?.set(level / .16, 1, .29);
    }
    this.call ??= now + 2.5 + 3 * audio.noiseRandom();
    if (now < this.call || now < audio.mix.bed.until + 2.4) return;
    this.call = now + 6 + audio.noiseRandom() * 10;
    if (!inside && this.cover > .23 && audio.ambientBus.gain.value)
      audio.sfx.play(audio, "birds", audio.voiceOptions(.086, this.tree, 0, 0, 0, audio.ambientBus,
        .9 + .17 * audio.noiseRandom(), AMBIENCE));
  }
}
