"""Offline, CPU-only Grounding DINO inference. Network access only in the explicit setup command."""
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

MODEL = "IDEA-Research/grounding-dino-tiny"
REVISION = "a2bb814dd30d776dcf7e30523b00659f4f141c71"
FILES = {
    "model.safetensors": "1a2412ef99bd74bcd3c2a246fa1e48581f8889a1300c9051974741314fc042f3",
    "added_tokens.json": "909e96cb32d92ce728a01bc99850cbba26196d74115c17ebeb019275412588f2",
    "config.json": "eec82c5ab66e16df12a9a212e68ac011779927c2536cf9078658e35d85f0c67a",
    "preprocessor_config.json": "8454179ba95e2ad22947835aad7b45862a601fc0055ab88bf1ee70892d3aea60",
    "special_tokens_map.json": "b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3",
    "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
    "tokenizer_config.json": "d40ab645b68211910b9170d22433d43186a6ec8ee6fd10ba170524b25bf4fb56",
    "vocab.txt": "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
}
PROMPTS = {"window":"window", "door":"door", "balcony":"balcony", "shopfront":"storefront",
           "condenser":"air conditioner"}
THRESHOLD = .28
# The #83 shutter elicited a .606 condenser score. Keep a stricter pilot gate for this class.
MIN_SCORE = {kind: .65 if kind == 'condenser' else THRESHOLD for kind in PROMPTS}


def verify_model(folder):
    for name, expected in FILES.items():
        with (folder/name).open("rb") as stream:
            require(hashlib.file_digest(stream, "sha256").hexdigest() == expected, f"Invalid model file {name}")


def install(folder):
    require(not folder.exists(), "Choose an unused model directory")
    folder.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder.parent) as tmp:
        staged = Path(tmp)/"model"
        staged.mkdir()
        def fetch(name):
            url = f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}"
            with urlopen(url, timeout=180) as src, (staged/name).open("xb") as dst:
                shutil.copyfileobj(src, dst)
        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(fetch, FILES))
        verify_model(staged)
        staged.rename(folder)


class Detector:
    def __init__(self, folder, threads=3):
        import torch
        from transformers import GroundingDinoForObjectDetection, GroundingDinoProcessor
        verify_model(folder)
        torch.set_num_threads(threads)
        self.proc = GroundingDinoProcessor.from_pretrained(folder, local_files_only=True, use_fast=False)
        self.model = GroundingDinoForObjectDetection.from_pretrained(
            folder, local_files_only=True, use_safetensors=True).eval()
        self.text = " . ".join(PROMPTS.values())+" ."
        # Pool only the tokens belonging to each phrase. Punctuation and padding
        # must never be classified as an object.
        tokens = self.proc.tokenizer(self.text)["input_ids"]
        self.columns = {}
        start = 1  # skip the leading classification token
        for kind, phrase in PROMPTS.items():
            ids = self.proc.tokenizer(phrase, add_special_tokens=False)["input_ids"]
            stop = start+len(ids)
            require(tokens[start:stop] == ids and tokens[stop] == self.proc.tokenizer.convert_tokens_to_ids("."),
                    "Unrecognized model prompt")
            self.columns[kind] = list(range(start,stop))
            start = stop+1

    def __call__(self, image):
        import torch
        h,w = image.shape[:2]
        inputs = self.proc(images=Image.fromarray(image), text=self.text, return_tensors="pt",
                           size={"shortest_edge":640, "longest_edge":960})
        with torch.inference_mode():
            out = self.model(**inputs)
        scores = out.logits[0].sigmoid().numpy()
        boxes = out.pred_boxes[0].numpy()*[w,h,w,h]
        pooled = np.column_stack([scores[:,cols].mean(1) for cols in self.columns.values()])
        result = []
        for idx in np.flatnonzero(pooled.max(1) >= THRESHOLD):
            label = pooled[idx].argmax()
            kind = list(self.columns)[label]
            if pooled[idx,label] < MIN_SCORE[kind]:
                continue
            cx,cy,bw,bh = boxes[idx]
            if min(bw,bh) < 9 or min(cx-bw/2,cy-bh/2,w-cx-bw/2,h-cy-bh/2) < 1:
                continue
            result.append((kind, float(pooled[idx,label]),
                           (cx-bw/2,cy-bh/2,cx+bw/2,cy+bh/2)))
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install", type=Path, required=True)
    install(parser.parse_args().install)
