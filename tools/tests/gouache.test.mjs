import assert from "node:assert/strict";
import test from "node:test";
import { Color, DirectionalLight, Fog, PerspectiveCamera, Scene } from "three";
import { fieldSky, LOOKS } from "../../dist/js/content/maps/mapgen/field-climate.js";
import { defaults, GRAPHICS_PRESETS, SCENE_STYLES, SHADOW_SIZES } from "../../dist/js/content/settings/settings.js";
import { initializeSettings, settings, updateSettings } from "../../dist/js/rules/settings/settings.js";
import { RenderSystem } from "../../dist/js/view/core/renderer.js";
import { animeRealism, gouache, sunbreak, SceneLook } from "../../dist/js/engine/core/scene-look.js";
import { HorizonSky } from "../../dist/js/engine/render/horizon-sky.js";

function load(graphics) {
  let saved = graphics && JSON.stringify({ graphics });
  const storage = {
    getItem: () => saved ?? null,
    setItem: (_, data) => { saved = data; },
  };
  initializeSettings(storage);
  return storage;
}

test("saved styles survive the old toggle, new menu and quality preset changes", () => {
  load();
  assert.equal(settings.graphics.sceneStyle, "gouache");
  load({ sceneStyle: "unknown" });
  assert.equal(settings.graphics.sceneStyle, defaults().graphics.sceneStyle);
  for (const enabled of [false, true]) {
    const storage = load({ animeRealism: enabled, grass: .5, bloom: false });
    assert.equal(settings.graphics.sceneStyle, enabled ? "anime" : "classic");
    updateSettings(s => { s.graphics.sceneStyle = "gouache"; });
    initializeSettings(storage);
    assert.equal(settings.graphics.sceneStyle, "gouache");
    assert.equal(settings.graphics.grass, .5);
    assert.equal(settings.graphics.bloom, false);
    assert.ok(!("animeRealism" in JSON.parse(storage.getItem()).graphics));
  }
  for (const [sceneStyle] of SCENE_STYLES) {
    const storage = load({ sceneStyle, animeRealism: sceneStyle !== "anime" });
    updateSettings(s => { s.graphics.fps = !s.graphics.fps; });
    initializeSettings(storage);
    for (const preset of Object.values(GRAPHICS_PRESETS)) {
      Object.assign(settings.graphics, preset);
      assert.equal(settings.graphics.sceneStyle, sceneStyle);
    }
  }
});

test("switching the field look restores the original sky and honours explicit bloom", () => {
  load();
  const scene = new Scene(), sun = new DirectionalLight();
  scene.fog = new Fog(0xaabbee, 12, 160);
  scene.background = new Color(0x58bbff);
  const sky = new HorizonSky(scene);
  const size = SHADOW_SIZES[settings.graphics.shadowQuality];
  sun.shadow.mapSize.set(size, size);
  const render = Object.assign(Object.create(RenderSystem.prototype),
    { scene, sun, renderer: {}, sunShadowsEnabled: true, revision: 0 });
  const original = [animeRealism.value, gouache.value, sunbreak.value];
  const look = new SceneLook(), camera = new PerspectiveCamera();
  const map = fieldSky(LOOKS[0].look, "temperate", 0, {}, 0);
  look.configure(map.sceneLook, scene);
  const grade = () => {
    look.begin(render.renderer, camera);
    const u = look.uniforms;
    const result = [u.sceneLookMid, u.sceneLookShadows, u.sceneLookHighlights, u.sceneLookCurve]
      .map(uniform => uniform.value.toArray());
    look.end();
    return [u.sceneLookSaturation.value, ...result];
  };
  let painted;
  try {
    for (const style of ["classic", "gouache", "sunbreak", "gouache", "anime", "sunbreak", "classic"]) {
      settings.graphics.sceneStyle = style;
      const revision = render.revision;
      render.applyGraphicsSettings();
      assert.ok(render.revision > revision);
      assert.equal(sky.uniforms.gouache.value, style === "gouache" || style === "sunbreak");
      assert.equal(sky.uniforms.sunbreak.value, style === "sunbreak");
      assert.equal(sky.uniforms.animeRealism.value, style === "anime");
      assert.equal(render.bloomEnabled(), style === "anime");
      for (const force of [false, true]) {
        settings.graphics.bloom = force;
        assert.equal(render.bloomEnabled(), force);
      }
      settings.graphics.bloom = null;
      sky.update();
      assert.equal(sky.air.horizon.equals(scene.fog.color), style === "classic");
      assert.equal(sky.air.zenith.equals(scene.background), style === "classic");
      const light = grade();
      if (style === "gouache") {
        const frame = { light, zenith: sky.air.zenith.toArray(), horizon: sky.air.horizon.toArray(), haze: sky.air.haze };
        if (painted) assert.deepEqual(frame, painted, "the previous style left a tint in the field");
        painted = frame;
      } else if (style === "sunbreak") {
        assert.notDeepEqual(light, painted.light);
        assert.ok(sky.air.zenith.r < painted.zenith[0], "deeper blue above the clouds");
        assert.ok(sky.air.haze > painted.haze);
      }
      if (style === "gouache" || style === "sunbreak") {
        const noon = sky.air.zenith.clone();
        assert.ok(noon.b > 2.5 * noon.g && noon.g > 2 * noon.r, "cobalt above the horizon");
        assert.ok(sky.air.horizon.b > sky.air.horizon.g && sky.air.horizon.g > sky.air.horizon.r);
        sky.update(.5, 18.77);
        const { zenith, horizon } = sky.air;
        assert.ok(zenith.b > 1.8 * Math.max(zenith.r, zenith.g), "violet above");
        assert.ok(horizon.r > horizon.g && horizon.g > 1.7 * horizon.b, "apricot below");
        sky.update(0, 23);
        assert.ok(sky.air.zenith.b < .3 * noon.b);
        assert.equal(sky.air.haze, 0);
        sky.update();
        assert.ok(sky.air.zenith.equals(noon));
      }
    }
  } finally {
    [animeRealism.value, gouache.value, sunbreak.value] = original;
    look.configure(null);
    sky.dispose();
  }
});
