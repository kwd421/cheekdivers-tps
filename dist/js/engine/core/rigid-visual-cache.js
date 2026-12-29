import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { batchSubtree } from "./static-world.js";
import { derivedMaterial } from "../render/asset-registry.js";

const noProtectedVisuals=new Set();
// Diffuse-only courier colors may share one white standard material. Compare
// every other material property against the actual defaults, including fields
// that serialization omits. Custom shaders/materials never enter this path.
const colorDefaults=new THREE.MeshStandardMaterial({roughness:0.85});
const materialIdentity=new Set(["uuid","name","color","userData","version","_listeners"]);
const defaultState=Object.keys(colorDefaults).filter(key=>!materialIdentity.has(key));
const occlusionFields=new Set(["occluder","visionOccluder","visionTerrain","playerOcclusionKind"]);
function diffuseOnlyMaterial(material) {
  if (Object.getPrototypeOf(material)!==THREE.MeshStandardMaterial.prototype ||
      material.onBeforeCompile!==colorDefaults.onBeforeCompile ||
      material.customProgramCacheKey!==colorDefaults.customProgramCacheKey ||
      material.onBeforeRender!==colorDefaults.onBeforeRender ||
      Object.keys(material).some(key=>!materialIdentity.has(key)&&!(key in colorDefaults)) ||
      Object.keys(material.userData).some(key=>key!=="shared") ||
      !material.color?.isColor || ![material.color.r,material.color.g,material.color.b].every(Number.isFinite)) return false;
  return defaultState.every(key=>{
    const expected=colorDefaults[key],value=material[key];
    if (key==="defines") return value && Object.keys(value).length===1 && value.STANDARD==="";
    return expected?.equals ? value?.constructor===expected.constructor && expected.equals(value) : value===expected;
  });
}
function colorMeshState(object) {
  return JSON.stringify([object.castShadow,object.receiveShadow,object.renderOrder,
    object.layers.mask,object.frustumCulled,
    Object.keys(object.userData).sort().map(key=>[key,object.userData[key]])]);
}
function colorMeshEligible(object) {
  const geometry=object.geometry;
  if (Object.getPrototypeOf(object)!==THREE.Mesh.prototype || object.children.length ||
      !object.visible || object.matrixWorldAutoUpdate!==true || object.count!==1 ||
      object.customDepthMaterial!==undefined || object.customDistanceMaterial!==undefined ||
      Array.isArray(object.material) || !object.material || !diffuseOnlyMaterial(object.material) ||
      ["onBeforeRender","onAfterRender","onBeforeShadow","onAfterShadow"].some(key=>object[key]!==THREE.Object3D.prototype[key]) ||
      Object.keys(object.userData).some(key=>!occlusionFields.has(key) ||
        (key==="playerOcclusionKind" ? typeof object.userData[key]!=="string" : typeof object.userData[key]!=="boolean")) ||
      !geometry?.isBufferGeometry || geometry.indirect || Object.keys(geometry.morphAttributes).length ||
      geometry.drawRange.start!==0 || geometry.drawRange.count!==Infinity ||
      Object.keys(geometry.attributes).some(key=>!["position","normal","uv"].includes(key))) return false;
  const position=geometry.attributes.position;
  if (!position?.count || (geometry.index ? geometry.index.count : position.count)%3) return false;
  for (const [name,size] of [["position",3],["normal",3],["uv",2]]) {
    const attribute=geometry.attributes[name];
    if (!attribute || attribute.isInterleavedBufferAttribute || attribute.normalized ||
        !(attribute.array instanceof Float32Array) || attribute.itemSize!==size || attribute.count!==position.count) return false;
  }
  if (object.matrixAutoUpdate) object.updateMatrix();
  // Baking a reflection would also require reversing triangle winding.
  return object.matrix.elements.every(Number.isFinite) && object.matrix.determinant()>0;
}
function batchDiffuseColors(root,objects,keepParts=false) {
  const buckets=new Map(),materials=[];
  for (const object of objects) {
    const key=colorMeshState(object);
    if (!buckets.has(key)) buckets.set(key,[]);
    buckets.get(key).push(object);
  }
  for (const sources of buckets.values()) {
    if (sources.length<2) continue;
    const geometries=sources.map(object=>{
      const geometry=object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
      const color=object.material.color,values=new Float32Array(geometry.attributes.position.count*3);
      // Color already stores working-space RGB. No hex/sRGB round trip.
      for (let i=0;i<values.length;i+=3) { values[i]=color.r;values[i+1]=color.g;values[i+2]=color.b; }
      geometry.setAttribute("color",new THREE.BufferAttribute(values,3));
      // Three ignores geometry groups for a single material, including the
      // webbed foot's ExtrudeGeometry cap/side groups. Material arrays are barred.
      geometry.clearGroups();
      geometry.applyMatrix4(object.matrix); // Only direct rigid-root leaves qualify.
      return geometry;
    });
    const merged=mergeGeometries(geometries,false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    // keepParts: each piece keeps its own outline hull (outline.js partsHull).
    if (keepParts) merged.userData.parts=sources.map(object=>({geometry:object.geometry,matrix:object.matrix.clone()}));
    // Every body baked from the same (shared) part material draws with one
    // copy (asset-registry.js), living as long as that material.
    const source=sources[0],material=derivedMaterial(source.material,"vertex colors",template=>{
      const copy=template.clone();
      copy.name="NPC rigid body colors";
      copy.color.setRGB(1,1,1);
      copy.vertexColors=true;
      copy.userData.shared=true;
      return copy;
    });
    const mesh=new THREE.Mesh(merged,material);
    mesh.name="NPC rigid body";
    mesh.castShadow=source.castShadow;mesh.receiveShadow=source.receiveShadow;
    mesh.renderOrder=source.renderOrder;mesh.layers.mask=source.layers.mask;
    mesh.frustumCulled=source.frustumCulled;mesh.userData={...source.userData};
    mesh.updateMatrix();mesh.matrixAutoUpdate=false;
    root.add(mesh);
    for (const object of sources) object.removeFromParent();
    materials.push(material);
  }
  return materials;
}
// Only immutable visual children belong here. Mutable/reference-held nodes
// must be protected direct children, and the key must describe the visuals.
// compile() returns false when bakeDiffuseColors found the root unsupported
// and left it untouched (the caller may then compile it by material).
export class RigidVisualCache {
  constructor(limit=64) {
    this.limit=limit;
    this.templates=new Map();
  }
  compile(root,key,protectedObjects=noProtectedVisuals,bakeDiffuseColors=false,keepParts=false) {
    for (const object of protectedObjects) if (object&&object.parent!==root) {
      if (!bakeDiffuseColors) batchSubtree(root,protectedObjects,2);
      return !bakeDiffuseColors;
    }
    const protectedGeometry=new Set();
    for (const object of protectedObjects) object?.traverse(node=>{
      if (node.geometry) protectedGeometry.add(node.geometry);
    });
    const visualChildren=()=>root.children.filter(child=>!protectedObjects.has(child));
    const original=visualChildren(),owned=new Set();
    if (bakeDiffuseColors) {
      // Unsupported roots stay intact, before cache lookup or any replacement.
      if (!original.every(colorMeshEligible)) return false;
      key=`npc-body-colors-v1:${key}:${keepParts}:${original.map(colorMeshState).join(";")}`;
    }
    let shareable=true;
    for (const child of original) child.traverse(object=>{
      if (object.geometry&&!object.geometry.userData.shared) {
        owned.add(object.geometry);
        if (protectedGeometry.has(object.geometry)) shareable=false;
      }
      for (const material of Array.isArray(object.material)?object.material:[object.material])
        if (material&&!material.userData.shared) shareable=false;
    });
    // Do not replace private materials or borrow mutable protected geometry.
    if (!shareable) { if (!bakeDiffuseColors) batchSubtree(root,protectedObjects,2);return !bakeDiffuseColors; }
    const cached=this.templates.get(key);
    if (cached) {
      for (const child of original) child.removeFromParent();
      for (const geometry of owned) geometry.dispose();
      for (const template of cached) root.add(template.clone(true));
      return true;
    }
    const materials=bakeDiffuseColors ? batchDiffuseColors(root,original,keepParts) : [];
    if (!bakeDiffuseColors) batchSubtree(root,protectedObjects,2);
    const children=visualChildren(),retained=new Set();
    for (const child of children) child.traverse(object=>{
      if (object.geometry) retained.add(object.geometry);
    });
    for (const geometry of owned) if (!retained.has(geometry)) geometry.dispose();
    if (this.templates.size>=this.limit) return true;
    for (const geometry of retained) geometry.userData.shared=true;
    for (const material of materials) material.userData.shared=true;
    // Detached objects keep live actor tint/visibility changes out of templates.
    this.templates.set(key,children.map(child=>child.clone(true)));
    return true;
  }
}
