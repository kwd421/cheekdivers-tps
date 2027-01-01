# A host-side example for Godot 4's Mobile and Forward+ renderers.
# Keep resources alive across time-of-day changes. Coordinates are metres.
extends RefCounted
const Data := preload("data.gd")

const SHADERS := {
	"sky": preload("sky.gdshader"),
	"water": preload("water.gdshader"),
	"ground": preload("ground.gdshader"),
	"grass": preload("grass.gdshader"),
	"foliage": preload("foliage.gdshader"),
}
const TYPES := {
	"r16f": Image.FORMAT_RH,
	"rgba16f": Image.FORMAT_RGBAH,
	"rgba8": Image.FORMAT_RGBA8,
}
var kit: Dictionary
var textures := {}
var materials := {}
var frame: Dictionary
var values: Dictionary
var bed: PackedByteArray
var live_motion := false

func _init() -> void:
	kit = JSON.parse_string(Data.text("paint.json"))
	for id in kit.textures:
		var spec: Dictionary = kit.textures[id]
		var data := Data.read(spec.file)
		if id == "shore":
			bed = data
		var image := Image.create_from_data(spec.width, spec.height, spec.levels > 1, TYPES[spec.format], data)
		textures[id] = ImageTexture.create_from_image(image)
	for shader_name in SHADERS:
		var shader: Shader = SHADERS[shader_name]
		if shader_name == "foliage":
			var kinds := ["bark", "rock", "oak", "pine", "trunk"]
			for i in kinds.size():
				var material := _make(kinds[i], shader)
				material.set_shader_parameter("materialKind", i)
				if kinds[i] in ["oak", "pine"]:
					var atlas: String = kit.mesh[kinds[i]].samplers.leafAtlas.source
					material.set_shader_parameter("leafAtlas", textures[atlas])
		else:
			_make(shader_name, shader)
	apply("noon")

func _make(id: String, shader: Shader) -> ShaderMaterial:
	var material := ShaderMaterial.new()
	material.shader = shader
	materials[id] = material
	for item in shader.get_shader_uniform_list():
		var key: String = item.name
		var source = kit.samplerSources.get(key)
		if source != null and textures.has(source):
			material.set_shader_parameter(key, textures[source])
	return material

func _vectors(values: Array, capacity: int) -> PackedVector4Array:
	var rows := PackedVector4Array()
	rows.resize(capacity)
	for i in range(0, values.size(), 4):
		rows[i >> 2] = Vector4(values[i], values[i+1], values[i+2], values[i+3])
	return rows

func _convert(key: String, value: Variant) -> Variant:
	match key:
		"riverContact": return _vectors(value, kit.profile.CONTACT_CAPACITY)
		"riverWakes": return _vectors(value, kit.profile.WAKE_CAPACITY)
		"riverContactCount", "riverWakeCount": return int(value)
		"viewMatrix":
			var cols := _vectors(value, 4)
			return Projection(cols[0], cols[1], cols[2], cols[3])
	if value is Array:
		match value.size():
			2: return Vector2(value[0], value[1])
			3: return Vector3(value[0], value[1], value[2])
			4: return Vector4(value[0], value[1], value[2], value[3])
	return value

func apply(id: String) -> void:
	live_motion = false
	frame = kit.frames[id]
	values = kit.defaults.merged(frame, true)
	values.incidentSun = frame.probeBeam
	values.skyIrradiance = frame.probeSky
	# Stay on the stand-alone path until a host has bound the captures.
	values.riverScreen = Vector2.ZERO
	values.riverLens = Vector4.ZERO
	for material: ShaderMaterial in materials.values():
		for item in material.shader.get_shader_uniform_list():
			if values.has(item.name):
				material.set_shader_parameter(item.name, _convert(item.name, values[item.name]))
	tick(0.0)

func tick(elapsed: float) -> void:
	var t: float = frame.probeSeconds + elapsed
	var profile: Dictionary = kit.profile
	var flow: float = kit.scene.flow
	var water: ShaderMaterial = materials.water
	var scroll: float = fmod(t, profile.CURRENT.scroll / absf(flow)) * flow if flow else 0.
	values.riverPhase = fmod(t, profile.CURRENT.period) / profile.CURRENT.period
	values.uRiverScroll = scroll
	water.set_shader_parameter("riverPhase", values.riverPhase)
	water.set_shader_parameter("uRiverScroll", scroll)
	if not live_motion and frame.riverWakeCount > 0:
		var age: float = elapsed / profile.CURRENT.lifetime
		values.riverWakeCount = frame.riverWakeCount if age < 1. else 0
		water.set_shader_parameter("riverWakeCount", int(values.riverWakeCount))
		if age < 1.:
			values.riverWakes = frame.riverWakes.duplicate()
			for i in range(2, values.riverWakes.size(), 4):
				values.riverWakes[i] = minf(1., values.riverWakes[i] + age)
			water.set_shader_parameter("riverWakes", _vectors(values.riverWakes, profile.WAKE_CAPACITY))
	var phase := fmod(t, profile.SHADER_TIME_PERIOD)
	materials.grass.set_shader_parameter("grassTime", phase)
	var dir := Vector2(kit.scene.wind[0], kit.scene.wind[1]).normalized()
	var along: float = -t * kit.scene.cloudSpeed
	var shift: Vector2 = dir * kit.defaults.cloudShadowShape[1]
	var wide: Vector2 = dir.rotated(profile.FIELD.turn) * kit.defaults.cloudShadowSpread[0]
	var slide := Vector4(fmod(shift.x*along, 1.), fmod(shift.y*along, 1.), fmod(wide.x*along, 1.), fmod(wide.y*along, 1.))
	values.cloudShadowSlide = [slide.x,slide.y,slide.z,slide.w]
	for material: ShaderMaterial in materials.values():
		material.set_shader_parameter("cloudShadowSlide", slide)
	for id in ["oak", "pine"]:
		materials[id].set_shader_parameter("foliageTime", phase)

# Host data replaces the example until the next apply(). Coordinates
# belong to the world. The host owns age, animation timing and contacts.
func set_water_motion(contacts: PackedVector4Array, wakes: PackedVector4Array) -> bool:
	if contacts.size() > kit.profile.CONTACT_CAPACITY or wakes.size() > kit.profile.WAKE_CAPACITY:
		return false
	for body in contacts:
		if not body.is_finite():
			return false
	for step in wakes:
		if not step.is_finite():
			return false
	live_motion = true
	_motion("riverContact", "riverContactCount", contacts, kit.profile.CONTACT_CAPACITY)
	_motion("riverWakes", "riverWakeCount", wakes, kit.profile.WAKE_CAPACITY)
	return true

func _motion(key: String, count: String, rows: PackedVector4Array, capacity: int) -> void:
	var water: ShaderMaterial = materials.water
	var n := rows.size()
	var padded := rows.duplicate()
	padded.resize(capacity)
	water.set_shader_parameter(count, n)
	water.set_shader_parameter(key, padded)
	# Keep the same values for the low-resolution water pass.
	values[count] = n
	values[key] = padded
