# Buceo pedestrian assets

The fitted faces and hands use the [MakeHuman community base mesh](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj), Git blob d26635e9326e3cca30778fd7b9c00062b03cce09. The source file explicitly identifies the September 2020 [CC0 dedication](https://creativecommons.org/publicdomain/zero/1.0/) and credits Data Collection AB, Joel Palmius and Jonas Hauquier. Only the selected vertices and faces are included in the dressed models. The geometry, clothes, hair, colours, joint weights and bind transforms are adapted or created for Montevideo Drive.

From web run `python tools/babylon/tailor.py /path/to/base.obj` with NumPy installed. The generator checks the original Git blob before exporting. The files are gzip-compressed glTF 2.0 binary skins in metres with one indexed primitive and 14 named joints each. Bind translations match the playable avatar. The runtime supplies the motion.

The outfits are fictional. They do not depict people in the reference imagery.

The Volume outfit atlas (`outfits.jpg`) was generated for this project from written descriptions of three fictional adults, front and rear garment studies and material samples. It contains no photographs of players or pedestrians. The top 560 rows hold the three face charts, the hair swatch and a small neutral patch at (27,31). Three 1024 by 736 garment charts below hold the runner and commuter side by side, then the resident at lower left. The unused lower-right cell is neutral. Each NPC outfit uses luminance calibrated around sRGB 170 so the GE instance colours can vary without a runtime canvas conversion. The player uses the colour plate directly.

`PATTERNS` in the generator records separate front and back edges of each piece in a 540 by 360 fitting frame. Half rings follow those patterns. Matching vertices on both sides of a seam have equal positions, weights and averaged normals but distinct UV coordinates. Collar linings turn inward rather than extending across the throat. The pack is relief on the rear torso panel. It is not a separate physics object.

The three skins share a single mipmapped 2048-square texture (about 21.3 MiB at RGBA8 including mipmaps). Packed simulation colours modulate the two nearby pedestrians only when the occupant of a slot changes. The shirt and scarf retain separate pigments. Medium and distant figures keep the cheaper population models. The style sheets are concept art. Only the game and studio renders represent the exported models.

## Volume pedestrians

[Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9), copyright (c) 2020 Microsoft, [MIT](rocketbox/LICENSE.md). Both civilians and their eight clips are from this library. The licence covers redistribution of the adaptation. Keep the notice with the GLB.

Use the pinned revision above. Place these source files together in one scratch directory, retaining the original filenames.

- From `Assets/Avatars/Adults/Male_Adult_07`, take `Export/Male_Adult_07.fbx` and all seven TGAs from `Textures`.
- For the resident use `Assets/Avatars/Adults/Female_Adult_09/Export/Female_Adult_09.fbx` and the seven `f009_*.tga` files in the adjacent Textures directory excluding the wrinkle map. Use the corresponding `f_` versions of each of the four clips below.
- From `Assets/Animations/all_animations_max_motextr_static`, take `m_idle_look_around_01.max.fbx`.
- From `Assets/Animations/all_animations_max_motextr_xy`, take `m_walk_neutral_01.max.fbx`.
- From `Assets/Animations/all_animations_max_motextr_xyz`, take `m_turn_left_90.max.fbx` and `m_turn_right_90.max.fbx`.

From web run `blender -b -t 2 --python-exit-code 1 -P tools/babylon/rocketbox.py -- /path/to/inputs` with Blender 4.3 and ImageMagick 6. For the second set append `resident` after the input directory. The converter verifies the Git blob IDs, keeps the original 80-joint body hierarchy and weights, converts coordinates to metres with Y up, samples the matching tracks at source frame rate and subtracts travel so the simulation owns displacement. The body and face use reduced colour and tangent normal maps plus approximate roughness derived from the specular masks. The cutout uses its original alpha channel. The skeleton includes the native eye, lid and mouth bones. No additional facial blendshapes are required. It is separate from the legacy 14-joint wardrobe.


The native walk cycles travel 1.21404 m and 1.45652 m respectively. The head, brow, jaw and eye controls are part of the imported hierarchy. The commuter uses just the eye tracks from the pivots while walking. The resident keeps the walk's own gaze and layers in the eyelids from the look-around. Body heading stays under simulation control. The clip source describes compatible animation files and does not establish their capture method.
