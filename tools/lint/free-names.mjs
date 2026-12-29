// Free names: identifiers a module uses that it neither declares, imports
// nor gets from the JS/browser globals - a ReferenceError waiting for the
// code path that reaches it (typically after moving code between files).
// A lexical heuristic, not a parser: it is scope-blind (a name declared
// anywhere in the file counts everywhere), so it misses some mistakes but
// does not flag correct code. Run: node tools/lint/free-names.mjs [files...]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "../../dist/js");
const GLOBALS = new Set(`
  undefined NaN Infinity globalThis window document navigator location history performance console
  Object Array String Number Boolean Symbol BigInt Math JSON Date RegExp Error TypeError RangeError
  SyntaxError ReferenceError Promise Map Set WeakMap WeakSet WeakRef FinalizationRegistry Proxy Reflect Intl
  ArrayBuffer SharedArrayBuffer DataView Float32Array Float64Array Int8Array Int16Array Int32Array
  Uint8Array Uint8ClampedArray Uint16Array Uint32Array BigInt64Array BigUint64Array
  parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI
  setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame
  queueMicrotask structuredClone fetch URL URLSearchParams Blob File FileReader TextEncoder TextDecoder
  localStorage sessionStorage indexedDB crypto atob btoa alert confirm prompt open close
  innerWidth innerHeight devicePixelRatio screen getComputedStyle matchMedia
  addEventListener removeEventListener dispatchEvent CustomEvent Event KeyboardEvent MouseEvent
  PointerEvent WheelEvent FocusEvent ResizeObserver IntersectionObserver MutationObserver
  HTMLElement HTMLCanvasElement HTMLImageElement Element Node Image OffscreenCanvas
  CanvasRenderingContext2D Path2D DOMParser XMLHttpRequest WebSocket Worker MessageChannel
  AudioContext OfflineAudioContext AudioBuffer GainNode webkitAudioContext
  WebGLRenderingContext WebGL2RenderingContext FontFace AbortController AbortSignal DOMException Option
  arguments this super new.target import process Buffer
`.split(/\s+/).filter(Boolean));
const KEYWORDS = new Set(`
  break case catch class const continue debugger default delete do else export extends false finally
  for function if import in instanceof let new null return static super switch this throw true try
  typeof var void while with yield async await of get set from as
`.split(/\s+/).filter(Boolean));

// Code with comments, strings and template text blanked (template ${...}
// expressions kept).
export function strip(source) {
  let out = "", i = 0;
  const stack = [];
  while (i < source.length) {
    const c = source[i], n = source[i + 1];
    if (stack.at(-1) === "`") {
      if (c === "\\") { out += "  "; i += 2; continue; }
      if (c === "`") { stack.pop(); out += " "; i++; continue; }
      if (c === "$" && n === "{") { stack.push("${"); out += "  "; i += 2; continue; }
      out += c === "\n" ? "\n" : " "; i++; continue;
    }
    if (c === "/" && n === "/") { while (i < source.length && source[i] !== "\n") { out += " "; i++; } continue; }
    if (c === "/" && n === "*") { while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) { out += source[i] === "\n" ? "\n" : " "; i++; } out += "  "; i += 2; continue; }
    if (c === "\"" || c === "'") {
      out += " "; i++;
      while (i < source.length && source[i] !== c) { if (source[i] === "\\") { out += " "; i++; } out += source[i] === "\n" ? "\n" : " "; i++; }
      out += " "; i++; continue;
    }
    if (c === "`") { stack.push("`"); out += " "; i++; continue; }
    if (c === "{" && stack.length) { stack.push("{"); out += c; i++; continue; }
    if (c === "}" && stack.length) {
      const top = stack.pop();
      if (top === "${") { out += " "; i++; continue; }
      out += c; i++; continue;
    }
    // A regex literal after an operator: blank it.
    if (c === "/" && /(?:[=(,:;!&|?{}[\n]|=>)\s*$/.test(out.slice(-20))) {
      out += " "; i++;
      let cls = false;
      while (i < source.length && (cls || source[i] !== "/")) {
        if (source[i] === "\\") { out += " "; i++; }
        else if (source[i] === "[") cls = true;
        else if (source[i] === "]") cls = false;
        if (source[i] === "\n") break;
        out += " "; i++;
      }
      out += " "; i++;
      while (/[a-z]/.test(source[i] || "")) { out += " "; i++; }
      continue;
    }
    out += c; i++;
  }
  return out;
}

const ID = /[A-Za-z_$][\w$]*/y;
export function tokens(code) {
  const list = [];
  for (let i = 0; i < code.length;) {
    ID.lastIndex = i;
    const m = ID.exec(code);
    if (m && (i === 0 || !/[\w$]/.test(code[i - 1]))) { list.push({ t: m[0], i, id: true }); i += m[0].length; continue; }
    if (!/\s/.test(code[i])) list.push({ t: code[i], i, id: false });
    i++;
  }
  return list;
}

// Names bound anywhere: declarations, destructuring, parameters, imports.
export function declared(list) {
  const names = new Set();
  const bindPattern = (from) => {
    // A name or a {}/[] pattern starting at list[from]; returns the index after it.
    let k = from;
    if (list[k]?.id) { names.add(list[k].t); return k + 1; }
    if (list[k]?.t !== "{" && list[k]?.t !== "[") return k;
    let depth = 0;
    for (; k < list.length; k++) {
      const tk = list[k];
      if (tk.t === "{" || tk.t === "[") depth++;
      else if (tk.t === "}" || tk.t === "]") { depth--; if (!depth) return k + 1; }
      else if (tk.id && !KEYWORDS.has(tk.t)) {
        const next = list[k + 1]?.t;
        // {a: b} binds b, not a; {a = 1} binds a.
        if (next !== ":") names.add(tk.t);
        if (next === "=") { // skip the default value
          let d = 0; k += 2;
          for (; k < list.length; k++) {
            const t = list[k].t;
            if ("([{".includes(t)) d++;
            else if (")]}".includes(t)) { if (!d) { k--; break; } d--; }
            else if (t === "," && !d) { k--; break; }
          }
        }
      }
    }
    return k;
  };
  const params = (open) => {
    // Parameters in (...) starting at list[open] (the "(").
    let k = open + 1, depth = 0, start = true;
    for (; k < list.length; k++) {
      const t = list[k].t;
      if (start && (list[k].id || t === "{" || t === "[")) {
        if (t === "...") continue;
        k = bindPattern(k) - 1; start = false; continue;
      }
      if ("([{".includes(t)) depth++;
      else if (")]}".includes(t)) { if (!depth) return k; depth--; }
      else if (t === "," && !depth) start = true;
      else if (t === "." ) continue;
    }
    return k;
  };
  for (let k = 0; k < list.length; k++) {
    const t = list[k].t;
    if (t === "const" || t === "let" || t === "var") {
      k = bindPattern(k + 1) - 1;
      // const a = 1, b = 2: further names after top-level commas
      let depth = 0;
      for (let j = k + 1; j < list.length; j++) {
        const u = list[j].t;
        if ("([{".includes(u)) depth++;
        else if (")]}".includes(u)) { if (!depth) break; depth--; }
        else if (u === ";" && !depth) break;
        else if (u === "," && !depth) bindPattern(j + 1);
        else if (!depth && (u === "const" || u === "let" || u === "var" || u === "return" || u === "if")) break;
      }
    } else if (t === "function" || t === "class") {
      let j = k + 1;
      if (list[j]?.t === "*") j++;
      if (list[j]?.id) { names.add(list[j].t); j++; }
      if (t === "function" && list[j]?.t === "(") params(j);
    } else if (t === "catch" && list[k + 1]?.t === "(") {
      bindPattern(k + 2);
    } else if (t === "import") {
      for (let j = k + 1; j < list.length && list[j].t !== "from" && list[j].t !== ";"; j++)
        if (list[j].id && list[j].t !== "as" && list[j + 1]?.t !== "as") names.add(list[j].t);
    } else if (t === "=" && list[k + 1]?.t === ">") {
      // (a, b) => or a =>
      const prev = list[k - 1];
      if (prev?.id) names.add(prev.t);
      else if (prev?.t === ")") {
        let depth = 0, j = k - 1;
        for (; j >= 0; j--) {
          if (list[j].t === ")") depth++;
          else if (list[j].t === "(" && !--depth) break;
        }
        params(j);
      }
    } else if (t === "(" && list[k - 1]?.id && (!KEYWORDS.has(list[k - 1].t) ||
        (["get", "set"].includes(list[k - 1].t) && "{};,".includes(list[k - 2]?.t ?? "{")))) {
      // method definition: name(params) {
      let depth = 0, j = k;
      for (; j < list.length; j++) {
        if (list[j].t === "(") depth++;
        else if (list[j].t === ")" && !--depth) break;
      }
      if (list[j + 1]?.t === "{") {
        const before = list[k - 2]?.t;
        // a call followed by a block (if/for are keywords) cannot happen; a
        // method head sits after { } , ; or get/set/static/async.
        if (!before || "{};,*".includes(before) || ["get", "set", "static", "async"].includes(before)) params(k);
      }
    }
  }
  return names;
}

// Inside an import statement (names bound there, including "x as y").
function inImport(list, k) {
  for (let j = k; j >= 0; j--) {
    if (list[j].t === ";") return false;
    if (list[j].t === "import" && (j === 0 || list[j - 1].t === ";" || list[j - 1].t === "}")) return true;
  }
  return false;
}
function inExportFrom(list, k) {
  let j = k;
  while (j >= 0 && list[j].t !== "{" && list[j].t !== ";" && list[j].t !== "}") j--;
  if (list[j]?.t !== "{" || list[j - 1]?.t !== "export") return false;
  let e = k;
  while (e < list.length && list[e].t !== "}") e++;
  return list[e + 1]?.t === "from";
}

export function freeNames(source) {
  const list = tokens(strip(source));
  const names = declared(list);
  const free = new Map();
  for (let k = 0; k < list.length; k++) {
    const tk = list[k];
    if (!tk.id || KEYWORDS.has(tk.t) || GLOBALS.has(tk.t) || names.has(tk.t)) continue;
    const prev = list[k - 1]?.t, next = list[k + 1]?.t;
    // a private name (#name) is a class member, never a binding
    if (prev === "#") continue;
    // a member (also ?.), but a spread (...name) uses the name
    if (prev === "." && !(list[k - 2]?.t === "." && list[k - 3]?.t === ".")) continue;
    // a method head: name(params) { in a class or object literal
    if (next === "(" && (!prev || "{};,".includes(prev) || ["get", "set", "static", "async", "*"].includes(prev))) {
      let depth = 0, j = k + 1;
      for (; j < list.length; j++) {
        if (list[j].t === "(") depth++;
        else if (list[j].t === ")" && !--depth) break;
      }
      if (list[j + 1]?.t === "{") continue;
    }
    // export { a, b } from "...": re-exported, not used here
    if (inExportFrom(list, k)) continue;
    if (inImport(list, k)) continue;
    // object literal key / method name: { key: ...} or , key: or key(...) { in literals
    if (next === ":" && (prev === "{" || prev === ",")) continue;
    if (prev === "{" && next === "}" ) { /* shorthand {a} uses a */ }
    // labels like `outer:` before loops are rare; ignore
    if (!free.has(tk.t)) free.set(tk.t, source.slice(0, tk.i).split("\n").length);
  }
  return free;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []);
}

// CLI (also importable: strip, tokens, declared, freeNames).
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : walk(ROOT).filter((f) => !f.includes(`${path.sep}lib${path.sep}vendor`));
  let count = 0;
  for (const file of files) {
    const free = freeNames(fs.readFileSync(file, "utf8"));
    for (const [name, line] of free) {
      count++;
      console.log(`${path.relative(process.cwd(), file)}:${line}  ${name}`);
    }
  }
  console.log(count ? `\n${count} free name(s): declare, import or export them.` : "no free names");
  process.exitCode = count ? 1 : 0;
}
