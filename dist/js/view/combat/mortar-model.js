import * as THREE from "three";
import { mergePainted } from "../../engine/render/model-lod.js";
import { celShade } from "../actors/sd-toon.js";
import { profileGeometry } from "../actors/weapon-model-parts.js";
import { finishMaterial, finishUv } from "../world/machine-finish.js";
import { TRUNNION, BORE_HEIGHT, MUZZLE } from "../../content/combat/mortar.js";

export { TRUNNION, BORE_HEIGHT, MUZZLE };
const TAU = 2 * Math.PI, UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const { sin, cos, exp } = Math;
const STEEL = 0xa9b4bd, EDGE = 0xd2d6d9, SHADE = 0x737780, GUN = 0x49515d;
const CORAL = 0xee898d, CYAN = 0x54cbdf, ROPE = 0x80655a, WHITE = 0xffffff;
const vector = p => new THREE.Vector3(...p);
const polar = (a, r, z) => [r * sin(a), r * cos(a), z];
const bell = x => exp(-x*x);

// A shared albedo sheet: wrapped camouflage canvas, diagonal cord lays
// and a blank strip for the vertex-painted hardware. Colours sampled from
// the user's equipment sheet. No picture is projected onto the model.
function fabric() {
  const n = 512, data = new Uint8Array(n * n * 4).fill(255);
  const sage = [125, 159, 142], pale = [183, 194, 186], pine = [96, 128, 115], sand = [167, 158, 137];
  for (let y = 0; y < n * .94; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, i = (y*n + x)*4;
    if (v > .8) {
      const lay = u*32 - (v - .82)*9, ridge = lay - Math.floor(lay);
      const k = 143 + 86*sin(Math.PI*ridge) + 23*sin(TAU*ridge);
      data[i] = data[i+1] = data[i+2] = k;
      continue;
    }
    const a = TAU*u, t = (v - .03) / .74;
    const f = a + .22*sin(13*t + a) + .041*sin(37*t - 3*a);
    const b = 11*t + .74*sin(6*a - 8*t) + .23*cos(16*a + 27*t);
    const pattern = sin(2*f + .7*b) + cos(1.34*b - 2*f) + .46*sin(b + 6*f) + .13*cos(23*a + 3*b);
    const patch = u > .378 && u < .51 && t > .18 && t < .406;
    const c = patch ? pine : pattern > .42 ? pale : pattern < -1.61 ? sand : pattern < -1.02 ? pine : sage;
    let shade = 1 + .028*sin(2.3*x) + .021*cos(2.9*y) + .023*sin(5*a - 4*t);
    // A darn on the back, with uneven stitches crossing the fabric edge.
    const dx = Math.abs(u - .444) - .066, dy = Math.abs(t - .293) - .113;
    if (Math.max(dx, dy) < .014 && (Math.abs(Math.max(dx, dy)) < .002 ||
        (Math.abs(dx) < .012 && cos(181*t + .8*sin(35*t)) > .84) ||
        (Math.abs(dy) < .014 && cos(205*u) > .87))) shade *= .53;
    for (let j = 0; j < 3; j++) data[i+j] = c[j]*shade;
  }
  const map = new THREE.DataTexture(data, n, n);
  map.name = "Mortar canvas and cord";
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.userData.shared = map.needsUpdate = true;
  return map;
}

// A sleeve slit under the tube. Both turned edges are rolled onto the
// steel. The cloth draws in under each binding and fans out at the mouth.
function sleeve(far) {
  const steps = far ? 16 : 36;
  const rows = far ? [0, .03, .14, .35, .57, .78, .93, 1] :
    [0,.012,.04,.09,.13,.17,.21,.29,.43,.54,.63,.70,.75,.79,.83,.88,.93,.97,.992,1];
  const p = [], uv = [], indices = [];
  for (const [j, t] of rows.entries()) for (let i = 0; i <= steps; i++) {
    const u = i/steps, open = .015 + .81*bell((t-.39)/.27);
    const a = (u - .5)*(TAU - 2*open);
    const fold = sin(6*a + 3*t) + .53*sin(10*a - 6*t) + .27*cos(15*a + 5*t);
    const tail = -.41 + .018*sin(4*a) + .025*cos(3*a-.9) + .056*bell((a+1.84)/.3);
    const mouth = .471 + .028*sin(3*a+1.4) + .018*cos(5*a-.45) - .036*bell((a-1.91)/.29);
    const z = tail + (mouth-tail)*t;
    const pinch = bell((z+.28)/.045) + bell((z-.284)/.045);
    const edge = Math.max(0, 1 - t*4, t*5 - 4);
    const turned = i === 0 || i === steps || !t || t === 1;
    const r = turned ? .134 : .161 + .011*fold*(.38+edge) + .019*edge - .011*pinch +
      .006*sin(a*3 + z*26) + .005*sin(9*a - z*18)*edge;
    p.push(...polar(a, r, z));
    uv.push(u, .03+.74*t);
    if (!i || !j) continue;
    const k = j*(steps+1)+i;
    indices.push(k-steps-2, k-1, k, k-steps-2, k, k-steps-1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function parts(far, paint) {
  const group = new THREE.Group(), palette = new Map();
  function part(geometry, color, finish = "steel", mapped = false) {
    if (!palette.has(color)) palette.set(color, new THREE.MeshBasicMaterial({ color }));
    const uv = geometry.attributes.uv;
    if (!mapped) for (let i = 0; i < uv.count; i++) uv.setXY(i, .5, .97);
    finishUv(geometry, () => finish);
    group.add(new THREE.Mesh(geometry, palette.get(color)));
  }
  function rod(a, b, r, color, end = r, finish = "steel", sides = far ? 6 : 10) {
    const from = vector(a), dir = vector(b).sub(from), centre = from.addScaledVector(dir, .5);
    part(new THREE.CylinderGeometry(end, r, dir.length(), sides)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize())).translate(...centre), color, finish);
  }
  function tube(points, color, finish = "steel") {
    const profile = points.map(([z, radius]) => new THREE.Vector2(radius, z));
    part(new THREE.LatheGeometry(profile, far ? 12 : 28).rotateX(Math.PI / 2), color, finish);
  }
  function cord(points, radius, segments, closed = false) {
    const path = new THREE.CatmullRomCurve3(points.map(vector), closed);
    const geometry = new THREE.TubeGeometry(path, segments, radius, far ? 4 : 7, closed);
    const uv = geometry.attributes.uv, turns = Math.round(path.getLength() / .033);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i)*turns/32, .82 + uv.getY(i)/9);
    part(geometry, ROPE, "rubber", true);
  }
  function finish(name) {
    const source = group.children.slice();
    mergePainted(group, paint);
    for (const piece of source) piece.geometry.dispose();
    const body = group.children[0];
    body.name = name;
    body.castShadow = body.receiveShadow = true;
    body.geometry.userData.shared = true;
    delete body.userData.pieces;
    celShade(body);
    body.removeFromParent();
    return body;
  }
  // Front A-frame, rear stay and spreader. All three non-slip pads land
  // on Y=0 and stay put while the collar above the bearing turns.
  const feet = [[-.39, .28], [.39, .28], [0, -.49]];
  for (const [x, z] of feet) {
    const low = [x, .035, z], high = [x*.086, .55, z*.086];
    const point = t => vector(low).lerp(vector(high), t).toArray();
    rod([x, 0, z], [x, .016, z], .067, GUN, .067, "rubber", 8);
    rod([x, .016, z], [x, .041, z], .066, STEEL, .052, "cast", 8);
    rod(low, high, .031, STEEL, .026);
    rod([0, .221, 0], point(.36), .016, STEEL);
    if (!far) {
      rod(point(.328), point(.393), .034, SHADE);
      rod(point(.036), point(.085), .034, GUN);
      rod(point(.758), point(.794), .028, x > 0 ? CYAN : EDGE, .028, "enamel");
    }
  }
  rod([0,.537,0], [0,.56,0], .112, GUN);
  rod([0,.56,0], [0,.597,0], .119, STEEL, .113);
  if (!far) rod([0,.2,0], [0,.24,0], .032, EDGE);
  const stand = finish("Tripod");

  // A split yoke lets the breech swing almost vertical between its cheeks.
  rod([-.20,.614,0], [.20,.614,0], .031, SHADE);
  for (const sign of [-1, 1]) {
    const x = sign*.203;
    if (far) rod([x,.61,0], [x,.93,-.24], .038, STEEL);
    else {
      part(profileGeometry([[-.044,.604],[.049,.604],[.036,.69],[-.131,.847],[-.192,.971],
        [-.241,.987],[-.293,.945],[-.249,.818],[-.088,.696]], .039).clone().translate(x,0,0), STEEL, "cast");
      rod([x,.641,.024], [x,.682,.021], .026, SHADE);
      rod([x,.686,.021], [x,.818,-.133], .02, EDGE);
      rod([x,.673,-.018], [x+sign*.034,.673,-.018], .026, GUN);
      rod([x+sign*.034,.673,-.018], [x+sign*.038,.673,-.018], .016, EDGE, .016, "steel", 6);
    }
    rod([sign*.083,.93,-.24], [x+sign*.031,.93,-.24], .056, GUN);
    rod([x+sign*.029,.93,-.24], [x+sign*.043,.93,-.24], .045, EDGE, .038);
    if (!far) rod([x+sign*.043,.93,-.24], [x+sign*.05,.93,-.24], .022, SHADE, .022, "steel", 6);
  }
  const cradle = finish("Swivel");

  // Deep bore, cyan liner, stepped silver rings and a ribbed breech.
  tube([[-.45,0],[-.45,.105],[-.425,.134],[.61,.134]], STEEL);
  tube([[-.427,.133],[-.408,.15],[-.356,.15],[-.345,.133]], SHADE);
  tube([[.46,.133],[.48,.143],[.586,.143],[.6,.135]], STEEL);
  tube([[.53,.144],[.542,.144]], GUN);
  tube([[.585,.141],[.597,.168],[.653,.168],[MUZZLE,.157],[MUZZLE,.108]], EDGE);
  tube([[MUZZLE,.108],[.638,.104]], SHADE);
  tube([[.638,.104],[.616,.104]], CYAN, "enamel");
  tube([[.616,.104],[.51,.101],[.51,0]], 0x253844, "blued");
  if (!far) {
    for (const z of [-.32,-.24,-.066,-.025,.52,.58]) tube([[z,.134],[z+.004,.14],[z+.017,.14],[z+.02,.134]], SHADE);
    tube([[.599,.1685],[.607,.1685]], SHADE);
    for (const z of [-.193,-.112]) rod([0,-.128,z],[0,-.141,z],.012,GUN);
  }
  part(sleeve(far), WHITE, "rubber", true);
  const loopZ = (a, end) => end*.282 + .013*sin(2*a+end) - .006*cos(3*a);
  for (const end of [-1,1]) {
    const loop = Array.from({ length: 16 }, (_, i) => {
      const a = i*TAU/16;
      return polar(a, .165+.005*cos(3*a), loopZ(a,end));
    });
    cord(loop, .018, far ? 14 : 34, true);
  }
  // Three tensioned runs. The ends loop back across the two hoops.
  for (const a of [-1.98, .12, 1.98]) {
    const line = (z, offset = 0, r = .176) => polar(a + .13*z + offset, r, z);
    cord([line(-.284), line(-.12,0,.181), line(.135,0,.183), line(.287)], .014, far ? 3 : 8);
    if (far) continue;
    for (const end of [-1,1]) {
      const z = loopZ(a,end);
      cord([line(z-.028,-.09,.159), line(z-.023,-.13,.19), line(z+.017,.115,.199),
        line(z+.034,.12,.168), line(z+.03,-.02,.158)], .015, 9);
      cord([line(z-.016,.12,.164), line(z+.005,-.04,.203), line(z+.015,-.21,.17)], .011, 6);
      if (end < 0) cord([line(z,.01,.188), line(z-.027,.13,.194), line(z-.052,.15,.221)], .012, 5);
    }
  }
  for (const [a, z, size, spin, height] of [[1.16,.385,.079,.18,.183],[1.34,-.15,.074,-.21,.161]]) {
    const normal = vector(polar(a, 1, 0)), at = vector(polar(a, height, z));
    const facing = new THREE.Quaternion().setFromUnitVectors(Z, normal);
    const face = g => g.rotateZ(spin).applyQuaternion(facing).translate(...at);
    part(face(starfish(size, far)), CORAL, "enamel");
    if (!far) for (const [x,y,r] of [[-.014,.013,.007],[.013,.006,.004]]) {
      part(face(new THREE.SphereGeometry(r,7,4).translate(x,y,.033)), 0xffd2bd, "enamel");
    }
  }
  if (!far) for (const a of [1.64, 1.82]) {
    const pin = (r, size, color) => part(new THREE.SphereGeometry(size,9,6)
      .scale(1,1,.84).translate(...polar(a,r,.321)), color, "enamel");
    pin(.166,.019,EDGE);
    pin(.179,.011,CYAN);
  }
  const barrel = finish("Wrapped tube");
  barrel.geometry.translate(0, BORE_HEIGHT, 0);
  for (const material of palette.values()) material.dispose();
  return { stand, cradle, barrel };
}

// Soft five-armed pins, gently domed and with rounded tips.
function starfish(radius, far) {
  const points = Array.from({length: 10}, (_, i) => {
    const a = i*TAU/10, r = radius*(i%2 ? .58 : 1);
    return new THREE.Vector3(-sin(a)*r, cos(a)*r, 0);
  });
  const count = far ? 10 : 40, outline = new THREE.CatmullRomCurve3(points, true);
  const layers = far ? [[.74,-.04],[1,.015],[.5,.032]] : [[.74,-.04],[1,.01],[.93,.021],[.66,.03],[.29,.036]];
  const xyz = [], triangles = [];
  for (const [j, [scale,z]] of layers.entries()) for (let i=0; i<count; i++) {
    const p = outline.getPoint(i/count);
    xyz.push(p.x*scale,p.y*scale,z);
    if (!j) continue;
    const k = j*count+i, next = j*count+(i+1)%count;
    triangles.push(k-count,next-count,k,k,next-count,next);
  }
  const last = layers.length*count;
  xyz.push(0,0,.037);
  for (let i=0; i<count; i++) triangles.push(last-count+i,last-count+(i+1)%count,last);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(xyz.length/3*2),2));
  g.setIndex(triangles);
  g.computeVertexNormals();
  return g;
}

let templates;
export function mortarParts() {
  if (!templates) {
    const paint = finishMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, map: fabric() }));
    paint.userData.lineColor = new THREE.Color(0xd28c87).toArray();
    paint.userData.shared = true;
    templates = [parts(false, paint), parts(true, paint)];
    paint.dispose();
  }
  return templates;
}
