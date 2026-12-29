export class EffectPool {
  constructor(create, reserve, { fixed = false } = {}) {
    this.create = fixed ? null : create;
    this.free = Array.from({ length: reserve }, create);
  }

  take() { return this.free.pop() ?? this.create?.() ?? null; }
  takeMatching(match) {
    const index = this.free.findIndex(match);
    return index < 0 ? null : this.free.splice(index, 1)[0];
  }
  release(effect) { this.free.push(effect); }
  clear() { this.free.length = 0; }
}
