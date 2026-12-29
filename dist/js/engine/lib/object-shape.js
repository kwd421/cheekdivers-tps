// Keeps objects of one kind on one hidden class (V8 map), so the code that
// reads them stays optimised for the whole run.
//
// Two things break that mid-game and cost a burst of slow frames (every
// optimised function that touches the object is thrown away at once):
// - a field first written outside the constructor: objects that get their
//   late fields in different orders end up with different hidden classes;
// - a number field that held only integers and then gets a fraction: the
//   hidden class is replaced.
// Declare every field at construction with these helpers and neither happens.

// Fields that start empty (objects, flags, anything read with ?? or ||).
export function emptyFields(target, names) {
  for (let i = 0; i < names.length; i++) target[names[i]] = undefined;
}

// Number fields that will hold fractions; they start at 0.
export function numberFields(target, names) {
  for (let i = 0; i < names.length; i++) {
    target[names[i]] = Number.MIN_VALUE;
    target[names[i]] = 0;
  }
}

// Number fields the constructor already set (possibly to an integer): keeps
// the value, makes the field hold fractions from the start.
export function settleNumbers(target, names) {
  for (let i = 0; i < names.length; i++) {
    const name = names[i], value = target[name];
    if (typeof value !== "number") continue;
    target[name] = Number.MIN_VALUE;
    target[name] = value;
  }
}

// Arrays have a shape too. One that was ever longer than what had been stored
// in it (new Array(n), or length = n to grow) stays "holey" for good, and code
// optimised for arrays without holes is thrown away when it meets one: a
// single holey matrix or position array did that to the matrix code mid-raid.
// Build fixed-size arrays with packedArray; a reused array grows by storing
// at its end, in order, and only ever gets cut with trim.
export function packedArray(length, fill = 0) {
  const out = [];
  // A number array holds fractions from the start (see settleNumbers).
  if (typeof fill === "number") {
    for (let i = 0; i < length; i++) out.push(Number.MIN_VALUE);
    for (let i = 0; i < length; i++) out[i] = fill;
  } else for (let i = 0; i < length; i++) out.push(fill);
  return out;
}
export function trim(array, length) {
  if (array.length > length) array.length = length;
}

// A list refilled every frame. Cutting an array's length to 0 (or far down)
// makes V8 give its storage back, so a list emptied and refilled each frame
// grows new storage each frame: garbage every frame. A ReuseList keeps its
// storage and counts its items (items[0 .. count)); clear() drops the
// references so nothing is held past its frame.
export class ReuseList {
  constructor() {
    this.items = [];
    this.count = 0;
  }
  push(item) {
    const items = this.items;
    if (this.count < items.length) items[this.count] = item;
    else items.push(item);
    this.count++;
  }
  clear() {
    const items = this.items;
    for (let i = 0; i < this.count; i++) items[i] = null;
    this.count = 0;
  }
  // Keep the first n items (n <= count).
  cut(n) {
    const items = this.items;
    for (let i = n; i < this.count; i++) items[i] = null;
    this.count = n;
  }
}

// Sorts items[0 .. n) in place without new memory (Array.prototype.sort
// boxes a comparator's fractional result, one heap number per compare).
// Insertion sort: stable, for the short lists sorted every frame.
export function sortPrefix(items, n, compare) {
  for (let i = 1; i < n; i++) {
    const item = items[i];
    let j = i - 1;
    while (j >= 0 && compare(items[j], item) > 0) { items[j + 1] = items[j]; j--; }
    items[j + 1] = item;
  }
}
