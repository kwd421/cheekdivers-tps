// The open lights, their render meshes and the break seams share the
// same parked sash, mullion pitch, sill and header.
export function barrackOpening(w) {
  const count=w>11?3:2;
  return {left:-w/2+.471,pitch:(w-2.774)/count,count,sill:1.104,top:2.49,depth:.72};
}

// Field pieces and support calls use the same sandbag wall footprint.
export const SANDBAG_WALL = Object.freeze({ w: 4.2, d: 0.8, height: 1 });

export function crateCollider(size) {
  return ({
    w: size,
    d: size * 0.84,
    height: size * 0.83,
    kind: "crate",
  });
}

export function barrelCollider() {
  return ({ w: 0.88, d: 0.88, height: 1.24, kind: "barrel", shape: "round" });
}

export function lampCollider(h) {
  return ({
    w: 0.24,
    d: 0.24,
    height: h,
    kind: "post",
    occludes: false,
  });
}

export function fenceCollider(a, b, len) {
  return {
    x: (a[0] + b[0]) / 2,
    z: (a[1] + b[1]) / 2,
    w: len,
    d: 0.16,
    minY: 0,
    height: 1.65,
    angle: -Math.atan2(b[1] - a[1], b[0] - a[0]),
    kind: "fence",
    occludes: false,
  };
}
