#!/bin/sh
# Serve a self-contained build without exposing the repository.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -f "$out"/*.glb "$out"/index.html "$out"/viewer.js "$out"/studio.hdr; rmdir "$out"' EXIT
cp ./*.glb index.html "$out"
cp ../../web/public/textures/quarry_01_1k.hdr "$out/studio.hdr"
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild viewer.js --bundle --format=esm --minify --outfile="$out/viewer.js"
python3 -m http.server 8766 --bind 127.0.0.1 --directory "$out"
