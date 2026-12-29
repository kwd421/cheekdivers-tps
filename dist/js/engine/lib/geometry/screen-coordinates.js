// Screen pixels to NDC. Caller-owned out has set(x, y) returning itself.
export function screenToNdc(out, x, y, width, height) {
  return out.set((x / width) * 2 - 1, 1 - (y / height) * 2);
}
