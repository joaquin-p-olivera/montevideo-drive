"""Deliver changed integration files and restore a complete, verified directory."""
import argparse
import logging
from pathlib import Path
import shutil
import tempfile

from regional_archive import hash_file
from regional_campaign import atomic, seal
from regional_campaign_quality import verify
from regional_world import read, require


def manifest(folder):
    data = read(folder/"integration.json")
    require(data["kind"] == "regional-integration" and data["schemaVersion"] == 1
            and data == seal({k: v for k, v in data.items() if k != "revision"}), "Invalid integration")
    for name in data["files"]:
        path = Path(name)
        require(name and name not in (".", "integration.json") and not path.is_absolute()
                and ".." not in path.parts and path.as_posix() == name, "Unsafe integration path")
    return data


def changes(before, after):
    old, new = before["files"], after["files"]
    return seal(dict(kind="regional-integration-delta", schemaVersion=1,
                     source=before["revision"], target=after["revision"],
                     added=sorted(new.keys()-old.keys()), removed=sorted(old.keys()-new.keys()),
                     changed=sorted(k for k in new.keys() & old.keys() if old[k] != new[k]),
                     reused=sum(old.get(k) == v for k, v in new.items())))


def pack(base, target, out):
    """Only the source manifest is needed on the producer."""
    before, after = manifest(base), manifest(target)
    delta = changes(before, after)
    require(not out.exists() and not any(p.is_symlink() for p in target.rglob("*")),
            "Unsafe destination or integration")
    with tempfile.TemporaryDirectory(dir=out.parent) as scratch:
        folder = Path(scratch)/"delta"
        (folder/"files").mkdir(parents=True)
        atomic(folder/"delta.json", delta)
        shutil.copyfile(target/"integration.json", folder/"integration.json")
        for name in delta["added"]+delta["changed"]:
            path = folder/"files"/name
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(target/name, path)
            require(hash_file(path) == after["files"][name], "Damaged target file")
        folder.rename(out)
    return delta


def apply(base, patch, out, expected):
    """Never modify the previous integration, including when verification fails."""
    before, after = manifest(base), manifest(patch)
    delta = read(patch/"delta.json")
    require(delta == changes(before, after) and after["revision"] == expected, "Wrong source or target")
    require(not out.exists() and not any(p.is_symlink() for p in patch.rglob("*")), "Unsafe destination or patch")
    verify(base, before["revision"])
    updates = set(delta["added"]+delta["changed"])
    with tempfile.TemporaryDirectory(dir=out.parent) as scratch:
        folder = Path(scratch)/"integration"
        folder.mkdir()
        shutil.copyfile(patch/"integration.json", folder/"integration.json")
        for name in after["files"]:
            path = folder/name
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile((patch/"files" if name in updates else base)/name, path)
        verify(folder, expected)
        folder.rename(out)


def size(folder):
    return sum(p.stat().st_size for p in folder.rglob("*") if p.is_file())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("pack", "apply", "compare"))
    parser.add_argument("base", type=Path)
    parser.add_argument("input", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--revision", help="Approved target integration revision")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    if args.mode == "apply":
        apply(args.base, args.input, args.out, args.revision)
    else:
        delta = pack(args.base, args.input, args.out)
        stats = dict(fullBytes=size(args.input), deltaBytes=size(args.out), reused=delta["reused"],
                     **{k: len(delta[k]) for k in ("added", "removed", "changed")})
        logging.info("Integration delivery %s", stats)
        if args.mode == "compare":
            verify(args.input, delta["target"])
            with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
                apply(args.base, args.out, Path(tmp)/"restored", delta["target"])
            atomic(args.out.parent/"comparison.json", dict(stats, source=delta["source"], target=delta["target"]))
