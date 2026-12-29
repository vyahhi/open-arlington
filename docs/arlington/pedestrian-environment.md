# Sidewalks, pedestrian routes, barriers and trees

The Medford fork remains the application. `cities/arlington.py` now supplies the
local grid, retained snapshot, output locations and pinned street-source registry.
`arlington/build_data.py`, the street acquisition/assembly adapters, the environment
builder and `arlington/build.mjs` read that profile. Cambridge and Medford profiles
are unchanged. The retained Arlington snapshot includes the 3,194 normalized Town
outline additions; running a base MassGIS-only builder is not a substitute for it.

## Geometry and walking

`arlington/environment/assemble.py` gives mapped OSM sidewalk positions priority
over generated road offsets. Nearby duplicate inference is withheld within 25 ft. Width is tagged OSM width, else an illustrated 5 ft.
Inferred bands use Town pavement/sidewalk widths and a bounded ROW-informed verge;
ROW is never pavement width. Inferred bands near mapped sidewalks are removed to
avoid duplicate parallel paving. All sidewalk polygons and pedestrian routes are
clipped clear of the retained native building outlines. Native road coordinates,
building footprints, heights, roofs and photo overrides are unchanged.

56 large Town/OSM width conflicts receive an explicitly derived display width
only where the OSM tagged width and parallel mapped sidewalks on both sides agree
at two of three samples. Raw Town widths remain intact. This removes the duplicate
narrow-road sidewalk near the Center start. An opening in the road prefers a
nearby sidewalk over entering a crossing; crossings remain part of the full graph.

The imported graph contains 1,279 mapped sidewalk parts and 1,046 crossing lines,
plus public footpaths and inferred sidewalk centerlines. GEOS nodes intersections;
coordinate-based endpoint IDs feed the existing `viewer/navigation.mjs`. Short
joins stay within sidewalk ground, or repair aligned same-street gaps away from
roads/buildings. Bridges, tunnels, nonzero layers and private/foot-prohibited paths
are withheld. Barriers cut the graph except at mapped accessible gates.

8,943 graph edges cover about 238 miles, including outside-town context. There
are 1,086 disconnected components; the largest covers about 126 miles. These
figures describe the derivative network, not surveyed sidewalk mileage. Some
inferred sections and isolated paths remain disconnected where source junctions
or crossing links are missing. No arbitrary road crossings are created to improve
connectivity statistics. See `data/arlington/environment/report.json`.

Walk uses the pedestrian graph; Bike and traffic keep the original road graph.
Switching between modes resnaps route state to the correct graph. Automatic
walking follows the sidewalk centerline without the old corner-cutting trail or
phone-only eight-foot road offset. Authored opening views remain unchanged; Walk
first rejoins the nearby pedestrian route. WASD still permits free movement,
with native-building and mapped-barrier collision. This tour is not an
accessibility-certified routing service.

## Missing objects now imported

The pinned OSM detail extract is dated 2026-12-29T18:02:36Z. Strictly inside the
Town it contains 965 crossing nodes, 75 signal nodes, 35 fences, 20 retaining walls,
three walls, two hedges and 15 gates, along with kerbs/bollards/chains. These are
OSM object counts, not deduplicated physical assets. Existing crossing ways are
retained. The existing Medford paint planner deduplicates nearby crossing nodes
against ways and only paints marked crossings. Crossing ways no longer draw as
raised asphalt footpath strips across streets.

Mapped fence/wall/hedge/guardrail lines render at source coordinates. Known height
and wood/material tags guide appearance; construction and missing dimensions are
illustrative. Accessible mapped gates leave an approximately ten-foot gap.
Nothing infers a fence from parcel boundaries. Source IDs are retained in data and
mesh metadata. Fences also stop free walking; there is no extra parcel model.

## Tree improvements

All 10,927 public inventory trunks retain their source coordinates, species/common
names, DBH and height. The new pass reads cached, public-domain USGS 2021 class-5
returns into five-foot foliage-support cells. A bounded local connected-component
area supplies an approximate crown envelope for 8,014 inventory trees and 11,341
background crowns. It is not individual-tree segmentation: overlapping crowns,
leaf-off gaps and changes since 2021 remain unresolved. Species-name matching now
recognizes named pines, spruces, oaks, elms and similar forms instead of a generic
broadleaf fallback. Shape, branches and leaf detail remain illustration.

The source display file contains 13,771 height-qualified background peaks. The new
display derivative withholds 608 on sidewalks, 1,217 on carriageways and 127 at
native buildings, leaving 11,819. Original peaks remain in the retained snapshot
and `data/arlington/walk/green/canopy.json.gz`; no source tree was deleted or moved.
Tree cards distinguish recorded heights, derived crown envelopes and generic
fallback widths. The LiDAR selection and support-raster digests are published.

Mapillary acquisition/analysis remains paused. Existing licensed observations
remain intact. No new photos or external runtime services are used.

## Reproduce and verify

Normal builds use versioned derivatives and require no live GIS/photo service:

```sh
npm ci
npm run build
npm test
npm run test:e2e
python3 arlington/pipeline/scripts/check_snapshot.py
.venv/bin/python -m unittest discover -s arlington/pipeline/tests -p 'test_*.py'
```

To regenerate, retain the pinned OSM details in
`~/Library/Caches/open-arlington/street-source-audit/osm-street-details.json`, the
Town street cache, original Arlington snapshot and depth-10 USGS EPT cache. The
OSM input digest must match `cities/arlington.py`; acquisition changes require
an explicit new source edition. No bulk vector-tile export is used.

After a general data rebuild, run `npm run streets:data`,
`npm run environment:data`, and `npm run openings:data`, then the normal build and
checks. Run the existing pilot/center adapters as part of `npm run data`. The
environment pass takes several minutes on the first run; the foliage-support
raster is cached outside Git. Builds from committed derivatives stay fast.
Prepared geometry and local spatial indexes keep repeat regeneration fast.
Data requests carry a release version so browsers fetch the new manifest/layers
after publication instead of retaining the preceding street snapshot in cache.

Tests cover source coordinates/widths, sidewalk/building separation, graph
endpoints, Center walking, Bike/Walk transitions on desktop and phone, phone
camera offset, real barrier meshes/collision/gates, tree profile delivery, and the
existing assessor, business, roof, photo, search and atlas regressions.

## Sources and reuse

See [the source audit](street-environment-source-audit.md) and
[published environment notice](../../data/arlington/environment/NOTICE.txt).
The OSM-derived environment database is ODbL 1.0, separate from MIT application
code. Town factual records retain attribution and captured terms; blank licence
fields are not described as CC0. USGS data are public domain. This pass does not
extract the Town vector basemap: its service reports exports disabled, and the
original curb/impervious-surface vectors are not yet available. Consequently,
unmapped sidewalk edges and planting strips remain inferred rather than surveyed.
