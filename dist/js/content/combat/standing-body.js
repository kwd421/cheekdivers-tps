// The body bullets hit, shared by Butter and every ordinary enemy (user
// 2026-11-06: one collider; special ones such as Komi keep their own): Duckov's
// duck, 1.5 m tall and 0.25 m round (measured on its screenshots), as two
// spheres [height, head] at the chest and the head, lower crouched.
export const BODY_RADIUS = 0.25;
// What a hit volume is besides its shape (engine/contracts/hit-pose.js).
// weakPoint: a hit on it is a weak point hit; any volume of any body can be
// one. part: the body part it is, by which armour is chosen ("head": the
// helmet, else the vest; simulation/armor.js). Today's bodies have one weak
// point, the head.
export const HEAD = Object.freeze({ weakPoint: true, part: "head" });
export const bodySpheres = (crouched = false) =>
  [[crouched ? 0.61 : 0.77, false], [crouched ? 1.1 : 1.25, true]];
// Those spheres as hit volumes on a node at the feet (use: hit-pose-source),
// with their crouched centres.
export const standingBody = (node, use) => bodySpheres().map(([y, isHead], i) =>
  ({ node, center: [0, y, 0], crouch: [0, bodySpheres(true)[i][0], 0],
    radii: [BODY_RADIUS, BODY_RADIUS, BODY_RADIUS], ...(isHead && HEAD), ...(use && { use }) }));
