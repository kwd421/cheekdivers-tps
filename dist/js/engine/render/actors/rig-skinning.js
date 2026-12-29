import * as THREE from "three";

// The parts of a rig actor (rig-actor.js) that bend, bent on the GPU: every
// bone's matrix of the frame goes up once in one small texture, and each
// vertex blends the matrices of its own bones (three's skinning has at most
// four; a fold of the robe needs up to twelve). A part's GLSL and uniforms are
// its `placed` (placed-vertices.js), read by its own shaders (rig-shaders.js)
// and by the passes that draw it with another material.
const PER_SET = 4; // bones in one pair of attributes

// The matrices: a row a bone (its three upper rows as texels).
export class BonePalette {
  constructor(count) {
    this.data = new Float32Array(count * 12);
    this.texture = new THREE.DataTexture(this.data, 3, count, THREE.RGBAFormat, THREE.FloatType);
    this.texture.name = "Rig bones";
  }
  // matrices: THREE.Matrix4s, to the rows from `first` on.
  write(matrices, first = 0) {
    const { data } = this;
    for (let i = 0; i < matrices.length; i++) {
      const e = matrices[i].elements, at = (first + i) * 12;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) data[at + r * 4 + c] = e[c * 4 + r];
    }
    this.texture.needsUpdate = true;
  }
  dispose() { this.texture.dispose(); }
}

// Gives the geometry its bones: `joints` and `weights`, `most` a vertex (the
// heaviest first), `first` the palette's row of bone 0. Returns the part's `placed`.
// uniforms.bendLow: the height (the rig's own space) nothing goes under, and
// how much more for what faces up; bendUp: the way up that height is along
// (the world's up in the rig's space: a body laid down by its group, not its pose).
export function bend(geometry, { joints, weights, most, first = 0 }, palette) {
  const count = joints.length / most;
  let used = 1;
  for (let i = 0; i < weights.length; i++) if (weights[i] && i % most >= used) used = i % most + 1;
  const sets = Math.ceil(used / PER_SET);
  for (let s = 0; s < sets; s++) {
    const bones = new Uint16Array(count * PER_SET), shares = new Float32Array(count * PER_SET);
    for (let i = 0; i < count; i++) for (let k = 0; k < PER_SET; k++) {
      const from = s * PER_SET + k;
      if (from >= most) continue;
      bones[i * PER_SET + k] = joints[i * most + from] + first;
      shares[i * PER_SET + k] = weights[i * most + from];
    }
    geometry.setAttribute(`bendBones${s}`, new THREE.BufferAttribute(bones, PER_SET));
    geometry.setAttribute(`bendShares${s}`, new THREE.BufferAttribute(shares, PER_SET));
  }
  return { key: `bend-${sets}`, pars: bendPars(sets),
    uniforms: { bendPalette: { value: palette.texture }, bendLow: { value: new THREE.Vector2(-Infinity, 0) }, bendUp: { value: new THREE.Vector3(0, 1, 0) } } };
}

const each = (sets, text) => Array.from({ length: sets }, (_, s) => text(s)).join("");
const bendPars = (sets) => `uniform highp sampler2D bendPalette;
uniform vec2 bendLow;
uniform vec3 bendUp;
${each(sets, (s) => `attribute vec4 bendBones${s},bendShares${s};\n`)}vec4 bendX,bendY,bendZ;
void bendBy(float bone,float share){if(share==0.)return;int row=int(bone);
bendX+=share*texelFetch(bendPalette,ivec2(0,row),0);bendY+=share*texelFetch(bendPalette,ivec2(1,row),0);bendZ+=share*texelFetch(bendPalette,ivec2(2,row),0);}
void stand(){bendX=bendY=bendZ=vec4(0.);${each(sets, (s) => ["x", "y", "z", "w"].map((c) => `bendBy(bendBones${s}.${c},bendShares${s}.${c});`).join(""))}}
vec3 placed(vec3 p,vec3 n){vec4 q=vec4(p,1.);vec3 r=vec3(dot(bendX,q),dot(bendY,q),dot(bendZ,q));
return r+bendUp*max(0.,bendLow.x+(n.y>0.?bendLow.y:0.)-dot(r,bendUp));}
vec3 turned(vec3 v){return vec3(dot(bendX.xyz,v),dot(bendY.xyz,v),dot(bendZ.xyz,v));}`;

// A part that follows one bone: its matrix moves it, its vertices stay.
export const RIGID_PARS = "void stand(){}vec3 placed(vec3 p,vec3 n){return p;}vec3 turned(vec3 v){return v;}";

// A short curved support in rest space. Centre + weight, normal + rise,
// tangent + half length. Each actor owns one set shared by all its layers.
export function pressUniforms() {
  const vector = () => ({ value: new THREE.Vector4(0, 0, 0, 0) });
  return { contactPress: vector(), pressUp: vector(), pressAlong: vector() };
}

// Limit the flattening to the area in contact, rounding the sides. Apply
// before skinning so colour, outline and depth get the same displacement.
export function pressed(base, contact, radius) {
  const pars = (base?.pars || RIGID_PARS).replace("vec3 placed(", "vec3 originalPlace(");
  return { key: (base?.key || "rigid") + "-press", uniforms: { ...base?.uniforms, ...contact,
    pressRadius: { value: new THREE.Vector3(...radius) } },
  pars: `${pars}
uniform vec4 contactPress,pressUp,pressAlong;
uniform vec3 pressRadius;
vec3 placed(vec3 p,vec3 n){
  if(contactPress.w>0.){
    vec3 v=p-contactPress.xyz,side=cross(pressUp.xyz,pressAlong.xyz);
    float x=dot(v,side)/pressRadius.x,y=dot(v,pressUp.xyz);
    float z=abs(dot(v,pressAlong.xyz)),u=min(1.,z/pressAlong.w);
    float d=pressUp.w*u*u-y;
    float fade=(1.-smoothstep(.2,1.,abs(x)))
        *(1.-smoothstep(0.,pressRadius.z,z-pressAlong.w))
        *(1.-smoothstep(.57,1.,abs(y)/pressRadius.y));
    float lift=.5*(d+sqrt(d*d+.000027));
    p+=(pressUp.xyz+side*(.32*x))*(lift*fade*contactPress.w);
  }
  return originalPlace(p,n);
}` };
}
