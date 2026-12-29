import { clamp } from "../lib/math/scalar.js";

export function groundSurfaceHeight(x, z, width, depth, sx, sz, heightAt) {
    const gx = clamp((x / width + 0.5) * sx, 0, sx - 0.00001),
      gz = clamp((z / depth + 0.5) * sz, 0, sz - 0.00001),
      ix = Math.floor(gx),
      iz = Math.floor(gz),
      fx = gx - ix,
      fz = gz - iz,
      i = iz * (sx + 1) + ix,
      h00 = heightAt(i),
      h10 = heightAt(i + 1),
      h01 = heightAt(i + sx + 1),
      h11 = heightAt(i + sx + 2);
    return fx + fz <= 1
      ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
      : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

// A conservative test against the same triangles the camera sees. At t all
// sight lines to the box pass through a scaled copy of its footprint. Only
// skip the draw if EVERY vertex under that patch (incl. the enclosing cells)
// stands above the highest such line. Missing a ridge just costs a draw.
export function terrainView(width, depth, sx, sz, heightAt) {
  const ix = sx / width, iz = sz / depth;
  return {
    groundSurfaceHeight: (x, z) => groundSurfaceHeight(x, z, width, depth, sx, sz, heightAt),
    behindRidge(eye, x, top, z, radius) {
      const dx = x - eye.x, dz = z - eye.z, d = Math.max(Math.abs(dx), Math.abs(dz));
      if (d < 16 || radius >= d) return false;
      const ox = eye.x * ix + sx * .5, oz = eye.z * iz + sz * .5;
      for (let step = 7; step < d; step = step * 1.36 + 3) {
        const t = step / d, y = eye.y + t * (top - eye.y) + .04;
        const x0 = Math.floor(ox + (dx - radius) * t * ix), z0 = Math.floor(oz + (dz - radius) * t * iz);
        if (x0 < 0 || z0 < 0 || x0 > sx || z0 > sz || heightAt(z0 * (sx + 1) + x0) <= y) continue;
        const x1 = Math.ceil(ox + (dx + radius) * t * ix), z1 = Math.ceil(oz + (dz + radius) * t * iz);
        if (x1 > sx || z1 > sz || heightAt(z1 * (sx + 1) + x1) <= y) continue;
        let blocked = true;
        for (let row = z0; blocked && row <= z1; row++) {
          const start = row * (sx + 1);
          for (let i = start + x0; i <= start + x1; i++) if (heightAt(i) <= y) { blocked = false; break; }
        }
        if (blocked) return true;
      }
      return false;
    }
  };
}
