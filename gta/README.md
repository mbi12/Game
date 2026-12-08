# User-provided GTA III data

For editor testing, place a copy of the game data in this folder. This directory is ignored by Git except for this note and `.gdignore`; do not commit or redistribute GTA III files.

Desktop exports look for `data/` and `models/` beside the executable. Android builds use the app-private `user://gta` directory instead; the first-run setup screen shows its resolved path. The expected files include `data/gta3.dat`, `models/gta3.img`, and `models/gta3.dir`.
