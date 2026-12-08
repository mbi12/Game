extends Node3D

@export_group("FOV")
@export var change_fov_on_run : bool
@export var normal_fov : float = 75.0
@export var run_fov : float = 90.0

const CAMERA_BLEND : float = 0.05

@onready var spring_arm : SpringArm3D = $SpringArm3D
@onready var camera : OLCamera = $SpringArm3D/OLCamera

var is_cursor_visible:bool = false

func _ready():
	DebugManager.debug_mode_changed.connect(_on_debug_mode_changed)

func _input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and not GameManager.is_cursor_visible():
		_rotate_camera(event.relative)
	elif event is InputEventScreenDrag and _is_camera_touch(event.position):
		_rotate_camera(event.relative)


func _is_camera_touch(position: Vector2) -> bool:
	var viewport_size := get_viewport().get_visible_rect().size
	# Keep the lower half for the virtual stick and action buttons.
	return position.x >= viewport_size.x * 0.42 and position.y < viewport_size.y * 0.52


func _rotate_camera(relative: Vector2) -> void:
	rotate_y(-relative.x * 0.005)
	spring_arm.rotate_x(-relative.y * 0.005)
	spring_arm.rotation.x = clampf(spring_arm.rotation.x, -PI / 4.0, PI / 4.0)

func _physics_process(_delta):
	if change_fov_on_run:
		if owner.is_on_floor():
			if Input.is_action_pressed("player_run"):
				camera.fov = lerp(camera.fov, run_fov, CAMERA_BLEND)
			else:
				camera.fov = lerp(camera.fov, normal_fov, CAMERA_BLEND)
		else:
			camera.fov = lerp(camera.fov, normal_fov, CAMERA_BLEND)

func _on_debug_mode_changed(_mode:DebugManager.DebugMode) -> void:
	match _mode:
		DebugManager.DebugMode.ENABLED:
			set_process_input(false)
			set_process(false)
			set_physics_process(false)
		DebugManager.DebugMode.DISABLED:
			set_process_input(true)
			set_process(true)
			set_physics_process(true)
