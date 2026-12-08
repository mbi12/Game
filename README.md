# OpenLiberty — Harbor Dash prototype

OpenLiberty is an experimental Godot project for loading GTA III map, collision, model, and texture formats. It does **not** include GTA III code or game files. The project now also launches a small, self-contained driving game built from its existing player, vehicle, and local art assets.

## Play the standalone game

Open the repository root (`project.godot`) in **Godot/Redot 4.7 Standard** and run the project. The main scene is **Harbor Dash**, a short city-circuit time trial that works without GTA III data:

1. Start the run from the title card.
2. Get into the parked car with **E** or **USE**.
3. Drive through all eight glowing gates in order.
4. Return to the gold start gate before the 105-second timer expires.

You can also explore and collect gates on foot. The route, buildings, road markings, start screen, timer, and checkpoints are generated locally by the project; no downloaded assets or external game files are needed.

### Controls

- **WASD / arrow keys:** move on foot; steer while driving.
- **W:** accelerate; **S:** brake/reverse.
- **E:** enter or exit the parked car.
- **Mouse drag:** rotate the camera.
- **Mobile left stick:** move and steer; **GO / BRAKE:** drive; **USE:** enter or exit.
- **Drag the upper-right part of the mobile screen:** rotate the camera.

## Browser app (installable PWA)

A lightweight, offline-ready browser version is in `webapp/`. Serve that folder over HTTPS (or `localhost` during development), open it in a mobile browser, then choose **Install app** or **Add to Home Screen**. It keeps the Harbor Dash time-trial loop and touch controls; it is a 2D browser adaptation, separate from the Godot 3D scene.

For local testing, run `python3 -m http.server 4173 --bind 0.0.0.0` from the `webapp/` directory and open `http://localhost:4173`.

## Android/mobile build

The Godot project has a landscape Android export preset and touch controls. Install matching Godot/Redot export templates and configure the Android SDK/JDK in Editor Settings.

1. Choose **Project → Export → Android**.
2. Export a debug APK. The preset writes to `build/android/OpenLiberty.apk` (the build directory is git-ignored).
3. Install it on an arm64 Android device, for example with `adb install -r build/android/OpenLiberty.apk`.

You can also run the **Build Android APK** workflow in GitHub Actions and download its `OpenLiberty-Harbor-Dash-Android` artifact. The workflow exports the Godot game itself; it is not the browser PWA wrapper.

The included preset and workflow produce a debug APK, not a release-signed build. Configure your own release keystore before distributing a release build. No signing credentials belong in this repository.

## Optional GTA III runtime scene

The original data-driven world remains available as `res://scenes/single_player.tscn`. **That scene** requires a legitimate copy of the GTA III game data; Harbor Dash does not. The expected files are:

- `data/gta3.dat`
- `models/gta3.img` and `models/gta3.dir`

In the editor, copy your files into the repository's ignored `gta/` folder. A desktop export looks beside its executable. On Android, the app uses its private `user://gta` folder; the first-run setup screen for the GTA III scene shows the app data path. After copying, tap **CHECK DATA AGAIN**.

Do not commit or distribute GTA III files. A production Android port of the data-driven scene would need a user-friendly system document-picker/import flow and must comply with the rights applicable to those files.

## Project notes

This is not a 1:1 reimplementation of GTA III and does not include its story mode. RenderWare files are translated into Godot resources at runtime; users supply their own game files. The repository contains the loaders and original project assets.

- Godot/Redot 4.7 Standard is recommended.
- New assets must have an appropriate license.
- Do not submit or distribute GTA III game files.

## Motivation

Two earlier open-source reimplementations are [re3](https://github.com/halpz/re3) and [OpenRW](https://openrw.org/). OpenLiberty aims to work without Rockstar Games source code and uses Godot to make the format conversion and game systems easier to develop.

## Screenshots

![Screenshot](screenshots/image1.png)
![Screenshot](screenshots/image2.png)
![Screenshot](screenshots/image3.png)
![Screenshot](screenshots/image4.png)
![Screenshot](screenshots/image5.png)
![Screenshot](screenshots/image6.png)
![Screenshot](screenshots/image7.png)
![Screenshot](screenshots/image8.png)

[Watch the project demo](https://youtu.be/Z3Cd_NBYUfI?feature=shared).

## Project status

- [x] Standalone Harbor Dash time-trial prototype
- [x] Vehicle controls
- [x] First-run game-data validation for the optional GTA III scene
- [x] Mobile touch controls and Android export preset
- [ ] Configure the player model and texture on the GTA III map
- [ ] Load vehicles, weapons, NPCs, and animations
- [ ] Configure weapons
- [ ] Add a day/night cycle, rain, and moon behavior
- [ ] Support modding
- [ ] Multiplayer (work in progress)

## Documentation and community

- [GTA Mods Wiki](https://gtamods.com/wiki/Main_Page)
- [Discord](https://discord.gg/d9ca4U64H4)
- [Matrix](https://matrix.to/#/#foss-supremacy:matrix.org)

Report bugs with `(Bug)` at the start of the issue title. Prefix feature requests with `(Feature request)`.

## Contributing

Use the Standard (non-C#) Godot/Redot editor. New assets must have an appropriate license. **Do not submit or distribute GTA III game files.**

## Credits

Thanks to [atirut-w](https://github.com/atirut-w) for the RenderWare loader and scene setup that this project builds on.
