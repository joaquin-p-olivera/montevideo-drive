"""Produce a review copy of the pilot network with only previously missing directions."""
import argparse
import json
import logging
from pathlib import Path

import config
from road_directions import encode, pilot


def additions(network, audit):
    if audit["crs"] != config.CRS or audit["schemaVersion"] != 1:
        raise ValueError("Unexpected direction contract")
    result = []
    for original, target, evidence in zip(network, pilot(network), audit["segments"], strict=True):
        if any(evidence[k] != target[k] for k in ("networkIndex", "id", "name", "pts", "previous")):
            raise ValueError("Snapshot does not match current network")
        row = dict(original)
        direction = evidence["direction"]
        if target["previous"] == "unknown" and direction != "unknown":
            if (direction not in ("forward", "reverse", "both") or evidence["reason"] != "explicit-osm"
                    or not evidence["osm"] or not all(w["oneway"] for w in evidence["osm"])):
                raise ValueError("Unsupported addition")
            row.update(direction=direction, osmWays=[w["id"] for w in evidence["osm"]])
        result.append(row)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--props", type=Path, default=config.WEB_ASSETS_DIR/"props.json")
    parser.add_argument("--audit", type=Path, default=config.REPO_ROOT/"pipeline/reference/buceo_directions.json")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    original = json.loads(args.props.read_bytes())["network"]
    rows = additions(original, json.loads(args.audit.read_bytes()))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("xb") as f:
        f.write(encode(rows))
    logging.info("Added %d directions", sum(a != b for a, b in zip(original, rows)))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
