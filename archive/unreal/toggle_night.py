"""Toggle the Buceo demo between day and night: sun angle, sky light, street lamp lights.

Run inside the editor with the demo level open: Tools > Execute Python Script... > toggle_night.py
"""
import logging
import os

import unreal

PACKAGE_DIR = os.path.dirname(os.path.abspath(__file__))
logging.basicConfig(filename=os.path.join(PACKAGE_DIR, "toggle_night_log.txt"), level=logging.INFO,
                    format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("toggle_night")

DAY_PITCH, NIGHT_PITCH = -40.0, 12.0   # sun pitch in degrees (positive = below the horizon)


def level_actors():
    return unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()


def main():
    lamps = [a for a in level_actors() if a.get_actor_label().startswith("LampLight_")]
    sun = next((a for a in level_actors() if a.get_actor_label() == "Sun"), None)
    sky = next((a for a in level_actors() if isinstance(a, unreal.SkyLight)), None)
    if not lamps:
        log.warning("No LampLight_ actors found (run setup_v2.py first)")
    is_night = bool(lamps) and lamps[0].get_editor_property("spot_light_component").is_visible()
    to_night = not is_night
    for a in lamps:
        a.get_editor_property("spot_light_component").set_visibility(to_night)
    if sun is not None:
        rot = sun.get_actor_rotation()
        sun.set_actor_rotation(unreal.Rotator(rot.roll, NIGHT_PITCH if to_night else DAY_PITCH, rot.yaw), False)
    if sky is not None:
        try:
            sky.get_editor_property("light_component").set_intensity(0.25 if to_night else 1.0)
        except Exception as exc:
            log.warning("Sky light intensity not changed: %s", exc)
    log.info("Switched to %s (%d lamp lights)", "NIGHT" if to_night else "DAY", len(lamps))
    unreal.log(f"[Buceo] Switched to {'NIGHT' if to_night else 'DAY'}")


main()
