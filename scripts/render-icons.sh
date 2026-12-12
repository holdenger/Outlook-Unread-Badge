#!/usr/bin/env bash
# Requires rsvg-convert (librsvg).
set -euo pipefail
cd "$(dirname "$0")/.."
for size in 16 32 48 64 96 300 512; do
  rsvg-convert -w "$size" -h "$size" artwork/unread-badge.svg -o "icons/unread-badge-$size.png"
done
# Leave extra transparent padding for the Chrome Web Store icon.
rsvg-convert -w 102 -h 102 --page-width 128 --page-height 128 --left 13 --top 18 \
  artwork/unread-badge.svg -o icons/unread-badge-128.png
