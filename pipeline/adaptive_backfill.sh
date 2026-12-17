#!/usr/bin/env bash
set -euo pipefail
python pipeline/regional_adaptive_backfill.py "$@" --world data/world --revision "$REVISION" \
  --seed data/seed --prior data/prior/observations.json --archives data/archives \
  --cache data/cache --receipt data/receipt.json --out "${OUT:-data/out}"
