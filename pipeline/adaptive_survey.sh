#!/usr/bin/env bash
set -euo pipefail
python pipeline/regional_adaptive.py "$@" --world data/world --revision "$REVISION" \
  --index data/seed/index --observations data/prior/observations.json \
  --state data/state --cache data/cache --out "${OUT:-data/out}" \
  --first "$FIRST" --count "$COUNT" --limit "$LIMIT" --pages "$PAGES" --ai-frames "$FRAMES"
