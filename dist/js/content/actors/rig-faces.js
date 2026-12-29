// Rig paths relative to assets/characters. Both the offline rig packer
// and the equipped actor use these same neutral coordinates and scale.
export const RIG_LIGHT = Object.freeze([.35, .75, .6]);
export const RIG_EXPRESSION = Object.freeze({ focus: .085, wince: { hitHead: .95, hitBody: .74 } });
export const FACE_POSES = Object.freeze(["grin", "laugh", "hurt", "relief", "intent", "shout", "cheekL", "cheekR"]);
export const GLB_EYES = Object.freeze({ ...RIG_EXPRESSION, horizontal: 1, vertical: 1, hurtY: -.72,
  blink: ["blinkL", "blinkR"], x: ["gazeLeft", "gazeRight"], y: ["gazeDown", "gazeUp"], poses: FACE_POSES });

// Validate at registration, before either loader can cache a skin. The
// packed and GLB adapters both use rigMaterial and the same expression clock.
export function requireRigLook(look) {
  const dress = look.dress;
  if (dress ? dress.light === RIG_LIGHT && dress.eyes?.parts?.length && dress.eyes.wince === RIG_EXPRESSION.wince
    : look.rigFace && look.eyes === GLB_EYES) return;
  throw new Error(`${look.name}: use the shared character material and face channels`);
}

// Loader gate, also used by the asset tests. Catch incomplete rigs before
// they reach the spawn pool. Facial layers may split the keys between them.
export function requireRigFace(name, keys, iris) {
  const missing = [...FACE_POSES, ...GLB_EYES.blink, ...GLB_EYES.x, ...GLB_EYES.y].filter(key => !keys.has(key));
  if (!iris) missing.push("dizzy");
  if (missing.length) throw new Error(`${name}: missing shared face channels ${missing.join(", ")}`);
}

export const RIG_FACES = {
  "uros/rig_fs": {
    topology: "uros-surfaces.json",
    scale: 1.5 / .866,
    // From the head pivot in game metres, after fitting the cheeks.
    aim: { eye: [-.14638, .09823, .21143], cheek: [-.14, -.056, .156] },
    press: { parts: ["head", "blush1", "blush-1"], radius: [.067, .086, .061] },
    headFit: { setback: .014, base: .093, height: .259, radius: .154, depth: .039, width: .115, crown: .025,
      cheeks: .085, chin: .1, lift: .064, drop: .058, parts: ["head", "hair", "facedecal",
        ...["wall", "iris", "shade", "lash", "lower", "crease", "brow", "blush", "ear", "lid", "socket"]
          .flatMap(k => [k + "1", k + "-1"])] },
  },
};
