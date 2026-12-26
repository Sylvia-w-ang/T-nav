#!/usr/bin/env bash
# Fetch every raw layer into raw/<campus>/ (needs: pip install pyarrow shapely requests)
# Usage: bash scripts/fetch_all.sh [stg utm utsc]
set -e; cd "$(dirname "$0")/.."; mkdir -p raw
curl -fsSL -o raw/cobalt.json https://raw.githubusercontent.com/cobalt-uoft/datasets/master/buildings.json
for c in ${@:-stg utm utsc}; do
  mkdir -p "raw/$c"
  for t in buildings/type=building buildings/type=building_part transportation/type=segment transportation/type=connector \
    base/type=land_use base/type=land base/type=water base/type=infrastructure places/type=place; do
    python3 scripts/fetch_overture.py "$t" "$c" "raw/$c/${t#*=}.geojson"
  done
  python3 scripts/fetch_osm.py "$c" "raw/$c"
done
