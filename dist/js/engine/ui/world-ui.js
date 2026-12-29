import { captureViewport, viewportPoint, viewportRay } from "../lib/geometry/viewport.js";

// World-anchored UI (Unity's WorldToScreenPoint + Canvas Scaler + anchors).
// Game code names WHAT a mark follows; the engine works out WHERE, once a
// draw, through the one screen definition (lib/geometry/viewport.js):
//   attach(element, target, { lift, offset, edge, place }) -> handle
//     target: an Object3D (its world position), a { x, y, z } or a function
//     returning one; lift: metres up; offset: layer px. Each draw the element
//     is set at the point in ITS OWN layer's units (the CSS zoom above it,
//     e.g. --ui-scale on the HUD and loading screen, is divided out) and
//     hidden (visibility) once off the view (|ndc| > edge) or behind the
//     camera. place(point, element) instead of left/top for marks drawn
//     another way (an iris's hole, an arrow's turn).
//   detach(handle)
//   layer(elementOr{ scale }) -> { point(target, out, lift) } on demand, in
//     that layer's units (a canvas overlay names its own scale).
//   point(target, out, lift) viewport px + clip values; ray(x, y) viewport px
//     -> world ray (the mouse's aim and clicks); rayIn(rect, x, y) for a
//     canvas that does not fill the window.
// The frame is captured after the camera moves each draw (RenderSystem.render),
// and again on demand when the camera changed since (loading screens, tools).
const position = { x: 0, y: 0, z: 0 };
function targetPoint(target) {
  if (typeof target === "function") return target();
  if (target?.isObject3D) {
    const e = target.matrixWorld.elements;
    // A root straight under the scene: its position is its world position
    // before this draw's matrix update too.
    if (!target.parent || target.parent.isScene) return target.position;
    position.x = e[12]; position.y = e[13]; position.z = e[14];
    return position;
  }
  return target;
}
// An element's CSS zoom (currentCSSZoom) costs a style pass to read after
// any DOM write, so each element's is read once and again after a resize
// (the UI scale follows the window) or invalidateLayers().
const zooms = new WeakMap();
let zoomEpoch = 0;
function zoomOf(element) {
  if (!element) return 1;
  const known = zooms.get(element);
  if (known && known.epoch === zoomEpoch) return known.zoom;
  if (!element.isConnected) return 1;
  const zoom = element.currentCSSZoom || 1;
  zooms.set(element, { zoom, epoch: zoomEpoch });
  return zoom;
}
globalThis.addEventListener?.("resize", () => { zoomEpoch++; });

export class WorldUI {
  constructor(camera) {
    this.camera = camera;
    this.frame = {};
    this.attached = new Set();
    this.version = -1;
    this.refresh();
  }
  // camera: the RenderSystem's current camera (it swaps projection kinds).
  setCamera(camera) { this.camera = camera; this.refresh(); }
  refresh() {
    captureViewport(this.camera, innerWidth, innerHeight, this.frame);
    this.seen = this.stamp(this.seen);
  }
  // What the frame depends on, to tell a moved camera or resized window.
  stamp(out = new Float64Array(34)) {
    const e = this.camera.matrixWorld.elements, p = this.camera.projectionMatrix.elements;
    for (let i = 0; i < 16; i++) { out[i] = e[i]; out[16 + i] = p[i]; }
    out[32] = innerWidth; out[33] = innerHeight;
    return out;
  }
  current() {
    const now = this.check = this.stamp(this.check), seen = this.seen;
    for (let i = 0; i < 34; i++) if (now[i] !== seen[i]) { this.refresh(); break; }
    return this.frame;
  }
  point(target, out = {}, lift = 0) {
    return viewportPoint(this.current(), targetPoint(target), out, lift);
  }
  ray(x, y, out) { return viewportRay(this.current(), x, y, out); }
  // A pointer over an element that does not fill the window (an editor's
  // canvas): x, y client px, rect its client rectangle.
  rayIn(rect, x, y, out) {
    const frame = this.current(), inner = this.inner ||= {};
    Object.assign(inner, frame);
    inner.width = rect.width;
    inner.height = rect.height;
    return viewportRay(inner, x - rect.left, y - rect.top, out);
  }
  layer(element) {
    const scale = element && typeof element.scale === "function" && !element.nodeType ? element.scale : () => zoomOf(element);
    return {
      point: (target, out = {}, lift = 0) => {
        this.point(target, out, lift);
        const s = scale();
        out.x /= s;
        out.y /= s;
        return out;
      },
    };
  }
  attach(element, target, { lift = 0, offset = null, edge = 1.05, place = null } = {}) {
    const handle = { element, target, lift, offset, edge, place, point: {}, x: NaN, y: NaN, shown: null };
    this.attached.add(handle);
    this.place(handle);
    return handle;
  }
  detach(handle) { if (handle) this.attached.delete(handle); }
  // A layer's CSS zoom changed without a resize (a class toggled on a parent).
  invalidateLayers() { zoomEpoch++; }
  // Every attached mark at this draw's camera (RenderSystem.render).
  update() {
    this.refresh();
    for (const handle of this.attached) this.place(handle);
  }
  place(handle) {
    const { element, target, lift, offset, edge, place } = handle;
    // A mark its owner hides (hidden) is not placed: it gets placed the draw
    // it is shown again, before that draw paints.
    if (!element.isConnected || element.hidden) return;
    const point = this.point(target, handle.point, lift), scale = zoomOf(element);
    point.x = point.x / scale + (offset?.x || 0);
    point.y = point.y / scale + (offset?.y || 0);
    const shown = point.visible && Math.abs(point.ndcX) <= edge && Math.abs(point.ndcY) <= edge;
    if (shown !== handle.shown) { handle.shown = shown; element.style.visibility = shown ? "" : "hidden"; }
    if (place) return place(point, element);
    if (!shown) return;
    if (point.x !== handle.x) { handle.x = point.x; element.style.left = point.x + "px"; }
    if (point.y !== handle.y) { handle.y = point.y; element.style.top = point.y + "px"; }
  }
}
