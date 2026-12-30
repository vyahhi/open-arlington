# Open historic styles and the next data sources

Implemented 2026-12-30 UTC. The Medford fork now uses the public MassGIS/MHC
historic inventory to refine selected illustrative window/door styles.

## Actual coverage

The [June 2026 inventory](https://www.mass.gov/info-details/massgis-data-mhc-historic-inventory)
contains 1,272 Arlington resources, including 1,216 building records. The import
excludes 47 marked demolished, unknown/unsupported styles, conflicting style
combinations and unsafe matches. Exact normalized site address plus native
parcel containment must agree; an eligible native main building must lie
within 30 feet of the original point. Condominiums and ambiguous multiple
building/record matches remain withheld. The source point is never moved.

523 records match native buildings, including 215 with generic assessor forms.
371 existing residential façade templates use the historic style, and 166
actually change family. Other matches retain existing photo, commercial or
drawing precedence. Greek/Classical Revival and Italianate/Second Empire now
use the upstream renderer's corresponding detail periods. Supported colonial,
federal, Victorian and modern categories reuse existing families. Multiple
labels are accepted only when all map to one supported broad family.
Craftsman, English Revival, unknown and conflicting combinations are currently
withheld instead of inventing a style crosswalk.

These are **historical architectural attributes, not measured current facades**.
Individual observation dates are unavailable. Construction dates are inconsistent
source text and never replace assessor years. The style templates' dimensions,
sash patterns, trim and entry details are illustration. No exact opening survey,
current paint or siding is inferred. Roofs, footprints, heights, floor counts,
materials, years, porch budgets and mapped entrances retain their existing data.
All 25 photo overrides keep precedence.

Each matched building's existing Walk card now shows its MHC identifier, recorded
style, source and limitations. `?historic=off` compares the previous facade at the
same view; the comparison flag survives URL updates and reloads. There is no
separate report page and no external runtime API call.

## Reproduction and rights

`cities/arlington.py` pins the public distribution URL, ZIP checksum, CRS and
release date. The raw statewide archive and retrieval receipt stay outside Git
at `~/Library/Caches/open-arlington/historic/`. Explicit acquisition is
`npm run historic:fetch` (one request, checksum checked, no retries on refusal).
`npm run historic:data` checks
that pin and builds the allowlisted catalogue offline. `npm run build` audits
the actual rendering and writes `data/arlington/historic/report.json`, including
example views. No source images, historic names, makers or ownership text are
imported. Other city profiles are unchanged.
After a general native-data rebuild, regenerate the historic joins before building
the viewer; row/structure mismatches fail closed.

[MassGIS's reuse FAQ](https://www.mass.gov/info-details/massgis-frequently-asked-questions)
identifies its data as public domain and requests source credit. Credit:
Massachusetts Historical Commission; MassGIS (Bureau of Geographic Information),
Commonwealth of Massachusetts EOTSS. This applies to the distributed facts;
no separate form photograph/sketch rights are assumed.

## Most useful next sources

| Source | What it could improve | Current status |
| --- | --- | --- |
| [2025 MassGIS aerial imagery](https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery) | Driveways, paths, parking, additions and vegetation context | Implemented: [automatic residential paving and shrub-support pass](aerial-ground.md). Current wall paint, exact entrances and public access remain unknown. |
| Arlington original EdgeOfPavement, ImperviousSurface and PavementMarking layers | Actual road/driveway edges, planting strips and corner shapes | Source-layer names verified in the Town vector basemap. The tile service disables export; obtain the original vectors through normal GIS/public-record channels. No request has been sent and disabled export has not been bypassed. |
| [MassDOT pedestrian curb cuts](https://gis.massdot.state.ma.us/arcgis/rest/services/Assets/PedestrianCurbCuts/FeatureServer/0) | Better ramp/corner anchors | Earlier audit confirmed 63 points inside Arlington, public-domain terms. Partial coverage; do not infer an accessible route or road crossing from a ramp point alone. |
| MHC inventory forms and local historical surveys | More specific original form/material descriptions for selected houses | Useful dated evidence; availability and rights for individual documents/images need checking before importing more than these bulk style facts. |

After the automatic aerial pass, original Town pavement/site vectors remain the
best way to replace approximate ground edges with mapped ones. Additional national
property APIs would not resolve those placements or provide measured windows.
Rich current assessor color/material records still require an authorized bulk
export; the refused portal has not been retried.
