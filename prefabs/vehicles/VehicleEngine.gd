extends Node
class_name VehicleEngine

@export var Vehicle: VehicleBody3D

@export_group("Speed Settings")
@export var SPEED_REVERSE_GEAR: float = 10.0

@export_group("Engine Settings")
@export var engine_power: float = 220.0
@export var gears: Array[int] = [0, 50, 120, 250]
@export var shift_speed: float = 0.5

@export_group("Braking Settings")
@export var brake_force: float = 16.0
@export var handbrake_force: float = 0.0

@export_group("Debug")
@export var CurrentSpeed: Label
@export var CurrentGear: Label
@export var CurrentRPM: Label

var current_speed: int = 0
var current_rpm: int = 0
var current_gear: int = 1
var forward_velocity: float = 0.0
var throttle_input: float = 0.0
var brake_input: float = 0.0
var last_gear_change_time: float = 0.0


func _ready() -> void:
	last_gear_change_time = Time.get_ticks_msec() / 1000.0
	if gears.size() > 1:
		current_gear = 1
	else:
		gears = [0, 50, 120, 250]
		current_gear = 1


func EngineController() -> void:
	if Vehicle == null:
		return

	throttle_input = Input.get_action_strength("car_run")
	brake_input = Input.get_action_strength("car_break")
	forward_velocity = Vehicle.linear_velocity.dot(-Vehicle.global_basis.z)

	if throttle_input > 0.01:
		if forward_velocity < -0.6:
			Vehicle.engine_force = 0.0
			Vehicle.brake = brake_force * throttle_input
		else:
			Vehicle.engine_force = engine_power * throttle_input
			Vehicle.brake = 0.0
	elif brake_input > 0.01:
		if forward_velocity > 0.6:
			Vehicle.engine_force = 0.0
			Vehicle.brake = brake_force * brake_input
		elif forward_velocity <= -SPEED_REVERSE_GEAR:
			Vehicle.engine_force = 0.0
			Vehicle.brake = 0.0
		else:
			Vehicle.engine_force = -engine_power * 0.62 * brake_input
			Vehicle.brake = 0.0
	else:
		Vehicle.engine_force = 0.0
		Vehicle.brake = handbrake_force

	_update_dashboard()


func EngineBrake() -> void:
	if Vehicle == null:
		return
	Vehicle.engine_force = 0.0
	Vehicle.brake = brake_force * 0.3
	forward_velocity = Vehicle.linear_velocity.dot(-Vehicle.global_basis.z)
	_update_dashboard()


func _update_dashboard() -> void:
	if Vehicle == null:
		return

	current_speed = roundi(Vehicle.linear_velocity.length() * 3.6)
	current_rpm = roundi(absf(forward_velocity) * 60.0 / TAU)

	if gears.size() > 1:
		current_gear = 1
		for gear_index in range(2, gears.size()):
			if current_rpm >= gears[gear_index]:
				current_gear = gear_index

	if CurrentSpeed != null:
		CurrentSpeed.text = "CurrentSpeed: %s km/h" % current_speed
	if CurrentGear != null:
		CurrentGear.text = "CurrentGear: %s" % current_gear
	if CurrentRPM != null:
		CurrentRPM.text = "CurrentRPM: %s" % current_rpm
