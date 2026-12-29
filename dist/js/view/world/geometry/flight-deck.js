// 빵주. +Z faces aft. The pressurised shell and furniture ship as one asset.
import * as THREE from "three";
import { box, cylinder, mesh } from "../../../engine/world/geometry/primitives.js";
import { mergePainted } from "../../../engine/render/model-lod.js";
import { loadRawMap } from "../../../engine/render/staged-prepare.js";
import { random } from "../../../engine/lib/math/scalar.js";
import { celShade, toon } from "../../actors/sd-toon.js";
import { modelProp, modelPropsReady } from "../model-props.js";
import { sortiePair, READY_MEDIA } from "../../../content/ready-media.js";
import { group, cabinLight, instruments, TAU, INK, STEEL, FOG, MILK, CHINA, SUN, JAM, TEA } from "./deck-surfaces.js";
import { furnish } from "./deck-fittings.js";

const PAIR=[-1,1];

function surveyor(root) {
  const craft=group(root);
  cylinder(craft,0,0,0,.295,.936,MILK,12);
  cylinder(craft,0,.16,0,.321,.325,JAM,12);
  cylinder(craft,0,-.419,0,.32,.14,INK,12);
  cylinder(craft,0,.563,0,.142,.214,FOG,8);
  cylinder(craft,0,.699,0,.151,.156,SUN,14,.386);
  cylinder(craft,0,.772,0,.324,.026,CHINA,14);
  cylinder(craft,0,.897,0,.031,.251,STEEL,6);
  box(craft,0,.033,0,2.788,.117,.077,TEA,0);
  for(const s of PAIR){
    box(craft,s*1.22,0,0,1.51,.767,.076,MILK,0);
    for(let i=0;i<4;i++)for(let j=0;j<2;j++)
      box(craft,s*(.697+i*.35),.173-j*.35,.034,.314,.316,.018,(i+j)%3?"#2355a5":"#58a6df",0);
  }
  mergePainted(craft,new THREE.MeshStandardMaterial({vertexColors:true,metalness:.3,roughness:.34}));
  celShade(craft);
  craft.rotation.set(-.31,.174,.342);
  return craft;
}

// The sky and its sun belong to the renderer. Keep the near planet on a
// moving sphere so its limb still slides past the windows when walking.
function orbit(root,planet,rings) {
  planet.colorSpace=rings.colorSpace=THREE.SRGBColorSpace;
  planet.wrapS=THREE.RepeatWrapping;
  const globe=mesh(new THREE.SphereGeometry(139,64,12,0,TAU,0,1.34),
    new THREE.MeshBasicMaterial({map:planet}),root,[28,-132.1,-106]);
  const band=mesh(new THREE.PlaneGeometry(142,142),
    new THREE.MeshBasicMaterial({map:rings,transparent:true,depthWrite:false}),root,[-330,24,45]);
  band.rotation.y=Math.PI/2;
  const moon=mesh(new THREE.SphereGeometry(3.95,20,12),
    toon(FOG),root,[44,26,-169]);
  for(const m of [globe,band,moon])m.castShadow=m.receiveShadow=false;
  const rng=random(172),stars=[];
  for(let i=0;i<3410;i++) {
    const a=rng()*TAU,b=rng()*1.15-.274;
    stars.push(Math.sin(a)*367,b*367,Math.cos(a)*367);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(stars,3));
  const sparkle=new THREE.Points(geo,new THREE.PointsMaterial({size:1.12,transparent:true,opacity:.94,color:CHINA,depthWrite:false}));
  root.add(sparkle);
  return globe;
}

export function flightDeck(parent,kit,renderer) {
  const root=group(parent);
  const atlas=instruments(),highlights=cabinLight(root);
  const satellite=surveyor(root);
  const hull=modelProp(root,"breadBridge",0,0,0);
  let time=0,active=0,primary,job,closed=false,desk,error,planet,iris;
  // Upload the two sky textures while the hull is decoding.
  const sky=Promise.all([loadRawMap(READY_MEDIA.planet),loadRawMap(READY_MEDIA.rings)])
    .then(([map,rings])=>{
      if(closed){map.dispose();rings.dispose();return;}
      planet=orbit(root,map,rings);
      renderer.initTexture(map);
      renderer.initTexture(rings);
    });
  Promise.all([modelPropsReady(hull,[]),sky]).then(()=>{
    if(!closed) {
      desk=furnish(hull,kit.primaries,atlas);
      iris=hull.getObjectByName("Iris");
    }
  }).catch(reason=>{error=reason;});
  return {
    get iris() { return iris; },
    tick(dt,pick,gun,launching) {
      if(error)throw error;
      if(!desk)return false;
      if (job!==pick || !time) {job=pick;atlas.print(sortiePair(kit,pick));}
      if (gun!==primary) {primary=gun;desk.select(gun);}
      time+=dt;
      active+=((launching?1:0)-active)*(1-Math.exp(-dt*4.5));
      highlights.tick(time,active,-time*.49);
      // Tilt the orbit down towards the starboard window. This keeps
      // both panels below the room code and clear of the sun and crew.
      const phase=.114*time-1.82, arc=Math.sin(phase);
      satellite.position.set(25.8-7.4*Math.cos(phase),9.44-1.37*arc,-46.8+7.27*arc);
      satellite.rotation.z=.342+.093*Math.sin(.192*time);
      desk.globe.rotation.y+=dt*.244;
      planet.rotation.y+=dt*.00086;
      return true;
    },
    dispose(){
      closed=true;
      highlights.dispose();
      root.removeFromParent();
      desk?.dispose();
      const owned=new Set();
      root.traverse(o=>{
        if(!o.isMesh&&!o.isPoints)return;
        if(!o.geometry.userData.shared)owned.add(o.geometry);
        if(o.material.userData.shared)return;
        if(o.material.map&&!o.material.map.userData.shared)owned.add(o.material.map);
        owned.add(o.material);
      });
      for(const resource of owned)resource.dispose();
    },
  };
}
