# T-nav: U of T campus navigation

A 3D walking map of the University of Toronto's three campuses: St. George, Mississauga and Scarborough.
Search for a building, get a walking route, then fly along it or walk it yourself.

**[Open the map](https://sylvia-w-ang.github.io/T-nav/)**. It runs in the browser on computers and phones, with nothing to install.

![Route from the Bahen Centre to Robarts Library and Hart House on the 3D map](docs/desktop.jpg)

> [!IMPORTANT]
> This is an independent project. It is not affiliated with or endorsed by the University of Toronto.
> Routes come from open map data and can be wrong or out of date. "Fewest steps" is not an accessibility guarantee.
> See [Known limits](#known-limits).

## Contents

- [Why I built it](#why-i-built-it)
- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Run it yourself](#run-it-yourself)
- [Update the data](#update-the-data)
- [Known limits](#known-limits)
- [Credits](#credits)

## Why I built it

The University of Waterloo has [ThruLoo](https://github.com/DylanRolfe/ThruLoo), a 3D map for finding your way around
campus. I wanted the same for U of T, on all three campuses. The goal is to let you see a walk before you take it:
which way to go, what the buildings look like, and where to get food or coffee nearby.

## What it does

<img src="docs/phone.jpg" alt="The same map on a phone" width="240" align="right">

**Plan a route**

- Search by building code (`BA`), name, nickname (`con hall`), address or room (`SS 2117`)
- Visit up to eight destinations in one trip, and drag them into another order
- Choose the shortest route, more indoors, or fewest steps
- Start from your current location when you are on campus
- Copy a link to share a route

**Explore**

- Switch between a 2D and a 3D map
- **Show me** flies along the route, and **Walk it** lets you walk it
- Drop the walker anywhere on campus and set the walking speed, from 5 to 216 km/h
- **Food** and **Coffee** list the nearest places by walking time, with opening hours and whether each is open now
- **Indoor links** shows tunnels, bridges and covered passages

**In an emergency**

- **Emergency** has buttons to call 911 and Campus Safety
- It lists the nearest AEDs (defibrillators), emergency phones and shelter points, the Campus Safety office, and hospital
  emergency departments near St. George
- AEDs show the floor and room to look for

<br clear="right">

<details>
<summary>Keyboard shortcuts</summary>

| Key | Action |
|---|---|
| `/` | Search |
| `M` | Switch between map and walk |
| `W` `A` `S` `D` | Walk (hold `Shift` to run) |
| `[` `]` | Walk slower or faster |
| `T` | Show or hide indoor links |
| `Space` | Pause or resume **Show me** |
| `Esc` | Go back |

</details>

<details>
<summary>Link formats</summary>

Add one of these to the end of the site's address. Links with no campus open St. George.

| Link | Opens |
|---|---|
| `#UC` | One building |
| `#route-BA-to-SS-room-2117` | A route to a room |
| `#route-BA-to-SS-to-RL` | A route with several stops |
| `#route-WB-to-MS-covered` | The "more indoors" route (`-stepfree` for fewest steps) |
| `#utm` | The Mississauga campus |
| `#utsc-route-IC-to-SW` | A route at Scarborough |

</details>

**Privacy:** your location stays on your device. It is never put in a shared link.

## How it works

T-nav is a static site in plain JavaScript. There is no server, account or build step.

1. **Collect.** Python scripts download buildings, paths, doors and places to eat from OpenStreetMap and Overture Maps.
2. **Bake.** `scripts/bake.py` combines them with building codes and hand corrections into one JSON file per campus.
3. **Route.** The browser turns the paths into a network and finds the best route with Dijkstra's algorithm. Each route
   type weighs paths differently: "more indoors" favours covered paths, and "fewest steps" uses stairs only when
   there is no other way.
4. **Draw.** [three.js](https://threejs.org) draws the campus in 2D or 3D from the same data.

Walking time is distance at 1.35 m/s, plus 8 seconds for each street crossing.

| Path | Contents |
|---|---|
| `js/main.js` | Interface and trip planning |
| `js/router.js` | Search, routes and directions |
| `js/scene.js`, `js/labels.js` | Drawing the map and its labels |
| `js/hours.js` | Opening hours |
| `js/controls.js` | Camera, walking and touch controls |
| `js/nearby.js` | Food, coffee and emergency places |
| `data/` | Campus data, settings and hand corrections |
| `scripts/` | Downloading and preparing the data |
| `test/` | Automated tests |

## Run it yourself

Any web server works:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. To host your own copy, upload the folder to GitHub Pages, Netlify or similar.
Live location needs HTTPS or localhost.

Run the tests with Node.js:

```bash
node --test
```

After changing anything in `js/`, `data/` or `style.css`, run the command below. It updates the version in the file
addresses, so browsers never mix old and new files.

```bash
node scripts/stamp.mjs
```

## Update the data

```bash
pip install pyarrow shapely requests
bash scripts/fetch_all.sh
for c in stg utm utsc; do python3 scripts/bake.py $c; done
node scripts/stamp.mjs
```

To do one campus, name it: `bash scripts/fetch_all.sh utm`, then `python3 scripts/bake.py utm`.

- `data/overrides.json` holds the corrections: building names, indoor links, and food and coffee places
- `data/hours.json` holds the opening hours of U of T's places, with their winter break dates
- `data/safety.json` holds the emergency numbers, AED lists and shelter points
- `data/campuses.json` holds each campus's area, starting view and suggested searches

To fix a path, door or café for everyone, edit it on [OpenStreetMap](https://www.openstreetmap.org), then update the data.

## Known limits

**Emergency places**

- Always call 911 first. This map is not an official safety tool, and an AED may have been moved or be behind a locked door.
- St. George has 19 AEDs on the map, mostly around the engineering and medical buildings. The campus has more.
- Scarborough's 10 AEDs come from a 2018 list. Mississauga's 75 come from the map its student emergency team keeps.
- Emergency phones come from OpenStreetMap, and some are probably missing.

**Indoors and doors**

- There are no floor plans. Only a few buildings have mapped corridors, and floors are not told apart.
- Nine of the 15 hand-listed indoor links are unconfirmed. The app warns you when a route uses one.
- 51 of 151 coded buildings at St. George, and 2 of 15 at Mississauga, have no mapped door. Those routes end at the
  nearest path, and the app says so.
- Floor hints such as "likely on floor 2" are guessed from the room number.

**Accessibility**

- "Fewest steps" only avoids stairs that are on the map. It does not check ramps, slopes, elevators or automatic doors.

**Food and coffee**

- The list is not complete, and some places may have moved or closed. Entries from a business directory say so.
- About 290 of the 440 places have no hours listed. Each card links to Google Maps so you can check.
- Hours for U of T's own places are for the 2026 to 2027 school year and need updating every term. Some come from saved
  copies of U of T's pages, because the live ones only showed the winter break. Other hours come from OpenStreetMap.
- U of T's dining lists were added by hand in December 2026. Scarborough's came from a search summary of its page, so it is
  the least certain.

**The 3D model**

- The ground is flat, which matters most near the valleys at Mississauga and Scarborough.
- Some building heights are estimated, and trees inside the woods at those two campuses are placed at random.
- Building codes come from a 2017 list, with corrections added by hand.

## Credits

- **Map data:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), directly and through
  [Overture Maps](https://overturemaps.org), release 2026-12-16
- **Business listings:** Overture Maps places
- **Building codes:** [cobalt-uoft/datasets](https://github.com/cobalt-uoft/datasets)
- **Dining lists:** U of T [St. George](https://foodservices.utoronto.ca/where-to-eat/),
  [Mississauga](https://www.utm.utoronto.ca/hospitality/Food) and
  [Scarborough](https://www.utsc.utoronto.ca/food/where-eat)
- **Emergency places:** U of T [Emergency Preparedness](https://preparedness.utoronto.ca/safety-features/) (numbers and
  shelter points), [ECSpeRT](https://ecspert.ca/aeds/) (Mississauga AEDs), U of T Scarborough
  [Environmental Health and Safety](https://www.utsc.utoronto.ca/ehs/) (Scarborough AEDs) and OpenStreetMap
- **Software and type:** [three.js](https://threejs.org) (MIT) and the Overpass typeface (OFL), both included here
- **Inspiration:** [ThruLoo](https://github.com/DylanRolfe/ThruLoo). None of its code or data is used.
