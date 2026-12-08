extends Control

## Lightweight multi-touch controls for phones and tablets.
## The left stick feeds both player movement and vehicle steering so one
## layout works on foot and in a car.

const STICK_DEADZONE: float = 0.14
const BUTTON_HIT_MULTIPLIER: float = 1.24

var _screen_size := Vector2.ZERO
var _ui_scale: float = 1.0
var _stick_center := Vector2.ZERO
var _stick_radius: float = 0.0
var _button_radius: float = 0.0
var _stick_value := Vector2.ZERO
var _stick_touch_id: int = -1

var _buttons: Array[Dictionary] = []
var _active_touches: Dictionary[int, Dictionary] = {}
var _action_holders: Dictionary[StringName, int] = {}


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	get_viewport().size_changed.connect(_reflow)
	_reflow()


func _exit_tree() -> void:
	for touch in _active_touches.values():
		if touch.get("kind", "") == "button":
			_release_action(StringName(touch.get("action", "")))
	_active_touches.clear()
	_stick_touch_id = -1
	_stick_value = Vector2.ZERO
	_release_stick_actions()


func _input(event: InputEvent) -> void:
	if event is InputEventScreenTouch:
		if event.pressed:
			if _begin_touch(event.index, event.position):
				get_viewport().set_input_as_handled()
		elif _end_touch(event.index):
			get_viewport().set_input_as_handled()
	elif event is InputEventScreenDrag and _active_touches.has(event.index):
		_move_touch(event.index, event.position)
		get_viewport().set_input_as_handled()


func _draw() -> void:
	if _screen_size == Vector2.ZERO:
		return

	var stick_fill := Color(0.035, 0.055, 0.075, 0.34)
	var stick_outline := Color(0.78, 0.91, 0.94, 0.38)
	draw_circle(_stick_center, _stick_radius, stick_fill)
	draw_arc(_stick_center, _stick_radius, 0.0, TAU, 48, stick_outline, 2.0 * _ui_scale, true)
	draw_circle(_stick_center, _stick_radius * 0.56, Color(0.72, 0.83, 0.86, 0.08))

	var knob_center := _stick_center + _stick_value * (_stick_radius * 0.58)
	var knob_color := Color(0.35, 0.86, 0.78, 0.68 if _stick_touch_id >= 0 else 0.46)
	draw_circle(knob_center, _stick_radius * 0.36, knob_color)
	draw_arc(
		knob_center,
		_stick_radius * 0.36,
		0.0,
		TAU,
		32,
		Color(0.89, 1.0, 0.98, 0.78),
		1.5 * _ui_scale,
		true
	)

	var font: Font = ThemeDB.fallback_font
	var font_size := clampi(roundi(_button_radius * 0.34), 11, 16)
	for button in _buttons:
		var center: Vector2 = button["position"]
		var button_id: String = button["id"]
		var pressed := _is_button_pressed(button_id)
		var tint: Color = button["tint"]
		var fill := tint if pressed else Color(tint.r, tint.g, tint.b, 0.42)
		var border := Color(0.92, 0.98, 1.0, 0.72 if pressed else 0.48)
		draw_circle(center, _button_radius, fill)
		draw_arc(center, _button_radius, 0.0, TAU, 40, border, 1.8 * _ui_scale, true)
		var text_width := _button_radius * 1.72
		draw_string(
			font,
			Vector2(center.x - text_width * 0.5, center.y + font_size * 0.36),
			String(button["label"]),
			HORIZONTAL_ALIGNMENT_CENTER,
			text_width,
			font_size,
			Color(0.97, 0.99, 1.0, 0.98)
		)

	var hint_size := clampi(roundi(11.0 * _ui_scale), 9, 13)
	var hint_width := _stick_radius * 1.6
	draw_string(
		font,
		Vector2(
			_stick_center.x - hint_width * 0.5,
			_stick_center.y + _stick_radius + hint_size + 4.0 * _ui_scale
		),
		"MOVE",
		HORIZONTAL_ALIGNMENT_CENTER,
		hint_width,
		hint_size,
		Color(0.9, 0.95, 0.97, 0.58)
	)


func _reflow() -> void:
	_screen_size = get_viewport_rect().size
	if _screen_size.x <= 0.0 or _screen_size.y <= 0.0:
		return

	var short_side := minf(_screen_size.x, _screen_size.y)
	_ui_scale = clampf(short_side / 480.0, 0.72, 1.25)
	_stick_radius = clampf(short_side * 0.15, 58.0, 84.0)
	_button_radius = clampf(short_side * 0.075, 30.0, 42.0)
	var margin := 26.0 * _ui_scale
	_stick_center = Vector2(_stick_radius + margin, _screen_size.y - _stick_radius - margin)

	var right_x := _screen_size.x - _button_radius - margin
	var left_x := right_x - _button_radius * 2.25
	var bottom_y := _screen_size.y - _button_radius - margin
	var upper_row_y := bottom_y - _button_radius * 2.25
	var middle_x := (left_x + right_x) * 0.5

	_buttons = [
		{
			"id": "jump",
			"label": "JUMP",
			"action": &"player_jump",
			"position": Vector2(right_x, bottom_y),
			"tint": Color(0.18, 0.74, 0.65, 1.0),
		},
		{
			"id": "run",
			"label": "RUN",
			"action": &"player_run",
			"position": Vector2(left_x, bottom_y),
			"tint": Color(0.21, 0.49, 0.76, 1.0),
		},
		{
			"id": "gas",
			"label": "GO",
			"action": &"car_run",
			"position": Vector2(right_x, upper_row_y),
			"tint": Color(0.82, 0.56, 0.19, 1.0),
		},
		{
			"id": "brake",
			"label": "BRAKE",
			"action": &"car_break",
			"position": Vector2(left_x, upper_row_y),
			"tint": Color(0.78, 0.31, 0.3, 1.0),
		},
		{
			"id": "use",
			"label": "USE",
			"action": &"action_enter_car",
			"position": Vector2(middle_x, bottom_y - _button_radius * 3.75),
			"tint": Color(0.48, 0.43, 0.76, 1.0),
		},
	]
	queue_redraw()


func _begin_touch(touch_id: int, position: Vector2) -> bool:
	if _active_touches.has(touch_id):
		_end_touch(touch_id)

	var button := _button_at(position)
	if not button.is_empty():
		var action := StringName(button["action"])
		_hold_action(action)
		_active_touches[touch_id] = {
			"kind": "button",
			"button_id": String(button["id"]),
			"action": action,
		}
		queue_redraw()
		return true

	if _stick_touch_id < 0 and _is_in_stick_zone(position):
		_stick_touch_id = touch_id
		_active_touches[touch_id] = {"kind": "stick"}
		_update_stick(position)
		return true

	return false


func _move_touch(touch_id: int, position: Vector2) -> void:
	var touch: Dictionary = _active_touches[touch_id]
	if touch.get("kind", "") == "stick":
		_update_stick(position)


func _end_touch(touch_id: int) -> bool:
	if not _active_touches.has(touch_id):
		return false

	var touch: Dictionary = _active_touches[touch_id]
	_active_touches.erase(touch_id)
	if touch.get("kind", "") == "stick":
		_stick_touch_id = -1
		_stick_value = Vector2.ZERO
		_release_stick_actions()
	elif touch.get("kind", "") == "button":
		_release_action(StringName(touch.get("action", "")))
	queue_redraw()
	return true


func _is_in_stick_zone(position: Vector2) -> bool:
	return position.x <= _screen_size.x * 0.44 and position.y >= _screen_size.y * 0.42


func _button_at(position: Vector2) -> Dictionary:
	var hit_radius := _button_radius * BUTTON_HIT_MULTIPLIER
	for button in _buttons:
		var center: Vector2 = button["position"]
		if position.distance_squared_to(center) <= hit_radius * hit_radius:
			return button
	return {}


func _is_button_pressed(button_id: String) -> bool:
	for touch in _active_touches.values():
		if touch.get("kind", "") == "button" and touch.get("button_id", "") == button_id:
			return true
	return false


func _update_stick(position: Vector2) -> void:
	var offset := position - _stick_center
	var distance := offset.length()
	var magnitude := clampf(distance / maxf(_stick_radius, 1.0), 0.0, 1.0)
	if magnitude <= STICK_DEADZONE:
		_stick_value = Vector2.ZERO
	else:
		var output_strength := (magnitude - STICK_DEADZONE) / (1.0 - STICK_DEADZONE)
		_stick_value = offset.normalized() * output_strength
	_apply_stick_actions()
	queue_redraw()


func _apply_stick_actions() -> void:
	_set_action_strength(&"player_left", maxf(-_stick_value.x, 0.0))
	_set_action_strength(&"player_right", maxf(_stick_value.x, 0.0))
	_set_action_strength(&"player_forward", maxf(-_stick_value.y, 0.0))
	_set_action_strength(&"player_backward", maxf(_stick_value.y, 0.0))
	_set_action_strength(&"car_left", maxf(-_stick_value.x, 0.0))
	_set_action_strength(&"car_right", maxf(_stick_value.x, 0.0))


func _set_action_strength(action: StringName, strength: float) -> void:
	if strength > 0.01:
		Input.action_press(action, strength)
	else:
		Input.action_release(action)


func _release_stick_actions() -> void:
	for action in [
		&"player_left",
		&"player_right",
		&"player_forward",
		&"player_backward",
		&"car_left",
		&"car_right",
	]:
		Input.action_release(action)


func _hold_action(action: StringName) -> void:
	var held_count := int(_action_holders.get(action, 0))
	_action_holders[action] = held_count + 1
	if held_count == 0:
		Input.action_press(action)


func _release_action(action: StringName) -> void:
	var held_count := int(_action_holders.get(action, 0))
	if held_count <= 1:
		_action_holders.erase(action)
		Input.action_release(action)
	else:
		_action_holders[action] = held_count - 1
