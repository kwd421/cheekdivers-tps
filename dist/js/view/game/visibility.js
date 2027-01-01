import { roomInBounds, cursorTouchesRooms, linkRoomDoors, RoomDisclosure } from "../../rules/game/visibility-rules.js";
import * as THREE from "three";
import { allowInstanceShader, supportsInstanceShader } from "../../engine/render/instance-shader.js";
import { SHADER_BASICS } from "../../engine/render/shader-basics.js";
import { setOcclusionStencil } from "./occlusion-stencil.js";
import { cloneSharingUniforms } from "../../engine/core/material-clone.js";
import { variantOutline } from "../../engine/render/actors/outline.js";
import { placedAs } from "../../engine/render/placed-vertices.js";

// World position for the foliage cutaway.
// project_vertex follows morphing/skinning/displacement in Three's shaders.
function roomWorldPosition(shader) {
  shader.vertexShader=shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vReedWorld,vReedOrigin;\nvarying float vReedScale;")
    .replace("#include <project_vertex>", `vec4 reedWorld=vec4(transformed,1.0),reedOrigin=vec4(0.,0.,0.,1.),reedUp=vec4(0.,1.,0.,0.);
#ifdef USE_BATCHING
reedWorld=batchingMatrix*reedWorld;
reedOrigin=batchingMatrix*reedOrigin;
reedUp=batchingMatrix*reedUp;
#endif
#ifdef USE_INSTANCING
reedWorld=instanceMatrix*reedWorld;
reedOrigin=instanceMatrix*reedOrigin;
reedUp=instanceMatrix*reedUp;
#endif
vReedWorld=(modelMatrix*reedWorld).xyz;
vReedOrigin=(modelMatrix*reedOrigin).xyz;
vReedScale=length((modelMatrix*reedUp).xyz);
#include <project_vertex>`);
}

const EMPTY = [];

const CUT_PARS=`${SHADER_BASICS}
varying vec3 vReedWorld,vReedOrigin;
varying float vReedScale;
uniform vec3 reedPlayer,reedAim;
uniform vec4 reedWalkerFocus;
uniform float reedAimEnabled,reedNear;
uniform mat4 reedViewProjection;`;
// Presentation-only cutaway: a circle on screen (view-plane distance) round
// the player and one round the aim point. Canopy dissolves per fragment over
// the soft edge; a trunk is judged at its own base (at), so the whole trunk
// stops at a fixed height or none of it does. Walls and ordinary props retain
// their real depth; the separate own-player draw uses their stencil bit.
const cutKeep=(at)=>`vec2 reedCutAt=(viewMatrix*vec4(${at},1.)).xy;
float reedCanopyKeep=smoothstep(reedNear,reedNear+.9,length(reedCutAt-(viewMatrix*vec4(reedPlayer,1.)).xy));
if(reedAimEnabled>.5)
 reedCanopyKeep=min(reedCanopyKeep,smoothstep(reedNear,reedNear+.9,length(reedCutAt-(viewMatrix*vec4(reedAim,1.)).xy)));`;
// The suit's eye sits among the forks above the solid trunks. Open only
// the short segment behind its sight. Solid cover ahead stays visible.
const walkerCut=`if(reedWalkerFocus.w>0.){
 vec3 sight=reedWalkerFocus.xyz-cameraPosition, twig=vReedWorld-cameraPosition;
 float t=dot(twig,sight)/max(.001,dot(sight,sight));
 if(t>=0. && t<1. && dot(vReedOrigin.xz-reedPlayer.xz,sight.xz)<0.){
  vec2 base=vReedOrigin.xz-cameraPosition.xz;
  float axis=clamp(dot(base,sight.xz)/max(.001,dot(sight.xz,sight.xz)),0.,1.);
  float gap=min(length(twig-sight*t),length(base-sight.xz*axis));
  float keep=smoothstep(1.17,1.52,gap/max(.001,reedWalkerFocus.w));
  if(keep<.001 || (keep<1. && reedHash(floor(gl_FragCoord.xy))>keep))discard;
 }
}`;
// The shoulder camera normally skips the cutaway. During an overhead
// shot dissolve only leaves between the lens and the subject, never the
// trees below it. Close the aperture after the lens descends past the
// leaves. Blending opacity filled even the centre with speckles on exit.
const foliageCut=`vec4 treeFocus=reedWalkerFocus.w>0.?reedWalkerFocus:reedCanopyFocus;
if(reedNear>=0. || treeFocus.w>0.){
${cutKeep("vReedWorld")}
if(treeFocus.w>0.){
 vec3 ray=treeFocus.xyz-cameraPosition, leaf=vReedWorld-cameraPosition;
 float along=dot(leaf,ray), span=dot(ray,ray);
 if(along>=0. && along<span){
  float gap=length(leaf-ray*(along/span));
  float aperture=smoothstep(0.,.25,treeFocus.w);
  #if defined(TOON_FOLIAGE) && defined(USE_COLOR)
   // Pull the dark underpainting away before the individual leaf tips.
   // Stagger the cut by spray, keeping each leaf's painted contour.
   float rim=smoothstep(1.28*aperture,2.49*aperture,gap);
   float sprig=reedHash(floor(vColor.rg*127.));
   float tip=smoothstep(.29,.81,reedLeaf/max(.001,diffuse.g));
   if(rim*rim<mix(1.-tip,sprig,.28))discard;
  #else
   reedCanopyKeep=min(reedCanopyKeep,smoothstep(1.75*aperture,2.18*aperture,gap));
  #endif
 }
}
if(reedCanopyKeep<.001 || (reedCanopyKeep<1. && reedHash(floor(gl_FragCoord.xy))>reedCanopyKeep))discard;
}`;
// A cut trunk stops a fixed height above its base (userData.trunkCut).
const trunkCutAt=(cut)=>`${walkerCut}
float reedCutY=vReedOrigin.y-${cut.originAboveBase.toFixed(3)}*vReedScale+${cut.height.toFixed(3)};
if(reedCanopyKeep<.5 && vReedWorld.y>reedCutY)discard;`;
// Overhead pieces (userData.overhead: cranes, power lines) dissolve in the
// same two circles, but only above head height, so what stands on the
// ground beside the player stays (user 2026-11-10).
const overheadCut=`${cutKeep("vReedWorld")}
float reedOverheadNoise=reedHash(floor(gl_FragCoord.xy));
if(vReedWorld.y>reedPlayer.y+2.2 && (reedCanopyKeep<.001 || reedOverheadNoise>reedCanopyKeep))discard;`;

// Loose sheets are client-side debris. Keep the path between the shoulder
// camera and the local avatar readable, including when a sheet meets the
// lens. Preserve the complete silhouette from outside that short segment.
const debrisCut=`vec3 rd=reedPlayer-cameraPosition, rp=vReedWorld-cameraPosition;
float rd2=dot(rd,rd);
float rt=clamp(dot(rd,rp)/max(rd2,.001),0.,1.);
float rg=length(rp-rd*rt);
float rk=smoothstep(.17,.47,length(rp));
if(rd2<64.)rk=min(rk,smoothstep(.21+.32*rt,.48+.41*rt,rg));
if(reedUse.w>.0 && rd2<64.){
 vec3 toUse=reedUse.xyz-cameraPosition;
 float t=clamp(dot(toUse,rp)/max(dot(toUse,toUse),.001),0.,1.);
 float g=length(rp-t*toUse);
 rk=min(rk,mix(1.,smoothstep(.32+.52*t,.58+.64*t,g),reedUse.w));
}
if(rk<.001 || (rk<1. && reedHash(floor(gl_FragCoord.xy))>rk))discard;`;

function touchesRoof(box, point, radius) {
  return Math.hypot(Math.max(box.min.x - point.x, 0, point.x - box.max.x),
    Math.max(box.min.z - point.z, 0, point.z - box.max.z)) <= radius;
}

export class WorldVisibility {
  constructor(map) {
    this.map = map;
    this.originals = [];
    this.clones = new Map();
    this.roofs = [];
    this.roomCells = new Map();
    this.local = new THREE.Vector3();
    this.cursor = {};
    this.walkerFocus = new THREE.Vector4(0,0,0,0);
    this.uniforms = {
      reedWalkerFocus: { value: this.walkerFocus },
      reedUse: { value: new THREE.Vector4(0,0,0,0) },
      reedPlayer: { value: new THREE.Vector3() },
      reedAim: { value: new THREE.Vector3() },
      reedAimEnabled: { value: 0 },
      reedNear: { value: 5.4 },
      reedViewProjection: { value: new THREE.Matrix4() },
    };
    const roofMeshes = new Set(), doorMeshes = new Set(), buildingOwners = new Map();
    map.root.updateWorldMatrix(true, true);
    // Open roofs (awnings, canopies; user 2026-11-01): no rooms, so only the
    // roof itself goes, while the body is under it or the cursor's circle
    // touches it, as a building's does.
    this.openRoofs = [];
    map.root.traverse(object => {
      if (object.userData.openRoof) this.openRoofs.push({ object,
        box: new THREE.Box3().setFromObject(object), originalVisible: object.visible });
    });
    for (const building of map.buildings || []) {
      const bounds = building.userData.bounds, roof = building.userData.roof;
      if (!bounds) continue;
      const rooms = building.userData.visibilityRooms || [
        { id: "main", x0: -bounds.w/2, z0: -bounds.d/2, x1: bounds.w/2, z1: bounds.d/2 },
      ];
      const item = {
        building, roof, rooms, originalVisible: roof?.visible,
        inverse: building.matrixWorld.clone().invert(),
        floor: building.userData.floorOffset ?? .24,
        state: null,
        light: building.userData.light,
        shown: new Set(),
      };
      this.roofs.push(item);
      building.traverse(object => buildingOwners.set(object, item));
      roof?.traverse(object => roofMeshes.add(object));
      const doors = new Set([building.userData.door,
        ...(building.userData.doors || []).map(door => door.object)]);
      for (const door of doors) door?.traverse(object => doorMeshes.add(object));
      // Fixed map buildings are indexed once, not searched across the whole map
      // for each NPC/loot disclosure query.
      const extent = new THREE.Box3();
      for (const x of [-bounds.w/2, bounds.w/2]) for (const z of [-bounds.d/2, bounds.d/2])
        extent.expandByPoint(new THREE.Vector3(x,0,z).applyMatrix4(building.matrixWorld));
      for (let x=Math.floor(extent.min.x/16); x<=Math.floor(extent.max.x/16); x++)
        for (let z=Math.floor(extent.min.z/16); z<=Math.floor(extent.max.z/16); z++) {
          let row = this.roomCells.get(x);
          if (!row) this.roomCells.set(x, row = new Map());
          if (!row.has(z)) row.set(z, []);
          row.get(z).push(item);
        }
    }
    this.disclosure = new RoomDisclosure(this.roofs.map((item, id) => ({ id, rooms: item.rooms })),
      (id, position) => this.roomIn(this.roofs[id], position), (id, player) => this.touchesCursor(this.roofs[id], player));
    // Population loot (hideable) is not batched: its meshes stay their own.
    // Assign its fixed individual meshes to their building at startup.
    map.extraLootRoot?.traverse(object => {
      if (!object.isMesh || buildingOwners.has(object)) return;
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      const worldBox=object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
      const center=worldBox.getCenter(new THREE.Vector3());
      const candidates=this.roomCandidates(center);
      for (const item of candidates) {
        const localBox=object.geometry.boundingBox.clone().applyMatrix4(
          new THREE.Matrix4().multiplyMatrices(item.inverse,object.matrixWorld));
        const bounds=item.building.userData.bounds;
        if (localBox.min.x>=-bounds.w/2 && localBox.max.x<=bounds.w/2 &&
            localBox.min.z>=-bounds.d/2 && localBox.max.z<=bounds.d/2 &&
            localBox.min.y>=item.floor-1.2) {
          buildingOwners.set(object,item);break;
        }
      }
    });
    this.buildingOwners=buildingOwners;
    map.root.traverse(object => {
      if (!object.isMesh) return;
      const owner=buildingOwners.get(object), isRoof=roofMeshes.has(object),
        isFoliage=Boolean(object.userData.foliage),
        trunkCut=object.userData.trunkCut,
        isTrunk=Boolean(trunkCut),
        isOverhead=Boolean(object.userData.overhead),
        loose=Boolean(object.userData.loosePanels),
        isWall=Boolean(object.userData.occluder) || doorMeshes.has(object) ||
          object.userData.playerOcclusionKind==="building-facade",
        eligible=isRoof || isWall || isFoliage || isOverhead || Boolean(object.userData.collisionInstances) ||
          object.userData.playerOcclusionKind==="shipping-container";
      const apply = original => {
        if (!original) return original;
        const key=`${original.uuid}:${owner?.building.uuid || "outside"}:${isRoof}:${isFoliage}:${isTrunk}:${isOverhead}:${loose}:${isWall}:${eligible}`;
        if (this.clones.has(key)) return this.clones.get(key);
        const material=cloneSharingUniforms(original), priorCompile=original.onBeforeCompile,
          priorKey=original.customProgramCacheKey.bind(original);
        setOcclusionStencil(material, eligible);
        material.userData.reedRoof=isRoof;
        // A cut trunk shows its inside faces as the flat sawn top; shadows
        // keep the side a front-faced material casts from.
        if (isTrunk) { material.side=THREE.DoubleSide; material.shadowSide=THREE.BackSide; }
        // The key names only what changes the shader text (owner, roof and wall
        // only change stencil and userData), so equal shaders share one program.
        const trunkKey=isTrunk ? `${trunkCut.originAboveBase.toFixed(3)}:${trunkCut.height.toFixed(3)}` : "";
        if (isFoliage) this.canopyFocus ??= new THREE.Vector4(0, 0, 0, 0);
        material.customProgramCacheKey=()=>priorKey()+`-reedline-rooms-v24-${isFoliage}-${isOverhead}-${loose}-${trunkKey}`;
        material.onBeforeCompile=(shader, renderer)=> {
          priorCompile.call(original, shader, renderer);
          // Other props use only the stencil. Their custom shaders may use
          // project_vertex without Three's common declarations.
          if (!isTrunk && !isFoliage && !isOverhead && !loose) return;
          Object.assign(shader.uniforms, this.uniforms);
          if (loose) shader.fragmentShader="uniform vec4 reedUse;\n"+shader.fragmentShader;
          if (isFoliage) {
            shader.uniforms.reedCanopyFocus = { value: this.canopyFocus };
            // Reuse the clump atlas read before the tree tint is applied.
            shader.fragmentShader=shader.fragmentShader.replace("#include <color_fragment>", `
              #if defined(TOON_FOLIAGE) && defined(USE_COLOR)
                float reedLeaf=diffuseColor.g;
              #endif
              #include <color_fragment>`);
          }
          roomWorldPosition(shader);
          shader.fragmentShader=shader.fragmentShader
            .replace("#include <common>", `#include <common>
${CUT_PARS}${isFoliage ? "\nuniform vec4 reedCanopyFocus;" : ""}`)
            .replace("#include <dithering_fragment>", `#include <dithering_fragment>
${isTrunk ? `
${cutKeep("vReedOrigin")}
${trunkCutAt(trunkCut)}
// Inside faces seen through the cut are the sawn wood top: they take the
// depth of the cut plane along the view ray, so sloped ground
// inside the trunk never shows through. Where that point falls outside the
// trunk (an upright, upward-narrowing shape round its origin) the inside face
// is behind the trunk's own side, which keeps the real depth and wins.
// Only a trunk that is cut: an uncut one (only its canopy cut away) showed
// a sawn-coloured ring where its inside faces took that depth.
gl_FragDepth=gl_FragCoord.z;
if(reedCanopyKeep<.5 && !gl_FrontFacing){
 gl_FragColor.rgb=vec3(.66,.53,.37);
 vec3 reedToCamera=isOrthographic?normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2])):normalize(cameraPosition-vReedWorld);
 vec3 reedTop=vReedWorld+reedToCamera*((reedCutY-vReedWorld.y)/max(reedToCamera.y,.01));
 if(length(reedTop.xz-vReedOrigin.xz)<=length(vReedWorld.xz-vReedOrigin.xz)){
  vec4 reedTopClip=reedViewProjection*vec4(reedTop,1.);
  gl_FragDepth=reedTopClip.z/reedTopClip.w*.5+.5;
 }
}
` : isFoliage ? foliageCut : isOverhead ? overheadCut : loose ? debrisCut : ""}`);
        };
        if (supportsInstanceShader(original)) allowInstanceShader(material);
        this.clones.set(key,material);
        return material;
      };
      const previous=object.material;
      object.material=Array.isArray(previous)?previous.map(apply):apply(previous);
      this.originals.push({object,material:previous});
    });
  }
  // Outline hulls (actors/outline.js twins) of cut trunks and overhead
  // pieces stop with them.
  cutOutlines(root) {
    root.traverse((twin) => {
      const cut = twin.userData.outline && twin.parent?.userData.trunkCut,
        overhead = twin.userData.outline && twin.parent?.userData.overhead;
      if (!cut && !overhead) return;
      // A shared trunk outline follows the same fork shape and cut as the wood.
      const variant = cut ? `trunk-${cut.originAboveBase}:${cut.height}:${twin.parent.userData.placed?.key ?? ""}` : "overhead";
      variantOutline(twin, variant, (material) => {
        if (cut) placedAs(material, twin.parent);
        const prior = material.onBeforeCompile, priorKey = material.customProgramCacheKey;
        material.customProgramCacheKey = () => `${priorKey()}-${variant}`;
        material.onBeforeCompile = (shader, renderer) => {
          prior.call(material, shader, renderer);
          Object.assign(shader.uniforms, this.uniforms);
          roomWorldPosition(shader);
          shader.fragmentShader = shader.fragmentShader
            .replace("#include <common>", `#include <common>
${CUT_PARS}`)
            .replace("#include <dithering_fragment>", `#include <dithering_fragment>
${cut ? `${cutKeep("vReedOrigin")}
${trunkCutAt(cut)}` : overheadCut}`);
        };
      });
    });
  }
  roomIn(item, position) {
    const local=this.local.copy(position).applyMatrix4(item.inverse);
    return roomInBounds(item.rooms, item.floor, local.x, local.y, local.z);
  }
  // Pair every door with the two rooms on its sides (room-to-room doors only;
  // building entrances seen from outside keep the entry-only rule).
  linkDoors(query) {
    const probe=new THREE.Vector3();
    const { links, complexes } = linkRoomDoors(query.doors.map(door => door.entryRecord || door.record),
      this.roofs.map((_, id) => id), (id, x, y, z) => this.roomIn(this.roofs[id], probe.set(x, y, z)));
    this.disclosure.links = links.map(({ door, sides }) => ({ door: query.doors[door], sides }));
    for (let id = 0; id < this.roofs.length; id++) this.disclosure.items[id].complex = complexes[id];
  }
  // The cursor's near circle (Duckov, user 2026-10-29) and the same circle
  // round the player (user 2026-11-04): a building either touches opens up
  // as if entered (see updateRooms). point: ground under the cursor, or null.
  setCursor(point, radius) {
    this.cursorActive = Boolean(point);
    if (point) { this.cursor.x = point.x; this.cursor.z = point.z; this.cursor.radius = radius; }
    this.revealRadius = radius;
  }
  touchesRoom(item, point, radius) {
    const local = this.local.set(point.x, 0, point.z).applyMatrix4(item.inverse);
    return cursorTouchesRooms(item.rooms, local.x, local.z, radius);
  }
  touchesCursor(item, player) {
    return this.cursorActive && this.touchesRoom(item, this.cursor, this.cursor.radius) ||
      this.revealRadius && this.touchesRoom(item, player, this.revealRadius);
  }
  updateRooms(player) {
    const disclosure = this.disclosure;
    if (!disclosure.update(player) && this.roomsInitialized) return;
    this.roomsInitialized = true;
    const occupied = disclosure.occupiedItem;
    for (let id = 0; id < this.roofs.length; id++) {
      const item = this.roofs[id];
      item.state = occupied === id ? disclosure.occupiedRoom : "outside";
      item.shown = disclosure.shown.get(id);
      if (item.roof) item.roof.visible = item.shown.size ? false : item.originalVisible;
    }
  }
  roomCandidates(position) {
    return this.roomCells.get(Math.floor(position.x / 16))?.get(Math.floor(position.z / 16)) ?? EMPTY;
  }
  // The room record (its rect, with the room's id) a point stands in, or null.
  roomAt(position) {
    for (const item of this.roomCandidates(position)) {
      const room=this.roomIn(item, position);
      if (room) return room;
    }
    return null;
  }
  isRoomVisible(position) {
    for (const item of this.roomCandidates(position)) {
      const room = this.roomIn(item, position);
      if (room && !item.shown.has(room.id)) return false;
    }
    return true;
  }
  isIndoor(position) { return Boolean(this.roomAt(position)); }
  updateOpenRoofs(player) {
    for (const item of this.openRoofs) {
      const b = item.box, under = player.x >= b.min.x && player.x <= b.max.x &&
        player.z >= b.min.z && player.z <= b.max.z && player.y < b.max.y;
      const touched = this.cursorActive && touchesRoof(b, this.cursor, this.cursor.radius) ||
        this.revealRadius && touchesRoof(b, player, this.revealRadius);
      item.object.visible = under || touched ? false : item.originalVisible;
    }
  }
  update(player, camera, enemies = [], aim = null, near = 5.4) {
    this.updateRooms(player);
    this.updateOpenRoofs(player);
    // Unoccupied-room disclosure ends on this frame, including the interval between
    // the AI's physical player-sight refreshes. Its own perception is unchanged.
    for (const enemy of enemies) if (!this.isRoomVisible(enemy.root.position)) {

      enemy.root.visible=false;
      enemy.model?.setVisualActive(false);
    }
    this.uniforms.reedPlayer.value.copy(player).y+=1;
    const use=this.uniforms.reedUse.value, focus=this.interaction;
    const nearUse=focus && (player.x-focus.x)**2+(player.z-focus.z)**2<12;
    if(nearUse || use.w>0) {
      const now=performance.now(), step=Math.min(1,(now-(this.cutAt??now))/115);
      this.cutAt=now;
      if(nearUse) use.set(focus.x,focus.y,focus.z,Math.min(1,use.w+step));
      else use.w=Math.max(0,use.w-step);
    }
    this.uniforms.reedViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.uniforms.reedNear.value=near;
    this.uniforms.reedAimEnabled.value=aim?1:0;
    if (aim) this.uniforms.reedAim.value.copy(aim);
  }
  // ui: the engine's world UI (engine/ui/world-ui.js).
  inspectCameraRay(ui, feet) {
    const body=feet.clone().add(new THREE.Vector3(0,1,0)), ray=new THREE.Raycaster();
    const screen=ui.point(body);
    ui.ray(screen.x,screen.y,ray.ray);
    ray.camera=ui.camera;
    ray.far=ray.ray.origin.distanceTo(body);
    this.map.root.updateWorldMatrix(true,true);
    const hits=[], seen=new Set();
    for (const hit of ray.intersectObject(this.map.root,true)) {
      const object=hit.object;
      let shown=true;
      for (let p=object;p;p=p.parent) if (!p.visible) shown=false;
      if (!shown) continue;
      const key=`${object.uuid}:${hit.instanceId??""}:${Math.round(hit.distance*10000)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const material=Array.isArray(object.material)?object.material[hit.face?.materialIndex||0]:object.material;
      if (!material?.visible) continue;
      const owner=this.buildingOwners.get(object);
      const local=owner?hit.point.clone().applyMatrix4(owner.inverse):null;
      const room=owner?.rooms.find(r=>local.x>=r.x0 && local.x<=r.x1 && local.z>=r.z0 && local.z<=r.z1);
      hits.push({name:object.name,point:hit.point.toArray(),
        playerRevealEligible:material.stencilRef===1,
        roomAllowed:room?owner.shown.has(room.id):true,roof:Boolean(material.userData.reedRoof)});
      if (hits.length>=12) break;
    }
    return {feet:feet.toArray(),body:body.toArray(),camera:camera.position.toArray(),
      note:"Geometric hits only. Room permission and stencil eligibility are not pixel visibility proof.",hits};
  }
  dispose() {
    for (const {object,material} of this.originals) object.material=material;
    for (const material of this.clones.values()) material.dispose();
    for (const item of this.roofs) if (item.roof) item.roof.visible=item.originalVisible;
    for (const item of this.openRoofs) item.object.visible=item.originalVisible;
  }
}
