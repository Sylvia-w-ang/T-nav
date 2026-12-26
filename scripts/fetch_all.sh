#!/usr/bin/env bash
# Fetch every raw layer into raw/ (needs: pip install pyarrow shapely requests)
set -e; cd "$(dirname "$0")/.."; mkdir -p raw
curl -fsSL -o raw/cobalt.json https://raw.githubusercontent.com/cobalt-uoft/datasets/master/buildings.json
for t in buildings/type=building buildings/type=building_part transportation/type=segment transportation/type=connector \
  base/type=land_use base/type=land base/type=water base/type=infrastructure; do
  python3 scripts/fetch_overture.py "$t" "raw/${t#*=}.geojson"
done
python3 scripts/fetch_osm.py raw
