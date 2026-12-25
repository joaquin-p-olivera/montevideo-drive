# Buceo pedestrian assets

The fitted faces and hands use the [MakeHuman community base mesh](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj), Git blob d26635e9326e3cca30778fd7b9c00062b03cce09. The source file explicitly identifies the September 2020 [CC0 dedication](https://creativecommons.org/publicdomain/zero/1.0/) and credits Data Collection AB, Joel Palmius and Jonas Hauquier. Only the selected vertices and faces are included in the dressed models. The geometry, clothes, hair, colours, joint weights and bind transforms are adapted or created for Montevideo Drive.

From web run `python tools/babylon/tailor.py /path/to/base.obj` with NumPy installed. The generator checks the original Git blob before exporting. The files are gzip-compressed glTF 2.0 binary skins in metres with one indexed primitive and 14 named joints each. Bind translations match the playable avatar. The runtime supplies the motion.

The outfits are fictional. They do not depict people in the reference imagery.

The Volume outfit atlas (`outfits.jpg`) was generated for this project from a written description of three fictional adults and fabric samples. It contains no photographs of players or pedestrians. The generator fits the eye, nose, lip and chin landmarks in the upper row, then maps the lower swatches to the clothing and hair. All three skins share a single material texture. Packed simulation colours modulate the two nearby pedestrians only when the occupant of a slot changes. The two close actors and the playable rig use different heads and garment cuts. Medium and distant figures keep the cheaper population models.
