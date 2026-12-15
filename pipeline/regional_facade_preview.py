"""Texture the vertical faces of a copy of a regional building GLB."""
from io import BytesIO
import json
import struct

import numpy as np
from PIL import Image, ImageDraw

from regional_world import glb_json, require


def swatch(material, style):
    """Tileable, neutral sRGB modulation for one estimated bay and storey."""
    image = Image.new("RGB", (128, 128), "white")
    draw = ImageDraw.Draw(image)
    if material in ("brick", "stone"):
        step = 4 if material == "brick" else 16
        for y in range(0, 128, step):
            draw.line((0, y, 127, y), fill="#cecec9")
            for x in range((y//step % 2)*step, 128, step*2):
                draw.line((x, y, x, y+step), fill="#dededa")
    elif material == "concrete":
        draw.line((0, 0, 127, 0), fill="#b0b0ae", width=2)
    left = {"house": 36, "block": 27, "tower": 18}[style]
    right = 128-left
    draw.rectangle((left-3, 23, right+3, 94), fill="#aaa9a5")
    draw.rectangle((left, 26, right, 91), fill="#374454")
    for y in range(30, 88):
        value = 124 - (y-30)
        draw.line((left+4, y, right-4, y), fill=(value-20, value, value+22))
    draw.rectangle((62, 29, 65, 88), fill="#dededa")
    draw.rectangle((left-5, 93, right+5, 97), fill="#d6d5d0")
    draw.line((left-4, 98, right+4, 98), fill="#989792", width=2)
    stream = BytesIO()
    image.save(stream, format="PNG")
    return stream.getvalue()


def texture(source, meshes, rows):
    doc = glb_json(source)
    require("images" not in doc and "textures" not in doc, "Expected plain urban GLB")
    size = struct.unpack_from("<I", source, 12)[0]
    payload = bytearray(source[28+size:])
    textures = {}

    def append(raw):
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(payload), "byteLength": len(raw)})
        payload.extend(raw)
        payload.extend(bytes(-len(raw) % 4))
        return len(doc["bufferViews"])-1

    def accessor(array, component, kind, count):
        view = append(array.tobytes())
        doc["accessors"].append({"bufferView": view, "componentType": component, "type": kind, "count": count})
        return len(doc["accessors"])-1

    for node in doc["nodes"]:
        bid = node["name"]
        vertices, faces = meshes[bid]
        row = rows[bid]
        triangles = vertices[faces]
        normals = np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
        wall = np.abs(normals[:, 1]) < .1*np.linalg.norm(normals, axis=1)
        if not wall.any():
            continue
        key = row["material"], row["style"]
        if key not in textures:
            textures[key] = len(textures)
            doc.setdefault("images", []).append({"bufferView": append(swatch(*key)), "mimeType": "image/png"})
            doc.setdefault("textures", []).append({"source": textures[key]})
        # The regional writer gives each planar face its own vertices. Project
        # along the dominant horizontal axis to avoid stretching at corners.
        local = vertices - vertices.min(axis=0)
        uv = np.zeros((len(vertices), 2), dtype="<f4")
        along_x = np.abs(normals[:, 2]) >= np.abs(normals[:, 0])
        for mask, axis in ((along_x, 0), (~along_x, 2)):
            ids = faces[wall & mask].ravel()
            uv[ids, 0] = local[ids, axis] / 3.2
        uv[:, 1] = -local[:, 1] * row["floors"] / local[:, 1].max()
        primitives = doc["meshes"][node["mesh"]]["primitives"]
        original = primitives.pop()
        if not wall.all():
            other = faces[~wall]
            primitives.append({**original, "indices": accessor(other, 5125, "SCALAR", other.size)})
        attrs = {**original["attributes"], "TEXCOORD_0": accessor(uv, 5126, "VEC2", len(uv))}
        rgb = [c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4 for c in row["colorSRGB"]]
        material = {"baseColorFactor": rgb+[1.], "metallicFactor": 0., "roughnessFactor": .85,
                    "baseColorTexture": {"index": textures[key]}}
        primitives.append({"attributes": attrs, "material": len(doc["materials"]),
                           "indices": accessor(faces[wall], 5125, "SCALAR", faces[wall].size)})
        doc["materials"].append({"doubleSided": True, "pbrMetallicRoughness": material})
    doc["buffers"][0]["byteLength"] = len(payload)
    header = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    return (struct.pack("<4sIIII", b"glTF", 2, 28+len(header)+len(payload), len(header), 0x4e4f534a)
            + header + struct.pack("<I4s", len(payload), b"BIN\0") + payload)
