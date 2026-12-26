# T-nav: St. George campus walk

A 3D walking map of the University of Toronto St. George campus, inspired by
[ThruLoo](https://github.com/DylanRolfe/ThruLoo) for Waterloo. No code or data from ThruLoo is used.
Independent project, not affiliated with or endorsed by the University of Toronto.

## Run it

It is a static site with no build step. Any web server works:

    python3 -m http.server 8000

Then open http://localhost:8000. To host it, upload the folder to GitHub Pages, Netlify or similar.
Live location needs HTTPS (or localhost).

## What it does

- Search by code (`BA`), name, nickname (`con hall`), address or room (`SS 2117`)
- Starts empty. If the browser shares a location on campus, it becomes the start; it stays on the device
  and is left out of shared links
- Three route types: shortest, more indoors, fewest steps
- **Show me** flies the route; **Walk it** lets you walk it (WASD, Shift, or a touch joystick)
- **Drop the walker** anywhere: drag the yellow person on the map, or pick up the figure in walk view.
  The toolbar button does the same, or tap it and then tap a spot
- **Speed** slider in walk view, 5 to 216 km/h; Shift goes faster still
- **Indoor links** shows tunnels, bridges and covered passages
- Shareable links: `#route-BA-to-SS-room-2117`, `#route-WB-to-MS-covered`, `#UC`.
  Only **Copy link** makes them; the address bar stays clean, so a reload starts empty
- Keys: `/` search, `M` map or walk, `T` indoor links, `[` `]` walking speed, `Space` pause, `Esc` back

## Known limits

- Indoor data is thin. There are no floor plans. Corridors are mapped in a few buildings only (mainly
  Medical Sciences, McLennan and Bahen), and floors are not told apart. Three links come from
  OpenStreetMap; six are marked `unconfirmed` in `data/overrides.json` and warned about in the app.
  Check them on foot, then change `source`, or delete them.
- 51 of 151 coded buildings have no mapped door. Their routes end at the nearest path, and the app says so.
- "Fewest steps" avoids mapped stairs only. It knows nothing about ramps, slopes, lifts or automatic doors,
  so it is not an accessibility guarantee.
- Building codes come from a 2017 list; corrections are in `data/overrides.json`.
- Heights missing from the source are estimated from floor counts or footprint. The ground is flat.
- Floor hints ("likely on floor 2") are guessed from the room number.
- Time is distance at 1.35 m/s plus 8 seconds per street crossing.

## Rebuild the data

    pip install pyarrow shapely requests
    bash scripts/fetch_all.sh        # raw layers, about 30 MB
    python3 scripts/bake.py          # writes data/campus.json
    node --test                      # routing, search and collision checks

## Credits

- Map data © OpenStreetMap contributors (ODbL), directly and via [Overture Maps](https://overturemaps.org) release 2026-12-16
- Building codes: [cobalt-uoft/datasets](https://github.com/cobalt-uoft/datasets)
- [three.js](https://threejs.org) (MIT) and the Overpass typeface (OFL), both bundled
