"""Verify KTX headers, URI references, preservation of fallback, and budgets."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from .encode import DOCS, HERE, ROOT, sources
from .pack import EXT, stage
from .select_maps import totals


def split(data):
    magic, version, size, length, tag = struct.unpack_from("<4sIII4s", data)
    assert (magic, version, size, tag) == (b"glTF", 2, len(data), b"JSON")
    return json.loads(data[20 : 20 + length]), data[20 + length :]


class CompressionTests(unittest.TestCase):
    def test_files(self):
        report = json.loads((DOCS / "metrics.json").read_text())
        rows = report["maps"]
        self.assertEqual(totals(rows), report["summary"])
        self.assertEqual(set(rows), {p.relative_to(ROOT).as_posix() for p in sources()})
        self.assertEqual(
            set(json.loads((HERE / "manifest.json").read_text())),
            {p for p, r in rows.items() if r["decision"] == "selected"},
        )
        for path, row in rows.items():
            with self.subTest(path=path):
                self.assertEqual((ROOT / path).stat().st_size, row["png"])
                ktx = (HERE / "maps" / path).with_suffix(".ktx2")
                if row["decision"] != "selected":
                    self.assertFalse(ktx.exists())
                    continue
                data = ktx.read_bytes()
                self.assertLess(len(data), row["png"])
                self.assertEqual(len(data), row["ktx2"])
                self.assertEqual(data[:12], b"\xabKTX 20\xbb\r\n\x1a\n")
                fmt, unit, w, h, depth, layers, faces, levels, scheme, dfd = (
                    struct.unpack_from("<10I", data, 12)
                )
                self.assertEqual((fmt, unit, depth, layers, faces), (0, 1, 0, 0, 1))
                with Image.open(ROOT / path) as image:
                    self.assertEqual((w, h), image.size)
                self.assertEqual(levels, max(w, h).bit_length())
                self.assertEqual(scheme, 1 if row["codec"] == "ETC1S" else 2)
                self.assertEqual(
                    data[dfd + 14], 2 if Path(path).stem in ("paint", "bark") else 1
                )
                for i in range(levels):
                    offset, n, _ = struct.unpack_from("<QQQ", data, 80 + i * 24)
                    self.assertGreater(n, 0)
                    self.assertLessEqual(offset + n, len(data))

    def test_fallback(self):
        seen = set()
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            stage(dest)
            for src in ROOT.rglob("*.glb"):
                out = dest / src.relative_to(ROOT)
                original, tail = split(src.read_bytes())
                doc, payload = split(out.read_bytes())
                self.assertEqual(tail, payload)
                self.assertNotIn(EXT, doc.get("extensionsRequired", []))
                self.assertEqual(doc["materials"], original["materials"])
                for tex, ref in zip(doc["textures"], original["textures"], strict=True):
                    self.assertEqual(tex["source"], ref["source"])
                    png = doc["images"][tex["source"]]["uri"]
                    self.assertEqual(
                        (src.parent / png).read_bytes(), (out.parent / png).read_bytes()
                    )
                    seen.add((src.parent / png).relative_to(ROOT).as_posix())
                    ktx = (out.parent / png).with_suffix(".ktx2")
                    ext = tex.get("extensions", {}).get(EXT)
                    self.assertEqual(ext is not None, ktx.is_file())
                    if ext:
                        self.assertIn(EXT, doc["extensionsUsed"])
                        self.assertEqual(
                            doc["images"][ext["source"]],
                            {"uri": ktx.name, "mimeType": "image/ktx2"},
                        )
            self.assertEqual(seen, {p.relative_to(ROOT).as_posix() for p in sources()})
            with self.assertRaises(ValueError):
                stage(dest)
        with self.assertRaises(ValueError):
            stage(ROOT)
