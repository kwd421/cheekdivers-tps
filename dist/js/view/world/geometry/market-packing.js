// A loaded carry bag and corrugated shipping cartons. Both are baked at
// departure. Cargo grips, swing and landing still belong to site-cargo.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { box, cylinder, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { assembly } from "./props.js";
import { panel, pipe, sheet } from "./citadel.js";
import { STEEL, INSET, IVORY, SIGNAL, YARD, PLATE } from "./factory-paint.js";

// Pleat the gusset instead of shrinking the whole bag around a rigid
// cuboid. Pull the rim higher below the handle rivets, fold in the ears.
function cloth(g,colour) {
  const n=40, shape=new THREE.CylinderGeometry(1,1,1,n,8,true);
  const {position:q,uv}=shape.attributes;
  const form=(a,v)=>{
    const w=Math.sin(a), l=Math.cos(a);
    const side=Math.abs(w)**5;
    const pleat=side*Math.exp(-27*l*l);
    const crinkle=Math.sin(2*a+v*5)*Math.sin(13*a+v*3);
    const x=Math.sign(w)*Math.abs(w)**.473*(.276+.067*v-.043*pleat*v+.013*crinkle);
    const rise=v**4*(.092*side-.024*l*l+.038*Math.abs(w*l)+.015*crinkle);
    const y=-.239+.477*v+rise;
    const z=Math.sign(l)*Math.abs(l)**.529*(.173+.021*Math.sin(v*2.47)+.012*crinkle)+.012*w*v;
    return [x,y,z];
  };
  for(let i=0;i<q.count;i++) q.setXYZ(i,...form(uv.getX(i)*Math.PI*2,uv.getY(i)));
  shape.computeVertexNormals();
  mesh(shape,material(colour),g).userData.print=PLATE.fabric;
  const lining=shape.clone(), index=lining.index.array;
  for(let k=0;k<index.length;k+=3) [index[k],index[k+1]]=[index[k+1],index[k]];
  lining.scale(.982,.995,.98);
  lining.computeVertexNormals();
  mesh(lining,material("#d88839"),g);
  for(const v of [1,.107]) {
    const rim=[];
    for(let i=0;i<n;i++) rim.push(new THREE.Vector3(...form(Math.PI*2*i/n,v)));
    const path=new THREE.CatmullRomCurve3(rim,true);
    mesh(new THREE.TubeGeometry(path,n,v===1?.012:.007,5,true),material(v===1?"#d88839":YARD.CREAM),g);
  }
  panel(g,0,-.236,0,.524,.307,.024,.09,colour);
  panel(g,0,.103,0,.525,.24,.04,.077,"#81574d");
  return (a,v)=>{
    // Interpolate the two rings to seat the seam on the shell. Keep the
    // same angular columns, particularly where the gussets pull in.
    const t=Math.floor(v*8), low=form(a,t/8), high=form(a,(t+1)/8);
    return low.map((x,k)=>x+(high[k]-x)*(8*v-t));
  };
}

// Keep the red diagonal band, yellow ears and cream diamond from the
// fascia. Each loop meets the character's existing palm at y=.402.
export function tote(packs,wrappers,yellow,red,milk) {
  const g=new THREE.Group();
  const point=cloth(g,yellow);
  for(const s of [-1,1]) {
    const z=.19*s;
    pipe(g,[[-.171,.146,z],[-.174,.228,z*1.05],[-.128,.355,z*1.034],[-.071,.398,z],
      [.044,.402,z],[.129,.357,z*1.026],[.164,.241,z*1.03],[.169,.146,z]],.017,"#b63628");
    for(const k of [-1,1]) {
      box(g,k*.171,.164,z*1.044,.059,.082,.027,red,.013);
      cylinder(g,k*.171,.164,z*1.106,.015,.014,SIGNAL,8).rotation.x=Math.PI/2;
    }
    const band=new THREE.PlaneGeometry(1,1,12,4), {position:q,uv}=band.attributes;
    for(let i=0;i<q.count;i++) {
      const a=(uv.getX(i)-.5)*.6*Math.PI;
      const [x,y,z]=point((s===1?0:Math.PI)+a,.531+.113*Math.sin(a)+.214*(uv.getY(i)-.5));
      q.setXYZ(i,x*1.012,y,z+s*.005);
    }
    band.computeVertexNormals();
    mesh(band,material(red),g);
    box(g,0,.017,s*.201,.114,.112,.015,milk,.007).rotation.z=.749;
    box(g,0,.017,s*.214,.066,.065,.009,YARD.JADE,.004).rotation.z=.749;
    const seam=[];
    for(let i=-5;i<=5;i++) {
      const [x,y,z]=point((s===1?0:Math.PI)+i*Math.PI/20,.251);
      seam.push([x,y,z+s*.003]);
    }
    pipe(g,seam,.007,milk);
  }
  const bag=assembly(null,g);
  // The contents use the same wrapper sheet and ambient dimming as
  // products still in the aisles. Place them below either arm's arc.
  const food=mergeGeometries([
    packs[0].clone().scale(.62,.638,.618).rotateZ(.239).translate(-.076,.107,.014),
    packs[1].clone().scale(.647,.583,.656).rotateZ(-.219).translate(.143,.119,-.033),
    packs[3].clone().scale(.429,.454,.419).translate(.083,.11,.049),
  ]);
  mesh(food,wrappers,bag);
  return bag;
}

export function carton(g,tint,green,milk) {
  // A turned-under base and folded ears under two flaps. The broad seam
  // on top remains visible between the ratchet straps from the cab.
  panel(g,0,-.284,0,.709,.746,.447,.052,IVORY);
  panel(g,0,-.274,0,.725,.779,.047,.047,green);
  panel(g,0,-.078,0,.716,.752,.161,.05,tint);
  panel(g,0,.105,0,.689,.658,.185,.039,INSET);
  for(const s of [-1,1]) {
    box(g,s*.335,.186,0,.042,.199,.711,IVORY,0);
    const face=new THREE.Shape();
    face.moveTo(-.331,.091);face.lineTo(.331,.091);
    face.lineTo(.331,.271);face.lineTo(.312,.293);
    face.lineTo(-.311,.293);face.lineTo(-.331,.266);
    face.closePath();
    const handhold=new THREE.Path();
    handhold.absarc(.086,.196,.035,-Math.PI/2,Math.PI/2);
    handhold.absarc(-.086,.196,.035,Math.PI/2,Math.PI*1.5);
    handhold.closePath();face.holes.push(handhold);
    mesh(new THREE.ExtrudeGeometry(face,{depth:.036,bevelEnabled:false,curveSegments:4}),
      material(IVORY),g,[0,0,.354*s-.018]);
    sheet(g,0,s*.189,.72,[[-.187,.287],[-.187,.317],[.169,.329],[.189,.315],[.183,.291]],milk);
    const x=s*.206;
    sheet(g,x,0,.041,[[-.387,-.245],[-.382,.306],[-.35,.335],[.33,.341],
      [.382,.321],[.391,-.227],[.373,-.271],[-.367,-.281]],"#bf8751");
    box(g,x,.338,.085*s,.065,.022,.089,STEEL,0);
    box(g,x,.353,.098*s,.041,.015,.066,"#bf8751",0);
  }
  box(g,0,.327,.164,.249,.017,.169,milk,0).rotation.y=-.085;
  for(let j=0;j<9;j++) box(g,.019*j-.084,.338,.164,j%4===0?.013:.006,.004,.078,INSET,0);
}
