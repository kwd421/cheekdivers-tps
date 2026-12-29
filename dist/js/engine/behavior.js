// Behaviour trees (NodeCanvas-style, as Duckov's AI graphs). A tree is plain
// data; the runtime only walks it. Each node returns true (handled) or false:
//   { seq: [nodes] }            runs children in order while they return true
//   { sel: [nodes] }            stops at the first child that returns true
//   { leaf: "name", args: [] }  calls leaves[name](ctx, ...args)
// Leaves are game code (conditions and actions); trees choose and order them,
// so an archetype can use or compose a different tree without new code paths.
// Trees are re-run on every decision tick, so no "running" state is needed.
export function runBehavior(node, ctx, leaves) {
  if (node.seq) {
    for (const child of node.seq) if (!runBehavior(child, ctx, leaves)) return false;
    return true;
  }
  if (node.sel) {
    for (const child of node.sel) if (runBehavior(child, ctx, leaves)) return true;
    return false;
  }
  const leaf = leaves[node.leaf];
  if (!leaf) throw new Error(`behaviour leaf "${node.leaf}" is not defined`);
  return Boolean(leaf(ctx, ...(node.args || [])));
}
