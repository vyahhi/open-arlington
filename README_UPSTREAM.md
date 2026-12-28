# OpenMedford

OpenMedford is a 3D model of Medford, Massachusetts, built from public records. You can walk Medford Square at eye height, among buildings at the City's recorded heights. You also see the City's 10,151 street trees and live MBTA buses and trains, and you can click any structure or parcel to see the record behind it and how old that record is.

**Live site: [openmedford.org](https://openmedford.org)** (for now at [openmedford.pages.dev](https://openmedford.pages.dev)).

- [Medford Walk](https://openmedford.pages.dev/medford/walk/): the street-level 3D view
- [How it was made](https://openmedford.pages.dev/medford/how-it-was-made/): the first 27 hours, from the first clone to round four of the Walk
- [Specs](https://openmedford.pages.dev/specs/): every OpenSpec plan and change behind the site
- [Contact](https://openmedford.pages.dev/medford/contact/): write to us

OpenMedford is a fork of [Open Cambridge](https://github.com/burhanazeem/open-cambridge), started by [@burhanazeem](https://github.com/burhanazeem). The Cambridge model, its tools and its README are still here, unchanged. That README is now [README-Cambridge.md](README-Cambridge.md). The project rules in [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md) apply to both cities.

## What is in this repository for Medford

The shared code serves both cities. Medford's own files live in these folders.

| Folder | What you find there |
| --- | --- |
| [medford/](medford/) | The website. The home page, the [3D atlas](medford/atlas.html), the [parcel and address map](medford/map/), the [Walk](medford/walk/README.md), the [street maps](medford/streets/README.md), [transit](medford/transit/), the [tree finder](medford/trees/README.md), the How it was made story and the contact page. Each page reads committed data, so a plain static server is enough. `medford/check_pages.py` checks the pages and every number quoted in their text. |
| [medford_streets/](medford_streets/) | Python builders for the street maps. They turn the OpenStreetMap extract and the City of Medford GIS streetscape layers (sidewalks, driveways, crosswalk paint, parks, water) into the files the street pages and the Walk draw. They also report how much of each street is mapped. Run `python3 -m medford_streets.build`. |
| [medford_walk/](medford_walk/) | Python builders for the Walk's data. They cut the 17,942 MassGIS structure outlines and 14,823 parcels into 1,000 ft tiles, and build the ground, canopy, storefront, sign and distant skyline layers. `python3 -m medford_walk.check` verifies every tile against its manifest using only the standard library. |
| [docs/medford/](docs/medford/) | Notes and audits. The [data audit](docs/medford/AUDIT.md) of every source we looked at, the City GIS and history source notes, sidewalk and OpenStreetMap coverage, the zoning status, the photo-facade gate, the LiDAR and robot notes, and the [guide for Medford contributors](docs/medford/CONTRIBUTING.md). |
| [data/medford/](data/medford/) | The data itself, as of snapshot `medford-2026-12-27`. Parcels, structures, assessor plans, the source-date register, City of Medford GIS layers (heights, trees, streetscape), transit, terrain, the OpenStreetMap extract, the City's tree-planting files and the Walk tiles. The [data notes](data/medford/README.md) give the command behind every count. Raw source layers are kept as published. |
| [openspec/](openspec/) | The plans. Every larger change starts here as an [OpenSpec](https://github.com/Fission-AI/OpenSpec) proposal with a design, specs and a task list, and is reviewed before work starts. The port itself is `port-to-medford`. Others cover zoning, LiDAR heights, photo facades and simulated robots. Read them on the site at [/specs](https://openmedford.pages.dev/specs/). |
| [cities/medford.py](cities/medford.py) | Medford's city profile: the map origin and every source layer with its URL, date, expected rows and SHA-256. The shared build scripts read it with `--city medford`. To add your own city, read [cities/README.md](cities/README.md) first. It explains what a profile holds and the steps to add one. |

## Run it locally

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/medford/>. The Walk is at `/medford/walk/`.

To check your changes, use Python 3.13 and Node 24 and run, from the repository root:

```sh
python3 check_project.py
npm ci --prefix viewer --ignore-scripts --no-audit --no-fund
python3 check_project.py --viewer
python3 medford/check_pages.py
```

## Help out

Do you know a building, a street or a tree in Medford? One dated, sourced observation helps. Start with the [Medford contributor guide](docs/medford/CONTRIBUTING.md), or [share a source, photo or correction](https://github.com/natea/openmedford/issues/new?template=evidence.md). [CONTRIBUTING.md](CONTRIBUTING.md) covers the full workflow. If a change would help Cambridge as well as Medford, consider sending it upstream to [Open Cambridge](https://github.com/burhanazeem/open-cambridge).

## Credits and limits

Data: MassGIS, City of Medford GIS (reuse terms unconfirmed), OpenStreetMap contributors (ODbL), USGS 3DEP and the MBTA. OpenMedford is an independent project. The City of Medford and MassGIS did not produce it and do not endorse it. Parcel lines are for planning. They are not legal or surveyed boundaries. The code keeps the Open Cambridge [MIT License](LICENSE).

## Cambridge instructions

Older Cambridge docs link to sections of this README that now live in [README-Cambridge.md](README-Cambridge.md). The headings below catch those links.

### Rebuild the snapshot

See [Rebuild the snapshot](README-Cambridge.md#rebuild-the-snapshot) in the Cambridge README.

### Try it locally

See [Try it locally](README-Cambridge.md#try-it-locally) in the Cambridge README. For Medford, see [Run it locally](#run-it-locally) above.

### Sources and reuse

See [Sources and reuse](README-Cambridge.md#sources-and-reuse) in the Cambridge README. For Medford, see [Credits and limits](#credits-and-limits) above.

### How the drawing works

See [How the drawing works](README-Cambridge.md#how-the-drawing-works) in the Cambridge README.
