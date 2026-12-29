// The GLB owns each mount and its orientation. The weapon from the player's
// loadout and the route on the chart use the same data as the field.
import * as THREE from "three";
import { mergeByMaterial } from "../../../engine/render/model-lod.js";
import { canvasTexture } from "../../../engine/world/materials.js";
import { mesh } from "../../../engine/world/geometry/primitives.js";
import { WEAPONS } from "../../../content/weapons.js";
import { modelPropsReady } from "../model-props.js";
import { createWeaponModel } from "../../actors/weapon-models.js";
import { group,ICE,SKY } from "./deck-surfaces.js";

function orrery(mount){
  // Print both sets of lines on the turning glass instead of 15 tubes.
  // Each side transmits sqrt(.43) so together they keep the old opacity.
  const map=canvasTexture(512,256,(c,w,h)=>{
    c.fillStyle="rgba(46,172,204,0.344)";
    c.fillRect(0,0,w,h);
    c.fillStyle=SKY;
    for(let i=0;i<=16;i++)c.fillRect(i*w/16-1,0,2,h);
    c.fillStyle=ICE;
    for(let i=-3;i<=3;i++)c.fillRect(0,h*Math.acos(.17*i/.641)/Math.PI-1,w,2);
  });
  const globe=mesh(new THREE.SphereGeometry(.641,24,14),new THREE.MeshBasicMaterial({
    map,side:THREE.DoubleSide,transparent:true,depthWrite:false}),mount);
  globe.castShadow=globe.receiveShadow=false;
  return globe;
}
export function furnish(hull,kinds,atlas) {
  // modelProp has already applied the field materials to the GLB.
  hull.traverse(o=>{if(o.isMesh)o.castShadow=false;});
  const at=key=>hull.getObjectByName(key);
  const globe=orrery(at("Orrery"));
  const screens=group(hull);
  for(let j=0,slot=0;j<11;j++){
    const target=at("Scope"+j);
    if(!target)continue;
    const w=j===5?1.67:1.414;
    screens.attach(atlas.panel(target,0,0,0,w,w*.5,slot===6?7:slot));
    slot++;
  }
  screens.attach(atlas.panel(at("Slate"),0,0,0,1.66,.864,8));
  screens.attach(atlas.panel(at("Route"),0,0,0,5.27,2.536,6));
  mergeByMaterial(screens);
  const selected=mesh(new THREE.PlaneGeometry(.519,.058),
    new THREE.MeshBasicMaterial({color:"#89fff0"}),at("Rack0"),[.93,-.373,-.227]);
  const mounts=kinds.map((kind,i)=>({kind,peg:at("Rack"+i)})).filter(b=>b.peg);
  // Use the same gun on its pegs or on the padded shelf. Its empty slot
  // and the matching strip on the lip show which weapon has been issued.
  const issue=at("Issue");
  let closed=false,choice;
  const place=mount=>{
    if (!mount?.gun) return;
    const {gun,peg}=mount;
    if(mount===choice){
      issue.add(gun);
      gun.position.z=mount.center+mount.halfDepth;
    }else{
      peg.add(gun);
      gun.position.z=mount.center;
    }
  };
  for (const mount of mounts) {
    const {kind}=mount;
    const source=WEAPONS[kind].visual.model;
    modelPropsReady(null,source?[source.id]:[]).then(()=>{
      if(closed)return;
      const gun=createWeaponModel(kind,[],false,{rack:true}).root;
      gun.rotation.y=Math.PI/2;
      const bounds=new THREE.Box3().setFromObject(gun,true);
      const span=bounds.getSize(new THREE.Vector3());
      const size=Math.min(2.61/span.x,.725/span.y,2.49);
      gun.scale.setScalar(size);
      bounds.getCenter(gun.position).multiplyScalar(-size);
      // The far wall is inside a field gun's 32 m detail radius. Switch
      // just these display copies to their existing lower level across
      // the aisle. Three's hysteresis keeps the full model on approach.
      gun.traverse(o=>{
        o.castShadow=false;
        if(o.isLOD && o.levels[1])o.levels[1].distance=9;
      });
      Object.assign(mount,{gun,center:gun.position.z,halfDepth:size*span.z*.5});
      place(mount);
    }).catch(error=>console.warn("장비고",kind,error));
  }
  return {
    globe,
    select(kind) {
      const bracket=mounts.find(b=>b.kind===kind);
      const prev=choice;
      choice=bracket;
      place(prev);
      place(bracket);
      selected.visible=!!bracket;
      if(bracket)bracket.peg.add(selected);
    },
    dispose(){
      closed=true;
      issue.clear();
      for(const {peg} of mounts)peg.clear();
      selected.geometry.dispose();selected.material.dispose();
    },
  };
}
