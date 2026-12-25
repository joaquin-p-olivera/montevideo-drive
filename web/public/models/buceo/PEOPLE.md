# Buceo pedestrian assets

The fitted faces and hands use the [MakeHuman community base mesh](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj), Git blob d26635e9326e3cca30778fd7b9c00062b03cce09. The source file explicitly identifies the September 2020 [CC0 dedication](https://creativecommons.org/publicdomain/zero/1.0/) and credits Data Collection AB, Joel Palmius and Jonas Hauquier. Only the selected vertices and faces are included in the dressed models. The geometry, clothes, hair, colours, joint weights and bind transforms are adapted or created for Montevideo Drive.

From web run `python tools/babylon/tailor.py /path/to/base.obj` with NumPy installed. The generator checks the original Git blob before exporting. The files are gzip-compressed glTF 2.0 binary skins in metres with one indexed primitive and 14 named joints each. Bind translations match the playable avatar. The runtime supplies the motion.

The outfits are fictional. They do not depict people in the reference imagery.

The Volume outfit atlas (`outfits.jpg`) was generated for this project from written descriptions of three fictional adults, front and rear garment studies and material samples. It contains no photographs of players or pedestrians. The top 560 rows hold the three face charts, the hair swatch and a small neutral patch at (27,31). Three 1024 by 736 garment charts below hold the runner and commuter side by side, then the resident at lower left. The unused lower-right cell is neutral. Each NPC outfit uses luminance calibrated around sRGB 170 so the GE instance colours can vary without a runtime canvas conversion. The player uses the colour plate directly.

`PATTERNS` in the generator records separate front and back edges of each piece in a 540 by 360 fitting frame. Half rings follow those patterns. Matching vertices on both sides of a seam have equal positions, weights and averaged normals but distinct UV coordinates. Collar linings turn inward rather than extending across the throat. The pack is relief on the rear torso panel. It is not a separate physics object.

The three skins share a single mipmapped 2048-square texture (about 21.3 MiB at RGBA8 including mipmaps). Packed simulation colours modulate the two nearby pedestrians only when the occupant of a slot changes. The shirt and scarf retain separate pigments. Medium and distant figures keep the cheaper population models. The style sheets are concept art. Only the game and studio renders represent the exported models.
