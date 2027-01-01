# Native ShaderMaterial example. Run this scene with F6.
# 1–4 change time/view, R toggles reflection, G toggles shadows, Space pauses, drag and WASD move the eye.
extends Node3D

const Materials := preload("materials.gd")
const VIEWS := ["noon", "wade", "sunset", "grove"]
var river := preload("river.gd").new()
var paint := Materials.new()
var world: Node3D
var eye: Camera3D
var sun: DirectionalLight3D
var random := RandomNumberGenerator.new()
var width: int = paint.kit.textures.shore.width
var rows: int = paint.kit.textures.shore.height
var water_y: float = paint.kit.defaults.probeWaterY
var spacing: float = paint.kit.defaults.uShoreSize[0] / width
var extent := Vector2(width - 1, rows - 1) * spacing
var elapsed := 0.
var frozen := false
var wet := AABB()
var has_water := false

func _ready() -> void:
	world = Node3D.new()
	eye = Camera3D.new()
	sun = DirectionalLight3D.new()
	var args := OS.get_cmdline_user_args()
	var capture := args.find("--capture")
	var target: SubViewport
	if capture >= 0:
		frozen = true
		target = SubViewport.new()
		target.size = Vector2i(paint.kit.size[0], paint.kit.size[1])
		target.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		add_child(target)
		target.add_child(world)
	else:
		add_child(world)
	random.seed = 8483
	eye.near = .05
	eye.far = 240.
	world.add_child(eye)
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 54.
	sun.shadow_bias = .04
	sun.shadow_normal_bias = .55
	world.add_child(sun)
	_select(VIEWS[0])
	var sky := SphereMesh.new()
	sky.height = 310.
	sky.radius = 155.
	_place(sky, "sky", Vector3(0.,water_y,0.))
	_terrain()
	_channel()
	var grove := preload("trees.gd").new()
	for shape in paint.kit.scene.shapes:
		if shape.has("length"):
			_bridge(shape)
		else:
			grove.plant(_place,shape,random)
	_grass()
	if capture >= 0:
		var folder := args[capture+1]
		if not folder.is_absolute_path() or DirAccess.dir_exists_absolute(folder) or DirAccess.make_dir_recursive_absolute(folder) != OK:
			push_error("Choose a new absolute path for the capture.")
			get_tree().quit(1)
			return
		for i in 12:
			if river.active:
				break
			await RenderingServer.frame_post_draw
		if not river.active:
			push_error("The recording requires both river passes.")
			get_tree().quit(1)
			return
		for id in VIEWS:
			_select(id)
			await _save(target, folder, id)
		paint.tick(1.25)
		await _save(target, folder, "gust")
		_select(VIEWS[0])
		sun.shadow_enabled = false
		await _save(target, folder, "sunlit")
		sun.shadow_enabled = true
		paint.tick(1.25)
		await _save(target, folder, "motion")
		_select(VIEWS[0])
		river.enabled = false
		await _save(target, folder, "direct")
		get_tree().quit()

func _exit_tree() -> void:
	river.close()

func _save(target: SubViewport, folder: String, id: String) -> void:
	for i in 4:
		await RenderingServer.frame_post_draw
	var mask: Vector2 = paint.materials.water.get_shader_parameter("riverScreen")
	var lens: Vector4 = paint.materials.water.get_shader_parameter("riverLens")
	if (lens.x != 0.) != river.enabled or (mask.x != 0.) != river.enabled:
		push_error("Water pass setting did not reach the active material")
		get_tree().quit(1)
		return
	var image := target.get_texture().get_image()
	var err := image.save_png(folder.path_join(id + ".png"))
	if err != OK:
		push_error("Capture failed %s (%d)" % [id, err])
	print(id, " ", image.get_size())

func _select(id: String) -> void:
	paint.apply("noon" if id == "grove" else id)
	elapsed = 0.
	var f := paint.frame
	var dir: Array = f.fogSunDir
	sun.look_at(-Vector3(dir[0],dir[1],dir[2]))
	var at: Array = f.cameraPosition
	eye.position = Vector3(at[0], at[1], at[2])
	eye.rotation = Vector3(-atan2(f.viewMatrix[6], f.viewMatrix[5]), 0., 0.)
	eye.fov = rad_to_deg(2. * atan(1. / f.probeFocal[1]))
	if id == "grove":
		eye.position = Vector3(.4,water_y+1.37,9.5)
		eye.look_at(Vector3(-.35,water_y+3.95,-3.4))

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_SPACE:
			frozen = not frozen
		elif event.keycode == KEY_R:
			river.enabled = not river.enabled
		elif event.keycode == KEY_G:
			sun.shadow_enabled = not sun.shadow_enabled
		elif event.keycode >= KEY_1 and event.keycode <= KEY_4:
			_select(VIEWS[event.keycode-KEY_1])
	elif event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
		eye.rotation.y -= event.relative.x * .004
		eye.rotation.x = clampf(eye.rotation.x - event.relative.y * .004, -1.4, 1.4)

func _process(delta: float) -> void:
	if not frozen:
		elapsed += delta
		paint.tick(elapsed)
	var x := int(Input.is_physical_key_pressed(KEY_D)) - int(Input.is_physical_key_pressed(KEY_A))
	var z := int(Input.is_physical_key_pressed(KEY_S)) - int(Input.is_physical_key_pressed(KEY_W))
	eye.translate_object_local(Vector3(x, 0., z) * (3. * delta))
	river.prepare(eye)

func _place(mesh: Mesh, kind: String, at: Vector3, size := Vector3.ONE) -> MeshInstance3D:
	var node := MeshInstance3D.new()
	node.mesh = mesh
	node.material_override = paint.materials[kind]
	if kind in ["water","sky","ground"]:
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	else:
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_DOUBLE_SIDED
	node.position = at
	node.scale = size
	world.add_child(node)
	return node

func _height(x: int, z: int) -> float:
	var i := clampi(z, 0, rows-1) * width + clampi(x, 0, width-1)
	return paint.bed.decode_half(i*2) + paint.kit.defaults.uShoreBase

func _ground(x: float, z: float) -> float:
	var u := (x + extent.x * .5) / spacing
	var v := (z + extent.y * .5) / spacing
	var i := floori(u)
	var j := floori(v)
	return lerpf(lerpf(_height(i,j), _height(i+1,j), u-i), lerpf(_height(i,j+1), _height(i+1,j+1), u-i), v-j)

func _terrain() -> void:
	var points := PackedVector3Array()
	var normals := PackedVector3Array()
	var colors := PackedColorArray()
	var contact := PackedByteArray()
	var indices := PackedInt32Array()
	# The surface is a full quad. Bound only texels which can contribute
	# visible alpha. Positions are the actual samples in the half-float bed.
	var edge: float = paint.kit.profile.STREAM.edgeFade
	for j in rows:
		for i in width:
			var x := spacing*i - extent.x*.5
			var z := spacing*j - extent.y*.5
			var a := j*width+i
			var height := _height(i,j)
			points.push_back(Vector3(x,height,z))
			if height <= water_y + edge:
				var p := Vector3(x,water_y,z)
				wet = wet.expand(p) if has_water else AABB(p,Vector3.ZERO)
				has_water = true
			var dx := _height(i-1,j) - _height(i+1,j)
			var dz := _height(i,j-1) - _height(i,j+1)
			normals.push_back(Vector3(dx,2.*spacing,dz).normalized())
			colors.push_back(Color(1.,1.,1.,.47))
			contact.append_array(PackedByteArray([0,0,128,0]))
			if j < rows-1 and i < width-1:
				indices.append_array(PackedInt32Array([a,a+1,a+width, a+1,a+width+1,a+width]))
	for shape in paint.kit.scene.shapes:
		if not shape.has("s"):
			continue
		var u := roundi((shape.x + extent.x*.5)/spacing)
		var v := roundi((shape.z + extent.y*.5)/spacing)
		var reach := ceili(shape.radius/spacing)
		for j in range(maxi(0,v-reach),mini(rows,v+reach+1)):
			for i in range(maxi(0,u-reach),mini(width,u+reach+1)):
				var d := Vector2(u-i,v-j).length()*spacing
				var idx := (j*width+i)*4
				contact[idx] = maxi(contact[idx], roundi(255*(1.-smoothstep(.1, shape.radius, d))))
				contact[idx+1] = maxi(contact[idx+1], roundi(255*(1.-smoothstep(.12, .87, d))))
	var data := []
	data.resize(Mesh.ARRAY_MAX)
	data[Mesh.ARRAY_VERTEX] = points
	data[Mesh.ARRAY_NORMAL] = normals
	data[Mesh.ARRAY_COLOR] = colors
	data[Mesh.ARRAY_CUSTOM0] = contact
	data[Mesh.ARRAY_INDEX] = indices
	var terrain := ArrayMesh.new()
	terrain.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, data)
	_place(terrain, "ground", Vector3.ZERO)

func _channel() -> void:
	if not has_water:
		return
	var data := []
	data.resize(Mesh.ARRAY_MAX)
	var points := PackedVector3Array()
	var texcoords := PackedVector2Array()
	for z in [-extent.y*.5, extent.y*.5]:
		for x in [-extent.x*.5, extent.x*.5]:
			points.append(Vector3(x,water_y,z))
			texcoords.append(Vector2(.5,0.)+Vector2(x,-z)/paint.kit.defaults.uWidth)
	data[Mesh.ARRAY_VERTEX] = points
	data[Mesh.ARRAY_TEX_UV] = texcoords
	data[Mesh.ARRAY_INDEX] = PackedInt32Array([0,1,2,1,3,2])
	var water := ArrayMesh.new()
	water.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,data)
	# One extra cell covers the full support of the bilinear shore sample.
	var node := _place(water, "water", Vector3.ZERO)
	node.custom_aabb = wet.grow(spacing)
	river.attach(paint, data, node.custom_aabb)

func _bridge(b: Dictionary) -> void:
	var pivot := Vector3(b.x,b.y,b.z)
	var angle := atan2(b.sin,b.cos)
	var along := Basis(Vector3.UP,angle) * Basis(Vector3.BACK,atan(b.slope))
	var box := BoxMesh.new()
	for edge in [-1.,1.]:
		var rail := Vector3(0.,.69,b.width*.455*edge)
		_place(box, "bark", pivot+along*rail, Vector3(b.length,.11,.13)).rotation = along.get_euler()
		for i in 7:
			var post := Vector3(b.length*(i/6.-.5),.24,rail.z)
			_place(box, "bark", pivot+along*post, Vector3(.11,.97,.11)).rotation = along.get_euler()
		var beam := Vector3(0.,-.27,rail.z)
		_place(box, "bark", pivot+along*beam, Vector3(b.length,.41,.21)).rotation = along.get_euler()
	for i in 34:
		var at := Vector3(b.length*((i+.5)/34.-.5),0.,0.)
		_place(box,"bark",pivot+along*at,Vector3(b.length/35.,.17,b.width)).rotation = along.get_euler()

# Each row stores the line ax + bz + c = 0 and its clearance.
func _on_path(x: float, z: float) -> bool:
	for path in paint.kit.scene.paths:
		if absf(path[0]*x + path[1]*z + path[2]) < path[3]:
			return true
	return false

func _grass() -> void:
	var cards := MultiMesh.new()
	cards.transform_format = MultiMesh.TRANSFORM_3D
	cards.mesh = QuadMesh.new()
	var rock := SphereMesh.new()
	rock.radial_segments = 9
	rock.rings = 5
	var places: Array[Transform3D] = []
	for i in 3600:
		var x := random.randf_range(2.,10.) * (-1. if i % 2 else 1.)
		var z := random.randf_range(-21.,8.)
		var h := _ground(x,z)
		if absf(x) > extent.x*.5 or absf(z) > extent.y*.5 or h < water_y-.025:
			continue
		if h < water_y+.19 and random.randf() < .14:
			var size := random.randf_range(.23,.82)
			var shape := Vector3(1.,random.randf_range(.52,.97),.78)
			_place(rock,"rock",Vector3(x,h,z),shape*size).rotation.y = x
		if h < water_y+.10 or _on_path(x,z):
			continue
		var tall := random.randf_range(.24,.73)
		var at := Vector3(x,h+tall*.5-.064,z)
		for j in 2:
			var basis := Basis(Vector3.UP,random.randf()*TAU)
			basis = basis.scaled_local(Vector3(1.43*tall,tall,tall))
			places.append(Transform3D(basis,at))
	cards.instance_count = places.size()
	for i in places.size():
		cards.set_instance_transform(i,places[i])
	var grass := MultiMeshInstance3D.new()
	grass.multimesh = cards
	grass.material_override = paint.materials.grass
	grass.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	world.add_child(grass)
