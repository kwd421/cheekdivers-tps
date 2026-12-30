import * as THREE from "three";
import { material } from "../../../engine/world/materials.js";
import { mesh, box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { assembly } from "./props.js";
import { RIM, STEEL, SIGNAL, INSET, EDGE, YARD, CAP, LID, PLATE } from "./factory-paint.js";

// Large outdoor structures: bridges and water wheels.
export function bridge(
  parent,
  {
    x = 0,
    z = 0,
    y = 0,
    length = 15,
    width = 4,
    rot = 0,
  } = {},
) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rot;
  parent.add(g);
  const {PINE,JADE,STONE,CLAY,FLAX}=YARD;
  const deck=new THREE.Group(), parts=new THREE.Group();
  box(deck,0,-.14,0,length,.39,width,STONE,0);
  // Exactly twelve triangles in the physics world. The footings, expansion
  // joints and trusses are decorative. Rails have their own shot records.
  assembly(g,deck).name="road-bed";
  const half=length/2, bays=Math.ceil(length/3.9), pitch=length/bays;
  for (const side of [-1,1]) {
    const z=side*(width/2-.11), foot=side*(half-.92);
    // Split abutment and a chamfered stone return wall at the road edge.
    box(parts,foot,-2.67,0,1.8,4.7,width+.34,STONE,.11);
    box(parts,foot,-.46,0,2.03,.33,width+.54,CAP,.065);
    for (const f of [-1,1]) {
      box(parts,foot+side*.18,.52,f*2.4,1.3,1,.52,PINE,.105);
      box(parts,foot+side*.18,1.036,f*2.4,1.37,.125,.59,FLAX,.051);
      for (let j=0;j<3;j++)
        box(parts,foot+side*.18,.276+j*.22,f*2.67,1.05,.10,.025,SIGNAL,0).rotation.z=side*.5;
    }
    const girder=z-side*.34;
    box(parts,0,-.432,girder,length,.26,.41,PINE,0);
    box(parts,0,-1.28,girder,length-2,.18,.33,JADE,0);
    box(parts,0,.182,z,length,.29,.45,STONE,.05);
    box(parts,0,.957,z,length-.64,.167,.24,JADE,.041);
    box(parts,0,.942,z-side*.125,length-2,.059,.023,FLAX,0);
    for (const h of [.51,.745])
      cylinder(parts,0,h,z,.044,length-2,STEEL,7).rotation.z=Math.PI/2;
    for (let i=0;i<bays;i++) {
      const x=-half+pitch*i;
      const bottom=x+.5*pitch;
      for (const end of [-1,1]) beam(parts,[bottom,-1.285,girder],[bottom+end*pitch*.5,-.43,girder],.17,PINE,0);
      for (const d of [-.226,.226]) {
        const gusset=box(parts,bottom+d,-1.106,girder+.101*side,.318,.337,.085,STEEL,0);
        gusset.rotation.z=d*2;
      }
      const pole=box(parts,bottom,.618,z,.184,.746,.187,PINE,.024);
      pole.userData.print=PLATE.iron;
      box(parts,bottom,.795,z,.21,.117,.216,i%3===0 ? CLAY : FLAX,0);
      cylinder(parts,bottom,.447,z-side*.104,.047,.051,EDGE,6).rotation.x=Math.PI/2;
      if (!i) continue;
      box(parts,x,-.47,side*1.04,.18,.23,2.08,STEEL,0);
      box(parts,x,.055,side*1.058,.064,.009,2.106,RIM,0);
      box(parts,x-.059,.056,side*1.058,.02,.01,2.106,LID,0);
    }
    // Reflector lines terminate in a run of staggered approach chevrons.
    box(parts,0,.061,side*1.942,length-.48,.006,.114,SIGNAL,0);
    for (let n=0;n<Math.floor(length*.49);n++)
      box(parts,-half+1.2+n*2,.06,side*1.697,.648,.004,.108,EDGE,0);
    for (let n=0;n<5;n++) {
      const x=foot-side*(n*.29+.36);
      box(parts,x,.067,side*1.685,.125,.009,.63,n%2 ? INSET : FLAX,0).rotation.y=-.35;
    }
  }
  assembly(g,parts);
  return g;
}

export function waterWheel(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  const rim = material("#564837");
  for (const zz of [-0.7, 0.7]) {
    const tor = mesh(new THREE.TorusGeometry(2.6, 0.12, 6, 24), rim, g, [
      0,
      0,
      zz,
    ]);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      beam(
        g,
        [Math.cos(a) * .205, Math.sin(a) * .205, zz],
        [Math.cos(a) * 2.6, Math.sin(a) * 2.6, zz],
        0.12,
        "#67513b",
      );
    }
  }
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const b = box(
      g,
      Math.cos(a) * 2.53,
      Math.sin(a) * 2.53,
      0,
      0.7,
      0.19,
      1.6,
      "#997b50",
    );
    b.rotation.z = a;
  }
  const axle = cylinder(g, 0, 0, 0, 0.26, 2.2, "#3a4944");
  axle.rotation.x = Math.PI / 2;
  return g;
}
