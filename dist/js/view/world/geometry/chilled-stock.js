import * as THREE from "three";

// Bottle centres on eldmart-cooler.webp (1536 x 512). The painted
// groups have different pitches, especially the milk cartons up top.
const rows = [
  [28,226,413,603,792,984,1174,1365,1553],
  [32,236,427,613,801,991,1180,1368,1550],
  [31,233,430,622,813,1008,1196,1376,1558],
  [33,242,456,667,877,1092,1280,1465,1648],
];
const bottom = [491,383,253,122];
const height = [72,102,103,114];
// Fractional height and radius. The back is hidden by the cabinet.
const bottle = [[0,.94],[.7,1],[.89,.51],[1,.52]];
const tin = [[0,.9],[.08,1],[.92,1],[1,.87]];
const paper = [[0,1],[.87,1],[1,.89]];
const arc = [[-1,-.17],[-.75,.66],[0,1],[.75,.66],[1,-.17]];
const can = [[-.71,-.71],[-1,0],[-.71,.71],[0,1],[.71,.71],[1,0],[.71,-.71]];
const square = [[-1,-.91],[-1,1],[1,1],[1,-.91]];

// Build directly into one indexed surface. No per-package objects,
// animation or shadow pass. Keep space to see around the bottle necks.
export function chilledStock(shelves) {
  const pos=[], uv=[], shade=[], faces=[];
  for (let j=0;j<12;j++) for (let r=0;r<4;r++) for (let i=0;i<8;i++) {
    const key=(j*31+r*11+i*17)%53;
    if (key<3) continue;
    const group=(3*j+(i>>2)+r*j)%8, gap=rows[r][group+1]-rows[r][group];
    const carton=r===3 && group>=5, profile=carton?paper:r?bottle:tin, edge=carton?square:r?arc:can;
    const x=(j-5.5)*1.75+(i-3.5)*.203, y=shelves[r]+.02;
    const z=-11.605-(key<10?.232:key<16?.094:.009*(key%4));
    const u=rows[r][group]+(i%4)*(gap-(carton?0:8))/4;
    const h=(r===0?.393:carton?.532:.552)*(1-.028*(group%3)), width=carton?.09:.094;
    const n=edge.length;
    for (const [v,radius] of profile) {
      const base=pos.length/3;
      for (let k=0;k<n;k++) {
        const [dx,dz]=edge[k], m=base+k;
        pos.push(x+dx*width*radius,y+h*v,z+dz*width*radius);
        uv.push((u+dx*radius*(carton?18:19))/1536,1-(bottom[r]-height[r]*v)/512);
        const a=(.73+.27*dz)*(v===0?.46:1)*(key<10?.65:1);
        shade.push(a,a,a);
        if (v && k) faces.push(m-n-1,m-n,m-1,m-1,m-n,m);
      }
      if (v===1) for (let k=1;k<n-1;k++) faces.push(base,base+k,base+k+1);
    }
  }
  const stock=new THREE.BufferGeometry();
  stock.setIndex(faces);
  stock.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  stock.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  stock.setAttribute("color",new THREE.Float32BufferAttribute(shade,3));
  stock.computeVertexNormals();
  return stock;
}
