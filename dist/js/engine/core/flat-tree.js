import { PROJECTION_CHANGED } from "../render/ground-projection.js";

// A unit's branch (an actor root: body, bones, held gear) flattened for the
// frame's passes: its nodes in depth-first order, each node's parent index
// (-1 for the root) and the index just past its subtree. A pass loops over
// these arrays instead of recursing through `children`, skips a hidden
// subtree in one step, and keeps what it works out per node (flags, change
// records) in arrays under the tree's `version` rather than looking it up on
// every node every frame. Built on first use; built again after any node in
// it gains or loses a child (Object3D add/remove events) or becomes or stops
// being a ground mark. Crowds pay per unit what the scene graph made them
// pay per node (2026-11-22: ~40 walked nodes per elf, three traversals).
const CHANGES = ["childadded", "childremoved", PROJECTION_CHANGED];
const trees = new WeakMap();

export class FlatTree {
  constructor(root) {
    this.root = root;
    this.nodes = [];
    this.parent = new Int32Array(0);
    this.end = new Int32Array(0);
    this.version = 0;
    this.dirty = true;
    this.changed = () => { this.dirty = true; };
  }
  refresh() {
    if (!this.dirty) return this;
    const { nodes, changed } = this;
    for (const node of nodes) for (const type of CHANGES) node.removeEventListener(type, changed);
    nodes.length = 0;
    const parents = [], ends = [];
    const visit = (object, parent) => {
      const index = nodes.length;
      nodes.push(object);
      parents.push(parent);
      ends.push(0);
      for (const child of object.children) visit(child, index);
      ends[index] = nodes.length;
    };
    visit(this.root, -1);
    this.parent = Int32Array.from(parents);
    this.end = Int32Array.from(ends);
    for (const node of nodes) for (const type of CHANGES) node.addEventListener(type, changed);
    this.dirty = false;
    this.version++;
    return this;
  }
}

// The root's tree, current.
export function flatTree(root) {
  let tree = trees.get(root);
  if (!tree) trees.set(root, tree = new FlatTree(root));
  return tree.refresh();
}
