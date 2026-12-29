import * as THREE from "three";
import { cloneSharingUniforms } from "../../engine/core/material-clone.js";
import { placedAs } from "../../engine/render/placed-vertices.js";
import { BehindProbe } from "./behind-probe.js";
import { clonePresentationMaterial, setOcclusionStencil } from "./occlusion-stencil.js";
import { PlayerBodyDepth, PLAYER_BODY_DEPTH_SHADER, PLAYER_BODY_NEAREST_FRAGMENT, bodyProgram, createBodyProxy, syncBodyProxy } from "./player-body-depth.js";

// Only hidden own-player fragments behind the nearest wall/roof/tree qualify.
// A rim-shaded fill follows the model's nearest surface. Natural visible
// parts remain unchanged; a once-only stencil bit bounds local fill blending.
// Drawn only while her body may be behind such a thing (behind-probe.js).
export class PlayerOcclusionReveal {
  constructor(player, render) {
    this.player=player;
    this.render=render;
    this.originals=[];
    this.materials=new Map();
    this.proxies=[];
    this.root=new THREE.Group();
    this.root.name="Own player occlusion reveal";
    render.scene.add(this.root);
    this.registerBlockers(player.root);
    // Exact gear roots, not a color/name/size guess. Weapons attach later and
    // never join this fixed own-body list.
    const gearRoots=new Set(Object.values(player.model.gear || {}));
    const collect=(source,head=false)=>{
      if (gearRoots.has(source)) return;
      head ||= source===player.model.rig.head;
      // (an outline's hull only doubles the surface it lies round)
      if (source.isMesh && !source.isInstancedMesh && !source.userData.outline &&
          !Array.isArray(source.material) && !source.material.transparent)
        this.proxies.push({source,head,material:source.material});
      for (const child of source.children) collect(child,head);
    };
    collect(player.root);
    this.bodyDepth=new PlayerBodyDepth(render,this.proxies);
    for (const record of this.proxies) {
      const {source,head}=record;
      const proxy=createBodyProxy(source,this.proxyMaterial(source,head));
      proxy.name="Own body occluded surface";
      proxy.userData.playerOcclusionReveal=true;
      proxy.castShadow=false;
      proxy.receiveShadow=false;
      proxy.renderOrder=99;
      proxy.matrixAutoUpdate=false;
      proxy.matrixWorldAutoUpdate=false;
      proxy.frustumCulled=false;
      proxy.onBeforeRender=()=>syncBodyProxy(proxy,source);
      this.root.add(proxy);
      record.proxy=proxy;
    }
    this.probe=new BehindProbe(render,this.bodyBox());
    this.root.add(this.probe.mesh);
    this.update();
  }
  // Round every part as it stands, with the capture's slack for the limbs (player-body-depth.js), in the player root's space.
  bodyBox() {
    const box=new THREE.Box3(),part=new THREE.Box3(),toRoot=new THREE.Matrix4(),inverse=new THREE.Matrix4();
    this.player.root.updateWorldMatrix(true,true);
    inverse.copy(this.player.root.matrixWorld).invert();
    for (const {source,bodyBounds} of this.proxies)
      box.union(part.copy(bodyBounds).applyMatrix4(toRoot.multiplyMatrices(inverse,source.matrixWorld)));
    return box;
  }
  blockerMaterial(original) {
    if (!original || !original.depthWrite || original.userData.reedStencil) return original;
    const key="block:"+original.uuid;
    if (!this.materials.has(key)) {
      // It stands in for the original, so it keeps reading the uniforms its owner writes.
      const material=clonePresentationMaterial(original,cloneSharingUniforms);
      setOcclusionStencil(material,false);
      this.materials.set(key,material);
    }
    return this.materials.get(key);
  }
  // liesFlat: a card on the floor hides nobody and keeps the floor's bit.
  registerBlockers(root) {
    root?.traverse(object=>{
      if (!object.isMesh || object.userData.playerOcclusionReveal || object.userData.liesFlat) return;
      const previous=object.material;
      const next=Array.isArray(previous)?previous.map(m=>this.blockerMaterial(m)):this.blockerMaterial(previous);
      if (Array.isArray(previous) ? previous.every((m,i)=>m===next[i]) : previous===next) return;
      this.originals.push({object,previous,next});
      object.material=next;
    });
  }
  unregisterBlockers(root) {
    const objects = new Set();
    root.traverse(object => objects.add(object));
    this.originals = this.originals.filter(({ object, previous, next }) => {
      if (!objects.has(object)) return true;
      if (object.material === next) object.material = previous;
      return false;
    });
  }
  proxyMaterial(source,head) {
    // The head's authored local-up normal attenuates its crown; face sides and
    // actual body geometry/UVs remain those of the current rigid courier.
    const original=source.material,key=`proxy:${original.side}:${head}:${bodyProgram(source)}`;
    if (!this.materials.has(key)) {
      const material=new THREE.MeshBasicMaterial({
        color:0x8eeaff,side:original.side,toneMapped:false,fog:false,
        transparent:true,forceSinglePass:true,
      });
      material.onBeforeCompile=shader=>{
        Object.assign(shader.uniforms,this.bodyDepth.uniforms,{reedRevealHead:{value:head?1:0}});
        shader.vertexShader=shader.vertexShader
          .replace("#include <common>",`#include <common>
varying vec3 vReedBodyNormal,vReedBodyLocalNormal;`)
          .replace("#include <project_vertex>",`#include <project_vertex>
#ifdef USE_SKINNING
vReedBodyNormal=normalMatrix*objectNormal;
#elif defined( PLACED_NORMAL )
vReedBodyNormal=normalMatrix*PLACED_NORMAL;
#else
vReedBodyNormal=normalMatrix*normal;
#endif
vReedBodyLocalNormal=normal;`);
        shader.fragmentShader=shader.fragmentShader
          .replace("#include <common>",`#include <common>
#include <packing>
varying vec3 vReedBodyNormal,vReedBodyLocalNormal;
uniform float reedRevealHead;
${PLAYER_BODY_DEPTH_SHADER}`)
          .replace("#include <clipping_planes_fragment>",`#include <clipping_planes_fragment>
${PLAYER_BODY_NEAREST_FRAGMENT}
// A solid fill, not a dot lattice: dots of 1-2 px shimmered as the body
// moved (user, 2026-11-01).
// The orthographic camera looks along view -Z. Its rim depends on the actual
// transformed normal; crown attenuation follows authored head-local up.
float reedRevealRim=pow(clamp(1.-abs(normalize(vReedBodyNormal).z),0.,1.),1.25);
float reedRevealCrown=reedRevealHead*smoothstep(.35,.9,normalize(vReedBodyLocalNormal).y)*(1.-.6*reedRevealRim);
float reedRevealShade=(.8+.2*reedRevealRim)*(1.-.2*reedRevealCrown);
float reedRevealAlpha=.75*(.9+.1*reedRevealRim)*(1.-.2*reedRevealCrown);
diffuseColor.rgb*=reedRevealShade;
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,1.,1.),.35*reedRevealRim);
diffuseColor.a*=reedRevealAlpha;`);
      };
      material.customProgramCacheKey=()=>"reedline-own-body-surface-glow-v6";
      material.depthTest=true;
      material.depthFunc=THREE.GreaterDepth;
      material.depthWrite=false;
      material.stencilWrite=true;
      material.stencilRef=1;
      material.stencilFunc=THREE.EqualStencilFunc;
      // Bit 1 remains the nearest eligible world surface. Bit 2 is unused by
      // world writers and reset by the existing framebuffer stencil clear.
      // Accept 01 only; a non-discarded depth pass toggles just bit 2 to 11.
      // Farther body surfaces were rejected against the own-body depth capture;
      // the once-only bit now bounds near-equal/DoubleSide fragment blending.
      material.stencilFuncMask=3;
      material.stencilWriteMask=2;
      material.stencilFail=material.stencilZFail=THREE.KeepStencilOp;
      material.stencilZPass=THREE.InvertStencilOp;
      this.materials.set(key,placedAs(material,source));
    }
    return this.materials.get(key);
  }
  update() {
    this.registerBlockers(this.player.root);
    this.player.root.updateWorldMatrix(true,true);
    const behind=this.probe.update(this.player.root);
    for (const record of this.proxies) {
      const {source,proxy}=record;
      let shown=behind && source.material.visible && !source.material.transparent;
      for (let p=source;shown && p;p=p.parent) if (!p.visible) shown=false;
      if (record.material!==source.material) {
        record.material=source.material;
        proxy.material=this.proxyMaterial(source,record.head);
      }
      proxy.visible=shown;
    }
  }
  dispose() {
    this.bodyDepth?.dispose();
    this.probe?.dispose();
    this.root.removeFromParent();
    for (let i=this.originals.length-1;i>=0;i--) {
      const {object,previous,next}=this.originals[i];
      if (object.material===next) object.material=previous;
    }
    for (const material of this.materials.values()) material.dispose();
    this.root.clear();
  }
}
