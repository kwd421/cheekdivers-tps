import { tiltObjects } from "./tilt.js";
import { modelRows } from "./model-rows.js";

// The drawn elements of an outdoor map document (rules/world/outdoor-document.js
// lists), built by the map's own handlers ({ buildings: (record, i) => ...,
// loot, roads }; i: its place in the list). Each element's objects carry its
// id (userData.entity), so the map editor can swap it alone (MAP_KINDS own).
// The map's code takes the next element of a list where it stands in the build
// order (next / every), so its hand-built parts keep their places between
// them; finish() builds whatever is left (elements the editor added).
// only (a Set of ids): only those elements are built (the editor's swap).

// What make() adds to root carries the element id, and leans as the element
// does (lean: its { x, z, rotation, pitch, roll }, layout.tilts; height: the
// ground's height there).
export function markOwned(root, id, make, lean, height) {
  const from = root.children.length, made = make(), objects = root.children.slice(from);
  for (const object of objects) object.userData.entity = id;
  if (lean) tiltObjects(objects, { x: lean.x, y: height?.(lean.x, lean.z) ?? 0, z: lean.z }, lean);
  return made;
}

// height(x, z): the map's ground height (a leaning element turns about its foot).
export function outdoorElements(root, layout, handlers, only, height = () => 0) {
  const left = Object.fromEntries(Object.keys(handlers).map((list) =>
    [list, layout[list].map((record, i) => ({ record, i, id: layout.ids[list][i] }))]));
  const build = (list, { record, i, id }) => (!only || only.has(id) ? markOwned(root, id, () => handlers[list](record, i), layout.tilts[id], height) : undefined);
  const next = (list) => {
    const element = left[list].shift();
    return element && build(list, element);
  };
  const every = (list) => {
    const made = [];
    while (left[list].length) made.push(next(list));
    return made;
  };
  let rows = layout.rows.filter(({ id }) => !only || only.has(id));
  function finish() {
    Object.keys(left).forEach(every);
    modelRows(root, rows, height, (id, make) => markOwned(root, id, make, layout.tilts[id], height));
    rows = [];
  }
  return { next, every, finish };
}
