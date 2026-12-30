# Finer ground contact — 2026-12-30

Arlington keeps the Medford renderer. Its ground now uses the full cached USGS
2021 georeferenced raster, resampled onto a 25-foot square grid with 501,621
posts. The previous 50-foot display grid had 125,763 posts and had already
passed through a 257 × 257 reduction. The native cached export contains
1,025 × 1,025 samples, approximately 19.8 × 15.0 feet apart. This recovers more
of the existing elevation signal; it is not new terrain acquisition.

## Source and registration

The source registry is `cities/arlington.py`, `PROFILE.terrain`. The only input
accepted by `arlington/terrain/assemble.py` is the corrected cached
`terrain-georef.bsq`, SHA-256
`9637522533d707048f0893fc52b28a15f31ab92141cf90f3da06d674cf9baed7`.
Its retained USGS request has `adjustAspectRatio=false`, EPSG:2249 output,
bbox 735800,2969400,756100,2984800 and 1025 × 1025 pixels. The older
`terrain-1025.bsq` export is not used because its request did not disable aspect
adjustment. Raw caches stay outside Git.

Interpolation uses raster pixel centers, converts metres to US survey feet,
and quantizes shipped elevations to tenths of a foot. Grid origins align to
25-foot multiples and 1,000-foot mesh tiles. Ground meshes, the surface sampler,
the shared street draper and Geometry-mode path clipping use the same NW-SE
triangle diagonal. The optional diagonal metadata retains the upstream default
for datasets that do not supply it.

Against 24 retained USGS `getSamples` checks, the rendered surface's median
absolute difference falls from about 0.57 to 0.13 feet, and its maximum falls
from 3.73 to 0.92 feet. These are checks against another endpoint from the same
USGS project, not independent field/survey accuracy.

## Foundations, entrances and paths

The old display grid is retained as `data/arlington/layers/terrain-anchor.json`.
Building plans, measured masses, level floors, body tops and roofs use exactly
that former anchor. Assessor, opening, street and roof audits use it too. This
prevents a terrain update from changing house forms or accepting a different
set of roof fits. The 836 applied fits and 25 photo overrides remain intact.

Only support geometry extends downward: foundation bottoms sample every terrain
triangle crossing along native walls, including low spots between outline
corners. They continue 0.8 feet below the lowest sampled ground. Doors keep
existing threshold elevations; illustrative stair flights sample the ground at
their actual lower end, and each landing/tread/porch skirt reaches below its
own local ground rather than sharing one distant flat bottom. Flight counts
remain bounded to eight. The algorithm does not determine actual threshold
heights, retaining walls, stair dimensions or accessibility. Where bare earth
rises above an existing threshold it does not invent a new elevated entrance.

Street/path horizontal geometry and both navigation graphs are unchanged.
Paths and aerial paving drape onto the finer terrain; the walking camera uses
that same surface. Town tree and pole locations and recorded dimensions stay
fixed while their rendered bases follow the ground.

## Build and comparison

Run `npm run terrain:data` to regenerate just ground, its preserved anchor,
source report and manifest references offline. A general `npm run data` also
runs this step; it still needs the subsequent street/environment/opening/aerial
rebuilds documented in AGENTS.md. Then run `npm run build`.

`?terrain=coarse` selects the previous display ground for comparison and persists
in copied view links. It is a ground comparison, not a switch back to every
older rendering behavior. Remove the parameter for the finer ground. The
existing Sources panel links the USGS terrain notice.

The raw fine grid is about 2.23 MB, approximately 0.76 MB with gzip; the preserved
anchor is about 0.56 MB raw / 0.20 MB gzip. The first load therefore adds about
0.76 MB compressed relative to the former grid. These are local gzip estimates,
not a promise about a particular HTTP transfer encoding.

## Verification

- Pixel-center recovery of original raster samples, pinned input checksum,
  request aspect/CRS/bounds, finite coverage and preserved building-anchor hash.
- Terrain, shared draped paths and Geometry-mode overlays checked between
  vertices, where different triangulations previously disagreed.
- A foundation-trough fixture checks low spots between native corners; a sloping
  entrance fixture checks stair-foot sampling and supported landings.
- Desktop and phone-layout comparisons at Arlington Center and steep Ashland
  Street assert identical body/roof plans, tree records and road/pedestrian
  graphs, foundation coverage and correct eye height while walking.
- Passed production build, 79 JavaScript tests, 39 Python tests, snapshot
  consistency, and all 52 desktop/phone browser tests. Offline regeneration is
  byte-for-byte reproducible. Native building/roof/height records and horizontal
  street, path, tree and aerial catalogues are unchanged.

Browser fixtures record triangle counts, geometry attribute bytes and synchronous
render samples for both grids. These are Chrome measurements on this computer
with a phone viewport, not measurements on a physical phone. The tests cap
geometry growth and retain comparison screenshots under ignored `test-results/`.

Observed geometry cost in the focused final comparison (attribute/index bytes,
excluding textures; submitted triangles per render including the scene's passes):

| Layout / view | Geometry bytes | Submitted triangles |
| --- | --- | --- |
| desktop / Arlington Center | 86.5 → 107.6 MB | 1,884,351 → 2,679,765 |
| desktop / Ashland Street | 76.1 → 95.8 MB | 2,111,797 → 2,627,542 |
| phone / Arlington Center | 46.6 → 53.1 MB | 683,060 → 920,149 |
| phone / Ashland Street | 45.6 → 51.8 MB | 930,041 → 1,122,596 |

These scenes contain animated illustrative actors, so small run-to-run differences
are expected. The finer ground increases mesh work and memory; these figures do
not establish a frame rate on a physical phone.
