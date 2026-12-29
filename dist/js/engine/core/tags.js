// Game-object tags and names (Unity CompareTag / Godot groups). Tags live on
// game objects (collision records, doors, buildings, exits, enemies, loot),
// not on render meshes: static batching merges meshes and drops their identity.
// Lookups are indexed: findByTag/findByName never scan the world.
export class TagRegistry {
  constructor() {
    this.byTag = new Map();
    this.byName = new Map();
    this.tagsOf = new WeakMap();
    this.nameOf = new WeakMap();
  }
  add(object, tags = [], name = "") {
    for (const tag of tags) if (tag) this.addTag(object, tag);
    if (name) {
      this.nameOf.set(object, name);
      if (!this.byName.has(name)) this.byName.set(name, new Set());
      this.byName.get(name).add(object);
    }
    return object;
  }
  addTag(object, tag) {
    if (!this.tagsOf.has(object)) this.tagsOf.set(object, new Set());
    this.tagsOf.get(object).add(tag);
    if (!this.byTag.has(tag)) this.byTag.set(tag, new Set());
    this.byTag.get(tag).add(object);
  }
  removeTag(object, tag) {
    this.tagsOf.get(object)?.delete(tag);
    this.byTag.get(tag)?.delete(object);
  }
  remove(object) {
    for (const tag of this.tagsOf.get(object) || []) this.byTag.get(tag)?.delete(object);
    this.tagsOf.delete(object);
    const name = this.nameOf.get(object);
    if (name) this.byName.get(name)?.delete(object);
    this.nameOf.delete(object);
  }
  hasTag(object, tag) {
    return Boolean(this.tagsOf.get(object)?.has(tag));
  }
  tags(object) {
    return [...(this.tagsOf.get(object) || [])];
  }
  name(object) {
    return this.nameOf.get(object) || "";
  }
  // Live set view: iterate it, do not mutate it.
  findByTag(tag) {
    return this.byTag.get(tag) || EMPTY;
  }
  findByName(name) {
    for (const object of this.byName.get(name) || EMPTY) return object;
    return null;
  }
  findAllByName(name) {
    return [...(this.byName.get(name) || EMPTY)];
  }
}
const EMPTY = new Set();
