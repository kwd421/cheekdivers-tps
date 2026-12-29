import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { fogAmount, fogSkyUniforms, installFog, setFogSky, setHeightFog } from "../../dist/js/engine/core/fog.js";

test("exponential fog keeps the linear fog's half point and fades past far", () => {
  assert.equal(fogAmount(5, 10, 120), 0);
  assert.ok(Math.abs(fogAmount(65, 10, 120) - 0.5) < 1e-9);
  assert.ok(Math.abs(fogAmount(120, 10, 120) - 0.9375) < 1e-4);
  assert.ok(fogAmount(175, 10, 120) > 0.997);
});

test("daylight haze separates distant objects and clears with the sky", () => {
  const state = fogSkyUniforms().fogSky.value, white = new THREE.Color(0xffffff);
  try {
    setFogSky({ horizon: white, zenith: white, sunDir: new THREE.Vector3(0, 1, 0), sunColour: white, haze: .23 });
    assert.equal(fogAmount(15, 21, 318, state.w), 0);
    assert.ok(fogAmount(80, 21, 318, state.w) > fogAmount(80, 21, 318));
  } finally { setFogSky(null); }
  assert.equal(state.w, 0);
});

test("the fog chunks use the engine fog once", () => {
  installFog();
  installFog();
  assert.match(THREE.ShaderChunk.fog_fragment, /reedlineFog\( vFogDepth, fogNear, fogFar, fogSky\.w \)/);
  assert.equal(THREE.ShaderChunk.fog_pars_fragment.split("float reedlineFog").length, 2);
  assert.match(THREE.ShaderChunk.fog_vertex, /reedlineFogDepth/);
  assert.equal(THREE.ShaderChunk.fog_pars_vertex.split("float reedlineFogDepth").length, 2);
  assert.ok(THREE.UniformsLib.fog.fogHeight);
});

test("a change of valley or a return to the deck reaches existing materials and ground marks", () => {
  installFog();
  const material = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const marks = fogSkyUniforms();
  try {
    setHeightFog([0, .021, .45], [3, 6, .9]);
    assert.deepEqual(material.fogBasin.value, { x: 3, y: 1 / 6, z: .9 });
    assert.equal(material.fogBasin.value, marks.fogBasin.value);
  } finally { setHeightFog(); }
  assert.deepEqual(marks.fogBasin.value, { x: 0, y: 0, z: 0 });
});
