extends VehicleBody3D
class_name VehicleHead

@export var state: VehicleState = VehicleState.STOPPED
@export var camera_enabled_when_stopped: bool = false

@export_group("Vehicle Nodes")
@export var VehicleEnginePath: VehicleEngine
@export var VehicleSteeringPath: VehicleSteering

enum VehicleState { PLAYER_DRIVING, NPC_DRIVING, STOPPED }

@onready var driver: Node3D = $CarView/Driver

var player: Player
var player_can_interact: bool = false
var player_in_area: bool = false
var _player_is_hidden_in_vehicle: bool = false
var _player_collision_layer: int = 1
var _player_collision_mask: int = 1
var _player_camera: Camera3D


func _physics_process(delta: float) -> void:
	StateController()
	EnterAndExit()

	if VehicleEnginePath == null or VehicleSteeringPath == null:
		return

	match state:
		VehicleState.PLAYER_DRIVING:
			VehicleEnginePath.EngineController()
			VehicleSteeringPath.SteerVehicle(delta)
		VehicleState.STOPPED:
			VehicleEnginePath.EngineBrake()


func StateController() -> void:
	var vehicle_camera = get_node_or_null("VehicleCameraController")
	if vehicle_camera != null:
		if state == VehicleState.PLAYER_DRIVING or camera_enabled_when_stopped:
			vehicle_camera.ControllerState = vehicle_camera.CameraState.ACTIVE
		else:
			vehicle_camera.ControllerState = vehicle_camera.CameraState.DISABLE

	if state == VehicleState.PLAYER_DRIVING:
		driver.show()
		$CarInterface/VBoxContainer.show()
		_hide_player_in_vehicle()
	else:
		driver.hide()
		$CarInterface/VBoxContainer.hide()
		_restore_player_from_vehicle()

	player_can_interact = player_in_area and state == VehicleState.STOPPED


func EnterAndExit() -> void:
	if not Input.is_action_just_pressed("action_enter_car") or player == null:
		return

	if state == VehicleState.STOPPED and player_can_interact:
		state = VehicleState.PLAYER_DRIVING
	elif state == VehicleState.PLAYER_DRIVING:
		state = VehicleState.STOPPED


func _hide_player_in_vehicle() -> void:
	if player == null or _player_is_hidden_in_vehicle:
		return

	_player_collision_layer = player.collision_layer
	_player_collision_mask = player.collision_mask
	_player_camera = player.get_node_or_null("SpringArmPivot/SpringArm3D/OLCamera") as Camera3D
	player.set_physics_process(false)
	player.collision_layer = 0
	player.collision_mask = 0
	player.hide()
	if _player_camera != null:
		_player_camera.current = false
	_player_is_hidden_in_vehicle = true


func _restore_player_from_vehicle() -> void:
	if player == null or not _player_is_hidden_in_vehicle:
		return

	player.global_transform = $ExitMarked.global_transform
	player.collision_layer = _player_collision_layer
	player.collision_mask = _player_collision_mask
	player.set_physics_process(true)
	player.show()
	if _player_camera != null:
		_player_camera.make_current()
	_player_is_hidden_in_vehicle = false


func PlayerEnteredInteractArea(body: Node3D) -> void:
	if body is Player:
		player = body
		player_in_area = true
		player_can_interact = state == VehicleState.STOPPED


func PlayerExitedInteractArea(body: Node3D) -> void:
	if body is Player:
		player_in_area = false
		player_can_interact = false
