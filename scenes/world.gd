extends Node

const DATA_SETUP_OVERLAY = preload("res://scenes/data_setup_overlay.gd")

var world: Node3D

@onready var sun: DirectionalLight3D = $sun
@onready var moon: DirectionalLight3D = $moon
@onready var sky: WorldEnvironment = $WorldEnvironment


func _ready() -> void:
	if not GameManager.has_game_data():
		_show_data_setup()
		return

	var map_path := NoCaseFS.resolve(GameManager.gta_path.path_join("data/gta3.dat"))
	var map := MapData.open(map_path)
	if map == null:
		_show_data_setup(
			"gta3.dat could not be loaded. Check that the complete game data folder was copied."
		)
		return

	world = map.instantiate()
	add_child(world)

	var day_environment := load("res://assets/world_environment/day.tres") as Environment
	if GameManager.is_mobile_platform():
		# Volumetric fog is not a good fit for lower-power mobile GPUs.
		day_environment.volumetric_fog_enabled = false
	sky.environment = day_environment
	moon.visible = not moon.visible


func _input(_event: InputEvent) -> void:
	if Input.is_action_just_pressed("full_screen") and not GameManager.is_mobile_platform():
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN)
	if Input.is_action_just_pressed("night_toggle"):
		var night_enabled := sky.environment.resource_path.ends_with("night.tres")
		var environment_path := "res://assets/world_environment/day.tres"
		if not night_enabled:
			environment_path = "res://assets/world_environment/night.tres"
		sky.environment = load(environment_path) as Environment
		if GameManager.is_mobile_platform():
			sky.environment.volumetric_fog_enabled = false
		sun.visible = not sun.visible
		moon.visible = not moon.visible


func _show_data_setup(message: String = "") -> void:
	var overlay = DATA_SETUP_OVERLAY.new()
	overlay.load_error = message
	get_tree().paused = true
	get_tree().current_scene.add_child(overlay)
