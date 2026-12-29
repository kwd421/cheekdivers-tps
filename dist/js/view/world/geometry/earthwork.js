import * as THREE from "three";
import { box, mesh, cylinder } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";

// Sections of packed soil with a turfed crown. Build on the long axis of
// the actual solid. Use the same profile twice at every seam between lifts.
export function earthwork(g, w, h, d) {
  const length = Math.max(w,d), radius = Math.min(w,d) / 2;
  const n = Math.ceil(length / .48);
  const cuts = [[-.2,.23], [.23,.015], [.51,-.12], [.70,-.22], [.77,-.18], [.85,-.24], [.94,-.46]];
  const colors = ["#906340","#ae7952","#b88955","#664628","#49823a","#6da54a"];
  const crest = (x, sign) => .071 * Math.sin(x * 3.26 + sign + length) + .082 * Math.sin(x*1.36 - sign);
  for (let k = 0; k < colors.length; k++) {
    const shape = new THREE.BoxGeometry(length,1,2,n,1,4);
    const p = shape.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), sign = p.getZ(i);
      const j = k + (p.getY(i) > 0 ? 1 : 0), [y,dr] = cuts[j];
      // Roll the turf over the shoulder, with rounded, battered ends at a gate.
      const end = Math.max(0, 1 - (length/2 - Math.abs(x)) * 1.5);
      const wave = Math.sin(1.7*x + 2.1*j + sign + length);
      const lip = j === 3 || j === 4 ? .062 * Math.cos(4*x + sign) : 0;
      const ridge = j === 6 ? .06*h * (1 - sign*sign) : 0;
      const height = y*h + crest(x,sign) + lip + .037*wave + ridge - end*(.06+.12*y);
      const edge = dr + .074*Math.sin(2*x + y + sign) - end*.17;
      // Keep the fill behind the revetment, even at the top of a crest.
      const width = j < 4 ? Math.min(edge, .074 - .28*height/h) : edge;
      p.setXYZ(i, x - Math.sign(x)*end*(.34*y + .19*sign*sign + .037*wave),
        height, sign * (radius + width));
    }
    // Only the last section needs a cap. Don't bake all the buried faces.
    const index = [];
    for (const face of shape.groups) {
      if (face.materialIndex === 3 || (face.materialIndex === 2 && k + 1 < colors.length)) continue;
      index.push(...shape.index.array.subarray(face.start, face.start + face.count));
    }
    shape.clearGroups();
    shape.setIndex(index);
    shape.computeVertexNormals();
    mesh(shape, material(colors[k]), g);
  }
  // A few clumps break the silhouette. They bake into the same rigid batch.
  for (let i = 1; i < n; i++) {
    const x = length * (i/n - .5), sign = i % 2 ? 1 : -1;
    if (Math.sin(x * 2.7 + sign) < -.54) continue;
    for (let k = -1; k <= 1; k++) {
      const y = .94*h + crest(x,sign), size = .24 + .14 * Math.sin(i*2 + k);
      const leaf = cylinder(g,x+k*.098,y+.045,sign*.48,.067,size,k ? "#77ae42" : "#9ac755",3,.001);
      leaf.rotation.z = -k * .68;
      leaf.rotation.x = sign * .35;
    }
  }
  // Uprights and short timber runs retain the cut faces at entrances.
  // Stagger opposite rows by a full collar width where two banks meet.
  const bays = Math.ceil(length / 2.8), step = (length - .54) / bays;
  for (const side of [-1,1]) {
    for (let i = 0; i <= bays; i++) {
      const x = step*(i-bays/2) + side*.125, y = h * (.8 + .065*Math.sin(i*5+side));
      const lean = .28 / h;
      const timber = cylinder(g, x, y/2-.05, side*(radius+.17-y*lean/2), .11,y+.19,"#70462d",6,.094);
      timber.rotation.x = -side * Math.atan(lean);
      cylinder(g,x,y-.105,side*(radius+.17-(y-.105)*lean),.114,.112,"#474043",6).rotation.x = timber.rotation.x;
      if (i === bays) continue;
      const courses = (i + bays + side) % 3 === 1 ? 2 : Math.floor(h * 2.48);
      for (let j = 0; j < courses; j++) {
        const py = .158 + j * .272;
        // Set opposite ends at different lengths where adjacent banks turn.
        box(g, x+step/2, py, side*(radius+.07-lean*py), step-.065-side*.035, .262, .13,
          (j+i)%2 ? "#9f6e43" : "#885630", 0).rotation.x = timber.rotation.x;
      }
    }
  }
  if (w < d) {
    const turn = new THREE.Matrix4().makeRotationY(Math.PI/2);
    for (const part of g.children) part.applyMatrix4(turn);
  }
}
