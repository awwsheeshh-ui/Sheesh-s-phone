#!/usr/bin/env bash
# Renders the Sheesh's Phone launcher icons and splash screens from the master
# logo (web/assets/sheesh-phone-logo.png). Requires ImageMagick 6 (`convert`).
#
#   bash scripts/make-phone-icons.sh
#
set -euo pipefail
cd "$(dirname "$0")/.."

SRC="web/assets/sheesh-phone-logo.png"
RES="android/app/src/main/res"
CREAM="#e9dfd0"
BG="#11131b"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

[ -f "$SRC" ] || { echo "missing $SRC" >&2; exit 1; }

# Master square copy, then fade the artwork's edges into black so the tile has
# no visible square seam against the black launcher background.
convert "$SRC" -resize 768x768^ -gravity center -extent 768x768 "$WORK/base.png"
convert -size 768x768 radial-gradient:white-black -level 0%,62% "$WORK/vignette.png"
convert "$WORK/base.png" "$WORK/vignette.png" -compose Multiply -composite "$WORK/blend.png"

mask_rounded() { # mask_rounded <out> <size> <radius-pct>
  local r=$(( $2 * $3 / 100 ))
  convert -size "$2x$2" xc:black -fill white \
    -draw "roundrectangle 0,0,$(($2 - 1)),$(($2 - 1)),$r,$r" "$1"
}
mask_circle() { # mask_circle <out> <size>
  local h=$(( $2 / 2 ))
  convert -size "$2x$2" xc:black -fill white \
    -draw "circle $h,$h $h,0" -fill white \
    -draw "circle $h,$h $(( $2 - 1 )),$h" "$1"
}

# --- legacy + round launcher icons -----------------------------------------
for entry in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  d="${entry%%:*}"; size="${entry##*:}"
  mask_rounded "$WORK/mask.png" "$size" 22
  convert "$WORK/blend.png" -resize "${size}x${size}" \
    "$WORK/mask.png" -alpha off -compose CopyOpacity -composite \
    -colorspace sRGB "$RES/mipmap-$d/ic_launcher.png"
  mask_circle "$WORK/mask.png" "$size"
  convert "$WORK/blend.png" -resize "${size}x${size}" \
    "$WORK/mask.png" -alpha off -compose CopyOpacity -composite \
    -colorspace sRGB "$RES/mipmap-$d/ic_launcher_round.png"
done

# --- adaptive icon foreground (glyph kept inside the 72dp safe zone) --------
for entry in mdpi:108 hdpi:162 xhdpi:216 xxhdpi:324 xxxhdpi:432; do
  d="${entry%%:*}"; size="${entry##*:}"
  inner=$(( size * 72 / 100 ))
  convert -size "${size}x${size}" xc:black \
    \( "$WORK/blend.png" -resize "${inner}x${inner}" \) -gravity center -composite \
    -colorspace sRGB -type TrueColor "$RES/mipmap-$d/ic_launcher_foreground.png"
done

# --- splash screens ---------------------------------------------------------
splash() { # splash <out> <w> <h>
  local out="$1" w="$2" h="$3"
  local short=$(( w < h ? w : h ))
  local tile=$(( short * 33 / 100 ))
  local radius=$(( tile * 18 / 100 ))
  local x=$(( (w - tile) / 2 )) y=$(( (h - tile) / 2 ))
  mask_rounded "$WORK/frame.png" "$tile" 18
  convert "$WORK/frame.png" -negate "$WORK/frame-inv.png"
  convert "$WORK/blend.png" -gravity center -crop 86%x86%+0+0 +repage \
    -resize "${tile}x${tile}" \
    "$WORK/frame.png" -alpha off -compose CopyOpacity -composite "$WORK/tile.png"
  # soft cream glow behind the tile
  convert -size "${tile}x${tile}" xc:none -stroke "$CREAM" -strokewidth 2 -fill none \
    -draw "roundrectangle 1,1,$((tile - 2)),$((tile - 2)),$radius,$radius" \
    -channel RGBA -blur "0x$((tile / 12))" "$WORK/glow.png"
  convert -size "${w}x${h}" "xc:$BG" \
    "$WORK/glow.png" -geometry "+${x}+${y}" -composite \
    "$WORK/tile.png" -geometry "+${x}+${y}" -composite \
    -size "${w}x${h}" xc:none -stroke "$CREAM" -strokewidth 2 -fill none \
    -draw "roundrectangle $x,$y,$((x + tile - 2)),$((y + tile - 2)),$radius,$radius" \
    -compose over -composite \
    -colorspace sRGB "$out"
}

splash "$RES/drawable/splash.png" 320 320
for entry in mdpi:240:360 hdpi:320:480 xhdpi:480:720 xxhdpi:640:960 xxxhdpi:800:1200; do
  d="${entry%%:*}"; rest="${entry#*:}"; w="${rest%%:*}"; h="${rest##*:}"
  splash "$RES/drawable-port-$d/splash.png" "$w" "$h"
  splash "$RES/drawable-land-$d/splash.png" "$h" "$w"
done

echo "icons and splashes rendered from $SRC"
