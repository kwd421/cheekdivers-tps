import { command, forkRelay } from "./r41-command.js";
import { inspection } from "./inspection.js";
import { powerTrailer } from "./power-trailer.js";
import { penstocks, timberBay, spools, newsprint } from "./field-stock.js";
import { guardDeck, barrier, revetment } from "./guard-post.js";
import * as THREE from "three";
import { hall, observationDeck } from "./factory-hall.js";
import { curtain, bastion, gatehouse, chimneys, shell, pipe, plate } from "./citadel.js";
import { barracks, booth, service, skid, derrick, transfer } from "./field-quarters.js";
import { earthwork } from "./earthwork.js";
import { mesh, box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { INSET, RIM, EDGE, SIGNAL, PAD, RADIO, BLUE, STEEL, RED, FRAME, DEEP, IVORY, BASE, CAP,
  GLASS, LAMP, WARN, COIL, PLATE, JACKET, RIB, MAST, LID, TIP, TAG, facade } from "./factory-paint.js";

// Fold the same printed grille into a pressed lip and a return under
// the flange. Four nested rectangles stay flat in the original style.
function ventFace(w, h) {
  const shape = new THREE.BufferGeometry(), points = [], uv = [], faces = [];
  for (const a of [0, .035, .071, .10]) {
    const i = points.length/3;
    for (const [u, v] of [[a,a],[1-a,a],[1-a,1-a],[a,1-a]]) {
      points.push((u-.5)*w, (v-.5)*h, 0);
      uv.push(u, v);
    }
    if (i) for (let j = 0; j < 4; j++) {
      const p = i+j, q = i+(j+1)%4;
      faces.push(p-4, q-4, q, p-4, q, p);
    }
  }
  shape.setIndex([...faces, 12,13,14, 12,14,15]);
  shape.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  shape.computeVertexNormals();
  return shape;
}

// A field block is still one solid. The cap, plinth and recessed faces
// describe that box. Only small roof features are decorative.
export function print(g, type, x, y, z, w, h, yaw = 0) {
  const shape = type === PLATE.louvre ? ventFace(w, h) : new THREE.PlaneGeometry(w, h);
  const face = mesh(shape, material(EDGE), g, [x, y, z]);
  face.userData.print = type;
  face.rotation.y = yaw;
}

// An insulated vessel with a flanged foot, ribbed jacket and a front service
// line. Keep the valves within a hand's breadth of the solid 2 m footprint.
function bufferTank(g, w, h, d) {
  const r = Math.min(w, d) * .5;
  const band = (y, radius, depth, paint, end = radius) =>
    cylinder(g, 0, y, 0, r*radius, depth, paint, 24, r*end);
  shell(g, w, d, -.14, .17, .224, BASE, .056, h);
  band(.22, .931, .12, INSET);
  band(.34, .926, .12, COIL, .82);
  band(h*.5-.11, .821, h-.95, JACKET);
  band(.466, .864, .104, BLUE);
  band(h-.635, .862, .108, COIL);
  for (const y of [.535, h-.57]) band(y, .858, .032, RADIO);
  for (let i = 1; i < 12; i++) {
    const a = i*Math.PI/6;
    box(g, Math.sin(a)*.819*r, h*.5-.065, Math.cos(a)*.819*r, .043, h-1.106, .046, RIB, 0).rotation.y = a;
  }
  const dome = [[.822, .573], [.819, .501], [.772,.408], [.68,.332], [.54,.28], [.29,.226]];
  const curve = dome.map(([x,y]) => new THREE.Vector2(x*r, h-y));
  mesh(new THREE.LatheGeometry(curve, 24), material(BLUE), g);
  band(h-.223, .376, .086, INSET);
  band(h-.134, .438, .116, EDGE, .38);
  band(h-.043, .236, .073, STEEL);
  const z = r*.84;
  for (const s of [-1,1]) {
    const x = s * .742 * r;
    pipe(g, [[x,.17,.59],[x,.74,.59],[x,h-.736,.59],[x,h-.467,.57],
      [x*.925,h-.35,.507],[x*.729,h-.35,.337]],.065,s>0 ? EDGE : COIL);
    for (const y of [.431,h-.637]) cylinder(g, x,y,.59,.095,.089,STEEL,10);
    box(g, x, .196, .605, .216,.08,.24, RIM, 0);
    for (const sign of [-1,1]) cylinder(g, x, .194, sign*.766, .053, .07, STEEL, 6);
  }
  // The brass manifold connects the dial to the shut-off wheel.
  cylinder(g, 0, 1.23, z, .068, .96, SIGNAL, 10);
  cylinder(g, 0, 1.694, z+.042, .261, .197, INSET, 24).rotation.x = Math.PI/2;
  cylinder(g, 0, 1.694, z+.147, .253, .056, EDGE, 24).rotation.x = Math.PI/2;
  print(g, PLATE.dial, 0, 1.694, z+.18, .405,.405);
  cylinder(g, 0, .872, z+.014, .133, .158, STEEL, 8).rotation.x = Math.PI/2;
  cylinder(g, 0, .872, z+.166, .061, .217, DEEP, 8).rotation.x = Math.PI/2;
  mesh(new THREE.TorusGeometry(.185,.033,6,18), material(RED), g, [0,.872,z+.214]);
  for (const a of [-1,1]) box(g,0,.872,z+.214+a*.012,.39,.044,.037,RED,0).rotation.z = a*Math.PI/4;
  cylinder(g, 0, .872, z+.246, .051, .052, SIGNAL, 6).rotation.x = Math.PI/2;
  const a = .563;
  box(g,.839*r*Math.sin(a),1.382,.839*r*Math.cos(a),.212,1.212,.125,STEEL,.022).rotation.y = a;
  print(g, PLATE.level, (.839*r+.065)*Math.sin(a), 1.382, (.839*r+.065)*Math.cos(a), .167,1.101,a);
}

// Positive local z always faces the console apron selected on the map.
function consolePanel(g, d) {
  const f = d / 2;
  box(g, 0, 1.33, f, 1.83, 2.64, .18, BLUE, .08);
  box(g, 0, 1.44, f + .032, 1.74, 1.77, .132, INSET, .038);
  for (const s of [-1, 1]) {
    box(g, s * .846, 1.35, f + .096, .122, 2.13, .13, SIGNAL, .028);
    box(g, s * .846, 2.16, f + .17, .125, .18, .05, RADIO, 0);
  }
  box(g, 0, 1.59, f + .106, 1.46, .982, .162, STEEL, .048);
  box(g, 0, 1.59, f + .175, 1.35, .865, .094, INSET, .036);
  print(g, PLATE.scope, 0, 1.59, f+.226, 1.295, .806);
  box(g, 0, .98, f + .16, 1.57, .13, .42, EDGE, 0);
  box(g, 0, .899, f+.17, 1.59,.071,.436,INSET,0);
  box(g, 0, .679, f+.135, 1.243,.273,.217,STEEL,0);
  print(g, PLATE.louvre, 0, .679, f+.247, 1.191,.225);
  box(g, 0, 2.48, f + .1, 1.96, .25, .49, SIGNAL, .077);
  box(g, 0, 2.35, f + .18, 1.26, .046, .26, LAMP, 0);
  box(g, 0, .28, f + .08, 1.89, .38, .31, RIM, .07);
  for (let i = 0; i < 6; i++)
    box(g, -.6+i*.157, 1.07, f+.28, .126, .056, .115, i===0 ? RED : INSET, 0);
  box(g,.516,1.066,f+.28,.29,.056,.149,LAMP,0);
}
function ribs(g, w, d, y, h, color, width, height) {
  for (const x of [-1, 1]) for (const z of [-1, 1])
    facade(box(g, x * (w / 2 - width / 2), y, z * (d / 2 - width / 2), width, h, width, color, 0), height);
}

// A dished reflector with a rolled rim. Rotate all parts from the same
// pivot so the three booms converge at the feed on the optical axis.
export function reflector(g) {
  const pivot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(.75, 0, -.73));
  const lathe = (paint, path) => {
    const profile = new THREE.LatheGeometry(path.map(([r, h]) => new THREE.Vector2(r, h)), 24);
    mesh(profile, material(paint), g).applyMatrix4(pivot);
  };
  lathe(BLUE, [[.2, -.19], [.74, -.11], [1.49, .11], [2.23, .58]]);
  lathe(SIGNAL, [[2.23, .58], [2.34, .67], [2.33, .79], [2.24, .83]]);
  lathe(RADIO, [[2.24, .83], [1.53, .34], [.79, .09], [.2, .04]]);
  cylinder(g, 0, -.12, 0, .45, .44, RIM, 10, .31).applyMatrix4(pivot);
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3;
    beam(g, [2.25 * Math.sin(a), .75, 2.25 * Math.cos(a)], [0, 2.42, 0], .067, BLUE).applyMatrix4(pivot);
  }
  cylinder(g, 0, 2.42, 0, .31, .48, SIGNAL, 10, .19).applyMatrix4(pivot);
  cylinder(g, 0, 2.68, 0, .17, .14, RED, 10, .095).applyMatrix4(pivot);
  return pivot;
}

export const TRIM = {
  barracks, booth, service, skid, guardDeck, barrier, revetment, transfer, derrick, command, forkRelay,
  inspection, timberBay, penstocks, spools, newsprint, powerTrailer,
  earthwork, curtain, hall, bastion, gatehouse, chimneys,
  terminal(g, w, h, d) {
    // A recessed transceiver in the existing waist-high collision box.
    shell(g, w, d, -.07, .18, .077, INSET, .03);
    shell(g, w - .07, d - .044, .14, .69, .072, BLUE);
    shell(g, w - .04, d - .02, .61, .78, .074, RIM);
    shell(g, w - .05, d - .03, .74, h - .025, .086, EDGE, .036);
    box(g, 0, h - .023, 0, w * .74, .028, d * .7, INSET, 0);
    box(g, -.048, h - .009, 0, w * .48, .018, d * .57, PAD, .008);
    for (const s of [-1, 1]) {
      box(g, 0, .48, s * .254, .49, .21, .038, INSET, 0);
      for (let i = 0; i < 3; i++)
        box(g, (i - 1) * .115, .48, s * .275, .078, .092, .014, PAD, 0);
      box(g, s * .386, .48, 0, .12, .57, d, RIM, .033);
      box(g, s * .386, .33, 0, .124, .1, d + .01, SIGNAL, 0);
      box(g, .239, h - .011, s * .071, .07, .022, .066, s < 0 ? RED : RADIO, 0);
    }
  },
  rampart(g, w, h, d, color) {
    // Precast slabs with flared feet. The gap between the lips reads as
    // a seam from behind cover. Cables always run along the wall.
    const along = w >= d, length = Math.max(w, d), depth = Math.min(w, d);
    const count = Math.max(1, Math.round(length / 3.6)), step = length / count;
    const first = g.children.length;
    // Terminate the core inside the cap at every wall height.
    box(g, 0, (h-.26)/2, 0, length-.08, h-.2, depth-.34, BASE, 0);
    for (let i = 0; i < count; i++) {
      const x = (i + .5 - .5 * count) * step;
      const plate = (y, top, wide, thick, c, taper = 0) => {
        shell(g, wide, thick, y, top, .084, c, taper, h).position.x = x;
      };
      plate(-.14, .29, step - .012, depth, BASE);
      plate(.27, .88, step - .024, depth, color, .115);
      plate(.85, h - .41, step - .034, depth - .23, color);
      // Leave room for both sides of the flared lip at the joint.
      plate(h - .44, h - .28, step - .027 - 2*.077, depth - .19, BASE, -.077);
      plate(h - .27, h - .06, step - .013, depth + .012, CAP, .034);
      for (const side of [-1, 1]) {
        const z = side * (.5 * depth - .095);
        for (const a of [-1, 1]) {
          const lug = box(g, x + a * (step * .5 - .137), h - .62, z, .115, .21, .077, BASE, 0);
          lug.rotation.z = a * .42;
        }
        if (i !== count - 1) {
          const q = x + step / 2;
          if (side > 0) box(g, q, h - .21, 0, .102, .69, .102, RIM, 0);
          const tag = box(g, q, .67, z + side * .073, .68, .145, .1, SIGNAL, 0);
          tag.rotation.z = -.27;
        } else if (length >= 4) {
          // One electrical warning sign by the end joint.
          const outer = side * (.5 * depth + .025);
          for (const [size, paint, inset] of [[.415, INSET, 0], [.33, TAG, .023]]) {
            const plate = cylinder(g, x, h - .29, outer + side*inset, size, .042, paint, 3);
            plate.rotation.x = -Math.PI/2;
          }
          for (const k of [-1, 1]) {
            const spark = box(g, x - k * .026, h - .29 + k * .064, outer + side * .058, .058, .16, .045, INSET, 0);
            spark.rotation.z = -.49;
          }
        }
      }
      if (length > 3) for (const sign of [-1,1]) {
        const cord = box(g, x + sign * step * .25, h + .02, 0, Math.hypot(step/2,.194), .052, .052+sign*.006, INSET, 0);
        cord.rotation.z = sign * Math.atan2(.194,step/2);
      }
    }
    for (const sign of [-1, 1]) {
      const x = (length/2-.16)*sign;
      facade(box(g, x, h/2-.07, 0, .26, h, depth-.025, CAP, 0), h);
      if (length < 3) continue;
      box(g, x, .79, 0, .27, .14, depth+.026, DEEP, 0);
      box(g, x, h-.48, 0, .274, .093, depth+.027, DEEP, 0);
      // Stop the end strip inside its own slab where a lower run meets it.
      box(g, x + sign * .113, h * .51, 0, .07, h-.75, depth * .61, BASE, 0);
      box(g, x, 1.16, 0, .277, .41, depth+.03, WARN, 0);
    }
    if (!along) {
      const turn = new THREE.Matrix4().makeRotationY(Math.PI/2);
      for (let i = first; i < g.children.length; i++) g.children[i].applyMatrix4(turn);
    }
  },
  bunker(g, w, h, d, color, service = false) {
    // Small blocks flanking the central mast are sealed buffer tanks.
    if (Math.max(w, d) <= 2.1 && !service) return bufferTank(g, w, h, d);
    // A concrete skirt, louvres, cool glazing and a warm header.
    shell(g, w, d, -.13, .425, .17, BASE, .065, h);
    shell(g, w-.076, d-.076, .33, h*.57, .16, service ? EDGE : color, 0, h);
    shell(g, w-.156, d-.156, h*.54, h*.806, .23, GLASS, 0, h, [h*.59, h*.767]);
    shell(g, w+.02, d+.02, h*.54, h*.59, .14, service ? COIL : FRAME, .034, h);
    shell(g, w-.053, d-.053, h*.767, h-.19, .16, color, 0, h);
    shell(g, w+.052, d+.052, h-.19, h, .22, service ? BLUE : FRAME, .08, h);
    ribs(g, w-.035, d-.035, h*.52, h-.31, service ? STEEL : FRAME, .18, h);
    for (const side of [-1,1]) {
      const x = side * w*.303;
      const panel=h*.54-.434;
      plate(g,0,.411+panel/2,side*(d/2-.012),w-.446,panel,side>0?0:Math.PI,service ? EDGE : color);
      plate(g,side*(w/2-.012),.411+panel/2,0,d-.446,panel,side*Math.PI/2,service ? EDGE : color);
      for (const k of [-1,1]) {
        print(g, PLATE.louvre, x, .91, k*(d/2+.008), w*.18, .68, k<0 ? Math.PI : 0);
        // Only the exposed ends of each mullion. Full spans overlap inside the glazing.
        facade(box(g, x, h*.68, k*((d-.093)/2-.08), .15, h*.22, .16, IVORY, 0), h);
        facade(box(g, k*((w-.093)/2-.08), h*.68, side*d*.223, .16, h*.22, .15, IVORY, 0), h);
      }
      facade(box(g, x, h*.401, 0, .106, h*.704, d-.012, service ? COIL : DEEP, 0), h);
      // Side access hatch between vertical guides, below the sill.
      const wall = side*w*.5;
      box(g, wall,.93,0,.104,1.09,d*.536,STEEL,0);
      print(g, PLATE.louvre, wall+side*.055,.93,0,d*.48,.91,side*Math.PI/2);
      for (const k of [-1,1]) {
        box(g,wall,.94,k*d*.29,.11,1.24,.12,service ? BLUE : FRAME,0);
        box(g,wall+side*.061,.70,k*d*.29,.018,.34,.117,WARN,0);
      }
    }
    if (service) return;
    // Sawtooth skylights. Clear the visual top of cover; only the
    // thin exhaust stacks break the sky above the ridge.
    const along = w >= d, length = Math.max(w,d), depth = Math.min(w,d);
    const first = g.children.length;
    const count = Math.floor(length / 1.85), period = length/count;
    for (let i = 0; i < count; i++) {
      const x = (i+.5)*period-length/2;
      box(g, x, h+.093, 0, period-.088, .203, depth*.89, DEEP, 0);
      for (const k of [-1,1]) {
        const panel = box(g, x+k*period*.235, h+.213, 0, period*.509, .127, depth*(k<0 ? .948 : .928), k<0 ? RED : STEEL, 0);
        panel.rotation.z = -k*.342;
      }
    }
    const left = -.319*length;
    for (const [x, extent] of [[left, 2.15], [left+Math.max(.61,.135*length),1.28]]) {
      const z=-depth*.35;
      cylinder(g, x, h+.27, z, .287, .56, DEEP, 10);
      for (let i=0; i<4; i++) cylinder(g, x, h+.48+extent*(i+.5)/4, z, .196, extent/4, i%2 ? RED : CAP, 12);
      cylinder(g, x, h+extent+.47, z, .24, .113, FRAME, 12);
    }
    if (!along) {
      const turn = new THREE.Matrix4().makeRotationY(Math.PI/2);
      for (let i = first; i < g.children.length; i++) g.children[i].applyMatrix4(turn);
    }
  },
  lookout(g, w, h, d, color) {
    // A glazed control room on a short service tower. The paired vertical
    // strips stay visible between the wall and the roof from a TPS camera.
    const r = Math.min(w, d) / 2;
    shell(g, w, d, -.09, .72, .12, BASE, .08, h);
    shell(g, w - .06, d - .06, .56, h - 1.62, .21, color, .042, h);
    ribs(g, w - .09, d - .09, (h - 1.14) / 2, h - 1.93, FRAME, .145, h);
    for(const s of [-1,1]) {
      plate(g,0,h/2-.693,s*(d/2-.044),w-.503,h-2.817,s>0?0:Math.PI,color);
      plate(g,s*(w/2-.044),h/2-.693,0,d-.503,h-2.817,s*Math.PI/2,color);
      cylinder(g,.335*s,h*.394,-d/2-.297,.036,h-.939,LID,7);
      for(const y of [.69,h-2.24])
        beam(g,[s*.335,y,-d/2-.297],[s*.335,y,-d/2],.049,STEEL,0);
    }
    for(let y=.469;y<h-1.283;y+=.314) box(g,0,y,-d/2-.298,.681,.053,.06,STEEL,0);
    // Fit each pane to its own facade. Full-depth crossed strips used to
    // leave the glass and both metal frames sharing the same top face.
    for (const sign of [-1,1]) for (const side of [-1,1]) {
      const z = side*(d/2-.068), x = side*(w/2-.068);
      box(g, sign*.21, 3.06, z, .21, 2.31, .078, STEEL, 0);
      box(g, sign*.21, 3.06, z+side*.043, .12, 2.19, .026, GLASS, 0);
      box(g, x, 3.06, sign*.21, .078, 2.31, .21, STEEL, 0);
      box(g, x+side*.043, 3.06, sign*.21, .026, 2.19, .12, GLASS, 0);
    }
    shell(g, w-.065, d-.065, h-2.18, h-1.66, .23, FRAME, -.29);
    shell(g, w+.56, d+.56, h-1.66, h-1.49, .27, RED, 0, h);
    shell(g, w+.39, d+.39, h-1.49, h-.43, .27, GLASS, -.06, h, [h-1.49, h-.49]);
    ribs(g, w+.28, d+.28, h-.93, 1.11, IVORY, .16, h);
    // Each mullion belongs to one pane. Full-depth beams had coincident
    // tops at the centre and drew two walls inside the lookout.
    for (const s of [-1,1]) {
      facade(box(g, 0, h-.94, s*(d/2+.205), .096, 1.12, .12, STEEL, 0), h);
      facade(box(g, s*(w/2+.205), h-.94, 0, .12, 1.12, .096, STEEL, 0), h);
    }
    shell(g, w+.85, d+.85, h-.49, h-.36, .27, DEEP);
    shell(g, w+.82, d+.82, h-.36, h, .27, RED, .34);
    cylinder(g, 0, h+.09, 0, .48*r, .24, IVORY, 12, .39*r);
    box(g, 0, h+.73, 0, .095, 1.28, .095, RIM, 0);
    cylinder(g, 0, h+1.38, 0, .125, .23, RED, 8);
    observationDeck(g,w,h,d);
  },
  silo(g, w, h, d, color) {
    const r = Math.min(w,d) * .471, lip=h-2.92;
    shell(g, w, d, -.1, .59, .18, BASE, .08, h);
    shell(g,w-.12,d-.12,.48,lip-.183,.22,DEEP,0,h);
    for(const s of [-1,1]) {
      const x=w/2-.186, z=d/2-.188;
      plate(g,0,lip/2+.183,s*(d*.5-.049),w-.596,lip-.774,s>0?0:Math.PI,FRAME);
      plate(g,s*(w*.5-.049),lip/2+.183,0,d-.596,lip-.774,s*Math.PI/2,FRAME);
      for(const j of [-1,1]) {
        box(g,s*x,(lip+.447)/2,j*z,.19,lip-.343,.19,RED,0);
        beam(g,[s*.083,.563,j*(z+.112)],[s*x,lip-.174,j*(z+.112)],.119,RED,0);
        beam(g,[j*(x+.112),.563,s*.083],[j*(x+.112),lip-.174,s*z],.119,RED,0);
      }
    }
    shell(g, w-.035, d-.035, h-3.15, h-2.92, .12, FRAME);
    const tank=cylinder(g,0,h-1.77,0,r,2.37,color,20,.77*r);
    tank.userData.print=PLATE.cladding;
    const {uv}=tank.geometry.attributes;
    for(let i=0;i<uv.count;i++) uv.setX(i,uv.getX(i)*.5);
    for (const [at, rad, paint] of [[2.9,1.034,RED], [2.64,1.02,FRAME], [1.11,.875,RED], [.59,.847,FRAME]])
      cylinder(g, 0, h-at, 0, rad*r, .14, paint, 16);
    cylinder(g, 0, h-.32, 0, .83*r, .55, CAP, 16, .98*r);
    cylinder(g, 0, h-.052, 0, 1.022*r, .115, EDGE, 16);
    cylinder(g, 0, h+.011, 0, .9*r, .021, INSET, 16);
    for (const x of [-1,1]) {
      cylinder(g, x*.94, h-1.82, .46, .104, 2.64, COIL, 8);
      cylinder(g, x*.94, h-.76, .46, .13, .17, RED, 8);
      pipe(g,[[x*.94,h-.737,.46],[x*.94,h-.496,.46],[x*.766,h-.384,.44],[x*.49,h-.365,.34]],.081,COIL);
    }
    pipe(g,[[-.613,lip+.117,.719],[-.608,lip+.244,.952],[-.339,lip+.301,1.043],
      [.263,lip+.333,1.043],[.372,lip+.447,.712]],.048,STEEL);
    cylinder(g,0,lip+.558,.964,.046,.434,STEEL,7);
    cylinder(g,0,lip+.806,.902,.242,.232,RIM,12).rotation.x=Math.PI/2;
    print(g,PLATE.dial,0,lip+.804,1.024,.407,.407);
    cylinder(g,.253,h+.044,.213,.232,.198,STEEL,12);
    cylinder(g,.253,h+.171,.213,.298,.086,RED,12,.154);
  },
  beacon(g, w, h, d, color) {
    // A low, rounded runway light with a recessed lens, four skid
    // brackets, and a taller stack on the far corner of the landing site.
    const r = Math.min(w / 2, d / 2, h / 1.12), tower = h > 1.7 * r;
    const ring = (y, high, radius, paint, top = radius) =>
      cylinder(g, 0, y, 0, radius * r, high, paint, 12, top * r);
    box(g, 0, .12 * r, 0, w, .31 * r, d, INSET, .14 * r);
    box(g, 0, .36 * r, 0, w * .94, .35 * r, d * .94, color, .11 * r);
    ring(.58 * r, .14 * r, .94, EDGE, .86);
    if (tower) {
      const body = h - 1.11 * r;
      ring(body / 2 + .62 * r, body, .79, MAST, .68);
      for (const y of [.78 * r, h - .75 * r]) ring(y, .1 * r, .82, SIGNAL);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI * i / 2, c = Math.cos(a), s = Math.sin(a);
        const lamp = box(g, s * .758 * r, h * .53, c * .758 * r, .38 * r, body * .61, .065 * r, PAD, 0);
        lamp.rotation.set(-.052, a, 0, "YXZ");
      }
    }
    ring(h - .47 * r, .15 * r, .84, RIM, .96);
    ring(h - .28 * r, .25 * r, .89, PAD, .85);
    ring(h - .14 * r, .09 * r, .94, INSET, .86);
    ring(h - .05 * r, .1 * r, .72, LID, .5);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const y = h * .5, a = Math.atan2(x, z);
      const foot = box(g, x * .76 * r, y, z * .76 * r, .38 * r, h - .35 * r, .29 * r, EDGE, 0);
      foot.rotation.y = a;
      const band = box(g, x * .76 * r, y, z * .76 * r, .4 * r, .19 * r, .32 * r, SIGNAL, 0);
      band.rotation.y = a;
    }
  },
  depot(g, w, h, d, color) {
    TRIM.bunker(g, w, h, d, color, true);
    // A tapered truss and transverse array distinguish the supply depot
    // from the larger dish above the main compound.
    // The packs are on the +z face. Mark the pickup side even when
    // the lattice antenna is above the shoulder camera.
    const z = d*.5;
    facade(box(g, 0, h - .42, 0, w, .22, d, PAD, 0), h);
    box(g, 0, h*.565, z, w*.61, .12, .45, COIL, 0);
    box(g, 0, .94, z, 1.03, .94, .16, BLUE, 0);
    box(g, 0, .94, z+.084, .85, .81, .036, INSET, 0);
    box(g, 0, .94, z+.11, .203, .63, .032, PAD, 0);
    box(g, 0, .94, z+.114, .62, .203, .032, PAD, 0);
    cylinder(g, 0, h + .33, 0, 1.31, .64, INSET, 8, .97);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const a = [x * .68, h + .38, z * .68], b = [x * .21, h + 6.5, z * .21];
      beam(g, a, b, .116, EDGE);
    }
    for (let i = 0; i < 4; i++) {
      const size = 1.54 - i * .29;
      box(g, 0, h + 1 + i * 1.7, 0, size, .23, size, i % 2 ? RADIO : RIM, 0);
    }
    box(g, 0, h + 6.52, 0, .27, 3.76, .27, RIM, 0);
    for (const y of [5.3, 6.46, 7.62]) {
      box(g, 0, h + y, 0, 3.74, .19, .19, RIM, 0);
      for (const sign of [-1, 1]) box(g, sign * 1.71, h + y, 0, .29, .85, .29, RADIO, 0);
    }
    cylinder(g, 0, h + 8.42, 0, .17, .33, TIP, 8);
  },
  relay(g, w, h, d, color) {
    // The upper gallery sits back inside its load-bearing red frame.
    // A solid apron under the glass hides the contact with the switchgear.
    shell(g,w,d,-.13,.394,.215,BASE,.05,h);
    shell(g,w-.12,d-.12,.37,2.73,.25,IVORY,0,h);
    shell(g,w-.08,d-.08,.393,.608,.23,FRAME,0,h);
    shell(g,w-.23,d-.23,2.68,2.96,.24,INSET);
    shell(g,w+.067,d+.067,2.714,2.856,.257,DEEP);
    shell(g,w+.19,d+.19,2.805,2.965,.225,RED,.043,h);
    shell(g,w-.48,d-.48,2.941,h-.874,.267,GLASS,0,h,[2.965,h-.987]);
    shell(g,w-.26,d-.26,h-.987,h-.803,.224,STEEL,0,h);
    shell(g,w-.078,d-.078,h-.83,h-.254,.203,color,0,h);
    shell(g,w+.06,d+.06,h-.291,h-.124,.24,FRAME);
    shell(g,w+.177,d+.177,h-.157,h,.28,EDGE,.061);
    const f = d/2, xEdge = w/2;
    ribs(g,w-.067,d-.067,2.525,4.44,FRAME,.295,h);
    for (const s of [-1,1]) {
      const x = s*(xEdge-.493), side = s*(xEdge-.056);
      // A pair of tall glides guide the eye down to the live panel.
      box(g,s*1.079,1.46,f-.02,.133,2.67,.199,STEEL,0);
      box(g,s*1.079,.554,f+.086,.109,.46,.035,WARN,0);
      box(g,s*1.079,2.07,f+.086,.061,.753,.036,LAMP,0);
      box(g,s*1.079,.181,f+.029,.257,.362,.339,INSET,0);
      // The rear wall carries the heat exchangers, the sides carry air
      // intakes. Each grille is part of the same opaque surface.
      box(g,s*1.424,1.63,-f+.012,1.91,1.39,.19,STEEL,.055);
      print(g,PLATE.louvre,s*1.424,1.63,-f-.086,1.778,1.258,Math.PI);
      box(g,side,1.609,0,.188,1.362,3.59,RIM,.05);
      for (const t of [-1,1]) {
        print(g,PLATE.louvre,side+s*.101,1.609,t*.879,1.687,1.222,s*Math.PI/2);
        const z = t*(f-.057);
        facade(box(g,x,1.457,z,.224,2.671,.252,FRAME,0), h);
        box(g,x,.24,z,.326,.48,.315,RIM,0);
        box(g,x*.902,2.347,z,.201,1.15,.189,RED,0).rotation.z = s*.7;
        box(g,x,2.656,z,.322,.193,.29,DEEP,0);
        for(const y of [.78,2.611])
          cylinder(g,x,y,z+t*.138,.058,.023,EDGE,6).rotation.x = Math.PI/2;
        facade(box(g,t*1.55,3.529,s*(f-.237),.167,1.18,.238,IVORY,0),h);
        facade(box(g,s*(xEdge-.237),3.529,t*1.55,.238,1.18,.167,IVORY,0),h);
        facade(box(g,t*.702,3.529,s*(f-.237),.078,1.18,.1,STEEL,0),h);
        facade(box(g,s*(xEdge-.237),3.529,t*.702,.1,1.18,.078,STEEL,0),h);
      }
      const j = s*1.738;
      box(g,j,1.181,f-.007,.855,.967,.172,STEEL,.038);
      print(g,PLATE.louvre,j,1.18,f+.082,.775,.886);
      pipe(g,[[j,1.662,f],[j,1.871,f],[j-.164*s,2.013,f],
        [s*1.433,2.087,f],[s*1.388,2.331,f],[s*1.388,2.725,f]],.07,BLUE);
      cylinder(g,j,1.738,f,.107,.153,INSET,10);
      // Slim access rail and clipped metal bars at the eaves.
      for (const offset of [-2.524,-1.236,0,1.236,2.524]) {
        box(g,offset,h+.307,s*(f-.318),.084,.684,.084,FRAME,0);
        box(g,offset,h-.511,s*(f-.024),.089,.438,.058,FRAME,0);
      }
      for(const y of [.265,.633]) {
        box(g,0,h+y,s*(f-.318),5.048,.063,.067,RED,0);
        box(g,s*2.524,h+y,0,.064,.063,d-.71,RED,0);
      }
    }
    box(g,0,2.698,f+.049,2.56,.188,.592,RIM,.052);
    box(g,0,2.805,f+.06,2.716,.162,.652,SIGNAL,.046);
    box(g,0,2.639,f+.352,1.467,.075,.032,LAMP,0);
    // A roof array and a dish, recognisable above the perimeter.
    cylinder(g, 0, h + .43, 0, 1.63, .86, RIM, 12, 1.24);
    cylinder(g, 0, h + 2.28, 0, .48, 3.2, EDGE, 8, .24);
    for (const y of [1.26, 2.1, 2.94]) cylinder(g, 0, h + y, 0, .64, .18, SIGNAL, 8);
    cylinder(g, 0, h + 3.84, 0, .47, .64, BLUE, 12, .4);
    for (const x of [-2.25, -1.7]) {
      const length = x < -2 ? 6.8 : 4.2;
      box(g, x, h + length / 2, -1.9, .12, length, .12, RIM, 0);
      box(g, x, h + length, -1.9, .26, .36, .26, TIP, 0);
    }
    consolePanel(g, d);
  },
};
