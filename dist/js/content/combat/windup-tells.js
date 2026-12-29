// How a windup shows itself (rangeAttack `windupTell`: a name here) while
// enemy.aimTell runs 0 to 1 (rules/combat/enemy-range-attack.js), drawn by
// view/combat/windup-tell.js and heard through view/audio/actor-hums.js.
// No red star: the Helldivers games read a windup from the unit itself
// (user 2026-12-17). All first values (user 2026-12-18).
//   rise     metres the model lifts at full tell
//   pitch    degrees its nose turns down toward her at full tell
//   settle   seconds it takes to come back once the windup is over
//   lights   its lights (the texture's cyan glass, view/fx/tell-lights.js)
//            turn `color` and blink, `blink` [first, last] times a second
//   beep     a sine at `note` Hz, `attack` and decay `length` in s, `gain`, `rate` [first,
//            last] beeps a second
//   rotor    its hum (content/audio/actor-hums.js) at `rate` times the pitch
//            and `gain` times the level at full tell
export const WINDUP_TELLS = Object.freeze({
  // Load the front suspension and flash the visor. No second rotor alarm.
  rush: Object.freeze({ rise: -.045, pitch: 8, settle: .16,
    lights: Object.freeze({ color: "#ff661b", blink: Object.freeze([3, 7]) }) }),
  // The air drone's ram (content/maps/mapgen/field-combat.js FIELD_DRONE).
  dive: Object.freeze({ rise: .35, pitch: 20, settle: .3,
    lights: Object.freeze({ color: "#ff2a14", blink: Object.freeze([4, 14]) }),
    beep: Object.freeze({ note: 1690, attack: .006, length: .056, gain: .155, rate: Object.freeze([3, 12]) }),
    rotor: Object.freeze({ rate: 1.18, gain: 1.18 }) }),
});
