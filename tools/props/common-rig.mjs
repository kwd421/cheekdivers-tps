// Use the player bind pose, without importing meshes, textures or player clips.
import * as T from "three";
import { readFileSync } from "node:fs";

export function playerBones() {
  const glb=readFileSync(new URL("../../dist/assets/common-body.glb",import.meta.url));
  const rig=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
  const ids=rig.skins[0].joints, bones=ids.map(i=>{
    const n=rig.nodes[i], b=new T.Bone();
    b.name=n.name;
    if (n.translation) b.position.fromArray(n.translation);
    if (n.rotation) b.quaternion.fromArray(n.rotation);
    if (n.scale) b.scale.fromArray(n.scale);
    return b;
  });
  ids.forEach((id,i)=>rig.nodes[id].children?.forEach(c=>bones[i].add(bones[ids.indexOf(c)])));
  bones[0].updateMatrixWorld(true);
  return bones;
}
