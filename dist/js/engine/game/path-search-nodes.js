// Storage for one running path search: its nodes as number columns, the open
// heap and the lattice-key table. A search takes a store when it starts and
// hands it back when it ends, so searching makes no objects for the collector.
export const NO_NODE = -1;

class SearchNodes {
  constructor() {
    this.count = 0;
    this.heapSize = 0;
    this.used = 0;
    this.size(1024);
    this.heap = new Int32Array(1024);
    this.slots = new Int32Array(4096); // node index + 1; 0 is empty
    this.slotKeys = new Float64Array(4096);
  }
  size(capacity) {
    const grow = (Type, old) => { const next = new Type(capacity); if (old) next.set(old); return next; };
    this.ix = grow(Int32Array, this.ix); this.iz = grow(Int32Array, this.iz);
    this.x = grow(Float64Array, this.x); this.z = grow(Float64Array, this.z);
    this.g = grow(Float64Array, this.g); this.f = grow(Float64Array, this.f);
    this.parent = grow(Int32Array, this.parent); this.closed = grow(Uint8Array, this.closed);
    this.capacity = capacity;
  }
  reset() {
    this.count = this.heapSize = this.used = 0;
    this.slots.fill(0);
  }
  add(ix, iz, x, z, g, f, parent) {
    if (this.count === this.capacity) this.size(this.capacity * 2);
    const i = this.count++;
    this.ix[i] = ix; this.iz[i] = iz; this.x[i] = x; this.z[i] = z;
    this.g[i] = g; this.f[i] = f; this.parent[i] = parent; this.closed[i] = 0;
    return i;
  }
  slot(key, ix, iz) {
    const slots = this.slots, keys = this.slotKeys, mask = slots.length - 1;
    let s = (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) & mask;
    while (slots[s] !== 0 && keys[s] !== key) s = (s + 1) & mask;
    return s;
  }
  // The newest node of a lattice key, or NO_NODE.
  find(key, ix, iz) {
    return this.slots[this.slot(key, ix, iz)] - 1;
  }
  put(key, ix, iz, node) {
    const s = this.slot(key, ix, iz), fresh = this.slots[s] === 0;
    this.slots[s] = node + 1; this.slotKeys[s] = key;
    if (fresh && ++this.used * 2 > this.slots.length) this.rehash();
  }
  rehash() {
    const slots = this.slots, keys = this.slotKeys;
    this.slots = new Int32Array(slots.length * 2);
    this.slotKeys = new Float64Array(slots.length * 2);
    for (let s = 0; s < slots.length; s++) {
      if (slots[s] === 0) continue;
      const node = slots[s] - 1, at = this.slot(keys[s], this.ix[node], this.iz[node]);
      this.slots[at] = slots[s]; this.slotKeys[at] = keys[s];
    }
  }
  pushOpen(node) {
    if (this.heapSize === this.heap.length) { const next = new Int32Array(this.heapSize * 2); next.set(this.heap); this.heap = next; }
    const a = this.heap, f = this.f, value = f[node];
    let i = this.heapSize++;
    while (i) {
      const p = (i - 1) >> 1;
      if (f[a[p]] <= value) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = node;
  }
  popOpen() {
    if (!this.heapSize) return NO_NODE;
    const a = this.heap, f = this.f, first = a[0], last = a[--this.heapSize], size = this.heapSize;
    if (size) {
      const value = f[last];
      let i = 0;
      while (i * 2 + 1 < size) {
        let c = i * 2 + 1;
        if (c + 1 < size && f[a[c + 1]] < f[a[c]]) c++;
        if (value <= f[a[c]]) break;
        a[i] = a[c];
        i = c;
      }
      a[i] = last;
    }
    return first;
  }
}

const idle = [];
export function takeSearchNodes() {
  const nodes = idle.pop() ?? new SearchNodes();
  nodes.reset();
  return nodes;
}
export function returnSearchNodes(nodes) { idle.push(nodes); }
