extends Node

# Path to a user-owned GTA III installation. On desktop the game folder is
# next to the executable; mobile builds use Godot's app-private user:// folder.
var gta_path: String

var mouse_sensitivity: float = 1.0
var _player_camera: OLCamera = null  # DebugManager may switch this camera to fly mode.


func _ready() -> void:
	if OS.has_feature("editor"):
		gta_path = ProjectSettings.globalize_path("res://gta")
	elif is_mobile_platform():
		gta_path = ProjectSettings.globalize_path("user://gta")
	else:
		gta_path = OS.get_executable_path().get_base_dir()

	DirAccess.make_dir_recursive_absolute(gta_path)
	print("GTA path: %s" % gta_path)
	reload_game_data()

	# A captured mouse is useful on desktop, but mobile platforms do not have one.
	if not is_mobile_platform():
		Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)


func _exit_tree() -> void:
	ModelFS.clear_search_paths()
	ModelFS.clear()


func _process(_delta: float) -> void:
	if is_mobile_platform():
		return

	# Change cursor state on desktop.
	if Input.is_action_just_pressed("debug_show_cursor"):
		if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
			Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		else:
			Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)


func is_mobile_platform() -> bool:
	return OS.get_name() == "Android" or OS.get_name() == "iOS"


func reload_game_data() -> bool:
	"""Re-index the configured game folder. Call again after adding data files."""
	NoCaseFS.clear()
	ModelFS.clear_search_paths()
	DirAccess.make_dir_recursive_absolute(gta_path)
	NoCaseFS.index(gta_path)
	if not has_game_data():
		return false

	ModelFS.add_directory(gta_path.path_join("models"))
	ModelFS.add_cd_image(gta_path.path_join("models/gta3.img"))
	return true


func has_game_data() -> bool:
	return (
		NoCaseFS.exists(gta_path.path_join("data/gta3.dat"))
		and NoCaseFS.exists(gta_path.path_join("models/gta3.img"))
		and NoCaseFS.exists(gta_path.path_join("models/gta3.dir"))
	)


func get_data_directory() -> String:
	return gta_path


func is_cursor_visible() -> bool:
	return Input.mouse_mode == Input.MOUSE_MODE_VISIBLE


func get_player_camera() -> OLCamera:
	return _player_camera
