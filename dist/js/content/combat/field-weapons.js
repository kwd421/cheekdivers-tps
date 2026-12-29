// Procedural field HD1 base rows. Magazine capacity excludes the chamber.
// https://helldivers.wiki.gg/wiki/Helldivers_1:P-2_Peacemaker
const peacemaker = { damage: 60, cycle: 60 / 1000, capacity: 12, reload: 1, tacticalReload: .5,
  chamber: true, range: 20, scatter: { base: 0, max: 10, grow: 1 }, packRounds: 48, maxReserve: 72 };
// https://helldivers.wiki.gg/wiki/Helldivers_1:P-6_Gunslinger
const gunslinger = { damage: 400, armorPiercing: true, cycle: 60 / 500, capacity: 6, reload: 2.5,
  chamber: false, range: 20, scatter: { base: 0, max: 3, grow: 1 }, packRounds: 24, maxReserve: 48 };

export const FIELD_WEAPON_RULES = {
  guns: {
    pistol: peacemaker, tt33: peacemaker,
    pm: gunslinger, coltCobra: gunslinger,
    // https://helldivers.wiki.gg/wiki/Helldivers_1:SMG-45_Defender
    smg: { damage: 60, cycle: 60 / 500, capacity: 50, chamber: true, reload: 1.5, tacticalReload: 1,
      range: 13, scatter: { base: .5, max: 4, grow: .23 }, packRounds: 400, maxReserve: 800 },
    // https://helldivers.wiki.gg/wiki/Helldivers_1:AR-19_Liberator
    carbine: { damage: 75, cycle: 60 / 650, capacity: 30, chamber: true, reload: 2.5, tacticalReload: 1.25,
      range: 30, scatter: { base: 0, max: 15, grow: 1.5 }, packRounds: 180, maxReserve: 360 },
    // https://helldivers.wiki.gg/wiki/Helldivers_1:SG-225_Breaker
    shotgun: { damage: 80, cycle: 60 / 250, capacity: 12, chamber: true, trigger: "auto", pellets: 10,
      perShell: false, reload: 2.5, tacticalReload: 1.25, range: 13,
      scatter: { base: 0, max: 0, grow: 0, fan: 12 }, packRounds: 48, maxReserve: 96 },
    // https://helldivers.wiki.gg/wiki/Helldivers_1:LHO-63_Camper
    marksman: { damage: 200, cycle: 60 / 100, capacity: 8, chamber: true, reload: 2.5, tacticalReload: 1.25,
      range: 30, scatter: { base: 0, max: 0, grow: 0 }, packRounds: 48, maxReserve: 96 },
    // https://helldivers.wiki.gg/wiki/Helldivers_1:RX-1_Rail_Gun
    theExit: { damage: 300, armorPiercing: true, cycle: 60 / 65, capacity: 5, reload: 2.5, tacticalReload: 2.25,
      chamber: false, range: 50, scatter: { base: 0, max: 0, grow: 0 }, packRounds: 20, maxReserve: 40 },
    // https://helldivers.wiki.gg/wiki/Helldivers_1:M2016_Constitution
    polanMusket: { damage: 300, armorPiercing: true, cycle: 60 / 75, capacity: 5, chamber: false, perShell: true,
      reload: .55, range: 40, scatter: { base: 0, max: 3, grow: .6 }, packRounds: 50, maxReserve: 99 },
    // https://helldivers.wiki.gg/wiki/Helldivers_1:RL-112_Recoilless_Rifle — damage
    // 3000 (3500 centre mass at Mk3), ignores armour, anti-personnel blast 250
    // in 3.5 m, max range 30 m, no spread; the Support Kit carries 6 reloads,
    // one ammo crate refills it.
    cannaCannon: { damage: 3000, armorPiercing: true, cycle: 60 / 60, capacity: 1, chamber: false, reload: 5,
      range: 30, scatter: { base: 0, max: 0, grow: 0 }, blast: { radius: 3.5, damage: 250, falloff: false, sound: "muffin" },
      packRounds: 6, maxReserve: 6 },
  },
};

// Half of the shelter game's grenade (rules/simulation/grenade-rules.js, 6.5 m).
export const FIELD_GRENADE = { radius: 3.25 };
