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

  build(batches, lods, blankLevels) {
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
    for (const { entries } of batches) for (const entry of entries) items.push([add(entry.object.parent), entry]);
    for (const lod of lods) lodItems.push([add(lod.parent), lod]);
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
