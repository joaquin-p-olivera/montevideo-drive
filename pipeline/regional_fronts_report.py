"""Build a portable inspection map of measured and pending facade segments."""
import json
from pathlib import Path

from regional_world import digest, encoded, index_of, require


def report(folder, index):
    points = []
    for tile in index["tiles"]:
        raw = (folder/(tile["id"]+".json")).read_bytes()
        require(digest(raw) == tile["sha256"], "Changed tile in coverage report")
        data = json.loads(raw)
        x, y, east, north = data["bounds"]
        segments = []
        for row in data["buildings"]:
            for wall in row["fronts"]:
                coords = [round(value, 2) for u, v in wall["endpoints"] for value in (u-x, north-v)]
                segments.append([*coords, int("appearance" in wall)])
        points.append([*index_of(tile["id"]), tile["buildings"], tile["buildingsWithFronts"],
                       tile["measuredTints"], tile["surveyed"], east-x, segments])
    template = Path(__file__).with_name("regional_fronts_report.html").read_text(encoding="utf-8")
    # Embed only numeric data and booleans. No remote basemap or downloaded street images.
    payload = encoded(points).decode().replace("<", "\\u003c")
    (folder/"coverage.html").write_text(template.replace("/*TILES*/", payload), encoding="utf-8")
