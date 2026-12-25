"""Keep approved walls on a clipped base when the complete near layer cannot fit."""
import struct

from regional_reconstruction_delivery import rebuild
from regional_reconstruction_mesh import facades
from regional_reconstruction_shell import cut_shell
from regional_world import digest, glb_json, require


def wall_attributes(blob, ranges, keys):
    """Compare exact indexed vertex attributes by material, independent of batching."""
    doc = glb_json(blob)
    data = memoryview(blob)[28+struct.unpack_from("<I", blob, 12)[0]:]
    primitives = doc["meshes"][0]["primitives"]

    def view(index):
        item = doc["bufferViews"][index]
        start = item.get("byteOffset", 0)
        return data[start:start+item["byteLength"]]

    result = {}
    for key in keys:
        for row in ranges[key]:
            primitive = primitives[row["primitive"]]
            mat = doc["materials"][primitive["material"]]
            name = mat["name"]
            first, count = row["firstTriangle"], row["count"]
            # The PBR exporter emits one four-vertex quad per two triangles.
            require(first % 2 == count % 2 == 0, "Invalid quad range")
            for field, index in primitive["attributes"].items():
                accessor = doc["accessors"][index]
                buf = view(accessor["bufferView"])
                stride, rem = divmod(len(buf), accessor["count"])
                require(not rem and 2*(first+count) <= accessor["count"], "Invalid attribute span")
                span = buf[2*first*stride:2*(first+count)*stride]
                result[(key, name, field)] = digest(span)
            pbr = mat["pbrMetallicRoughness"]
            for field in ("baseColorTexture", "metallicRoughnessTexture", "normalTexture"):
                ref = (mat if field == "normalTexture" else pbr)[field]["index"]
                image = doc["images"][doc["textures"][ref]["source"]]
                result[(key, name, field)] = digest(view(image["bufferView"]))
    return result


def reduce_layer(folder, walls, patch, buildings, members):
    """Generate into the temporary stream output. Leave the reviewed near map intact."""
    original = folder/"near.glb"
    rebuild(walls, patch, original)
    keys = {edit["id"] for edit in patch["walls"]}
    selected = [w for w in walls if w["wallId"] in keys]
    blob, _, ranges = facades(selected)
    require(set(ranges) == keys and wall_attributes(blob, ranges, keys) ==
            wall_attributes(original.read_bytes(), patch["ranges"], keys), "Changed approved wall")
    original.write_bytes(blob)
    cut_shell(buildings.read_bytes(), selected, folder/"shell.glb")
    for entry in members:
        if entry["name"] in ("near.glb", "shell.glb"):
            data = (folder/entry["name"]).read_bytes()
            entry.update(sha256=digest(data), bytes=len(data))
