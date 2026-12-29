// Ordered plain-data transport. Strings/field names travel once; numbers and
// tags travel in a circulating Float64 buffer. Decode updates a retained tree,
// including dormant optional fields, rather than cloning event object graphs.
// A typed array (numbers: a matrix, a position) travels whole as NUMBERS and
// comes out as a Float64Array, read and written by its own loops: a plain
// array loop that also met such numbers (mixed arrays, key lists) made V8's
// optimised code turn number arrays generic ("object" elements) by reading
// them alone, and the frame's matrices took it to the camera's and the
// scene's (2026-11-29, worker mode and the co-op host).
const UNDEFINED = 0, NULL = 1, FALSE = 2, TRUE = 3, NUMBER = 4, STRING = 5;
const OBJECT = 6, ARRAY = 7, SET = 8, SAME = 9, REMOVE = 10, NUMBERS = 11;
export class WorkerWire {
  constructor(trackChanges = false) {
    this.strings = []; this.ids = new Map(); this.added = [];
    this.available = []; this.capacity = 65536;
    this.root = {}; this.previous = {}; this.cursor = 0;
    this.decoded = trackChanges ? new WeakMap() : null;
    this.revision = 0;
  }
  release(buffer) { this.available.push(buffer); }
  id(value) {
    let id = this.ids.get(value);
    if (id === undefined) {
      id = this.strings.length; this.strings.push(value);
      this.ids.set(value, id); this.added.push(value);
    }
    return id;
  }
  put(value) {
    if (this.cursor === this.data.length) {
      this.capacity *= 2;
      const grown = new Float64Array(this.capacity); grown.set(this.data); this.data = grown;
    }
    this.data[this.cursor++] = value;
  }
  write(value, node) {
    if (value === null || typeof value !== 'object') {
      if (node.present && node.tag === -1 && Object.is(node.value, value)) { this.put(SAME); return false; }
      node.present = true; node.value = value; node.tag = -1;
      if (value === undefined) this.put(UNDEFINED);
      else if (value === null) this.put(NULL);
      else if (typeof value === 'boolean') this.put(value ? TRUE : FALSE);
      else if (typeof value === 'number') { this.put(NUMBER); this.put(value); }
      else { this.put(STRING); this.put(this.id(value)); }
      return true;
    }
    const tag = value instanceof Set ? SET : Array.isArray(value) ? ARRAY
      : ArrayBuffer.isView(value) && !(value instanceof DataView) ? NUMBERS : OBJECT;
    const fresh = !node.present || node.tag !== tag; node.tag = tag; node.present = true;
    if (tag === NUMBERS) return this.numbers(value, node, fresh);
    node.value = this.stable?.has(value) ? value : undefined;
    const start = this.cursor; this.put(tag);
    // A new container shape owns a new set of delta fields. Array indices
    // from the previous shape cannot become object dictionary keys.
    if (fresh) { node.children = []; node.fields = undefined; }
    const length = tag === SET ? value.size : tag === ARRAY ? value.length : 0;
    if (tag !== OBJECT) this.put(length);
    const countAt = this.cursor; this.put(0); let count = 0, index = 0;
    if (tag === SET) { for (const item of value) count += this.index(node, index++, item); }
    else if (tag === ARRAY) { for (let i = 0; i < length; i++) count += this.index(node, i, value[i]); }
    else {
      const revision = node.revision = (node.revision || 0) + 1;
      for (const key in value) if (Object.hasOwn(value, key)) {
        // Most rows keep their original field order. Build the name index
        // only when the shape changes, keeping removal order deterministic.
        let child = node.children[index++];
        if (!fresh && child?.key !== key) {
          if (!node.fields) {
            node.fields = new Map();
            for (const known of node.children) node.fields.set(known.key, known);
          }
          child = node.fields.get(key);
        }
        if (!child) {
          child = { key, wireKey: this.id(key) };
          node.children.push(child);
          node.fields?.set(key, child);
        }
        child.seen = revision;
        count += this.field(child, child.wireKey, value[key], false);
      }
      if (index < node.children.length) for (const child of node.children) if (child.present && child.seen !== revision) {
        this.put(child.wireKey); this.put(REMOVE); child.present = false; count++;
      }
    }
    this.data[countAt] = count;
    if (!fresh && count === 0 && node.length === length) {
      this.cursor = start; this.put(SAME); return false;
    }
    node.length = length;
    return true;
  }
  // A typed array whole, or SAME when its numbers have not changed.
  numbers(value, node, fresh) {
    const length = value.length, last = node.last;
    let same = !fresh && last !== undefined && last.length === length;
    for (let i = 0; same && i < length; i++) same = Object.is(last[i], value[i]);
    if (same) { this.put(SAME); return false; }
    this.put(NUMBERS); this.put(length);
    for (let i = 0; i < length; i++) this.put(value[i]);
    const keep = last && last.length === length ? last : node.last = new Float64Array(length);
    keep.set(value);
    return true;
  }
  index(node, key, item) {
    return this.field(node.children[key] ||= {}, key, item, key >= node.length);
  }
  field(child, key, item, newIndex) {
    if (!newIndex && child.present && child.tag !== -1 && child.value !== undefined &&
        child.value === item && this.stable?.has(item)) return 0;
    if (!newIndex && child.present && child.tag === -1 && Object.is(child.value, item)) return 0;
    const before = this.cursor;
    this.put(key);
    if (this.write(item, child) || newIndex) return 1;
    this.cursor = before;
    return 0;
  }
  encode(value, transfer = true, stable = null) {
    this.cursor = 0; this.added.length = 0;
    if (transfer || !this.data?.length) {
      const buffer = this.available.pop();
      this.data = buffer ? new Float64Array(buffer) : new Float64Array(this.capacity);
    }
    this.stable = stable;
    this.write(value, this.previous);
    return this.data.buffer;
  }
  read(node) {
    const tag = this.data[this.cursor++];
    if (tag === SAME) return node.value;
    if (tag !== node.tag) {
      node.tag = tag;
      node.children = node.object = node.array = node.set = undefined;
    }
    if (tag === UNDEFINED) return node.value = undefined;
    if (tag === NULL) return node.value = null;
    if (tag === FALSE) return node.value = false;
    if (tag === TRUE) return node.value = true;
    if (tag === NUMBER) return node.value = this.data[this.cursor++];
    if (tag === STRING) return node.value = this.strings[this.data[this.cursor++]];
    if (tag === NUMBERS) {
      const length = this.data[this.cursor++];
      let out = node.typed;
      if (!out || out.length !== length) out = node.typed = new Float64Array(length);
      for (let i = 0; i < length; i++) out[i] = this.data[this.cursor++];
      this.decoded?.set(out, this.revision);
      return node.value = out;
    }
    // String ids span the whole raid. Indexing a tiny object's children by
    // those ids left a large sparse array behind for every nested record.
    const children = node.children ||= tag === OBJECT ? Object.create(null) : [];
    if (tag === ARRAY || tag === SET) {
      const length = this.data[this.cursor++], count = this.data[this.cursor++];
      const array = node.array ||= []; array.length = length;
      for (let i = 0; i < count; i++) {
        const index = this.data[this.cursor++];
        array[index] = this.read(children[index] ||= {});
      }
      if (tag === ARRAY) {
        this.decoded?.set(array, this.revision);
        return node.value = array;
      }
      const set = node.set ||= new Set(); set.clear();
      for (let i = 0; i < length; i++) set.add(array[i]);
      return node.value = set;
    }
    const count = this.data[this.cursor++], out = node.object ||= {};
    this.decoded?.set(out, this.revision);
    for (let i = 0; i < count; i++) {
      const id = this.data[this.cursor++], key = this.strings[id];
      if (this.data[this.cursor] === REMOVE) {
        this.cursor++;
        delete children[key];
        delete out[key];
      }
      else out[key] = this.read(children[key] ||= {});
    }
    return node.value = out;
  }
  decode(buffer, added) {
    this.revision++;
    for (let i = 0; i < added.length; i++) this.strings.push(added[i]);
    this.data = buffer instanceof Float64Array ? buffer : new Float64Array(buffer); this.cursor = 0;
    return this.read(this.root);
  }
  changed(value) { return this.decoded?.get(value) === this.revision; }
}

