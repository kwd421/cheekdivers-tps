# Load each file once on scene setup. All resources stay relative to this
# folder when the sample is dropped into another Godot project.
extends RefCounted
const LAND := preload("land.tres")

static func read(path: String) -> PackedByteArray:
	var files: Dictionary = LAND.get_meta("files")
	var item: Array = files[path]
	var src: PackedByteArray = item[1]
	return src.decompress(item[0], FileAccess.COMPRESSION_DEFLATE)

static func text(path: String) -> String:
	return read(path).get_string_from_utf8()
