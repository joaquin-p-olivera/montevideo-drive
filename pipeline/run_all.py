"""Run the whole data pipeline in order: WFS download -> LiDAR area processing -> Roofer -> meshes -> web assets.

Usage: python3 run_all.py [--from STEP] [--only STEP]
Steps: wfs, lidar, area, roofer, meshes, parking, streets, web, verify
LiDAR tiles are downloaded from the municipal tile index; requires the Roofer binary (ROOFER_BIN or on PATH).
"""
import argparse
import glob
import logging
import os
import subprocess
import sys
import time

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("run_all")

HERE = os.path.dirname(os.path.abspath(__file__))
STEPS = ["wfs", "lidar", "area", "roofer", "meshes", "parking", "streets", "props", "facades", "houses", "web", "verify"]


def run(cmd, env=None):
    log.info("$ %s", " ".join(cmd))
    subprocess.run(cmd, check=True, cwd=HERE, env={**os.environ, **(env or {})})


def check_inputs():
    if not config.tiles():
        sys.exit(f"No LiDAR tiles in {config.LIDAR_DIR}: run the 'lidar' step (fetch_lidar.py) first")


def step_wfs():
    run([sys.executable, "fetch_wfs.py"])


def step_lidar():
    run([sys.executable, "fetch_lidar.py"])


def step_area():
    run([sys.executable, "demo_pipeline.py", "all"])


def step_roofer():
    work = config.WORK_DIR
    run([config.ROOFER_BIN, "--lod22", "-j", str(os.cpu_count() or 2),
         str(work / "demo.laz"), str(work / "footprints.gpkg"), str(work / "roofer")])


def step_meshes():
    jsonl = sorted(glob.glob(str(config.WORK_DIR / "roofer" / "*.city.jsonl")))
    if not jsonl:
        sys.exit("No Roofer output found; run the 'roofer' step first")
    run([sys.executable, "cityjson_to_mesh.py", jsonl[0], "2.2", str(config.WORK_DIR / "buildings_lod22")])


def step_parking():
    run([sys.executable, "parking_spots.py"])


def step_streets():
    run([sys.executable, "street_details.py"])


def step_props():
    run([sys.executable, "refine_props.py"])


def step_facades():
    run([sys.executable, "facades.py"])


def step_houses():
    run([sys.executable, "houses.py"])


def step_web():
    run([sys.executable, "export_web.py"])


def step_verify():
    run([sys.executable, "verify.py"])


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="start", choices=STEPS, default=STEPS[0])
    parser.add_argument("--only", choices=STEPS)
    args = parser.parse_args()
    steps = [args.only] if args.only else STEPS[STEPS.index(args.start):]
    if any(s in steps for s in ("area", "roofer")) and "lidar" not in steps:
        check_inputs()
    config.WORK_DIR.mkdir(parents=True, exist_ok=True)
    for name in steps:
        t0 = time.time()
        log.info("=== step %s ===", name)
        globals()[f"step_{name}"]()
        log.info("=== step %s done in %.1f s ===", name, time.time() - t0)
    log.info("Pipeline finished; web assets in %s", config.WEB_ASSETS_DIR)


if __name__ == "__main__":
    main()
