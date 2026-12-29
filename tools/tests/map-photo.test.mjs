import * as THREE from "three";
import assert from "node:assert/strict";
import { missionPhoto } from "../../dist/js/view/campaign/map-photo.js";

const captured = [];
const paper = { getContext: () => ({ drawImage: (...args) => captured.push(args) }) };
const lens = new THREE.PerspectiveCamera(62,16/9,.1,100);
lens.position.y = 2;
lens.updateMatrixWorld();
const subject = {x:0,z:-8};
const print = missionPhoto({machine:{x:10,z:20},cargo:{warp:subject},finishSeconds:4}, {floorAt:()=>({y:0})},paper);
const pose = {finish:3}, local = {x:0,z:0};
assert.ok(!print.ready({finish:.5},local));
assert.ok(!print.ready(pose,{...local,mapOpen:true}));
assert.ok(!print.ready(pose,{...local,z:20}));
assert.ok(!print.ready({...pose,done:true},local));
assert.ok(print.ready(pose,local));
const view = {width:1920,height:1080};
lens.rotation.y = Math.PI;
lens.updateMatrixWorld();
print.take(lens,view);
assert.equal(print.image,null);
lens.rotation.y = 0;
// The same object behind the shoulder camera or off at the edge should
// not replace a readable briefing picture.
lens.position.x = -9;
lens.updateMatrixWorld();
print.take(lens,view);
assert.equal(print.image, null);
lens.position.x = 0;
lens.updateMatrixWorld();
print.take(lens,view);
assert.equal(print.image,paper);
assert.equal(captured.length,1);
const [,left,top,width,height] = captured[0];
assert.ok(Math.abs(left+width/2-960)<.01 && top===0 && height===1080);
assert.ok(!print.ready(pose,local));

// Work in drawing-buffer pixels even if the screen and game scales differ.
const side = missionPhoto({machine:subject,finishSeconds:4}, {floorAt:()=>({y:0})},paper);
lens.position.x = -1;
lens.updateMatrixWorld();
side.take(lens,{width:960,height:540});
const [,sx,,sw] = captured[1];
assert.ok(sx + sw/2 > 530 && sx + sw/2 < 540);
console.log("map photo frame ok");
