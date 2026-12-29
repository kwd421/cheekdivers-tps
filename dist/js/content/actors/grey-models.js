// Grey placeholder models: one format for every faction, drawn by
// view/actors/grey-appearance.js. A faction keeps its models in its own file
// and joins GREY_MODELS below; ENEMY_BODIES and ENEMY_APPEARANCES take them
// from here. A profile's `appearance` names the model.
//
// model: { height, radius, eye?, volume?, fixedWeapons?, turret?, deathPose?, bob?, parts }
//   eye     eye height (default 0.8 x height)
//   volume  the one hit ellipsoid { center, radii } (default the whole figure:
//           centre at half height, radii [radius, height / 2, radius]); the
//           aim point is its centre
//   drawn   for games of exact bullets (rules/combat/ballistics.js): the body
//           as drawn, a list of { center, radii, head? } (head: its weak
//           point, part "head", content/combat/standing-body.js HEAD); the one
//           volume above stays what the top-down games aim at and hit
//   fixedWeapons, deathPose  as in ENEMY_BODIES
//   turret  [x, z] the upright axis its `turret` parts and fixed guns turn about
//           (rules/combat/gun-turn.js)
//   bob     how far the body lifts on each walking step, metres (default 0)
//   sway    { at, head } a hit's sway (view/actors/grey-appearance.js): the
//           height it turns all but the legs about (default the legs' swing
//           pivots, else the ground) and the share of the head's angles it
//           takes (default .5)
// part: { shape, size, at, color, rot?, swing?, turret? }. Feet at y = 0, facing +z, metres.
//   size by shape: box [w, h, d], sphere [rx, ry, rz], cylinder [rTop, rBottom, h],
//   cone [r, h], octahedron [r], torus [ring, tube]
//   rot [x, y, z, order?]; swing { pivot, amp }: the part hangs from pivot and
//   rocks with the gait by amp radians.
//   strike [pivot x,y,z, pitch,yaw,roll] in metres and radians at contact.
// The gameplay body comes from these numbers, never from the drawn triangles.
import { MACHINE_GREY } from "./grey-machine.js";
import { SWARM_GREY } from "./grey-swarm.js";
import { PSIONIC_GREY } from "./grey-psionic.js";
import { HEAD } from "../combat/standing-body.js";

export const GREY_MODELS = { ...MACHINE_GREY, ...SWARM_GREY, ...PSIONIC_GREY };

// The ENEMY_BODIES record for a model.
export function greyBody({ height, radius, eye, volume, drawn, fixedWeapons, turret, deathPose }) {
  const hit = volume ?? { center: [0, height / 2, 0], radii: [radius, height / 2, radius] },
    whole = { anchor: "root", center: hit.center, radii: hit.radii };
  return {
    radius, height, eyeHeight: eye ?? height * .8, aimHeight: hit.center[1],
    hitVolumes: drawn ? [{ ...whole, use: "aim" }, { ...whole, use: "flight" }, ...drawn.map(({ center, radii, head }) =>
      ({ anchor: "root", center, radii, use: "drawn", ...(head && HEAD) }))] : [whole],
    ...(fixedWeapons && { fixedWeapons }), ...(turret && { turret }),
    ...(deathPose && { deathPose }),
  };
}
export const GREY_BODIES = Object.fromEntries(Object.entries(GREY_MODELS).map(([id, model]) => [id, greyBody(model)]));
