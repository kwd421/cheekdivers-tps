# One native perspective camera, one reach in world space. Draw both MRTs on
# Godot's main device and let the spatial shaders sample them directly.
extends RefCounted

const Draws := preload("draws.gd")
const Materials := preload("materials.gd")
var paint: Materials
var draws: Draws
var captures := {}
var outputs := {}
var active := false
var enabled := true
var closed := false
var reach: AABB
var capturing := false

# Provide a world bound enclosing all visible water, including the fade.
# The fallback covers every vertex, including the banks under dry terrain.
func attach(host: Materials, surface: Array, bounds := AABB()) -> void:
	paint = host
	if RenderingServer.get_rendering_device() == null:
		return
	for name in ["bank", "layer"]:
		var desc: Dictionary = paint.kit.mesh[name].duplicate()
		desc.targets = desc.outputs.keys()
		desc.size = paint.kit.mirror if name == "bank" else paint.kit.layer
		captures[name] = desc
	var handles := {}
	for key in ["landscape", "noise", "shore"]:
		handles[key] = paint.textures[key].get_rid()
	var points := PackedVector3Array()
	var uv := PackedVector2Array()
	for i in surface[Mesh.ARRAY_INDEX]:
		points.append(surface[Mesh.ARRAY_VERTEX][i])
		uv.append(surface[Mesh.ARRAY_TEX_UV][i])
	reach = bounds
	if reach == AABB():
		reach = AABB(points[0], Vector3.ZERO)
		for p in points:
			reach = reach.expand(p)
	RenderingServer.call_on_render_thread(_build.bind(points, uv, handles))

func _build(points: PackedVector3Array, uv: PackedVector2Array, handles: Dictionary) -> void:
	draws = Draws.new(RenderingServer.get_rendering_device())
	for key in handles:
		draws.link(key, paint.kit.textures[key], handles[key])
	draws.channel(points, uv)
	for desc in [captures.bank, captures.layer]:
		if not draws.build(desc, true):
			push_error("Could not prepare " + desc.name)
			return
	_connect_targets.call_deferred(draws.textures.duplicate())

func _connect_targets(textures: Dictionary) -> void:
	if closed:
		return
	for key in ["riverMirror", "riverClouds", "riverBase", "riverShield"]:
		var texture := Texture2DRD.new()
		texture.texture_rd_rid = textures[key]
		outputs[key] = texture
		var material: ShaderMaterial = paint.materials.ground if key == "riverShield" else paint.materials.water
		material.set_shader_parameter(key, texture)
	active = true

func _columns(p: Projection) -> PackedFloat32Array:
	return PackedFloat32Array([
		p.x.x,p.x.y,p.x.z,p.x.w, p.y.x,p.y.y,p.y.z,p.y.w,
		p.z.x,p.z.y,p.z.z,p.z.w, p.w.x,p.w.y,p.w.z,p.w.w,
	])

# Reject the whole reach only if its nearest point lies outside a
# frustum plane. A corner test would drop water that spans the viewport.
func _in_view(eye: Camera3D) -> bool:
	var centre := reach.get_center()
	var radius := reach.size * .5
	for plane: Plane in eye.get_frustum():
		if plane.distance_to(centre) > plane.normal.abs().dot(radius):
			return false
	return true

func _direct() -> void:
	if not capturing:
		return
	capturing = false
	paint.materials.water.set_shader_parameter("riverLens", Vector4.ZERO)
	paint.materials.water.set_shader_parameter("riverScreen", Vector2.ZERO)
	paint.materials.ground.set_shader_parameter("riverScreen", Vector2.ZERO)

func prepare(eye: Camera3D) -> void:
	if not active:
		return
	if not enabled or not eye.is_current() or eye.projection == Camera3D.PROJECTION_ORTHOGONAL:
		_direct()
		return
	var size := eye.get_viewport().get_visible_rect().size
	if size.x <= 0 or size.y <= 0:
		_direct()
		return
	if not _in_view(eye):
		_direct()
		return
	var projection := eye.get_camera_projection()
	var camera := eye.get_camera_transform()
	var view := Projection(camera.affine_inverse())
	capturing = true
	var kit := paint.kit
	var passes: Dictionary = kit.profile.RIVER_PASSES
	var layer: bool = size.x*size.y > kit.layer[0]*kit.layer[1]*passes.minAreaRatio
	var scale := size.inverse() if layer else Vector2.ZERO
	var lens := Vector4(projection.x.x, projection.y.y, -projection.z.x, -projection.z.y)
	lens = lens * (.5 * passes.border) + Vector4(0,0,.5,.5)
	paint.materials.water.set_shader_parameter("viewMatrix", view)
	paint.materials.water.set_shader_parameter("riverLens", lens)
	paint.materials.water.set_shader_parameter("riverScreen", scale)
	paint.materials.ground.set_shader_parameter("riverScreen", scale)
	var values := paint.values
	var at := camera.origin
	values.cameraPosition = [at.x, at.y, at.z]
	values.viewMatrix = _columns(view)
	values.riverLens = [lens.x, lens.y, lens.z, lens.w]
	# Godot's camera gives a Y-up projection. Store row zero on the lower
	# edge of the reflection, even on upper-left framebuffer backends.
	var matrix := _columns(view)
	projection.z.z = .5 * (projection.z.z + projection.z.w)
	projection.w.z *= .5
	matrix.append_array(_columns(projection))
	var bank := Draws.parameters(captures.bank, values)
	var base := Draws.parameters(captures.layer, values) if layer else PackedByteArray()
	RenderingServer.call_on_render_thread(_capture.bind(matrix.to_byte_array(), bank, base))

func _capture(camera: PackedByteArray, bank: PackedByteArray, base: PackedByteArray) -> void:
	draws.gpu.buffer_update(draws.camera_buffer, 0, camera.size(), camera)
	draws.draw(draws.programs[0], bank)
	if not base.is_empty():
		draws.draw(draws.programs[1], base)

func close() -> void:
	_direct()
	closed = true
	active = false
	for key in outputs:
		outputs[key].texture_rd_rid = RID()
	outputs.clear()
	RenderingServer.call_on_render_thread(_release)

func _release() -> void:
	if draws:
		draws.dispose()
		draws = null
