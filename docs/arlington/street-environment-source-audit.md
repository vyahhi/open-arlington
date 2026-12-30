# Better sidewalk, tree and boundary data

Audit: 29 December 2026. This research preceded the [implemented pedestrian environment pass](pedestrian-environment.md); observations below describe that pre-implementation snapshot. Mapillary work remains stopped. Raw public-source responses are cached outside Git under `~/Library/Caches/open-arlington/street-source-audit/`.

## Why the walking view is still inaccurate

- `medford/walk/src/data.mjs` builds navigation from `data.streets.paths`, the road graph. `movement.mjs` follows near road centerlines (within 2.5 ft, with an eight-foot right-side offset on main roads on phones). This is a street tour, not sidewalk routing. New trees alone cannot change its viewpoint or pedestrian paths.
- The Arlington sidewalk polygons are derived offsets from OSM roads, Town widths and separately mapped OSM sidewalk lines. They are not municipal sidewalk outlines. Combining offset bands with separately mapped lines can also make overly wide or duplicate-looking walk areas. Planting strips, driveways and corner shapes are incompletely represented.
- The current acquisition query in `arlington/pipeline/scripts/fetch_sources.py` fetches highway **ways**, but no crossing/traffic-signal nodes or barrier ways. The published crossing and signal feature layers are empty. Existing source data is being missed.
- 10,927 public trees are already retained from the Town inventory. The extra 13,787 LiDAR canopy peaks are not verified individual trunk positions. Crown widths/forms and foundation shrubs remain illustrations; a canopy maximum is not necessarily a trunk.

## Confirmed source options

### 1. Town pavement geometry: highest-value geometry lead

Follow-up: the [2026-12-30 acquisition audit](pavement-vectors.md) checked the
public Hub, downloadable packages, hosted feature services and current Town
basemaps. No original export was obtained. Source folders require a token and
basemap exports remain disabled; an exact data request is prepared but unsent.

[Arlington Basemap with Labels](https://www.arcgis.com/home/item.html?id=dde1a4fd834b49f7807060a3d958c9ce) publishes these relevant source-layer definitions in its [public vector style](https://tiles.arcgis.com/tiles/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Basemap_with_Labels/VectorTileServer/resources/styles/root.json):

- `EdgeOfPavement_line:1` and `:2`;
- `ImperviousSurface:1` through `:4`;
- `PavementMarking:1`, `:2` and `Pavement Markings`, with bicycle, bus, parking and traffic classes.

These establish a promising source for actual hardscape shapes and markings beyond road-width offsets. They do **not** establish a separately classified, current sidewalk-polygon dataset. The style groups impervious surfaces into recreation, paved and other symbols; the underlying schema and vintage need checking.

The [service metadata](https://tiles.arcgis.com/tiles/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Basemap_with_Labels/VectorTileServer?f=pjson) reports `capabilities=TilesOnly,Tilemap` and `exportTilesAllowed=false`. Two normal public rendering tiles were fetched for source research; no bulk export or disabled export operation was attempted. Best acquisition route: obtain the original EdgeOfPavement, ImperviousSurface and PavementMarking vector layers, classifications and capture/update dates from Arlington GIS. No request has been sent. Public item terms contain the Town informational-use/accuracy disclaimer, not a named open-data licence. Preserve attribution and the existing distinction between factual Town reuse and relabelling data as CC0.

### 2. MassDOT pedestrian facilities and curb ramps: available now

- [Pedestrian Facilities](https://www.arcgis.com/home/item.html?id=45efedab4d114324a6c6c8f95de711d5) / [feature service](https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/PedestrianFacilities/FeatureServer/0): 2,108 records intersect the Arlington bounding rectangle. The official description says the dataset uses aerial photography to represent facilities on the right, left or both sides of roads, with sidewalk widths. It is **not** 2,108 surveyed sidewalk polygons.
- [Sidewalks](https://www.arcgis.com/home/item.html?id=789a0e5af2ce447ca50eb3ce0bf85444) / [map layer](https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/Sidewalks/MapServer/4): 2,085 bounding-rectangle records. A road-inventory event layer with `Lt_Sidewlk`, `Rt_Sidewlk`, `Pd_Sf_Type`, `Pd_Fc_Type` and `Path_Width`. Useful for cross-checking side, width and surface; not an independent curb-edge survey.
- [Pedestrian Curb Cuts](https://www.arcgis.com/home/item.html?id=53b0d0740a0b434792750ebb208cf69b) / [feature service](https://gis.massdot.state.ma.us/arcgis/rest/services/Assets/PedestrianCurbCuts/FeatureServer/0): 107 points in the bounding rectangle, **63 strictly inside the native Arlington boundary**. Useful anchors for accessible crossings and corner geometry. This is partial coverage, not a complete town ramp inventory.

All three official ArcGIS item records explicitly state public-domain reuse, with MassDOT credit and accuracy limitations. MassDOT item modification dates are 2020/2024 metadata dates, not individual survey dates. Query real geometry and compare a few representative intersections before using attributes to override newer Town records.

### 3. OpenStreetMap barriers, crossings and signals: missing from our import

A fresh public Overpass extract, clipped to the existing Arlington town polygon, contains:

| Feature tag | Objects intersecting Arlington |
| --- | ---: |
| `highway=crossing` | 965 nodes |
| `highway=traffic_signals` | 75 objects |
| `barrier=fence` | 35 objects |
| `barrier=retaining_wall` | 20 objects |
| `barrier=wall` | 3 objects |
| `barrier=hedge` | 2 objects |
| `barrier=gate` | 15 objects |
| `barrier=kerb` | 81 objects |
| `natural=tree` | 116 objects |

OSM base timestamp: 2026-12-29T18:02:36Z. These are OSM object counts, not deduplicated physical assets or completeness claims. One crosswalk can have multiple mapped nodes. Among the 60 fence/wall/retaining-wall/hedge objects, only 18 have height tags and 21 material tags. Missing dimensions/materials must remain illustrative. Do not infer fences from parcel boundaries or absence from missing OSM features.

Attribution/licence: [OpenStreetMap contributors, ODbL 1.0](https://www.openstreetmap.org/copyright). Import barrier geometry, crossings and signals separately, retain source IDs, group related crossing nodes/ways, and check intersections against sidewalk endpoints. Do not duplicate the 116 OSM tree nodes into already inventoried Town trees without matching.

### 4. Trees: better shape and placement, not another copy of the inventory

The [Town Public Shade Tree Viewer](https://gis-arlingtonma.opendata.arcgis.com/pages/967674c75caa4d28b89fcd285c356f9b) points to public tree records. The currently accessible [Public_Shade_Trees](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Public_Shade_Trees/FeatureServer/0) and public view both report 11,406 raw records, consistent with the source from which our 10,927 planted/nonremoved trees were filtered. Fields include species, height and planting-space type/material/status. No crown-diameter field was identified. This audit found no new complete public private-yard tree inventory.

The Town's tree-cover-change layer is point geometry, not a ready-to-use individual crown-polygon dataset. The separate enterprise DPW tree service returns `499 Token Required`; it was not accessed further.

For better private-yard canopy and crown dimensions, combine the existing [2021 USGS/MassGIS LiDAR](https://www.mass.gov/info-details/massgis-data-lidar-terrain-data) with [2025 MassGIS leaf-off aerials](https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery). Derive canopy extents/heights and distinguish continuous canopy from actual inventory trunks. Aerial-based crown segmentation needs sample validation; neither aerials nor LiDAR establishes species for every private tree. MassGIS states its data are [public domain with requested source credit](https://www.mass.gov/info-details/massgis-frequently-asked-questions).

## False leads explicitly excluded

ArcGIS searches return similarly named Arlington datasets elsewhere. `Arlington_Sidewalks_High_Density` on the Precision Safe Sidewalks host has an extent near 38.84 N, 77.1 W (Virginia). `Arlington_Planimetrics_WFL1` with sidewalk and pavement layers has an extent near 32.7 N, 97.1 W (Texas). Neither is Arlington, Massachusetts. No data from these sources should enter this app.

## Recommended implementation order

1. Register the audited Arlington grid/sources/outputs in `cities/arlington.py` and use compatible existing builders, rather than adding another independent configuration path.
2. Import OSM crossing/signal nodes and actual fence/wall/gate geometry; deduplicate physical crossing groups. Add MassDOT curb-ramp anchors where compatible.
3. Give explicit mapped sidewalks priority over inferred road offsets; suppress overlapping inferred bands. Correct planting strips, driveway openings, corner connections and pedestrian movement. Keep bike/road navigation separate from a connected sidewalk/crossing graph.
4. Replace inferred hardscape edges with the Town's original pavement/impervious/marking vectors once available; use 2025 aerials to check changed streets and ambiguous classifications.
5. Fit crown dimensions to existing LiDAR and improve private-yard canopy; retain actual Town tree positions, species and status. Suppress invented shrubs where the ground is mapped as hardscape. Preserve dated source evidence and mark inferred vegetation separately.

Measure alignment and navigation on a small selection of intersections and residential blocks before the town-wide pass. Source checks alone do not establish street-level accuracy. No changes to the live app are part of this audit.
