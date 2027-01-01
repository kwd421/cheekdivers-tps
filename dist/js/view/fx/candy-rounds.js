import apple from "../../../assets/props/field/apple.json" with { type:"json" };
import * as THREE from "three";
import { AMMO_ART } from "../../content/item-media.js";

// One mould for ammunition in the machine, on a tracer and tumbling after
// a hit. The particle system measures these shapes by their diameter.
function starSugar() {
  // ammo-star.png has eight rounded points (115 and 91 px radii at the
  // tips and valleys), then another crown turned half a tooth on each face.
  const shape = [[0,.396,0],[.165,.369,.011],[.27,.298,.04],[.326,.20,.023],
    [.392,.124,-.042],[.443,0,-.057]];
  const xyz = [], uv = [], indices = [], n=48, end=2*(shape.length-1);
  for(let i=0; i<=end; i++) {
    const [base,h,lobe]=shape[Math.min(i,end-i)];
    for(let j=0; j<(base?n:1); j++) {
      const a=j*2*Math.PI/n, r=base+lobe*Math.cos(8*a);
      const x=r*Math.cos(a), y=r*Math.sin(a);
      xyz.push(x,y,i<=end/2?h:-h);
      uv.push(.5+.85*x,.5+.85*y);
    }
  }
  for(let j=0; j<n; j++) {
    const next=(j+1)%n;
    indices.push(0,1+j,1+next);
    for(let i=1;i<end-1;i++){
      const b=1+(i-1)*n+j,c=1+(i-1)*n+next;
      indices.push(b,b+n,c,c,b+n,c+n);
    }
    const last=1+(end-2)*n;
    indices.push(last+j,last+n,last+next);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Unwrap the pink swirls of ammo-candy.png around the back too. Its single
// rolled belt runs just below the equator. A doubled front projection
// breaks the stripes in half and stretches the highlight on the sides.
function candySkin() {
  if (!globalThis.document) return AMMO_ART.normal;
  const c=document.createElement("canvas");
  c.width=512;c.height=192;
  const ctx=c.getContext("2d");
  ctx.fillStyle="#ef183f";ctx.fillRect(0,0,512,192);
  for(let i=-4;i<=4;i++){
    const x=218+i*102.4;
    ctx.fillStyle="#ff888f";
    ctx.beginPath(); ctx.moveTo(x+53,-1);
    ctx.bezierCurveTo(x+122,46,x-6,81,x-28,135);
    ctx.bezierCurveTo(x-39,162,x-46,186,x-32,192);ctx.lineTo(x-76,192);
    ctx.bezierCurveTo(x-84,93,x+88,49,x+20,-1);
    ctx.fill();
  }
  ctx.fillStyle="#bc163a";ctx.fillRect(0,91,512,30);
  ctx.fillStyle="#e40b38";ctx.fillRect(0,91,512,26);
  ctx.fillStyle="#ff8e93";ctx.fillRect(0,89,512,4);
  ctx.fillStyle="#fffbfc";ctx.beginPath();ctx.ellipse(199,51,23,10,-.04,0,Math.PI*2);ctx.fill();
  return c.toDataURL();
}
export function kingSugar(segments=24) {
  const profile=[[0,-.493],[.128,-.478],[.217,-.441],[.346,-.35],[.445,-.218],[.464,-.177],
    [.482,-.166],[.501,-.109],[.509,.024],[.494,.05],[.453,.195],
    [.343,.356],[.22,.448],[.128,.483],[0,.5]];
  const g=new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),segments,-Math.PI);
  const {uv,position}=g.attributes;
  for(let i=0;i<uv.count;i++)uv.setY(i,.5+Math.asin(2*position.getY(i))/Math.PI);
  return g.rotateX(.3);
}
// Rigid fruit from the suit, normalized like the other sweets. One material for the bark,
// flesh, leaf and painted glint, shared by every projectile.
function orchard() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(apple.pos, 3));
  geometry.setAttribute("color", new THREE.Uint8BufferAttribute(apple.rgb, 3, true));
  geometry.setIndex(apple.index);
  geometry.scale(6.25,6.25,6.25);
  geometry.computeVertexNormals();
  const body = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.51 });
  geometry.userData.shared = body.userData.shared = true;
  return { geometry, body, size:.182, tracer:0xff6839 };
}
export const sweets = {
  apple: orchard(),
  candy: { geometry:kingSugar(), art:candySkin() },
  star: { geometry:starSugar(), art:AMMO_ART.AP },
};
export function sugarCoat(shape) {
  if (!shape.body) {
    const map = globalThis.document ? new THREE.TextureLoader().load(shape.art) : null;
    if (map) map.colorSpace=THREE.SRGBColorSpace;
    shape.geometry.userData.shared=true;
    shape.body = new THREE.MeshStandardMaterial({map, roughness:.32, emissiveMap:map, emissive:0x737373});
    shape.body.userData.shared=true;
  }
  return shape.body;
}
