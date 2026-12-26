"""Store and independently verify a checkpoint and survey as an unpublished GitHub release."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from time import sleep
import zipfile

from regional_archive import hash_file
from regional_campaign import atomic
from regional_campaign_check import inspect
from regional_campaign_history import evidence
from regional_expansion_campaign import verify_history
from regional_world import digest, encoded, read, require

CHUNK = 1024**3
MANIFEST = "checkpoint.json"


def validate(folder, certificate):
    checkpoint = folder/"checkpoint"
    receipt = read(checkpoint/"certificate.json")
    verify_history(read(checkpoint/"plan.json"), receipt)
    require(receipt["revision"] == certificate and receipt["complete"], "Expected complete certified checkpoint")
    history = folder/"history"
    prior = evidence(history, certificate, read(checkpoint/"observations.json"))
    manifest = read(history/"integration.json")
    require(digest(encoded({k: v for k, v in prior.items() if k != "revision"})) == prior["revision"]
            and receipt["worldRevision"] == prior["worldRevision"], "Unexpected survey revision")
    return receipt, manifest["revision"]


def pack(folder, out, certificate, size=CHUNK):
    receipt, integration = validate(folder, certificate)
    files = {"checkpoint/"+name: sha for name, sha in receipt["files"].items()}
    for name in ("checkpoint/certificate.json", "history/integration.json", "history/observations.json"):
        files[name] = hash_file(folder/name)
    out.mkdir()
    with tempfile.TemporaryFile(dir=out) as stream:
        with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as z:
            for name, sha in sorted(files.items()):
                path = folder/name
                require(path.resolve().is_relative_to(folder.resolve()) and not path.is_symlink()
                        and hash_file(path) == sha, "Invalid source file")
                info = zipfile.ZipInfo(name)
                if not name.endswith(".zip"):
                    info.compress_type = zipfile.ZIP_DEFLATED
                with path.open("rb") as src, z.open(info, "w", force_zip64=True) as dst:
                    shutil.copyfileobj(src, dst)
        stream.seek(0)
        parts = []
        while True:
            block = stream.read(min(size, 1024**2))
            if not block:
                break
            part = out/f"checkpoint-{len(parts):04d}.part"
            with part.open("wb") as dst:
                while block:
                    dst.write(block)
                    if dst.tell() >= size:
                        break
                    block = stream.read(min(size-dst.tell(), 1024**2))
            parts.append(dict(name=part.name, bytes=part.stat().st_size, sha256=hash_file(part)))
    result = dict(schemaVersion=1, certificate=certificate, integration=integration, parts=parts)
    atomic(out/MANIFEST, result)
    return result


def unpack(folder, target, certificate):
    manifest = read(folder/MANIFEST)
    require(manifest["schemaVersion"] == 1 and manifest["certificate"] == certificate
            and manifest["parts"], "Wrong backup manifest")
    with tempfile.TemporaryFile(dir=target.parent) as stream:
        for i, part in enumerate(manifest["parts"]):
            path = folder/f"checkpoint-{i:04d}.part"
            require(part["name"] == path.name and part["bytes"] == path.stat().st_size <= CHUNK
                    and hash_file(path) == part["sha256"], "Damaged backup part")
            with path.open("rb") as src:
                shutil.copyfileobj(src, stream)
        with zipfile.ZipFile(stream) as z:
            target.mkdir()
            for member in z.infolist():
                name = member.filename
                require(name.startswith(("checkpoint/", "history/")) and ".." not in name.split("/")
                        and not member.is_dir(), "Unexpected backup path")
                path = target/name
                path.parent.mkdir(parents=True, exist_ok=True)
                with z.open(member) as src, path.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
    _, revision = validate(target, certificate)
    require(revision == manifest["integration"], "Different integration evidence")
    return manifest


def release(tag):
    rows = subprocess.check_output(["gh", "api", "--paginate", "repos/{owner}/{repo}/releases?per_page=100",
                                    "--jq", ".[] | @json"], text=True)
    found = [row for row in map(json.loads, rows.splitlines()) if row["tag_name"] == tag]
    require(len(found) <= 1 and all(row["draft"] for row in found), "Ambiguous or published release")
    return found[0] if found else None


def wait_for_draft(tag, files):
    for delay in (1, 2, 4, 8, 16):
        sleep(delay)
        row = release(tag)
        if row and files <= {asset["name"] for asset in row["assets"] if asset["state"] == "uploaded"}:
            return row
    raise ValueError("Draft or uploaded assets not visible yet. Retry the same source key.")


def backup(mode, source, certificate, workspace):
    require(re.fullmatch("[0-9a-f]{64}", certificate) and re.fullmatch("[0-9]+", source), "Invalid backup key")
    tag = f"territory-{source}-{certificate}"
    row = release(tag)
    if mode == "backup":
        parts = workspace/"parts"
        local = pack(workspace, parts, certificate)
        if not row:
            subprocess.run(["gh", "release", "create", tag, "--draft", "--target", os.environ["GITHUB_SHA"],
                            "--title", f"Territorial checkpoint {source} · {certificate[:12]}",
                            "--notes", f"Recovery only. Keep unpublished. Source run {source}. Certificate {certificate}."],
                           check=True)
            row = wait_for_draft(tag, set())
        existing = {item["name"]: item for item in row["assets"]}
        for name in [p["name"] for p in local["parts"]] + [MANIFEST]:
            if name not in existing:
                subprocess.run(["gh", "release", "upload", tag, str(parts/name)], check=True)
        row = wait_for_draft(tag, {p["name"] for p in local["parts"]} | {MANIFEST})
    require(row, "Backup draft unavailable")
    download = workspace/"download"
    download.mkdir()
    for asset in row["assets"]:
        name = asset["name"]
        require(name == MANIFEST or re.fullmatch(r"checkpoint-[0-9]{4}\.part", name), "Unknown backup asset")
        with (download/name).open("xb") as dst:
            subprocess.run(["gh", "api", "-H", "Accept: application/octet-stream",
                            f"repos/{{owner}}/{{repo}}/releases/assets/{asset['id']}"], stdout=dst, check=True)
    target = workspace/"restored"
    manifest = unpack(download, target, certificate)
    if mode == "backup":
        require(manifest == local, "A different snapshot already exists for that key")
    inspect(target/"checkpoint", certificate, workspace/"verified")
    atomic(workspace/"verified"/MANIFEST, manifest)
    print(f"Verified {tag} with {len(manifest['parts'])} parts and integration {manifest['integration']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["backup", "restore-backup"])
    parser.add_argument("source")
    parser.add_argument("certificate")
    parser.add_argument("workspace", type=Path)
    args = parser.parse_args()
    args.workspace.mkdir(exist_ok=True)
    backup(args.mode, args.source, args.certificate, args.workspace)
