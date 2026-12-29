# City profiles

A profile holds everything one city's build needs: the map origin, each source layer with its URL, date, expected rows and checksum, the output names and a few labels. The shared build scripts read these values through `cities.load()`. They hold no city's values themselves.

Three profiles exist: [cambridge.py](cambridge.py), [medford.py](medford.py) and [arlington.py](arlington.py). Cambridge remains the default. Arlington's retained-snapshot adapters and street environment pipeline read its `town`, `grid` and `streetscape` sections; see [the Arlington method](../docs/arlington/pedestrian-environment.md). The JavaScript build reads a small JSON export through `python3 -m cities._export --city arlington`.

Medford is built from MassGIS statewide layers, not from City downloads like Cambridge's. Its profile has a `town` section and leaves out the Cambridge-shaped sections (`parcels`, `footprints`, `streets`, `street_publisher`, `atlas`). A command that reads a section a profile leaves out stops and names the section, before it writes anything. The Medford builders live in [massgis/](../massgis/).

## Run a build for a city

The commands in the [rebuild sequence](../README.md#rebuild-the-snapshot), `streets.py`, `addresses.py`, `baseline.py`, `check_project.py`, `walk/make_meshes.py` and the builders and checks in `layers/` take `--city`. Without it the city is `cambridge`. Other scripts in the repository do not take it yet.

```sh
python3 build.py --city cambridge
python3 baseline.py --check --city cambridge
python3 check_project.py --city cambridge
```

A city with no profile stops before anything is written and lists the cities that exist:

```sh
python3 build.py --city somewhere
# Unknown city 'somewhere'. Available cities: cambridge, medford.
python3 build.py --city medford
# City 'medford' has no 'parcels' section in its profile, which this command needs.
```

Some commands still hold Cambridge's own values, for example zoning rules or the Walk files under `walk/`. They accept `--city cambridge` only and stop for any other city. `check_project.py` is one of them until another city has outputs to check.

## What a profile holds

The types live in [`__init__.py`](__init__.py). Each is a frozen dataclass.

| Type | Holds | Read by |
| --- | --- | --- |
| `Grid` | coordinate system, unit and local origin of every output coordinate | all builders |
| `Layer` | one published dataset: name, SHA-256, coordinate system, date, rows, metadata and download URLs | `build.py`, `buildings.py`, `atlas.py`, `streets.py`, `layers/scene.py` |
| `Parcels` | the four parcel and zoning layers, publisher, license, output table names | `build.py`, `atlas.py`, `addresses.py`, `baseline.py` |
| `Publisher` | publisher, retrieval date and license of the street layers | `streets.py` |
| `Addresses` | address list URL, fields, minimum rows and table name | `addresses.py` |
| `Register` | snapshot id, edition, extra source rows and expected counts | `baseline.py` |
| `Terrain` | lidar project, flight dates and raster bounds | `layers/terrain.py` |
| `Transit` | GTFS municipality, rail routes and the boundary file | `layers/shapes.py`, `bus.py`, `history.py`, `underground.py`, `mbta.py`, `storefronts.py` |
| `Meshes` | 3D model tile URL template, OBJ origin and tile ids | `walk/make_meshes.py` |
| `Town` | MassGIS town id, snapshot id, output folder, the parcel, structure and boundary archives with their member layers, credits | `massgis/` |
| `Archive` | one zip file served whole: URL, SHA-256 of the file, local path, retrieval and publisher dates | `massgis/` |
| `CityStructures` | a city's own structure outlines with a height field, kept apart from the state layers | `massgis/` |

A `Layer` names its own coordinate system, so a city whose sources are MassGIS layers in EPSG 26986 can list them with `crs="EPSG:26986"` while its output grid stays in EPSG 2249 with its own origin. A shapefile's `.prj` is checked against `PRJ_MARKERS` in `__init__.py`. Only EPSG 2249 has an entry. Add another system only after reading a real `.prj` from that publisher.

## Add a city

1. Copy the shape of `cambridge.py` into `cities/<name>.py` and define `PROFILE = Profile(name="<name>", ...)`.
2. Fill in only values you have checked at the source: URL, date, rows and digest. Leave a section out rather than guess it. A script that needs a missing section stops with a message.
3. Give the city its own origin. Never reuse another city's origin.
4. Run `python3 check_cities.py`, then `python3 -m unittest test_cities`.
5. Rebuild Cambridge and confirm every Cambridge output is unchanged.

## The checks

`python3 check_cities.py` scans the shared scripts for any profile's URLs and URL hosts, layer names, SHA-256 and commit digests, origin coordinates and expected counts of 1,000 or more. It fails and names the file and line when it finds one. `check_project.py` runs it. Smaller counts are not scanned because numbers such as 53 or 260 are common in code.

`test_cities.py` checks the loader, runs every command with an unknown city to confirm it stops and writes nothing, and plants each kind of value in a copy of a script to confirm the scan catches it.

## Limits

- Field names inside each layer (for example `BldgID` or `ML`) are still in the scripts. They describe Cambridge's schemas. A second city's field map belongs in its profile once its layers are read.
- Output directories (`data/`, `walk/`) are fixed. A second city needs its own output paths before its first build.
- These modules hold Cambridge's own sources and are not in the shared scan: `envelopes.py`, `walk/check_meshes.py`, `walk/check_facades.py`, `walk/check_porches.py`, `layers/storefronts.py`, `layers/street_grid.py`, `layers/fetch_grid_streets.py`, `layers/fetch_grid_water.py` and `layers/grid_water.py`. `layers/storefronts.py` reads the grid and the boundary from the profile and `layers/street_grid.py` reads the origin. The others take `--city cambridge` only, except `layers/grid_water.py`, which is a library.
- Text written into some outputs still names Cambridge, for example the meaning lines of the transit layers. It is unchanged so the outputs stay byte-identical.
