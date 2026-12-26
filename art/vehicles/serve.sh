#!/bin/sh
# Serve a self-contained review without exposing the repository.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -f "$out"/*.glb "$out"/*.png "$out"/*.jpg "$out"/index.html "$out"/viewer.js "$out"/studio.hdr; rmdir "$out"' EXIT
cp ./*.glb index.html "$out"
ta=../technical/rivera
tex=../../web/public/textures
cp "$ta"/trees/tree-*-1.glb "$ta"/trees/bark.png "$ta"/trees/sprays.png "$out"
cp "$ta"/books-1.glb "$ta"/coffee-1.glb "$ta"/paint.png "$ta"/surface.png "$out"
cp "$tex"/asphalt_02_diff_1k.jpg "$tex"/asphalt_02_nor_1k.jpg "$tex"/concrete_tiles_diff_1k.jpg "$out"
cp "$tex"/quarry_01_1k.hdr "$out/studio.hdr"
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild viewer.js --bundle --format=esm --minify --outfile="$out/viewer.js"
python3 -m http.server "${PORT:-8766}" --bind 127.0.0.1 --directory "$out"
