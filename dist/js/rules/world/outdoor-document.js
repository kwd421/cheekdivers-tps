import { readMapDocument } from "../editor/map-document.js";

// An outdoor map document (dist/maps/<id>.json) read into the records the
// outdoor builders lay out, each list in document order. Editor-only fields
// (kind, id, an unused rotation) are dropped (a bridge keeps x and rotation:
// an open field stands it there; a river map spans its river at z); ids keeps each list's element
// ids in the same order (a builder marks what it builds with them).
export function outdoorLayout(value) {
  const doc = readMapDocument(value), of = (kind) => doc.entities.filter((e) => e.kind === kind);
  const ids = (kind) => of(kind).map((e) => e.id);
  const pairs = (points) => points.map((p) => [p.x, p.z]);
  return {
    doc,
    // Elements that lean: id -> { x, z, rotation, pitch, roll } (view/world/tilt.js).
    tilts: Object.fromEntries(doc.entities.filter((e) => e.pitch || e.roll).map((e) => [e.id, e])),
    ids: { buildings: ids("building"), props: ids("modelProp"), rows: ids("row"), blocks: ids("block"), loot: ids("loot"), figures: ids("figure"),
      roads: ids("road"), pads: ids("pad"), rivers: ids("river"), bridges: ids("bridge") },
    buildings: of("building").map(({ kind, id, ...spec }) => spec),
    props: of("modelProp").map((e) => [e.model, e.x, e.z, e.rotation]),
    rows: of("row"),
    // parts: where the block's own pieces stand (the trees of woods, the stones of stones).
    // y: the height its foot stands at; none: the ground at its middle.
    blocks: of("block").map(({ x, y, z, w, d, height, look, rotation, color, parts, formation, wire, breakable, room }) => ({
      x, z, w, d, height, kind: look, ...(y !== undefined && { y }), ...(rotation && { rotation }), ...(color && { color }),
      ...(parts && { parts }), ...(formation && { formation }), ...(wire && { wire }), ...(breakable && { breakable }), ...(room && { room }),
    })),
    loot: of("loot").map(({ kind, id, rotation, ...record }) => record),
    notes: of("note").map(({ kind, id, rotation, ...note }) => note),
    figures: of("figure").map(({ x, z, figure, rotation }) => ({ x, z, id: figure, yaw: rotation })),
    roads: of("road").map((e) => ({ p: pairs(e.points), w: e.w })),
    roadLooks: of("road").map((e) => ({ tile: e.tile, color: e.color })),
    rivers: of("river").map(({ kind, id, x, z, rotation, ...river }) => river),
    pads: of("pad").map(({ x, z, w, d, tile }) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, tile })),
    clearings: of("clearing").map(({ x, z, r }) => ({ x, z, r })),
    bridges: of("bridge").map(({ kind, id, ...bridge }) => bridge),
    landmarks: of("landmark").map(({ x, z, name, type, siteKind }) => ({ x, z, name, kind: type, ...(siteKind && { siteKind }) })),
    patrols: of("enemySpawn").flatMap((e) => Array.from({ length: e.count ?? 1 },
      () => ({ points: pairs(e.patrol?.length ? e.patrol : [e]), role: e.role,
        ...(e.profile && { profile: e.profile }), ...(e.group && { group: e.group }),
        ...(e.mob && { mob: e.mob }), ...(e.patrolArea && { area: e.patrolArea }),
        ...(e.watch && { watch:e.watch }) }))),
    exits: of("exit").map(({ id, x, z, name, type, requires }) => ({ id, x, z, name, type, ...(requires && { requires }) })),
  };
}
