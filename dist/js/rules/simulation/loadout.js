
// What a player takes on a sortie of a game with its own kit (content/games):
// { primary, sidearm, grenade, calls: up to kit.callSlots kinds or null,
// faction, ready, optional player look }. The co-op room carries it as a short code
// (server/signal/rooms.mjs `pick`): a digit for each item, one character
// per call, then ready, faction and optionally the selected job. Only an alternate look adds its ID.
// 9 is an empty call slot. Old saves have no suffix and use the first look.
const SLOTS = ["primary", "sidearm", "grenade"];
const listOf = { primary: "primaries", sidearm: "sidearms", grenade: "grenades" };
const EMPTY = "9", CALL_KEYS = "012345678abcdefghijklmnopqrstuvwxyz";
const CODE = /^\d{3}-[0-9a-z]{1,8}-[01]\d\d?(?:-[a-z][a-z0-9_]{0,23})?$/;

export const defaultLoadout = kit => ({
  primary: kit.primaries[0], sidearm: kit.sidearms[0], grenade: kit.grenades[0],
  calls: Array.from({ length: kit.callSlots }, (_, i) => kit.calls[i] ?? null),
  faction: kit.factions[0].id, ready: false,
  ...(kit.jobs && { job: kit.jobs[0].id }),
  ...(kit.players && { player: kit.players[0].id }),
});
export const choicesFor = (kit, slot) => kit[listOf[slot] ?? "calls"];

export function encodeLoadout(kit, loadout) {
  const gear = SLOTS.map(slot => kit[listOf[slot]].indexOf(loadout[slot])).join("");
  const calls = loadout.calls.map(kind => kind === null ? EMPTY : CALL_KEYS[kit.calls.indexOf(kind)]).join("");
  const look = kit.players?.find(p => p.id === loadout.player);
  const extra = look && look !== kit.players[0] ? "-" + look.id : "";
  const job = loadout.job && kit.jobs ? kit.jobs.findIndex(j => j.id === loadout.job) : "";
  return `${gear}-${calls}-${Number(loadout.ready)}${kit.factions.findIndex(f => f.id === loadout.faction)}${job}${extra}`;
}
// null: not a code this kit can read (another version's, or made up).
export function decodeLoadout(kit, code) {
  if (typeof code !== "string" || code.length > 40 || !CODE.test(code)) return null;
  const [gear, picked, tail, player] = code.split("-"), loadout = {};
  if (tail.length === 3) {
    const job = kit.jobs?.[tail[2]];
    if (!job) return null;
    loadout.job = job.id;
  }
  // Preserve every other pick when an earlier save or an invited peer names a retired look.
  const look = player && kit.players?.find(p => p.id === player);
  if (player && !look) return null;
  if (kit.players) loadout.player = look && !look.retired ? look.id : kit.players[0].id;
  for (const [i, slot] of SLOTS.entries()) {
    loadout[slot] = kit[listOf[slot]][gear[i]];
    if (!loadout[slot]) return null;
  }
  if (picked.length !== kit.callSlots) return null;
  loadout.calls = [...picked].map(key => key === EMPTY ? null : kit.calls[CALL_KEYS.indexOf(key)]);
  const set = loadout.calls.filter(Boolean), faction = kit.factions[tail[1]];
  if (loadout.calls.includes(undefined) || new Set(set).size !== set.length || !faction) return null;
  return { ...loadout, faction: faction.id, ready: tail[0] === "1" };
}
// A call is taken once: picked again it moves to the new slot.
export function withCall(loadout, index, kind) {
  const calls = loadout.calls.slice(), from = calls.indexOf(kind);
  if (kind !== null && from >= 0) calls[from] = calls[index];
  calls[index] = kind;
  return { ...loadout, calls };
}

// A gun's field row as the ready room shows it: [name, value, share of the best].
const STATS = [
  ["피해", r => r.damage * (r.pellets ?? 1), r => r.pellets ? `${r.damage}×${r.pellets}` : `${r.damage}`],
  ["연사", r => 60 / r.cycle, r => `${Math.round(60 / r.cycle)}`],
  ["탄창", r => r.capacity, r => `${r.capacity}`],
  ["예비탄", r => r.maxReserve, r => `${r.packRounds}/${r.maxReserve}`],
  ["재장전", r => 1 / r.reload, r => `${r.reload}s`],
  ["사거리", r => r.range, r => `${Math.round(r.range * 10) / 10}m`],
];
// The reach is the game's (rules gunView.range: the player's guns fly that much farther).
export function gunStats(game, kind) {
  const far = game.rules.gunView?.range ?? 1, shown = k => game.rules.weaponRules.guns[k] && { ...game.rules.weaponRules.guns[k], range: game.rules.weaponRules.guns[k].range * far };
  const all = [...game.kit.primaries, ...game.kit.sidearms].map(shown).filter(Boolean), gun = shown(kind);
  return STATS.map(([name, value, text]) => ({ name, text: text(gun),
    share: value(gun) / Math.max(...all.map(value)) }));
}
