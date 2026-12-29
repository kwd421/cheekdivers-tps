// Rebuildable world functions. A function the world queries read (ground
// height, water, walkable ground, a floor's height rule) is made by a recipe
// factory and remembers that factory's name and arguments, so a copy of the
// world (a Worker, a server) can make the same function from data alone:
//   const valley = recipe("valley", (depth) => (x, z) => ...);
//   const blobs = [], data = encodeValue(valley(2), blobs);
//   decodeValue(data, blobs, recipeBook([valley]))  // the same function again
// A factory may return a function or an object of functions (each member then
// remembers its key). A function that already has a recipe keeps it.
export function recipe(name, factory) {
  const made = (...args) => mark(factory(...args), name, args);
  made.recipeName = name;
  return made;
}

function mark(value, name, args) {
  if (typeof value === "function") value.recipe ??= { name, args };
  else if (value && typeof value === "object")
    for (const [key, member] of Object.entries(value))
      if (typeof member === "function") member.recipe ??= { name, args, key };
  return value;
}

// name -> factory, from the recipe factories a content pack lists.
export function recipeBook(factories) {
  const book = new Map();
  for (const factory of factories) {
    if (!factory.recipeName || book.has(factory.recipeName))
      throw new Error(`recipe book: ${factory.recipeName ? "duplicate" : "unnamed"} factory ${factory.recipeName ?? factory.name}`);
    book.set(factory.recipeName, factory);
  }
  return book;
}

// The plain functions every map uses.
export const constant = recipe("constant", (value) => () => value);
export const not = recipe("not", (f) => (x, z) => !f(x, z));
export const offset = recipe("offset", (f, dy) => (x, z) => f(x, z) + dy);

// Plain data for a value made of numbers, strings, booleans, arrays, plain
// objects and recipe functions. Long number lists go to `blobs`
// (Float64Array, transferable) and are read back as plain arrays. Anything
// else (a scene object, a function with no recipe, a cycle) throws with its path.
const BLOB_FROM = 32;
export function encodeValue(value, blobs, path = "value", stack = []) {
  if (value === undefined) return { $: "u" };
  if (typeof value === "number") return Number.isFinite(value) ? value : { $: "n", v: String(value) };
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "function") {
    if (!value.recipe) throw new Error(`${path}: function without a recipe`);
    const { name, args, key } = value.recipe;
    return { $: "r", name, ...(key !== undefined && { key }),
      args: encodeValue(args, blobs, `${path}<${name}>`, stack) };
  }
  if (typeof value !== "object") throw new Error(`${path}: ${typeof value} is not world data`);
  if (stack.includes(value)) throw new Error(`${path}: cycle`);
  if (ArrayBuffer.isView(value) || (Array.isArray(value) && value.length >= BLOB_FROM &&
      value.every((v) => typeof v === "number"))) {
    blobs.push(Float64Array.from(value));
    return { $: "a", i: blobs.length - 1 };
  }
  const inner = [...stack, value];
  if (Array.isArray(value)) return value.map((v, i) => encodeValue(v, blobs, `${path}[${i}]`, inner));
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new Error(`${path}: not a plain object`);
  if (Object.hasOwn(value, "$")) throw new Error(`${path}: key "$" is reserved`);
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = encodeValue(v, blobs, `${path}.${k}`, inner);
  return out;
}

export function decodeValue(data, blobs, book) {
  if (data === null || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map((v) => decodeValue(v, blobs, book));
  if (data.$ === "u") return undefined;
  if (data.$ === "n") return Number(data.v);
  if (data.$ === "a") return Array.from(blobs[data.i]);
  if (data.$ === "r") {
    const factory = book.get(data.name);
    if (!factory) throw new Error(`no recipe "${data.name}" in the book`);
    const made = factory(...decodeValue(data.args, blobs, book));
    return data.key === undefined ? made : made[data.key];
  }
  const out = {};
  for (const [k, v] of Object.entries(data)) out[k] = decodeValue(v, blobs, book);
  return out;
}
