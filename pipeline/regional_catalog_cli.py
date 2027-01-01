"""Candidate Actions adapter for the urban *planning* gate only.

capture OUT: upload OUT only after success, using the emitted artifact_name.
Expose manifest_sha256 and upload-artifact's artifact-id as job outputs
manifest_sha256 and artifact_id on municipal-index. Never read them from OUT.

consume ZIP METADATA REGION OUT: use the original archive downloaded by ID.
The producer uploads the five flat files from OUT. Do not extract or repack.
METADATA is the GitHub REST artifact record for the same ID, independently
obtained by the trusted download step, never a member of the artifact.
Pass the producer's outputs as INDEX_SHA256 and INDEX_ARTIFACT_ID.
Bind each regional admission digest directly to the immutable output of its
authorized admission step, never to a value recomputed in a subsequent step.
The CLI cannot prove admission time if both receipt and output are replaced.
Publish OUT only after that region's required gates have all passed.

check ZIP METADATA RESULTS: same inputs plus NEEDS_JSON (toJSON(needs)).
RESULTS contains one directory per region. This extra consistency check
cannot replace unit, build-region, disjoint-city or authenticated LAZ staging.
"""

import argparse
import json
import os
import re
import stat
import subprocess
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import build_opener
from zipfile import ZipFile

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


def _event_head(context):
    """PR runs check out the merge SHA. REST identifies the submitted head."""
    event = os.environ["GITHUB_EVENT_NAME"]
    if event == "workflow_dispatch":
        return context["sha"]
    require(event == "pull_request", "Unsupported Actions event")
    payload = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())
    head = payload["pull_request"]["head"]["sha"]
    require(
        isinstance(head, str) and re.fullmatch("[0-9a-f]{40}", head), "Invalid PR head"
    )
    return head


def _archive(path, meta):
    """Hash and read the same bounded bytes, never an unbound extracted copy."""
    names = {"manifest.json", *(f"{i}.json" for i in OFFSETS)}
    limit = (len(names) + 1) * LIMIT
    require(path.is_file() and not path.is_symlink(), "Expected regular artifact ZIP")
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    require(
        0 < len(raw) <= limit
        and len(raw) == meta.get("size_in_bytes")
        and meta.get("digest") == "sha256:" + digest(raw),
        "Artifact ZIP size or digest mismatch",
    )
    with ZipFile(BytesIO(raw)) as archive:
        members = archive.infolist()
        require(
            len(members) == len(names) and {m.filename for m in members} == names,
            "Unexpected ZIP members",
        )
        for m in members:
            require(
                m.orig_filename == m.filename
                and 0 < m.file_size <= LIMIT
                and stat.S_IFMT(m.external_attr >> 16) in (0, stat.S_IFREG),
                "Invalid ZIP member",
            )
        return {m.filename: archive.read(m) for m in members}


def _consume(args, context):
    expected = os.environ["INDEX_SHA256"]
    artifact = _positive(os.environ["INDEX_ARTIFACT_ID"])
    require(re.fullmatch("[0-9a-f]{64}", expected), "Invalid external digest")
    require(
        args.metadata.is_file()
        and not args.metadata.is_symlink()
        and not args.metadata.samefile(args.bundle),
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
    require(run.get("head_sha") == _event_head(context), "Wrong artifact workflow head")
    files = _archive(args.bundle, meta)
    pages = {pf.lc.page_url(i): files[f"{i}.json"] for i in OFFSETS}

    def result(region, plan, stamp):
        receipt = {
            "schemaVersion": 2,
            "artifactId": artifact,
            "archiveDigest": meta["digest"],
            "workflowHeadSHA": run["head_sha"],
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
        admitted_at = pf.datetime.now(pf.UTC)
        _, plans = pf._replay_at(
            files["manifest.json"], expected, pages, context, admitted_at
        )
        stamp = admitted_at.isoformat().replace("+00:00", "Z")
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
    require(
        isinstance(proofs, dict) and set(proofs) == {key(r) for r in pf.REGIONS},
        "Unexpected admission outputs",
    )
    for region in pf.REGIONS:
        actual = _read_set(
            args.results / region, ["preflight.json", "region-plan.json"]
        )
        raw = actual["preflight.json"]
        require(digest(raw) == proofs.get(key(region)), "Mixed or missing admission")
        stamp = json.loads(raw)["admittedAt"]
        admitted = pf.datetime.fromisoformat(stamp)
        require(admitted <= pf.datetime.now(pf.UTC), "Future admission")
        pf._utc(stamp, admitted)
        _, plans = pf._replay_at(
            files["manifest.json"], expected, pages, context, admitted
        )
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
