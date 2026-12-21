#!/usr/bin/env bash
set -euo pipefail
if [[ "$FIRST" == recover ]]; then
  FIRST=1
  set -- "$@" --recover-gaps
elif [[ "$FIRST" == next ]]; then
  FIRST=1
  set -- "$@" --continue-campaign
fi
python pipeline/regional_adaptive.py "$@" --world data/world --revision "$REVISION" \
  --index data/seed/index --observations data/prior/observations.json \
  --state data/state --cache data/cache --out "${OUT:-data/out}" \
  --first "$FIRST" --count "$COUNT" --limit "$LIMIT" --pages "$PAGES" --ai-frames "$FRAMES" --controls "${CONTROLS:-4}" \
  --partners "${PARTNERS:-4}"
