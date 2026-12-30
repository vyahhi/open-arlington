# Original pavement vectors: acquisition is blocked

Checked 2026-12-30 UTC. No original Arlington, Massachusetts pavement/sidewalk
vector export was acquired, and no road, sidewalk or planting-strip geometry
was changed as a result of this search. The Medford fork and the published
2025 aerial-derived paving remain intact.

## What was checked

| Public source | Observed result | Consequence |
| --- | --- | --- |
| [Town GIS Data Hub](https://gis-arlingtonma.opendata.arcgis.com/) and its [DCAT feed](https://gis-arlingtonma.opendata.arcgis.com/api/feed/dcat-us/1.1.json) | 72 catalogued datasets; no EdgeOfPavement, ImperviousSurface, PavementMarking or sidewalk source export found | The Hub does not currently supply the requested original layers through this catalogue |
| Public Arlington ArcGIS organization search | Reviewed both pages of the 155 public Map/Feature Service items and the 9 public downloadable data/package items | No pavement source layer or public vector-tile package found; the 9 packages are other topics |
| [Hosted public feature-service catalogue](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services?f=pjson) | Roads are available as centerlines with widths; no original pavement polygon/edge service listed | Existing road widths are already used and cannot become a curb survey |
| [Town enterprise service catalogue](https://toagis.town.arlington.ma.us/server/rest/services?f=pjson) | Root folder list is public; GISDATA, Infrastructure and Environment return `499 Token Required` | Stopped on those folders; no token acquisition, credential probing or protected source requests |
| [Public cloud basemap](https://tiles.arcgis.com/tiles/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Basemap_with_Labels/VectorTileServer?f=pjson) | Prior confirmed style names include EdgeOfPavement_line, ImperviousSurface and PavementMarking; `exportTilesAllowed=false` | Rendered map tiles are not an original-vector download; no bulk decoding or disabled export operation attempted |
| Current public Town-hosted basemaps: without Labels, with Labels, no Road Names | All three advertise `TilesOnly,Tilemap` and `exportTilesAllowed=false` | No alternative export-enabled service found |
| Public basemap item's Service2Data relationship | No related public source package returned | No original package available by the published relationship |
| Pavement Moratoriums items | Direct public-looking view returns `499`; the published public proxy reports a broken backing-service connection | No feature acquisition; moratorium coverage would not establish a complete sidewalk/curb-edge inventory anyway |
| Similarly named third-party Arlington layers | Sidewalks_WFL1 is in Vermont; pavement-preservation app is in Washington; other planimetrics/sidewalk matches are in Texas or Virginia | No records from those municipalities were imported |

The Town website itself returned HTTP 403 to a normal direct fetch. Indexed Town
pages and the public GIS Hub were used for source research; that refusal was not
retried through another host, identity or request fingerprint. Raw metadata
responses stay outside Git in `~/Library/Caches/open-arlington/pavement/`.
Service connection diagnostics, staff names and identities are not republished.

## A useful additional lead

The Town's official [Sidewalk Location map](https://www.arlingtonma.gov/home/showpublisheddocument/25911/635735879642770000)
describes approximately 134 miles of public-way sidewalks inventoried by VHB in
2014. This establishes that a field inventory existed; the PDF is not the source
dataset or evidence of present-day polygon accuracy. Request that inventory and
any successor when obtaining the pavement layers. Do not trace a town-scale PDF
and present it as current survey geometry.

## Concrete next step

An [unsent GIS data request](pavement-data-request.md) asks for the existing
source layers, native classifications, geometry dates, coordinate system and
reuse/credit metadata. It does not ask for new data production or approve fees.
No email, form submission or public-records request has been sent.

The [Town GIS office](https://www.arlingtonma.gov/departments/information-technology/geographic-information-system-gis)
is the first destination. The [Town Public Records Center](https://www.arlingtonma.gov/departments/town-manager/public-records-center)
documents the formal route if the GIS office cannot supply an ordinary export.
Contacting either on the owner's behalf needs explicit authorization to send
that external message. The data search and repository work do not themselves
send a request.

## Integration when the export arrives

1. Cache the delivered original outside Git. Register its checksum, CRS, capture
   and update dates, source, classifications/domains and reuse metadata in
   `cities/arlington.py`. Publish only allowlisted geometry/asset attributes.
2. Distinguish carriageway, sidewalks, driveways, parking, paved recreation and
   other impervious surfaces by the actual supplied classification. Unknown
   classes remain withheld; impervious surface is not automatically sidewalk.
3. Validate Center, East Arlington/Freeman and Heights blocks against the 2025
   RGB-IR aerials. Check CRS, old/new road works, holes, intersections, original
   IDs and source-edge displacement. Hold conflicting/obsolete areas for review.
4. Prefer validated source road/sidewalk edges over width offsets. Derive a
   planting-strip candidate only from compatible curb/sidewalk/vegetation
   evidence; an arbitrary remainder is not a mapped planting bed.
5. Integrate through `arlington/environment/`, `arlington/streets/` and the
   existing Medford ground planner. Keep the OSM road graph and mapped crossing
   relationships. Sidewalk walking must remain connected and stop at genuinely
   disconnected components; do not create road crossings from surface polygons.
6. Regenerate affected environment, opening-clearance and aerial ground layers.
   Verify native buildings/heights/roofs, Town trunks and photo priority, then
   run data and desktop/phone browser checks before pushing and publishing.

Acquisition status is also recorded at `data/arlington/pavement/status.json` and
in the existing Walk environment source notice. This audit is not a claim that
the requested pavement geometry was obtained or improved.
