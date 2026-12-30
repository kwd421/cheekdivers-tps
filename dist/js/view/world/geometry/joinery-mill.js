// Feed side of the statue mill. Leave a straight path into the two
// drums. The dust hood and extraction duct sit behind the spinning cutter.
import * as THREE from "three";
import { box, cylinder, beam, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { RIM, DEEP, EDGE, IVORY, INSET, BLUE, COIL, STEEL, LID, SIGNAL } from "./factory-paint.js";
import { panel, sheet, pipe } from "./citadel.js";
import { hatch, stud, RIGHT } from "./field-cladding.js";

// Solid ridges on the outside of the bend, compressed on the inside.
// Corrugations are part of the one baked hose, with collars over its ends.
function concertina(g,points,folds) {
  const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  const hose=new THREE.TubeGeometry(path,folds*2, .163, 9);
  const {position:p,normal:n}=hose.attributes;
  const v=new THREE.Vector3(), axis=new THREE.Vector3();
  for(let i=0;i<p.count;i++) {
    const k=Math.floor(i/10);
    if(k%2) continue;
    v.fromBufferAttribute(p,i).addScaledVector(axis.fromBufferAttribute(n,i),-.027);
    p.setXYZ(i,v.x,v.y,v.z);
  }
  hose.computeVertexNormals();
  mesh(hose,material("#a9a496"),g);
  for(const end of [0,1]) {
    const band=cylinder(g,0,0,0,.179,.158,STEEL,12);
    band.position.copy(path.getPointAt(end));
    band.quaternion.setFromUnitVectors(axis.set(0,1,0),path.getTangentAt(end));
  }
}

export function joineryMill(g) {
  const x=-1.965;
  // Tangential intake into the cyclone, including the sheet return round
  // the upper cutter guard. One short run serves the fine dust collector.
  sheet(g,0,-2.044,1.891,[[-.131,2.178],[-.071,2.673],[.018,2.843],[.089,2.889],
    [.267,2.787],[.317,2.473],[.309,2.243]],RIM);
  for(const s of [-1,1]) {
    const u=s*.91;
    sheet(g,u,-2.055,.09,[[-.159,1.997],[-.128,2.734],[.081,2.913],
      [.272,2.829],[.325,2.051]],COIL);
    beam(g,[s*1.26,1.912,-2.047],[s*.85,2.51,-2.078],.139,BLUE,0);
    cylinder(g,u,2.195,-2.261,.093,.113,SIGNAL,8).rotation.x=RIGHT;
  }
  panel(g,-.352,2.703,-1.977,.759,.387,.305,.072,BLUE,.079);
  cylinder(g,-.352,3.019,-1.977,.234,.084,SIGNAL,12);
  cylinder(g,x,2.08,-1.315,.19,.38,RIM,12).rotation.x=RIGHT;
  concertina(g,[[-.352,3.056,-1.977],[-.38,3.438,-1.974],
    [-.788,3.812,-1.975],[-1.383,3.958,-1.874],[-1.937,3.691,-1.938],
    [-2.124,2.988,-2.053],[-2.046,2.304,-1.942],[x,2.08,-1.611]],34);
  // Suspend the return from the fixed bridge. Keep the belt travel and
  // both moving saddles free through their entire stroke.
  sheet(g,-1.364,0,.105,[[-1.823,3.887],[-1.821,4.527],[-.147,5.171],[.333,5.291],
    [.326,5.478],[-1.954,4.618],[-1.937,3.846]],STEEL);
  cylinder(g,-1.376,3.952,-1.877,.199,.088,SIGNAL,12).rotation.z=RIGHT;
  // Front bearer: power and signal drops hanging between cable clamps.
  for(const s of [-1,1]) {
    const drop=s<0?.758:.44;
    const z=1.584;
    box(g,3.827*s,5.071,1.511,2.674,.114,.117,DEEP,0);
    for(let i=0;i<4;i++){
      const u=s*(2.631+.776*i);
      hatch(g,u,5.014,z,.233,.237,.173,.047,BLUE);
      stud(g,u,5.066,z+.108,.036,EDGE);
      if(i===3) continue;
      const t=drop*(.82+.15*i);
      pipe(g,[[u,4.981,z],[u+s*.067,4.895-t*.442,z+.057],
        [u+s*.311,4.912-t,z+.063],[u+s*.547,4.932-t*.956,z+.081],
        [u+s*.722,4.879-t*.358,z+.102],[u+s*.776,5.007,z]],.038,INSET);
    }
  }
  // Grease ports and kick strips protect the front legs from the cart.
  for(const s of [-1,1]) {
    const u=s*2;
    panel(g,u,.772,1.054,.465,.971,.139,.052,DEEP,.02);
    sheet(g,u,0,.251,[[.714,.869],[.727,1.223],[.991,1.008],[1.304,.929],[1.372,.85]],BLUE);
    for(const j of [-1,1]) cylinder(g,u+j*.146,.923,1.31,.047,.05,LID,6);
    for(const y of [1.382,2.73,3.578]) {
      hatch(g,u-s*.179,y,.202,.095,.133,.101,.016,IVORY);
      stud(g,u-s*.18,y,.252,.026,STEEL);
    }
  }
}
