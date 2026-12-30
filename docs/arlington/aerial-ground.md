# 2025 aerial ground and vegetation interpretation

The retained OpenMedford renderer now draws **7,152 paved-access/driveway
candidates and 2,246 narrow paved-path candidates on 6,940 residential parcels**.
The extractor evaluated 10,196 eligible sites. These counts are polygons, not
individual driveways, houses, entrances or independently verified detections.
Occlusion can split one driveway into several retained pieces.

## Source and reuse

[MassGIS spring 2025 orthophotography](https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery)
provides public downloadable 15 cm, four-band RGB/near-infrared JPEG 2000 files
for Eastern Massachusetts. Its source page permits use and distribution without
data-use restrictions and requests acknowledgement. Credit: MassGIS, Commonwealth
of Massachusetts EOTSS; MassDOT; State 911 Department; imagery produced by NV5.
Collection spans March 18–April 23, 2025; it does not establish current conditions.

`cities/arlington.py` pins the official index archive, date, CRS and metadata.
`arlington/aerial/sources.json` records the 14 index tiles intersecting the native
town boundary, their public URLs, retrieval dates and archive/image SHA-256 sums.
Images and their resampled mosaic stay outside Git in
`~/Library/Caches/open-arlington/aerial2025/`. Only derived geometry, vegetation
support bits, receipts and methods ship. There are no runtime imagery requests,
API keys, subscriptions, remote AI calls or review of every property.

Other inputs retain their existing terms: MassGIS native parcels/buildings,
Town structure/road-width records, OSM road and sidewalk context (ODbL), and
cached public-domain 2021 USGS LiDAR. Blank Town licence fields are not replaced
with a new licence claim. The Walk Sources panel links the combined notice.

## Automatic extraction

The mosaic is registered to the existing EPSG:2249 local-foot grid and resampled
to 1.5-foot pixels. The pipeline considers small residential parcels with native
buildings, excluding water and large/institutional/commercial sites. It computes
normalized NIR/red contrast from the delivered 8-bit bands, plus brightness and
RGB chroma. This is a spectral heuristic, not a calibrated vegetation-health
measurement or trained land-cover model.

Paving must be sufficiently illuminated, neutral in colour and low in NIR/red
contrast. Deep shadows, clipping, vegetation and coloured/uncertain surfaces are
withheld. Wider connected regions become driveway/paved-access candidates;
narrow regions must pass minimum width, length and elongation checks. Both must
touch the existing street/sidewalk vicinity and approach a native building.
They remain clipped to their original parcel and outside source structures,
roads and sidewalks. No hidden connector is drawn through an occlusion.

Two additional roof exclusions reduce false paving: all 18,500 retained active
Town structure outlines, including outlines not selected as the renderer's
native body; and cached 2021 class-6 LiDAR returns more than six feet above the
existing bare-earth terrain. These are exclusions only. They do not change any
rendered building, roof, source height or floor count. The older LiDAR can miss
new construction and can also withhold real paving near a former structure.

The Medford planner consumes the derived polygons through two new Arlington
layers. Explicit outer/hole grouping is retained, including holes touching an
outer boundary, so the upstream ring heuristic cannot fill an occluded island.
Surface finishes, paving heights and driveway-apron construction remain
illustration; aerial pixels do not establish asphalt versus concrete or a
permitted curb cut.

## Vegetation and walking

A 4.5-foot bit grid records usable imagery and visible high NIR/red-contrast
vegetation. Existing illustrative foundation/park-edge shrubs are allowed only
where four of five samples around their footprint have vegetation support.
The usual road, sidewalk, path and driveway clearance checks still apply.
Grass and low plants are not relabelled as surveyed shrubs: size, species,
height and shape remain illustrative. Dormant or obscured planting can be
omitted; the layer intentionally abstains instead of inventing a planting bed.

All **10,927 Town tree records** and all retained LiDAR background trees keep
their coordinates, height/species evidence and crown policy. Leaf-off absence
does not mean a tree was removed. There is no aerial tree-removal inference.
The existing renderer can withhold a LiDAR crown whose inferred trunk falls on
a drawn path; that clearance policy also sees these new path polygons, while
the source peak and its Geometry marker remain available.

The pedestrian and road graphs are unchanged. An aerial path could be private,
a stair, inaccessible or disconnected; the new polygons never authorize public
access, add a walking edge or invent a mapped entrance.

## Validation and comparison

The extraction was spot-checked against local RGB contact sheets for a stable
hash sample of 24 candidate-bearing parcels distributed across town. This found
small fragments and unmapped porch-roof confusions; the global shape checks and
independent exclusions were tightened. No address-specific geometry edits were
made. This is a qualitative check, **not an independent precision/recall study**.
Some false positives and substantial omissions remain possible, especially at
new additions, stairs, deep shadows, bare soil and vegetation-covered access.

Python checks every output polygon for parcel containment and native/Town
building and sidewalk exclusion. Browser comparisons on desktop and phone
verify the actual source polygons, including their holes, reach the shared
Medford ground planner; native buildings, trees and both navigation graphs stay
equal; every emitted shrub passes the support grid. Existing renderer, roof,
business, facade, photo and pedestrian tests remain in the full suite.

Use `?aerial=off` on an existing Walk URL to compare the previous ground and
unconstrained illustrative shrubs at the same position. The flag survives reload
and URL updates. Counts and reproducible Center/distributed example views are in
`data/arlington/aerial/report.json`; there is no separate public pilot page.

## Reproduction

Install the pinned Python dependencies from `arlington/pipeline/requirements.txt`
into the existing environment, alongside the retained native/Town/LiDAR caches.

```sh
npm run aerial:fetch  # explicit acquisition; verified cached tiles need no request
npm run aerial:data   # offline extraction and manifest references
.venv/bin/python arlington/aerial/plot_samples.py  # local diagnostic contact sheets
npm run build
npm test
npm run test:e2e
.venv/bin/python -m unittest discover -s arlington/pipeline/tests -p 'test_*.py'
python3 arlington/pipeline/scripts/check_snapshot.py
```

After rebuilding native/street data, run the street, environment and openings
passes first, then regenerate aerial data before building. The aerial pass
does not fetch Town or LiDAR data and cannot silently expand its source coverage.
