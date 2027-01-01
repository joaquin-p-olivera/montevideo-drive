"""Candidate Actions adapter for the urban *planning* gate only.

capture OUT: upload OUT only after success, using the emitted artifact_name.
Expose manifest_sha256 and upload-artifact's artifact-id as job outputs
manifest_sha256 and artifact_id on municipal-index. Never read them from OUT.

consume BUNDLE METADATA REGION OUT: download by that exact ID from this run.
METADATA is the GitHub REST artifact record for the same ID, independently
obtained by the trusted download step, never a member of the artifact.
Pass the producer's outputs as INDEX_SHA256 and INDEX_ARTIFACT_ID.
Keep the region-specific admission digest as an independent job output.
Publish OUT only after that region's required gates have all passed.

check BUNDLE METADATA RESULTS: same inputs plus NEEDS_JSON (toJSON(needs)).
RESULTS contains one directory per region. This extra consistency check
cannot replace unit, build-region, disjoint-city or authenticated LAZ staging.
"""

import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import build_opener

import regional_catalog_preflight as pf
from regional_municipal_sources import NoRedirect
from regional_world import digest, encoded, require

LIMIT = 2 * 1024 * 1024
OFFSETS = range(0, pf.TOTAL, 250)


def _positive(text):
    require(re.fullmatch("[1-9][0-9]*", text), "Invalid Actions ID")
    return int(text)


def _context():
    require(os.environ["GITHUB_ACTIONS"] == "true", "Expected Actions context")
    context = {
        "repository": os.environ["GITHUB_REPOSITORY"],
        "runId": _positive(os.environ["GITHUB_RUN_ID"]),
        "attempt": _positive(os.environ["GITHUB_RUN_ATTEMPT"]),
        "sha": os.environ["GITHUB_SHA"],
    }
    head = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=pf.grid.ROOT, text=True
    ).strip()
    require(head == context["sha"], "Checkout differs from GITHUB_SHA")
    return context


def _name(context):
    return f"urban-index-{context['runId']}-{context['attempt']}-{context['sha']}"


def _publish(out, files):
    require(not out.exists() and not out.is_symlink(), "Output already exists")
    with TemporaryDirectory(dir=out.parent) as folder:
        staged = Path(folder) / "ready"
        staged.mkdir()
        for name, data in files.items():
            (staged / name).write_bytes(data)
        staged.rename(out)


def _capture(context, out):
    require(not out.exists() and not out.is_symlink(), "Output already exists")
    output = Path(os.environ["GITHUB_OUTPUT"])
    require(output.is_file(), "Missing Actions output")
    # NoRedirect refuses even same-origin redirects. No retries or extra requests.
    opener = build_opener(NoRedirect())
    files = {}

    def read(url):
        require(len(files) < len(OFFSETS), "Unexpected WFS page")
        with opener.open(url, timeout=18) as response:
            require(
                response.status == 200 and response.geturl() == url,
                "Unexpected HTTP response",
            )
            raw = response.read(LIMIT + 1)
            length = response.headers.get("Content-Length")
            require(
                0 < len(raw) <= LIMIT and (length is None or int(length) == len(raw)),
                "Invalid WFS size",
            )
        files[f"{OFFSETS[len(files)]}.json"] = raw
        return raw

    manifest, sha = pf.capture(read, context)
    require(len(files) == len(OFFSETS), "Incomplete WFS capture")
    _publish(out, {**files, "manifest.json": manifest})
    with output.open("a", encoding="utf8") as stream:
        stream.write(f"manifest_sha256={sha}\nartifact_name={_name(context)}\n")


def _read_set(folder, names):
    require(
        not folder.is_symlink() and {p.name for p in folder.iterdir()} == set(names),
        "Unexpected file set",
    )
    data = {}
    for name in names:
        path = folder / name
        require(
            not path.is_symlink() and path.is_file() and path.stat().st_size <= LIMIT,
            "Unexpected input",
        )
        data[name] = path.read_bytes()
    return data


def _consume(args, context):
    expected = os.environ["INDEX_SHA256"]
    artifact = _positive(os.environ["INDEX_ARTIFACT_ID"])
    require(re.fullmatch("[0-9a-f]{64}", expected), "Invalid external digest")
    require(
        not args.metadata.resolve().is_relative_to(args.bundle.resolve()),
        "Embedded metadata",
    )
    meta = json.loads(args.metadata.read_bytes())
    run = meta["workflow_run"]
    require(
        type(meta["id"]) is int
        and meta["id"] == artifact
        and meta["expired"] is False
        and meta["name"] == _name(context)
        and type(run["id"]) is int
        and type(run["repository_id"]) is int
        and run["id"] == context["runId"]
        and run["repository_id"] == _positive(os.environ["GITHUB_REPOSITORY_ID"]),
        "Wrong artifact identity",
    )
    files = _read_set(args.bundle, ["manifest.json", *[f"{i}.json" for i in OFFSETS]])
    pages = {pf.lc.page_url(i): files[f"{i}.json"] for i in OFFSETS}

    def result(region, plan, stamp):
        receipt = {
            "schemaVersion": 2,
            "artifactId": artifact,
            "manifestSHA256": expected,
            "context": context,
            "region": region,
            "admittedAt": stamp,
            "planSHA256": digest(encoded(plan)),
        }
        return {
            "preflight.json": encoded(receipt),
            "region-plan.json": encoded(plan),
        }

    def key(region):
        return "admission_" + region.replace("-", "_")

    if args.command == "consume":
        output = Path(os.environ["GITHUB_OUTPUT"])
        require(output.is_file(), "Missing Actions output")
        # Sample before validation. Issue a receipt only after a successful live check.
        stamp = pf.datetime.now(pf.UTC).isoformat().replace("+00:00", "Z")
        _, plans = pf.consume(files["manifest.json"], expected, pages, context)
        admitted = result(args.region, plans[args.region], stamp)
        _publish(args.out, admitted)
        proof = digest(admitted["preflight.json"])
        with output.open("a", encoding="utf8") as stream:
            stream.write(f"{key(args.region)}={proof}\n")
        return
    needs = json.loads(os.environ["NEEDS_JSON"])
    require(
        all(
            needs[job]["result"] == "success"
            for job in ("unit", "municipal-index", "build-region")
        ),
        "Incomplete upstream gates",
    )
    outputs = needs["municipal-index"]["outputs"]
    require(
        outputs["artifact_id"] == str(artifact)
        and outputs["manifest_sha256"] == expected,
        "Producer output mismatch",
    )
    require(
        not args.results.is_symlink()
        and {p.name for p in args.results.iterdir()} == set(pf.REGIONS),
        "Incomplete region set",
    )
    # Only audit historical admissions. No plan is released for staging here.
    proofs = needs["build-region"]["outputs"]
    for region in pf.REGIONS:
        actual = _read_set(args.results / region, ["preflight.json", "region-plan.json"])
        raw = actual["preflight.json"]
        require(digest(raw) == proofs.get(key(region)), "Mixed or missing admission")
        stamp = json.loads(raw)["admittedAt"]
        admitted = pf.datetime.fromisoformat(stamp)
        require(admitted <= pf.datetime.now(pf.UTC), "Future admission")
        pf._utc(stamp, admitted)
        _, plans = pf._replay_at(files["manifest.json"], expected, pages, context, admitted)
        require(
            actual == result(region, plans[region], stamp),
            "Mixed or changed regional plan",
        )
    print("Three consistent urban plans; LAZ and reconstruction gates still required.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("capture").add_argument("out", type=Path)
    for name in ("consume", "check"):
        sub = commands.add_parser(name)
        sub.add_argument("bundle", type=Path)
        sub.add_argument("metadata", type=Path)
        if name == "consume":
            sub.add_argument("region", choices=pf.REGIONS)
            sub.add_argument("out", type=Path)
        else:
            sub.add_argument("results", type=Path)
    args = parser.parse_args(argv)
    context = _context()
    if args.command == "capture":
        _capture(context, args.out)
    else:
        _consume(args, context)


if __name__ == "__main__":
    main()
