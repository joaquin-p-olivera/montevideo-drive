#!/bin/sh
# Rectify two facade samples from the 1920x1080 Verdi survey. Run from web/.
set -eu
photo="${1:?Supply Mapillary frame 948623405680440.jpg}"
test "$(identify -format '%wx%h' "$photo")" = 1920x1080
out=public/textures/rivera
convert "$photo" -define distort:viewport=1024x96+0+0 -distort Perspective \
 '493,185 0,0 1604,288 1023,0 1604,371 1023,95 493,298 0,95' \
 +repage -quality 94 "$out/verdi-band.jpg"
convert "$photo" -define distort:viewport=256x48+0+0 -distort Perspective \
 '1306,689 0,0 1590,687 255,0 1590,719 255,47 1306,737 0,47' \
 +repage -colorspace gray -quality 96 "$out/verdi-stone.jpg"
# Optional reverse view along Verdi. Exclude the pole and parked vehicles.
if [ "$#" -ge 2 ]; then
  test "$(identify -format '%wx%h' "$2")" = 2048x1536
  convert "$2" -define distort:viewport=160x256+0+0 -distort Perspective \
    '116,632 0,0 246,675 159,0 246,877 159,255 116,909 0,255' \
    +repage -quality 94 "$out/verdi-window.jpg"
  convert "$2" -define distort:viewport=96x288+0+0 -distort Perspective \
    '1779,551 0,0 1895,542 95,0 1895,872 95,287 1789,861 0,287' \
    +repage -quality 94 "$out/verdi-sign.jpg"
fi
