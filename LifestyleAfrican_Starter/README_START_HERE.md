# LIFESTYLE AFRICAN — Unreal Engine 5 starter

Created in Botswana by Aldrige & Mbiganyi.

This is a C++ starter scaffold for a third-person open-world prototype. It includes:
- A third-person player character
- Camera boom and follow camera
- Keyboard movement, camera look and jump
- A GameMode that spawns the player character

It does NOT yet contain a finished map, 3D character art, vehicles, missions, police AI,
multiplayer, or the 54-country world. Those are separate development milestones.

## Requirements
- Unreal Engine 5 (install through Epic Games Launcher)
- Visual Studio 2022 with the "Game development with C++" workload on Windows
- Android Studio and the Android SDK/NDK configured through Unreal's Android setup
  when you are ready to package for Android

## Create/open the project
1. Extract the ZIP to a folder such as `C:/Games/LifestyleAfrican`.
2. Open `LifestyleAfrican.uproject` with your installed Unreal Engine 5 version.
3. If Unreal asks to rebuild modules, choose Yes. If that fails, right-click the
   `.uproject` file and choose **Generate Visual Studio project files**.
4. Open the generated `.sln` in Visual Studio, select `Development Editor` and
   `Win64`, then Build.
5. Reopen the `.uproject`.

The target files use UE 5.5 include-order settings. If your installed UE5 version
is older and reports an IncludeOrderVersion error, change `Unreal5_5` to the
matching version supported by your engine, or create a blank C++ project in that
engine version and copy the `Source` folder into it.

## Configure input
In Unreal Editor:
1. Open **Edit → Project Settings → Input**.
2. Under **Axis Mappings**, add:
   - `MoveForward`: W = +1, S = -1
   - `MoveRight`: D = +1, A = -1
   - `Turn`: Mouse X = +1
   - `LookUp`: Mouse Y = -1
3. Under **Action Mappings**, add `Jump` and bind Space Bar.
4. Open **Edit → Project Settings → Maps & Modes**.
5. Set Default GameMode to `LAGameMode` (or create a Blueprint child of it and select it).
6. Create a level, add a floor/landscape and some test buildings, then press Play.

## Give the character a visible body
The C++ character has collision and movement but no mesh assigned.
1. Open the Content Drawer and import a properly licensed humanoid character asset.
2. Create a Blueprint child of `LAPlayerCharacter`.
3. In the Blueprint, select the inherited Mesh component and assign the Skeletal Mesh
   and Animation Blueprint.
4. Set the mesh relative location/rotation so the feet align with the capsule.
5. Set this Blueprint as the Default Pawn in a Blueprint child of `LAGameMode`.

## Android and PC
Start by making the Windows prototype playable. For Android:
1. Install/configure the Android toolchain supported by your exact UE5 version.
2. Enable Android support in Unreal's Platforms settings.
3. Create touch controls with UMG (virtual joystick plus jump/interact buttons).
4. Use lower-cost mobile materials, baked lighting where practical, LODs, Nanite only
   where supported and appropriate, and smaller texture sizes.
5. Test on a real Android phone early. Do not assume a PC build will run well on phones.

## Next milestones
1. Botswana greybox map (small playable district, not the whole country).
2. Interact button and mission trigger system.
3. Vehicle enter/exit and Chaos Vehicles driving.
4. Traffic and pedestrian AI.
5. Police wanted-level and mission systems.
6. Save/load, UI, audio/radio, then expand the map and regions.

## Originality and rights
Use original characters, names, storylines, maps, logos, music and assets. Do not copy
GTA San Andreas source code, map, characters, dialogue, logos or proprietary assets.
