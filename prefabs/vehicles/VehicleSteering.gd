extends Node
class_name VehicleSteering

@export var Vehicle: VehicleBody3D

@export_group("Direction Settings")
@export var steering_speed: float = 3.5
@export var max_steering_angle: float = 0.52

@export_group("Suspension Settings")
@export var suspension_damping: float = 2.0
@export var max_suspension_shift: float = 0.05

@export_group("Wheel Settings")
@export var tire_grip: float = 1.5
@export var FrontLeftWheel: VehicleWheel3D
@export var FrontRightWheel: VehicleWheel3D
@export var BackLeftWheel: VehicleWheel3D
@export var BackRightWheel: VehicleWheel3D


func SteerVehicle(delta: float) -> void:
	if Vehicle == null:
		return

	adjust_suspension(delta)
	set_tire_grip()
	var steering_input := Input.get_axis("car_right", "car_left")
	Vehicle.steering = move_toward(
		Vehicle.steering, steering_input * max_steering_angle, delta * steering_speed
	)


func adjust_suspension(delta: float) -> void:
	if (
		FrontLeftWheel == null
		or FrontRightWheel == null
		or BackLeftWheel == null
		or BackRightWheel == null
	):
		return

	var target_shift := 0.0
	if Vehicle != null and Vehicle.linear_velocity.length() > 3.0:
		if Input.is_action_pressed("car_right"):
			target_shift = -max_suspension_shift
		elif Input.is_action_pressed("car_left"):
			target_shift = max_suspension_shift

	FrontLeftWheel.wheel_rest_length = lerpf(
		FrontLeftWheel.wheel_rest_length, 0.2 + target_shift, delta * suspension_damping
	)
	FrontRightWheel.wheel_rest_length = lerpf(
		FrontRightWheel.wheel_rest_length, 0.2 - target_shift, delta * suspension_damping
	)
	BackLeftWheel.wheel_rest_length = lerpf(
		BackLeftWheel.wheel_rest_length, 0.2 + target_shift, delta * suspension_damping
	)
	BackRightWheel.wheel_rest_length = lerpf(
		BackRightWheel.wheel_rest_length, 0.2 - target_shift, delta * suspension_damping
	)


func reset_suspension(delta: float) -> void:
	if (
		FrontLeftWheel == null
		or FrontRightWheel == null
		or BackLeftWheel == null
		or BackRightWheel == null
	):
		return

	FrontLeftWheel.wheel_rest_length = lerpf(
		FrontLeftWheel.wheel_rest_length, 0.2, delta * suspension_damping
	)
	FrontRightWheel.wheel_rest_length = lerpf(
		FrontRightWheel.wheel_rest_length, 0.2, delta * suspension_damping
	)
	BackLeftWheel.wheel_rest_length = lerpf(
		BackLeftWheel.wheel_rest_length, 0.2, delta * suspension_damping
	)
	BackRightWheel.wheel_rest_length = lerpf(
		BackRightWheel.wheel_rest_length, 0.2, delta * suspension_damping
	)


func set_tire_grip() -> void:
	if (
		FrontLeftWheel == null
		or FrontRightWheel == null
		or BackLeftWheel == null
		or BackRightWheel == null
	):
		return

	FrontLeftWheel.wheel_friction_slip = tire_grip
	FrontRightWheel.wheel_friction_slip = tire_grip
	BackLeftWheel.wheel_friction_slip = tire_grip
	BackRightWheel.wheel_friction_slip = tire_grip
