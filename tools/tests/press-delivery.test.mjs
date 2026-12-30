import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { NEWS_TOWER } from "../../dist/js/content/campaign/field-jobs.js";
import { delivery, newspaperFan } from "../../dist/js/view/world/press-delivery.js";

test("the moving stock and the public reel run on the same press, clear of the proof", () => {
  const live=new THREE.Group(),fixed=new THREE.Group();
  const paper=new THREE.MeshBasicMaterial(),label=new THREE.PlaneGeometry(1.209,.68);
  const feed=delivery(fixed,live,paper,{x:0,z:2.22,y:.918},label);
  const fly=live.children.find(m=>m.isInstancedMesh);
  const roll=live.children.find(m=>m.position.y>3);
  const web=live.children.find(m=>m.geometry.attributes.position.usage===THREE.DynamicDrawUsage);
  assert.equal(fly.count,5);
  assert.ok(roll && web);
  const mm=new THREE.Matrix4(),pt=new THREE.Vector3(),last=new THREE.Matrix4();
  const profile=roll.geometry.attributes.position;
  let radius=0;
  for(let i=0;i<profile.count;i++)
    radius=Math.max(radius,Math.hypot(profile.getY(i),profile.getZ(i)));
  assert.ok(roll.position.z-radius>1.943,"keep the press shoe clear during alignment");
  for(const t of [.025,.08,.23,.53,.88]) {
    const before=roll.scale.z;
    feed(4,1,t,false);
    assert.ok(roll.scale.z<before && web.visible);
    const rim=roll.position.z+radius*roll.scale.z;
    const {position}=web.geometry.attributes;
    let leading=0;
    for(let j=1;j<position.count;j++) if(position.getY(j)>position.getY(leading)) leading=j;
    assert.ok(Math.abs(position.getY(leading)-roll.position.y)<.0001);
    assert.ok(position.getZ(leading)>=rim && position.getZ(leading)<rim+.01,"the web follows the consumed stock");
    for(let i=0;i<fly.count;i++){
      fly.getMatrixAt(i,mm);
      const spoke=fly.geometry.attributes.position;
      for(let j=0;j<spoke.count;j++)
        assert.ok(fly.boundingSphere.containsPoint(pt.fromBufferAttribute(spoke,j).applyMatrix4(mm)));
    }
    pt.setFromMatrixPosition(mm);
    assert.ok(pt.x< -5 && pt.x> -8 && pt.y>1.3 && pt.z>2.4);
    assert.ok(!mm.equals(last),"the roll visible from the street advances");
    last.copy(mm);
  }
  feed(4,1,.96,false);
  fly.getMatrixAt(4,last);
  feed(4,1,1,true);
  fly.getMatrixAt(4,mm);
  assert.ok(mm.equals(last) && !web.visible,"both stop when the copies are bound");
});

test("the press covers the square and the approaches in one batch, even on a late join", () => {
  const parent=new THREE.Group(), live=new THREE.Group(), sheet=new THREE.PlaneGeometry();
  parent.position.set(110,6,-93);
  sheet.morphAttributes.position=[sheet.attributes.position.clone()];
  let samples=0;
  const fan=newspaperFan(parent,live,sheet,new THREE.MeshBasicMaterial(),(x,z)=>{
    samples++;
    assert.ok(Math.hypot(x-110-NEWS_TOWER.x,z+93-NEWS_TOWER.z)<65);
    return 6;
  },.451,3.34);
  const [rain]=live.children, matrix=new THREE.Matrix4(), point=new THREE.Vector3();
  assert.equal(live.children.length,1);
  assert.equal(samples,432);
  fan(0,0);
  assert.ok(!rain.visible);
  fan(NEWS_TOWER.start-.02,0);
  assert.ok(!rain.visible);
  const {start,stop,x,z,dispatch}=NEWS_TOWER;
  let previous=0;
  for(let tick=1;tick<=34;tick++){
    fan(start+tick/10,0);
    assert.ok(rain.count-previous>=9 && rain.count-previous<=16);
    previous=rain.count;
    const mouths=new Set();
    for(let i=0;i<rain.count;i++){
      rain.getMatrixAt(i,matrix);
      point.setFromMatrixPosition(matrix);
      if(point.y<3.36 && Math.abs(point.z-z-dispatch.z)<1.65 &&
        Math.abs(Math.abs(point.x-x)-dispatch.x)<.33) mouths.add(Math.sign(point.x-x));
    }
    assert.equal(mouths.size,2,"continuous stream from both street rollers at "+tick);
  }
  fan(stop,0);
  const snapshot=rain.instanceMatrix.array.slice();
  assert.equal(rain.count,432);
  let near=0, far=0;
  for (let i=0;i<rain.count;i++) {
    rain.getMatrixAt(i,matrix);
    point.setFromMatrixPosition(matrix);
    assert.ok(rain.boundingSphere.containsPoint(point));
    const radius=Math.hypot(point.x-NEWS_TOWER.x,point.z-NEWS_TOWER.z);
    if(radius<24 && point.y<NEWS_TOWER.roof) near++;
    if(radius>42) far++;
  }
  assert.ok(near>=40 && far>=10);
  fan(12,0);
  assert.ok(rain.count>=24 && rain.count<40);
  const sides=new Set();
  for (let i=0; i<rain.count; i++) {
    rain.getMatrixAt(i,matrix);
    point.setFromMatrixPosition(matrix);
    if (i===0) {
      assert.ok(Math.abs(point.y-2.97)<.01 && Math.abs(point.z-7.31)<.01);
      continue;
    }
    assert.ok(point.y>0 && point.y<.05);
    assert.ok(point.z>4.68, "kept copies land in front of the press");
    if (Math.abs(point.z-7)<1.7)
      assert.ok(Math.abs(point.x-NEWS_TOWER.x)>2.92, "keep the console and proof clip clear");
    if(Math.abs(point.x-NEWS_TOWER.x)>2) sides.add(Math.sign(point.x-NEWS_TOWER.x));
  }
  assert.equal(sides.size,2);
  fan(0,0);
  for(let step=1;step<=156;step++) fan(step/20,0);
  assert.deepEqual(rain.instanceMatrix.array,snapshot);
  assert.equal(samples,432);
});
