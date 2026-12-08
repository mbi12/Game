extends CanvasLayer

## First-run help shown when a user has not installed the required game data.
var load_error: String = ""

var _status_label: Label


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	layer = 100
	_build_ui()


func _build_ui() -> void:
	var root := Control.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(root)

	var backdrop := ColorRect.new()
	backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	backdrop.color = Color(0.012, 0.024, 0.04, 0.94)
	backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	root.add_child(backdrop)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(center)

	var panel := PanelContainer.new()
	var viewport_width := get_viewport().get_visible_rect().size.x
	panel.custom_minimum_size = Vector2(maxf(280.0, minf(viewport_width - 36.0, 540.0)), 0.0)
	var panel_style := StyleBoxFlat.new()
	panel_style.bg_color = Color(0.035, 0.055, 0.08, 0.99)
	panel_style.border_color = Color(0.18, 0.77, 0.72, 0.52)
	panel_style.set_border_width_all(1)
	panel_style.set_corner_radius_all(18)
	panel_style.content_margin_left = 2.0
	panel_style.content_margin_right = 2.0
	panel_style.content_margin_top = 2.0
	panel_style.content_margin_bottom = 2.0
	panel.add_theme_stylebox_override("panel", panel_style)
	center.add_child(panel)

	var margin := MarginContainer.new()
	margin.add_theme_constant_override("margin_left", 24)
	margin.add_theme_constant_override("margin_right", 24)
	margin.add_theme_constant_override("margin_top", 24)
	margin.add_theme_constant_override("margin_bottom", 24)
	panel.add_child(margin)

	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 14)
	margin.add_child(column)

	var eyebrow := Label.new()
	eyebrow.text = "OPENLIBERTY  /  MOBILE SETUP"
	eyebrow.add_theme_font_size_override("font_size", 12)
	eyebrow.add_theme_color_override("font_color", Color(0.34, 0.86, 0.78, 1.0))
	column.add_child(eyebrow)

	var title := Label.new()
	title.text = "Game data needed"
	title.add_theme_font_size_override("font_size", 26)
	title.add_theme_color_override("font_color", Color(0.95, 0.98, 1.0, 1.0))
	column.add_child(title)

	var description := Label.new()
	description.text = (
		"OpenLiberty does not include GTA III files. " + "Add your own game data, then check again."
	)
	description.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	description.add_theme_font_size_override("font_size", 15)
	description.add_theme_color_override("font_color", Color(0.76, 0.82, 0.87, 1.0))
	column.add_child(description)

	var path_label := Label.new()
	path_label.text = (
		"DATA FOLDER\n%s\n\nEXPECTED FILES\ndata/gta3.dat\nmodels/gta3.img and models/gta3.dir"
		% GameManager.get_data_directory()
	)
	path_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	path_label.add_theme_font_size_override("font_size", 12)
	path_label.add_theme_color_override("font_color", Color(0.64, 0.73, 0.79, 1.0))
	column.add_child(path_label)

	_status_label = Label.new()
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status_label.add_theme_font_size_override("font_size", 13)
	_status_label.add_theme_color_override("font_color", Color(1.0, 0.73, 0.43, 1.0))
	_status_label.text = (
		load_error
		if not load_error.is_empty()
		else "No complete game data was found in this folder yet."
	)
	column.add_child(_status_label)

	var retry_button := Button.new()
	retry_button.text = "CHECK DATA AGAIN"
	retry_button.custom_minimum_size = Vector2(0.0, 50.0)
	retry_button.add_theme_font_size_override("font_size", 15)
	retry_button.add_theme_color_override("font_color", Color(0.025, 0.08, 0.085, 1.0))
	var button_style := StyleBoxFlat.new()
	button_style.bg_color = Color(0.31, 0.84, 0.75, 1.0)
	button_style.set_corner_radius_all(10)
	button_style.content_margin_left = 16.0
	button_style.content_margin_right = 16.0
	button_style.content_margin_top = 8.0
	button_style.content_margin_bottom = 8.0
	retry_button.add_theme_stylebox_override("normal", button_style)
	var hover_style := button_style.duplicate() as StyleBoxFlat
	hover_style.bg_color = Color(0.43, 0.92, 0.83, 1.0)
	retry_button.add_theme_stylebox_override("hover", hover_style)
	var pressed_style := button_style.duplicate() as StyleBoxFlat
	pressed_style.bg_color = Color(0.22, 0.69, 0.62, 1.0)
	retry_button.add_theme_stylebox_override("pressed", pressed_style)
	retry_button.pressed.connect(_on_retry_pressed)
	column.add_child(retry_button)

	var legal_note := Label.new()
	legal_note.text = "Game data is user-supplied and is not distributed with this project."
	legal_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	legal_note.add_theme_font_size_override("font_size", 11)
	legal_note.add_theme_color_override("font_color", Color(0.48, 0.57, 0.64, 1.0))
	column.add_child(legal_note)


func _on_retry_pressed() -> void:
	if GameManager.reload_game_data():
		get_tree().paused = false
		get_tree().reload_current_scene()
		return

	_status_label.text = (
		"Required files are still missing. " + "Copy data and models to the path above, then retry."
	)
