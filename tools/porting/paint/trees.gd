# The only owner of sample mesh file formats. Load variants once and
# instance them at every matching reflection proxy in the scene.
extends RefCounted
const Data := preload("data.gd")

var meshes := {}

func _init() -> void:
	var models: Dictionary = JSON.parse_string(Data.text("grove/models.json"))
	for key in models:
		var kind := "pine" if key == "cedar" else "oak"
		var crowns: Array[ArrayMesh] = []
		for piece in models[key].variants:
			crowns.append(_model(piece))
		meshes[kind] = {"wood":_model(models[key].wood), "crowns":crowns}

func _model(spec: Dictionary) -> ArrayMesh:
	var bytes := Data.read(spec.file)
	var items := {}
	for key in spec.columns:
		var c: Dictionary = spec.columns[key]
		var block := bytes.slice(c.offset, c.offset+c.bytes)
		items[key] = block.to_int32_array() if c.type == "i32" else block.to_float32_array()
	var parts := []
	parts.resize(Mesh.ARRAY_MAX)
	var flags := Mesh.ARRAY_CUSTOM_RGB_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT
	parts[Mesh.ARRAY_CUSTOM1] = items.color
	if items.has("index"):
		parts[Mesh.ARRAY_INDEX] = items.index
	if items.has("crownFork"):
		parts[Mesh.ARRAY_CUSTOM0] = items.crownFork
		flags |= Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
	for key in ["position","normal"]:
		var vectors := PackedVector3Array()
		var flat: PackedFloat32Array = items[key]
		for i in range(0,flat.size(),3):
			vectors.append(Vector3(flat[i],flat[i+1],flat[i+2]))
		parts[Mesh.ARRAY_VERTEX if key == "position" else Mesh.ARRAY_NORMAL] = vectors
	for key in ["uv","card"]:
		if not items.has(key):
			continue
		var vectors := PackedVector2Array()
		var flat: PackedFloat32Array = items[key]
		for i in range(0,flat.size(),spec.columns[key].size):
			vectors.append(Vector2(flat[i],flat[i+1]))
		parts[Mesh.ARRAY_TEX_UV if key == "uv" else Mesh.ARRAY_TEX_UV2] = vectors
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,parts,[],{},flags)
	if items.has("card"):
		mesh.custom_aabb = mesh.get_aabb().grow(2.)
	return mesh

func plant(place: Callable, tree: Dictionary, rng: RandomNumberGenerator) -> void:
	var kind := "pine" if tree.pine else "oak"
	var models: Dictionary = meshes[kind]
	var pos := Vector3(tree.x,tree.y,tree.z)
	var size: Vector3 = Vector3.ONE*tree.s
	var angle := rng.randf()*TAU
	var crown: Mesh = models.crowns[rng.randi_range(0,models.crowns.size()-1)]
	place.call(models.wood,"trunk",pos,size).rotation.y = angle
	place.call(crown,kind,pos,size).rotation.y = angle
