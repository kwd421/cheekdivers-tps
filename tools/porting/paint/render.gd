extends Node
const Data := preload("data.gd")
# Godot 4 RenderingDevice. This is a reference draw, not a frame timer.
# All attachments, including intermediate surfaces, use row zero for v=0.
const Draws := preload("draws.gd")
var draws: Draws
var gpu: RenderingDevice
var kit: Dictionary
var proofs: Dictionary = {}
var current := "noon"
var chart := false
var preview: TextureRect

func render_frames(destination: String) -> bool:
	kit = JSON.parse_string(Data.text("paint.json"))
	for key in kit.textures:
		if not kit.textures[key].get("meshOnly", false):
			draws.make_texture(key, kit.textures[key], true)
	for desc in kit.passes:
		if not draws.build(desc):
			return false
	for key in kit.frames:
		var values: Dictionary = kit.defaults.merged(kit.frames[key], true)
		for prog in draws.programs:
			draws.draw(prog, Draws.parameters(prog.pass, values))
		gpu.submit()
		gpu.sync()
		for output in ["river", "swatches"]:
			var data := gpu.texture_get_data(draws.textures[output], 0)
			var shape := gpu.texture_get_format(draws.textures[output])
			if data.size() != shape.width * shape.height * 4:
				return false
			var result := Image.create_from_data(shape.width, shape.height, false, Image.FORMAT_RGBA8, data)
			result.flip_y()
			var name: String = key + "-" + output
			if not destination.is_empty():
				if result.save_png(destination.path_join(name + ".png")) != OK:
					return false
			else:
				proofs[name] = ImageTexture.create_from_image(result)
			print(name, " ", shape.width, "x", shape.height)
	return true

func _ready() -> void:
	var args := OS.get_cmdline_user_args()
	var destination := ""
	if args.size() == 2 and args[0] == "--capture":
		destination = args[1]
		if not destination.is_absolute_path() or DirAccess.dir_exists_absolute(destination) or \
				DirAccess.make_dir_recursive_absolute(destination) != OK:
			push_error("Choose a new absolute path for the capture")
			get_tree().quit(1)
			return
	gpu = RenderingServer.create_local_rendering_device()
	if not gpu:
		push_error("A RenderingDevice driver is required for this project.")
		get_tree().quit(1)
		return
	print("Paint kit | ", gpu.get_device_name(), " | ", RenderingServer.get_current_rendering_driver_name())
	draws = Draws.new(gpu)
	var success := render_frames(destination)
	draws.dispose()
	gpu.free()
	if not success or not destination.is_empty():
		get_tree().quit(0 if success else 1)
		return
	preview = TextureRect.new()
	add_child(preview)
	preview.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	preview.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	preview.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	show_frame()

func show_frame() -> void:
	if not preview:
		return
	preview.texture = proofs[current + ("-swatches" if chart else "-river")]
	get_window().title = "Paint · " + current + "   |   1–4  Light & view     Tab  Materials"

func _unhandled_key_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_TAB:
			chart = not chart
		elif event.keycode >= KEY_1 and event.keycode <= KEY_4:
			current = ["noon", "wade", "sunset", "direct"][event.keycode - KEY_1]
		show_frame()
