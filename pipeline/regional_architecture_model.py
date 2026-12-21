"""Offline zero-shot facade families using pinned CPU CLIP encoders."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen

import numpy as np
from PIL import Image

from regional_world import require

MODEL = "Xenova/clip-vit-base-patch32"
REVISION = "6b7c523703ae26e39be4b03774966f8571c7f523"
FILES = {
    "tokenizer.json": "f7f3b7af117d467b58374797691a6438d3e6b9e9cef800dfd5dced7f697a90cd",
    "onnx/text_model_quantized.onnx": "73baab855d406190da9faa498cfedf65f15cf309f4cc7385b7b032e6d08e5c3a",
    "onnx/vision_model_quantized.onnx": "583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299",
}
PROMPTS = {
    "ornamented": ("a historic building with ornamental plaster moldings above the windows",
                   "an ornate classical facade with decorative cornices and wrought iron"),
    "modern": ("a modern apartment building with repeated rectangular windows",
               "a minimalist concrete residential block with horizontal balconies"),
    "house": ("a small simple single story house with a door and barred windows",
              "a modest low rise house facing the sidewalk"),
    "industrial": ("an industrial warehouse with large metal shutters",
                   "a factory facade with large steel grid windows"),
    "shopfront": ("a street level storefront with signs and a glass display window",
                  "a retail shop entrance with commercial signage and an awning"),
    "obstructed": ("a street view blocked by a tree, a car or foliage",
                   "a blurry closeup of a blank wall or pavement"),
}
# Cosine gaps are ranking heuristics, never probabilities.
MIN_GAP = .012


def verify_weights(folder):
    for key, checksum in FILES.items():
        with (folder/Path(key).name).open("rb") as f:
            require(hashlib.file_digest(f, "sha256").hexdigest() == checksum, "Invalid CLIP model input")


def install(folder):
    require(not folder.exists(), "Choose a fresh model folder")
    folder.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder.parent) as temp:
        staged = Path(temp)/"clip"
        staged.mkdir()

        def fetch(key):
            url = f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{key}"
            with urlopen(url, timeout=180) as src, (staged/Path(key).name).open("xb") as dst:
                shutil.copyfileobj(src, dst)

        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(fetch, FILES))
        verify_weights(staged)
        staged.rename(folder)


def normalize(vector):
    length = np.linalg.norm(vector, axis=-1, keepdims=True)
    require(np.isfinite(length).all() and (length > 0).all(), "Invalid image or text embedding")
    return vector/length


def rank(scores):
    require(scores.keys() == PROMPTS.keys() and all(-1 <= x <= 1 for x in scores.values()), "Invalid scores")
    order = sorted(scores, key=lambda key: (-scores[key], key))
    gap = round(scores[order[0]]-scores[order[1]], 5)
    label = order[0] if order[0] != "obstructed" and gap >= MIN_GAP else None
    return dict(family=label, first=order[0], gap=gap, scores=scores)


class Classifier:
    def __init__(self, folder):
        import onnxruntime as ort
        from tokenizers import Tokenizer
        verify_weights(folder)
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2

        def session(name):
            return ort.InferenceSession(str(folder/(name+"_model_quantized.onnx")), options,
                                        providers=["CPUExecutionProvider"])

        encoder = session("text")
        tokenizer = Tokenizer.from_file(str(folder/"tokenizer.json"))
        vectors = []
        for phrases in PROMPTS.values():
            features = []
            for phrase in phrases:
                ids = tokenizer.encode("a street photograph of "+phrase).ids
                require(len(ids) <= 77 and ids[0] == 49406 and ids[-1] == 49407, "Invalid CLIP prompt")
                vector, = encoder.run(["text_embeds"], {"input_ids": np.array([ids], dtype=np.int64)})
                features.append(normalize(vector[0]))
            vectors.append(normalize(np.mean(features, axis=0)))
        self.text = np.stack(vectors)
        self.vision = session("vision")

    def __call__(self, rgb):
        # Preserve the entire rectified panel. A square center crop loses top floors.
        panel = Image.fromarray(rgb).convert("RGB")
        scale = 224/max(panel.size)
        panel = panel.resize(tuple(max(1, round(scale*d)) for d in panel.size), Image.Resampling.BICUBIC)
        square = Image.new("RGB", (224,224), (123,117,104))
        square.paste(panel, ((224-panel.width)//2, (224-panel.height)//2))
        pixels = np.asarray(square)/255.
        pixels = (pixels-[.48145466,.4578275,.40821073])/[.26862954,.26130258,.27577711]
        tensor = np.ascontiguousarray(pixels.transpose(2,0,1)[None], dtype=np.float32)
        image, = self.vision.run(["image_embeds"], {"pixel_values": tensor})
        scores = self.text @ normalize(image[0])
        return rank({k: round(float(v), 5) for k, v in zip(PROMPTS, scores)})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install", required=True, type=Path)
    install(parser.parse_args().install)
