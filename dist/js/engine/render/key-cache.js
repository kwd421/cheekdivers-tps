// A key string made from parts, rebuilt only when a part changes. Draw
// paths ask for the same keys every frame for every mesh; joining a fresh
// array each time made most of their garbage. Parts go into one reused
// row (begin(), then push), compared with the row the owner's key came from.
export class KeyCache {
  constructor(separator = "/") {
    this.separator = separator;
    this.rows = new WeakMap();
    this.parts = [];
  }
  begin() {
    this.parts.length = 0;
    return this.parts;
  }
  key(owner) {
    const parts = this.parts, row = this.rows.get(owner);
    if (row && row.parts.length === parts.length) {
      let i = 0;
      while (i < parts.length && row.parts[i] === parts[i]) i++;
      if (i === parts.length) return row.key;
    }
    const key = parts.join(this.separator);
    if (row) { row.parts = parts.slice(); row.key = key; }
    else this.rows.set(owner, { parts: parts.slice(), key });
    return key;
  }
}
