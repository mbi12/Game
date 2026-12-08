extends Node3D

enum RunState { INTRO, RUNNING, WON, LOST }

const RUN_DURATION: float = 105.0
const START_POSITION := Vector3(0.0, 0.0, -45.0)
const CHECKPOINT_POSITIONS: Array[Vector3] = [
	Vector3(23.0, 0.0, -45.0),
	Vector3(48.0, 0.0, -45.0),
	Vector3(55.0, 0.0, -20.0),
	Vector3(55.0, 0.0, 23.0),
	Vector3(24.0, 0.0, 45.0),
	Vector3(-23.0, 0.0, 45.0),
	Vector3(-55.0, 0.0, 20.0),
	Vector3(-55.0, 0.0, -25.0),
]
const CHECKPOINT_COLORS: Array[Color] = [
	Color(0.18, 0.91, 0.88),
	Color(0.37, 0.72, 1.0),
	Color(0.69, 0.58, 1.0),
	Color(1.0, 0.39, 0.65),
	Color(1.0, 0.63, 0.27),
	Color(0.94, 0.83, 0.34),
	Color(0.42, 0.92, 0.56),
	Color(0.28, 0.82, 1.0),
]

var _run_state: int = RunState.INTRO
var _time_remaining: float = RUN_DURATION
var _next_checkpoint: int = 0
var _has_left_start: bool = false
var _message_time: float = 0.0
var _message_text: String = ""
var _checkpoint_areas: Array[Area3D] = []
var _finish_area: Area3D
var _overlay_root: Control
var _checkpoint_label: Label
var _objective_label: Label
var _timer_label: Label
var _speed_label: Label
var _prompt_label: Label
var _message_label: Label
var _message_panel: PanelContainer

@onready var player: Player = $Player
@onready var vehicle: VehicleHead = $Vehicle
@onready var world_environment: WorldEnvironment = $WorldEnvironment


func _ready() -> void:
	_build_world()
	_build_checkpoints()
	_build_finish_gate()
	_build_hud()
	_update_hud()
	_show_overlay(
		"HARBOR DASH",
		(
			"Collect all eight glowing gates in order, then return to the gold "
			+ "start gate before time runs out."
		),
		(
			"WASD / LEFT STICK: move and steer     W / GO: accelerate "
			+ "    S / BRAKE: reverse     E / USE: enter or exit"
		),
		"START RUN",
		_on_start_pressed,
		Color(0.22, 0.91, 0.83)
	)
	get_tree().paused = true
	if not GameManager.is_mobile_platform():
		Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)


func _process(delta: float) -> void:
	if _run_state != RunState.RUNNING:
		return

	_time_remaining = maxf(_time_remaining - delta, 0.0)
	var active_position := player.global_position
	if vehicle.state == VehicleHead.VehicleState.PLAYER_DRIVING:
		active_position = vehicle.global_position
	if active_position.distance_to(START_POSITION) > 13.0:
		_has_left_start = true

	if _message_time > 0.0:
		_message_time = maxf(_message_time - delta, 0.0)
		if _message_time == 0.0 and _message_label != null:
			_message_label.text = ""
			_message_panel.hide()

	_update_hud()
	if _time_remaining <= 0.0:
		_finish_run(false)


func _build_world() -> void:
	var environment_copy := world_environment.environment.duplicate() as Environment
	if environment_copy != null:
		if GameManager.is_mobile_platform():
			environment_copy.volumetric_fog_enabled = false
		world_environment.environment = environment_copy

	var water_material := _make_material(Color(0.025, 0.24, 0.34), 0.18, 0.25)
	var island_material := _make_material(Color(0.20, 0.32, 0.29), 0.96)
	var road_material := _make_material(Color(0.105, 0.13, 0.16), 0.92)
	var concrete_material := _make_material(Color(0.48, 0.52, 0.51), 0.86)
	var lane_material := _make_material(Color(0.88, 0.84, 0.68), 0.7)
	var curb_material := _make_material(Color(0.78, 0.77, 0.69), 0.78)

	_add_world_box(
		"HarborWater", Vector3(0.0, -0.78, 0.0), Vector3(280.0, 0.5, 240.0), water_material
	)
	_add_world_box(
		"IslandGround", Vector3(0.0, -0.25, 0.0), Vector3(190.0, 0.5, 146.0), island_material, true
	)

	_build_roads(road_material, lane_material, curb_material)
	_build_city_blocks()
	_build_street_lamps()
	_build_island_barrier(concrete_material)


func _build_roads(road: Material, lane: Material, curb: Material) -> void:
	_add_world_box("NorthRoad", Vector3(0.0, 0.035, -45.0), Vector3(122.0, 0.07, 14.0), road)
	_add_world_box("SouthRoad", Vector3(0.0, 0.035, 45.0), Vector3(122.0, 0.07, 14.0), road)
	_add_world_box("WestRoad", Vector3(-55.0, 0.035, 0.0), Vector3(14.0, 0.07, 102.0), road)
	_add_world_box("EastRoad", Vector3(55.0, 0.035, 0.0), Vector3(14.0, 0.07, 102.0), road)

	for index in range(15):
		var mark_x := -56.0 + float(index) * 8.0
		_add_world_box(
			"NorthLaneMark_%02d" % index,
			Vector3(mark_x, 0.09, -45.0),
			Vector3(3.6, 0.02, 0.18),
			lane
		)
		_add_world_box(
			"SouthLaneMark_%02d" % index,
			Vector3(mark_x, 0.09, 45.0),
			Vector3(3.6, 0.02, 0.18),
			lane
		)
		var mark_z := -46.0 + float(index) * 7.0
		_add_world_box(
			"WestLaneMark_%02d" % index,
			Vector3(-55.0, 0.09, mark_z),
			Vector3(0.18, 0.02, 3.1),
			lane
		)
		_add_world_box(
			"EastLaneMark_%02d" % index, Vector3(55.0, 0.09, mark_z), Vector3(0.18, 0.02, 3.1), lane
		)

	_add_world_box("StartLine", Vector3(0.0, 0.10, -45.0), Vector3(0.35, 0.025, 13.0), lane)
	_add_world_box("NorthCurb", Vector3(0.0, 0.14, -52.3), Vector3(122.0, 0.2, 0.42), curb)
	_add_world_box("SouthCurb", Vector3(0.0, 0.14, 52.3), Vector3(122.0, 0.2, 0.42), curb)
	_add_world_box("WestCurb", Vector3(-62.3, 0.14, 0.0), Vector3(0.42, 0.2, 102.0), curb)
	_add_world_box("EastCurb", Vector3(62.3, 0.14, 0.0), Vector3(0.42, 0.2, 102.0), curb)


func _build_city_blocks() -> void:
	var building_colors: Array[Color] = [
		Color(0.47, 0.55, 0.56),
		Color(0.72, 0.46, 0.35),
		Color(0.76, 0.68, 0.49),
		Color(0.34, 0.51, 0.56),
		Color(0.63, 0.52, 0.62),
		Color(0.76, 0.59, 0.42),
	]
	var accent_colors: Array[Color] = [
		Color(0.21, 0.83, 0.78),
		Color(0.99, 0.47, 0.31),
		Color(0.55, 0.70, 1.0),
		Color(0.96, 0.71, 0.30),
	]
	var building_data: Array[Dictionary] = [
		{
			"name": "OldTown_01",
			"position": Vector3(-31.0, 0.0, -22.0),
			"size": Vector3(17.0, 18.0, 17.0)
		},
		{
			"name": "OldTown_02",
			"position": Vector3(0.0, 0.0, -24.0),
			"size": Vector3(18.0, 26.0, 18.0)
		},
		{
			"name": "OldTown_03",
			"position": Vector3(31.0, 0.0, -22.0),
			"size": Vector3(17.0, 14.0, 17.0)
		},
		{
			"name": "OldTown_04",
			"position": Vector3(-30.0, 0.0, 15.0),
			"size": Vector3(18.0, 22.0, 18.0)
		},
		{
			"name": "OldTown_05",
			"position": Vector3(0.0, 0.0, 17.0),
			"size": Vector3(16.0, 13.0, 18.0)
		},
		{
			"name": "OldTown_06",
			"position": Vector3(30.0, 0.0, 16.0),
			"size": Vector3(20.0, 18.0, 16.0)
		},
	]

	for index in range(building_data.size()):
		var building: Dictionary = building_data[index]
		var color: Color = building_colors[index % building_colors.size()]
		var accent: Color = accent_colors[index % accent_colors.size()]
		var building_position: Vector3 = building["position"]
		var building_size: Vector3 = building["size"]
		_add_building(
			String(building["name"]),
			building_position,
			building_size,
			_make_material(color, 0.86),
			_make_material(accent, 0.48, 0.2, true)
		)

	for side in [-1.0, 1.0]:
		for index in range(3):
			var z_position := -25.0 + float(index) * 25.0
			var height := 9.0 + float((index + 1) % 3) * 4.0
			var position := Vector3(side * 79.0, 0.0, z_position)
			var size := Vector3(12.0, height, 15.0)
			_add_building(
				"Quayside_%s_%02d" % [str(side), index],
				position,
				size,
				_make_material(building_colors[(index + 2) % building_colors.size()], 0.88),
				_make_material(accent_colors[index % accent_colors.size()], 0.5, 0.2, true)
			)

	for side in [-1.0, 1.0]:
		for index in range(3):
			var x_position := -34.0 + float(index) * 34.0
			var position := Vector3(x_position, 0.0, side * 64.0)
			_add_building(
				"HarborRow_%s_%02d" % [str(side), index],
				position,
				Vector3(13.0, 10.0 + float(index % 2) * 5.0, 12.0),
				_make_material(building_colors[(index + 3) % building_colors.size()], 0.88),
				_make_material(accent_colors[(index + 1) % accent_colors.size()], 0.5, 0.15, true)
			)


func _build_street_lamps() -> void:
	var pole_material := _make_material(Color(0.055, 0.09, 0.11), 0.42, 0.55)
	var lamp_material := _make_material(Color(0.31, 0.88, 0.9), 0.36, 0.2, true)
	for index in range(5):
		var x_position := -40.0 + float(index) * 20.0
		_add_world_box(
			"NorthLampPole_%02d" % index,
			Vector3(x_position, 2.25, -54.7),
			Vector3(0.16, 4.5, 0.16),
			pole_material
		)
		_add_world_box(
			"NorthLampHead_%02d" % index,
			Vector3(x_position, 4.55, -54.7),
			Vector3(0.8, 0.16, 0.42),
			lamp_material
		)
		_add_world_box(
			"SouthLampPole_%02d" % index,
			Vector3(x_position, 2.25, 54.7),
			Vector3(0.16, 4.5, 0.16),
			pole_material
		)
		_add_world_box(
			"SouthLampHead_%02d" % index,
			Vector3(x_position, 4.55, 54.7),
			Vector3(0.8, 0.16, 0.42),
			lamp_material
		)


func _build_island_barrier(material: Material) -> void:
	_add_world_box(
		"WestSeaWall", Vector3(-94.3, 1.0, 0.0), Vector3(1.4, 2.0, 146.0), material, true
	)
	_add_world_box("EastSeaWall", Vector3(94.3, 1.0, 0.0), Vector3(1.4, 2.0, 146.0), material, true)
	_add_world_box(
		"NorthSeaWall", Vector3(0.0, 1.0, -72.3), Vector3(190.0, 2.0, 1.4), material, true
	)
	_add_world_box(
		"SouthSeaWall", Vector3(0.0, 1.0, 72.3), Vector3(190.0, 2.0, 1.4), material, true
	)


func _add_building(
	building_name: String,
	ground_position: Vector3,
	size: Vector3,
	material: Material,
	accent_material: Material
) -> void:
	_add_world_box(
		building_name,
		Vector3(ground_position.x, size.y * 0.5, ground_position.z),
		size,
		material,
		true
	)
	_add_world_box(
		building_name + "_RoofAccent",
		Vector3(ground_position.x, size.y + 0.12, ground_position.z),
		Vector3(size.x * 0.82, 0.24, 0.32),
		accent_material
	)


func _build_checkpoints() -> void:
	for index in range(CHECKPOINT_POSITIONS.size()):
		var horizontal := index in [0, 1, 4, 5]
		var area := _create_arch_area(
			"Beacon_%02d" % (index + 1),
			CHECKPOINT_POSITIONS[index],
			horizontal,
			CHECKPOINT_COLORS[index],
			false
		)
		area.set_meta("checkpoint_index", index)
		area.body_entered.connect(_on_checkpoint_body_entered.bind(area))
		_checkpoint_areas.append(area)


func _build_finish_gate() -> void:
	_finish_area = _create_arch_area(
		"GoldStartGate", START_POSITION, true, Color(1.0, 0.72, 0.25), true
	)
	_finish_area.body_entered.connect(_on_finish_body_entered)


func _create_arch_area(
	gate_name: String, gate_position: Vector3, horizontal: bool, color: Color, is_finish: bool
) -> Area3D:
	var area := Area3D.new()
	area.name = gate_name
	area.position = gate_position
	area.collision_layer = 0
	area.collision_mask = 1
	add_child(area)

	var collision := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(5.0, 5.0, 13.0) if horizontal else Vector3(13.0, 5.0, 5.0)
	collision.shape = shape
	collision.position.y = 2.5
	area.add_child(collision)

	var arch_material := _make_material(color, 0.28, 0.15, true)
	var post_size := Vector3(0.72, 4.4, 0.72)
	var beam_size := Vector3(0.82, 0.7, 11.0) if horizontal else Vector3(11.0, 0.7, 0.82)
	var post_offset := Vector3(0.0, 2.2, 5.1) if horizontal else Vector3(5.1, 2.2, 0.0)
	var left_post := post_offset if horizontal else Vector3(-5.1, 2.2, 0.0)
	var right_post := Vector3(0.0, 2.2, -5.1) if horizontal else post_offset
	_add_visual_box(area, "LeftPost", left_post, post_size, arch_material)
	_add_visual_box(area, "RightPost", right_post, post_size, arch_material)
	_add_visual_box(area, "TopBeam", Vector3(0.0, 4.45, 0.0), beam_size, arch_material)

	var orb := MeshInstance3D.new()
	orb.name = "BeaconOrb"
	var orb_mesh := SphereMesh.new()
	orb_mesh.radius = 0.46 if is_finish else 0.34
	orb_mesh.height = orb_mesh.radius * 2.0
	orb.mesh = orb_mesh
	orb.material_override = arch_material
	orb.position = Vector3(0.0, 5.25, 0.0)
	area.add_child(orb)
	return area


func _on_checkpoint_body_entered(body: Node3D, gate: Area3D) -> void:
	if _run_state != RunState.RUNNING or not _is_valid_runner(body):
		return

	var checkpoint_index := int(gate.get_meta("checkpoint_index", -1))
	if checkpoint_index != _next_checkpoint:
		_show_message("Follow the glowing gates in order.")
		return

	gate.monitoring = false
	gate.hide()
	_next_checkpoint += 1
	if _next_checkpoint == CHECKPOINT_POSITIONS.size():
		_show_message("All eight! Return to the gold start gate.", 4.0)
	else:
		_show_message(
			"Beacon %02d / %02d collected" % [_next_checkpoint, CHECKPOINT_POSITIONS.size()]
		)
	_update_hud()


func _on_finish_body_entered(body: Node3D) -> void:
	if _run_state != RunState.RUNNING or not _is_valid_runner(body):
		return
	if _next_checkpoint == CHECKPOINT_POSITIONS.size() and _has_left_start:
		_finish_run(true)


func _is_valid_runner(body: Node3D) -> bool:
	if body == player:
		return true
	return body == vehicle and vehicle.state == VehicleHead.VehicleState.PLAYER_DRIVING


func _finish_run(won: bool) -> void:
	if _run_state != RunState.RUNNING:
		return

	_run_state = RunState.WON if won else RunState.LOST
	if won:
		var final_score := 8000 + roundi(_time_remaining * 100.0)
		_show_overlay(
			"CIRCUIT CLEARED",
			(
				"8 / 8 beacons  •  %s remaining  •  SCORE %s"
				% [_format_time(_time_remaining), str(final_score)]
			),
			"Take another lap and try to beat your time.",
			"RUN AGAIN",
			_on_restart_pressed,
			Color(0.3, 0.93, 0.73)
		)
		if _timer_label != null:
			_timer_label.text = _format_time(_time_remaining)
	else:
		_show_overlay(
			"TIME UP",
			"The harbor is still yours to explore. Run it again and make every gate.",
			"Collect all eight gates in order and return to the gold start gate.",
			"TRY AGAIN",
			_on_restart_pressed,
			Color(1.0, 0.47, 0.37)
		)

	if not GameManager.is_mobile_platform():
		Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
	get_tree().paused = true


func _on_start_pressed() -> void:
	if _run_state != RunState.INTRO:
		return
	_run_state = RunState.RUNNING
	_time_remaining = RUN_DURATION
	_overlay_root.hide()
	get_tree().paused = false
	if not GameManager.is_mobile_platform():
		Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)
	_show_message("Drive through each glowing gate, then return to gold.", 4.0)
	_update_hud()


func _on_restart_pressed() -> void:
	get_tree().paused = false
	if not GameManager.is_mobile_platform():
		Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
	get_tree().reload_current_scene()


func _show_message(text: String, duration: float = 2.5) -> void:
	_message_text = text
	_message_time = duration
	if _message_label != null:
		_message_label.text = text
		_message_panel.show()


func _update_hud() -> void:
	if _checkpoint_label == null:
		return

	_checkpoint_label.text = (
		"BEACONS  %02d / %02d"
		% [
			_next_checkpoint,
			CHECKPOINT_POSITIONS.size(),
		]
	)
	if _next_checkpoint >= CHECKPOINT_POSITIONS.size():
		_objective_label.text = "RETURN TO THE GOLD START GATE"
	else:
		_objective_label.text = "NEXT GATE  %02d" % (_next_checkpoint + 1)

	_timer_label.text = _format_time(_time_remaining)
	if vehicle.state == VehicleHead.VehicleState.PLAYER_DRIVING:
		var speed := roundi(vehicle.linear_velocity.length() * 3.6)
		_speed_label.text = "%03d  KM/H" % speed
	else:
		_speed_label.text = "ON FOOT"

	if vehicle.state == VehicleHead.VehicleState.PLAYER_DRIVING:
		_prompt_label.text = "E / USE   •   EXIT VEHICLE"
	elif vehicle.player_can_interact:
		_prompt_label.text = "E / USE   •   GET IN THE CAR"
	else:
		_prompt_label.text = "Find the car and tap USE to drive"

	if _message_time > 0.0:
		_message_label.text = _message_text


func _format_time(time_left: float) -> String:
	var whole_seconds := maxi(0, ceili(time_left))
	var minutes := floori(float(whole_seconds) / 60.0)
	var seconds := whole_seconds % 60
	return "%02d:%02d" % [minutes, seconds]


func _build_hud() -> void:
	var layer := CanvasLayer.new()
	layer.name = "ArcadeHUD"
	layer.layer = 20
	layer.process_mode = Node.PROCESS_MODE_ALWAYS
	add_child(layer)

	var root := Control.new()
	root.name = "HUDRoot"
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(root)

	var mission_panel := _create_panel(
		root, Vector4(0.02, 0.025, 0.41, 0.24), Vector4(0.0, 0.0, 0.0, 0.0), Color(0.25, 0.9, 0.82)
	)
	var mission_stack := VBoxContainer.new()
	mission_stack.add_theme_constant_override("separation", 2)
	mission_panel.add_child(mission_stack)
	_make_label(mission_stack, "OPEN LIBERTY  /  HARBOR CIRCUIT", 11, Color(0.35, 0.94, 0.86))
	_checkpoint_label = _make_label(mission_stack, "BEACONS  00 / 08", 19, Color(0.96, 0.98, 0.96))
	_objective_label = _make_label(mission_stack, "NEXT GATE  01", 13, Color(0.78, 0.85, 0.86))

	var stats_panel := _create_panel(
		root, Vector4(0.69, 0.025, 0.98, 0.24), Vector4(0.0, 0.0, 0.0, 0.0), Color(1.0, 0.68, 0.3)
	)
	var stats_row := HBoxContainer.new()
	stats_row.add_theme_constant_override("separation", 20)
	stats_panel.add_child(stats_row)
	var time_stack := VBoxContainer.new()
	time_stack.add_theme_constant_override("separation", 1)
	stats_row.add_child(time_stack)
	_make_label(time_stack, "TIME LEFT", 10, Color(0.79, 0.84, 0.85))
	_timer_label = _make_label(time_stack, "01:45", 24, Color(1.0, 0.76, 0.36))
	var speed_stack := VBoxContainer.new()
	speed_stack.add_theme_constant_override("separation", 1)
	stats_row.add_child(speed_stack)
	_make_label(speed_stack, "SPEED", 10, Color(0.79, 0.84, 0.85))
	_speed_label = _make_label(speed_stack, "ON FOOT", 17, Color(0.94, 0.97, 0.98))

	var prompt_panel := _create_panel(
		root, Vector4(0.30, 0.82, 0.70, 0.95), Vector4(0.0, 0.0, 0.0, 0.0), Color(0.29, 0.75, 0.98)
	)
	_prompt_label = _make_label(
		prompt_panel, "Find the car and tap USE to drive", 13, Color(0.93, 0.97, 0.98)
	)
	_prompt_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_prompt_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER

	_message_panel = _create_panel(
		root, Vector4(0.31, 0.22, 0.69, 0.32), Vector4(0.0, 0.0, 0.0, 0.0), Color(1.0, 0.72, 0.3)
	)
	_message_panel.hide()
	_message_label = _make_label(_message_panel, "", 15, Color(1.0, 0.94, 0.76))
	_message_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_message_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER

	_overlay_root = Control.new()
	_overlay_root.name = "StartAndResultOverlay"
	_overlay_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_overlay_root.mouse_filter = Control.MOUSE_FILTER_STOP
	_overlay_root.process_mode = Node.PROCESS_MODE_ALWAYS
	layer.add_child(_overlay_root)


func _show_overlay(
	title: String,
	objective: String,
	controls: String,
	button_text: String,
	action: Callable,
	accent: Color
) -> void:
	if _overlay_root == null:
		return

	for child in _overlay_root.get_children():
		_overlay_root.remove_child(child)
		child.queue_free()

	_overlay_root.show()
	var dim := ColorRect.new()
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dim.color = Color(0.018, 0.035, 0.052, 0.74)
	dim.mouse_filter = Control.MOUSE_FILTER_STOP
	_overlay_root.add_child(dim)

	var viewport_size := get_viewport().get_visible_rect().size
	var panel_width := minf(viewport_size.x * 0.9, 690.0)
	var panel_height := minf(viewport_size.y * 0.84, 500.0)
	var panel := PanelContainer.new()
	panel.anchor_left = 0.5
	panel.anchor_top = 0.5
	panel.anchor_right = 0.5
	panel.anchor_bottom = 0.5
	panel.offset_left = -panel_width * 0.5
	panel.offset_top = -panel_height * 0.5
	panel.offset_right = panel_width * 0.5
	panel.offset_bottom = panel_height * 0.5
	panel.add_theme_stylebox_override("panel", _panel_style(accent, 0.97, 18.0))
	_overlay_root.add_child(panel)

	var stack := VBoxContainer.new()
	stack.alignment = BoxContainer.ALIGNMENT_CENTER
	stack.add_theme_constant_override("separation", 10)
	panel.add_child(stack)
	var eyebrow := _make_label(stack, "OPEN LIBERTY  •  FREE-RUN ARCADE", 11, accent)
	eyebrow.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var heading := _make_label(stack, title, 34, Color(0.97, 0.99, 0.98))
	heading.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var objective_label := _make_label(stack, objective, 16, Color(0.86, 0.92, 0.93))
	objective_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	objective_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var controls_label := _make_label(stack, controls, 13, Color(0.67, 0.77, 0.79))
	controls_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	controls_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART

	var action_button := Button.new()
	action_button.text = button_text
	action_button.custom_minimum_size = Vector2(0.0, 52.0)
	action_button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	action_button.add_theme_font_size_override("font_size", 17)
	action_button.add_theme_color_override("font_color", Color(0.035, 0.07, 0.08))
	action_button.add_theme_color_override("font_hover_color", Color(0.035, 0.07, 0.08))
	action_button.add_theme_stylebox_override("normal", _button_style(accent.darkened(0.08)))
	action_button.add_theme_stylebox_override("hover", _button_style(accent.lightened(0.08)))
	action_button.add_theme_stylebox_override("pressed", _button_style(accent.darkened(0.18)))
	action_button.pressed.connect(action)
	stack.add_child(action_button)
	action_button.grab_focus.call_deferred()


func _create_panel(
	parent: Control, anchors: Vector4, offsets: Vector4, accent: Color
) -> PanelContainer:
	var panel := PanelContainer.new()
	panel.anchor_left = anchors.x
	panel.anchor_top = anchors.y
	panel.anchor_right = anchors.z
	panel.anchor_bottom = anchors.w
	panel.offset_left = offsets.x
	panel.offset_top = offsets.y
	panel.offset_right = offsets.z
	panel.offset_bottom = offsets.w
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	panel.add_theme_stylebox_override("panel", _panel_style(accent, 0.84, 12.0))
	parent.add_child(panel)
	return panel


func _panel_style(accent: Color, alpha: float, radius: float) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.022, 0.047, 0.064, alpha)
	style.border_color = Color(accent.r, accent.g, accent.b, 0.68)
	style.border_width_left = 1
	style.border_width_top = 1
	style.border_width_right = 1
	style.border_width_bottom = 1
	style.corner_radius_top_left = int(radius)
	style.corner_radius_top_right = int(radius)
	style.corner_radius_bottom_left = int(radius)
	style.corner_radius_bottom_right = int(radius)
	style.content_margin_left = 18.0
	style.content_margin_top = 11.0
	style.content_margin_right = 18.0
	style.content_margin_bottom = 11.0
	style.shadow_color = Color(0.0, 0.0, 0.0, 0.24)
	style.shadow_size = 8
	return style


func _button_style(color: Color) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.corner_radius_top_left = 9
	style.corner_radius_top_right = 9
	style.corner_radius_bottom_left = 9
	style.corner_radius_bottom_right = 9
	style.content_margin_left = 20.0
	style.content_margin_top = 12.0
	style.content_margin_right = 20.0
	style.content_margin_bottom = 12.0
	return style


func _make_label(parent: Control, text: String, size: int, color: Color) -> Label:
	var label := Label.new()
	label.text = text
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	label.add_theme_font_size_override("font_size", size)
	label.add_theme_color_override("font_color", color)
	parent.add_child(label)
	return label


func _make_material(
	color: Color, roughness: float = 0.8, metallic: float = 0.0, glow: bool = false
) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	material.metallic = metallic
	if glow:
		material.emission_enabled = true
		material.emission = color
		material.emission_energy_multiplier = 1.35
	return material


func _add_world_box(
	box_name: String, position: Vector3, size: Vector3, material: Material, solid: bool = false
) -> Node3D:
	if solid:
		var body := StaticBody3D.new()
		body.name = box_name
		body.position = position
		var collision := CollisionShape3D.new()
		var collision_box := BoxShape3D.new()
		collision_box.size = size
		collision.shape = collision_box
		body.add_child(collision)
		var mesh := _create_box_mesh(box_name + "Mesh", Vector3.ZERO, size, material)
		body.add_child(mesh)
		add_child(body)
		return body

	var visual := _create_box_mesh(box_name, position, size, material)
	add_child(visual)
	return visual


func _add_visual_box(
	parent: Node3D, box_name: String, position: Vector3, size: Vector3, material: Material
) -> MeshInstance3D:
	var mesh := _create_box_mesh(box_name, position, size, material)
	parent.add_child(mesh)
	return mesh


func _create_box_mesh(
	mesh_name: String, position: Vector3, size: Vector3, material: Material
) -> MeshInstance3D:
	var instance := MeshInstance3D.new()
	instance.name = mesh_name
	instance.position = position
	var box := BoxMesh.new()
	box.size = size
	instance.mesh = box
	instance.material_override = material
	return instance
