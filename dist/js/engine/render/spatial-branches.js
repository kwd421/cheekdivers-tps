// The ancestry of the spatial instances' source placements (spatial-instances.js)
// as one tree in depth-first order: every node's subtree is the range
// [pos, end[pos]), and the entries and LODs recorded under a node sit in
// ranges of their own (entryAt / lodAt). A draw walks the tree from the top
// and passes a hidden node's subtree over at once: its entries were cleared
// when it hid and are not read again until it shows (a whole map's art under
// an alternate world look is one read a frame, not ~2,000 entries and ~900
// LODs). Entries whose ancestry is unchanged are not walked up.
//
// A node whose parent changed since (none should) is judged by a full walk
// up, as is an entry or LOD that left the node it was recorded under.

export function shown(object) {
  for (let p = object; p; p = p.parent) if (!p.visible) return false;
  return true;
}

export class SpatialBranches {
  constructor() { this.build([], []); }

  build(batches, lods, blankLevels, grouped) {
    const index = new Map(), found = [], parents = [];
    const add = (node) => {
      if (!node) return -1;
      let at = index.get(node);
      if (at === undefined) {
        const parent = add(node.parent);
        at = found.push(node) - 1;
        parents.push(parent);
        index.set(node, at);
      }
      return at;
    };
    const items = [], lodItems = [];
    for (const { entries } of batches) for (const entry of entries)
      if (!grouped?.has(entry.object.parent)) items.push([add(entry.object.parent), entry]);
    for (const lod of lods) if (!grouped?.has(lod)) lodItems.push([add(lod.parent), lod]);
    // Depth-first order, children in the order they were found.
    const children = found.map(() => []), tops = [];
    for (let i = 0; i < found.length; i++) (parents[i] < 0 ? tops : children[parents[i]]).push(i);
    const position = new Int32Array(found.length), nodes = [], owners = [], end = [];
    const visit = (i) => {
      const pos = nodes.push(found[i]) - 1;
      position[i] = pos;
      owners.push(found[i].parent);
      end.push(0);
      for (const child of children[i]) visit(child);
      end[pos] = nodes.length;
    };
    for (const top of tops) visit(top);
    const ranged = (list) => {
      const placed = list.filter(([at]) => at >= 0).map(([at, item]) => [position[at], item]).sort((a, b) => a[0] - b[0]);
      const starts = new Int32Array(nodes.length + 1);
      let k = 0;
      for (let pos = 0; pos <= nodes.length; pos++) {
        while (k < placed.length && placed[k][0] < pos) k++;
        starts[pos] = k;
      }
      return { items: placed.map(([, item]) => item), starts, loose: list.filter(([at]) => at < 0).map(([, item]) => item) };
    };
    const entryRange = ranged(items), lodRange = ranged(lodItems);
    for (const [at, entry] of items) entry.branch = at < 0 ? null : found[at];
    this.nodes = nodes;
    this.owners = owners;
    this.end = end;
    this.entries = entryRange.items;
    this.entryAt = entryRange.starts;
    this.lods = lodRange.items;
    this.blanks = this.lods.map(lod => blankLevels?.get(lod));
    this.lodAt = lodRange.starts;
    // An entry or LOD with no parent at all is looked at every draw.
    this.looseEntries = entryRange.loose;
    this.looseLods = lodRange.loose;
    // 1 while a hidden node's entries stand cleared.
    this.cleared = new Uint8Array(nodes.length);
  }

  // One draw: onLod(lod, node) for the LODs under each shown node, then
  // onEntry(entry, node) for its entries; onClear(entry) once for the entries
  // of a node that hid.
  walk(onLod, onEntry, onClear) {
    const { nodes, owners, end, entries, entryAt, lods, lodAt, blanks, cleared } = this;
    for (const lod of this.looseLods) onLod(lod, null);
    for (let pos = 0; pos < nodes.length;) {
      const node = nodes[pos];
      if (!(node.parent === owners[pos] ? node.visible : shown(node))) {
        if (cleared[pos] === 0) {
          for (let i = entryAt[pos], to = entryAt[end[pos]]; i < to; i++) onClear(entries[i]);
          cleared[pos] = 1;
        }
        pos = end[pos];
        continue;
      }
      cleared[pos] = 0;
      for (let i = lodAt[pos], to = lodAt[pos + 1]; i < to; i++) onLod(lods[i], node, blanks[i]);
      for (let i = entryAt[pos], to = entryAt[pos + 1]; i < to; i++) onEntry(entries[i], node);
      pos++;
    }
    for (const entry of this.looseEntries) onEntry(entry, null);
  }
}

// Only generated grass cells with an empty far level, no shadow and every
// leaf in a batch. Keep a fringe around the camera. Rebuild the short list
// when it leaves that fringe or zoom changes, never on a rotation alone.
// Three still chooses the exact level, including hysteresis, at every edge.
const FRINGE = 12;
export class GrassCells {
  constructor(root, blanks, batched) {
    this.root = root;
    this.rows = root.children.map(lod => ({
      lod, blank: blanks.get(lod), entries: lod.levels.slice(0, -1).map(l => batched.get(l.object)),
      close: false, live: false,
    }));
    this.near = [];
    this.zoom = 0;
    this.x = this.y = this.z = 0;
  }

  select(camera, owner, x, y, z) {
    const first = !this.zoom || this.layers !== camera.layers.mask;
    this.x = x;
    this.y = y;
    this.z = z;
    this.zoom = camera.zoom;
    this.layers = camera.layers.mask;
    this.near.length = 0;
    for (const row of this.rows) {
      const { lod, blank } = row, m = lod.matrixWorld.elements;
      const dx = x - m[12], dy = y - m[13], dz = z - m[14];
      const limit = blank.distance * this.zoom + FRINGE;
      if (dx*dx + dy*dy + dz*dz <= limit*limit || !lod.autoUpdate || !lod.layers.test(camera.layers)) {
        row.close = true;
        this.near.push(row);
      } else if (first || row.close) {
        // Give the departing cells their last update to the empty level.
        lod.update(camera);
        this.clear(row, owner);
        row.close = false;
      }
    }
  }

  clear(row, owner) {
    if (!row.live) return;
    for (const entry of row.entries) owner.clearEntry(entry);
    row.live = false;
  }

  draw(camera, owner) {
    if (!shown(this.root)) {
      for (const row of this.near) this.clear(row, owner);
      return;
    }
    const m = camera.matrixWorld.elements;
    const dx = this.x - m[12], dy = this.y - m[13], dz = this.z - m[14];
    if (camera.zoom !== this.zoom || camera.layers.mask !== this.layers || dx*dx + dy*dy + dz*dz >= FRINGE*FRINGE)
      this.select(camera, owner, m[12], m[13], m[14]);
    let all = this.root.children.length === this.rows.length;
    for (const row of this.near) {
      const { lod, entries } = row;
      const auto = lod.visible && lod.autoUpdate && lod.layers.test(camera.layers);
      if (auto) lod.update(camera);
      if (!lod.visible || (auto && row.blank.object.visible)) {
        this.clear(row, owner);
        continue;
      }
      row.live = true;
      for (const entry of entries) owner.visitEntry(entry, lod);
      if (entries[0].whole.self === owner.draws) all = false;
    }
    if (all) {
      this.root.visible = false;
      owner.hiddenLods.push(this.root);
    }
  }
}
