# T-nav: U of T campus walk

A 3D walking map of the University of Toronto's St. George, Mississauga and Scarborough campuses, inspired by
[ThruLoo](https://github.com/DylanRolfe/ThruLoo) for Waterloo. No code or data from ThruLoo is used.
Independent project, not affiliated with or endorsed by the University of Toronto.

## Run it

It is a static site with no build step. Any web server works:

    python3 -m http.server 8000

Then open http://localhost:8000. To host it, upload the folder to GitHub Pages, Netlify or similar.
Live location needs HTTPS (or localhost).

## What it does

- Three campuses. The site opens on the one you are standing on, or the last one you looked at
- Search by code (`BA`), name, nickname (`con hall`), address or room (`SS 2117`)
- Starts empty. If the browser shares a location on campus, it becomes the start; it stays on the device
  and is left out of shared links
- Three route types: shortest, more indoors, fewest steps
- **Show me** flies the route; **Walk it** lets you walk it (WASD, Shift, or a touch joystick)
- **Drop the walker** anywhere: drag the yellow person on the map, or pick up the figure in walk view.
  The toolbar button does the same, or tap it and then tap a spot
- **Speed** slider in walk view, 5 to 216 km/h; Shift goes faster still
- **Indoor links** shows tunnels, bridges and covered passages
- Shareable links: `#route-BA-to-SS-room-2117`, `#route-WB-to-MS-covered`, `#UC`,
  `#utm`, `#utsc-route-IC-to-MW`.
  Only **Copy link** makes them; the address bar stays clean, so a reload starts empty
- Keys: `/` search, `M` map or walk, `T` indoor links, `[` `]` walking speed, `Space` pause, `Esc` back

## Known limits

- Indoor data is thin. There are no floor plans. Corridors are mapped in a few buildings only (mainly
  Medical Sciences, McLennan and Bahen, and the Science, Humanities and Bladen wings at Scarborough), and floors are not told apart. Six links come from
  OpenStreetMap; nine are marked `unconfirmed` in `data/overrides.json` and warned about in the app.
  Check them on foot, then change `source`, or delete them.
- 51 of 151 coded buildings at St. George and 2 of 15 at Mississauga have no mapped door. Their routes end at the nearest path, and the app says so.
- "Fewest steps" avoids mapped stairs only. It knows nothing about ramps, slopes, lifts or automatic doors,
  so it is not an accessibility guarantee.
- Building codes come from a 2017 list; corrections are in `data/overrides.json`.
- Heights missing from the source are estimated from floor counts or footprint. The ground is flat,
  which matters most at Scarborough and Mississauga, where the valleys are steep.
- Woods are mapped as areas. The trees inside them at Mississauga and Scarborough are scattered by the bake script.
- Floor hints ("likely on floor 2") are guessed from the room number.
- Time is distance at 1.35 m/s plus 8 seconds per street crossing.

## Rebuild the data

    pip install pyarrow shapely requests
    bash scripts/fetch_all.sh        # raw layers for all campuses, about 60 MB; or name one: stg, utm, utsc
    python3 scripts/bake.py utm      # writes data/utm.json; same for stg and utsc
    node --test                      # routing, search and collision checks

## Map styles

2D, 3D and Realistic. The first two are drawn from the campus data and need nothing else. Realistic streams
Google's Photorealistic 3D Tiles through Cesium ion and needs a token:

1. Make a free [Cesium ion](https://ion.cesium.com/signup/) account and add "Google Photorealistic 3D Tiles" from the Asset Depot.
2. Make an access token with only `assets:read`, and limit its allowed URLs to the address of the site. Visitors can see
   this token, so the limit matters.
3. Put it in `data/realistic.json` as `cesiumToken`.

The free plan is for non-commercial use and has a monthly allowance, so the site never opens Realistic by itself.
`scripts/fetch_hills.py` bakes the height grids it uses, and `scripts/vendor_tiles.sh` rebuilds the tile loader.

Campus areas, starting views and suggested searches are in `data/campuses.json`.

## Credits

- Heights: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/). Tile loader: [3d-tiles-renderer](https://github.com/NASA-AMMOS/3DTilesRendererJS) (Apache-2.0), with Google's Draco decoder (Apache-2.0).
- Map data © OpenStreetMap contributors (ODbL), directly and via [Overture Maps](https://overturemaps.org) release 2026-12-16
- Building codes: [cobalt-uoft/datasets](https://github.com/cobalt-uoft/datasets)
- [three.js](https://threejs.org) (MIT) and the Overpass typeface (OFL), both bundled
