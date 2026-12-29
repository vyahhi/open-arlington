# Automated street-level pass

The existing Medford renderer now uses an Arlington street adapter for the walking view. It changes entrance orientation, the relationship between porches and sidewalks, long-building facade continuity, road/sidewalk widths and pole placement. It does not move buildings or alter their main roof models.

## Building forms and placement

The offline audit examines 17,968 drawable building plans. For main structures, the assessor address street is normalized (`MASS AVE` and `Massachusetts Avenue` agree), and candidate body walls must face a segment of that street within 110 ft. This produces 10,968 address-street matches and changes 1,507 selected front walls, including 202 for which the old 70-ft search found no front. The existing nearest-street planner remains the fallback. All 25 photo-supported fronts, source footprints, body levels, elevations and main roofs are retained.

These are **inferred entrance sides**, not measured doors. A long wall's upper finish, paint, trim and window type now stay consistent with the building look rather than changing at seeded tenant divisions. Ground-floor tenant accents and signs remain separate; existing parapet and roof settings are retained. Photo observations take precedence. On matched road segments, generated porches are withheld when there is less than 6 ft between the building front and the derived outer sidewalk edge, and porch depth stays within that clearance. Assessor porch area still does not establish its exact location or dimensions.

## Town road widths and sidewalks

Sources:

- [Arlington_Roads](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Roads/FeatureServer/0): 2,160 Arlington records among 2,188 downloaded features. Data-last-edit metadata is dated July 2026. Retrieval dates and checksums are in the published report.
- [Arlington_Street_Poles](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Street_Poles/FeatureServer/0): 8,130 downloaded points, including neighboring towns. Data-last-edit metadata is dated February 2023. Service edit dates do not establish individual survey dates.
- Existing pinned OpenStreetMap roads and separately mapped sidewalk lines, © OpenStreetMap contributors, ODbL 1.0.

Road matching requires the same normalized name, distance at most 18 ft, direction agreement within about 26 degrees, and one width/sidewalk profile covering at least 80% of an unchanged OSM way. Left/right are reversed when digitizing directions oppose. **Surface_Wd** supplies pavement width in feet; **ROW_Width never becomes pavement width**. LT_Sidewalk and RT_Sidewalk are numeric sidewalk widths in feet, not Boolean presence flags.

683 ways receive Town widths: 552 residential, 44 secondary, 37 primary, 33 trunk, 12 tertiary, four unclassified and one service way. The other 1,428 retain OSM widths or class defaults; many are unnamed service ways, expressways or outside-town context. Thirteen divided-carriageway ambiguities, 48 missing/implausible profiles and five footprint conflicts are explicitly withheld. Ambiguous spatial/name matches are not forced.

1,788 derived sidewalk polygons use matched left/right widths and meaningful zero-width sides. Separately mapped OSM sidewalks remain even where an older Town record says zero. Unmatched eligible roads retain illustrative five-foot sidewalks, subject to OSM side/no-side tags. Polygons are clipped away from native buildings and road surfaces. Width-informed offsets are **not surveyed sidewalk or curb polygons**; setbacks and current conditions may differ. Road coordinates and navigation topology remain identical to the baseline OSM graph. The City layer switch controls the inventory overlay and falls back to the original OSM display when off.

## Recorded pole placement

6,243 retained Town points replace regularly spaced generated lamps: 2,907 utility poles with lights, 2,424 bare utility poles, 843 other light poles and 69 decorative light poles. Exclude 1,662 neighboring-town points, 200 signal/pedestrian-signal poles from the lamp layer, and 25 conflicts with native buildings. Coordinates are rounded to 0.1 ft for the renderer, never snapped to curbs.

Bare utility poles have no invented cobra head or lamp glow. Decorative inventory types select a simple decorative model. The inventory's height field has no stated unit in the captured metadata, so its raw value is retained but not used as a measured model height. Heights, arms, crossarms, exact decorative profiles and facing direction remain illustrative. Wire connectivity is unavailable, so the recorded poles do not receive generated wire connections.

## Reproduce and verify

`npm ci && npm run build` uses the versioned derivative data without live services or raw downloads. `npm run streets:data` reassembles from `~/Library/Caches/open-arlington/streets/`; `arlington/streets/fetch.py` explicitly refreshes allowlisted source attributes. HTTP errors stop acquisition; there is no access-control bypass. After a general `npm run data` rebuild, rerun `npm run streets:data`, `npm run environment:data` and `npm run openings:data` to restore the inventory, pedestrian environment and facade references. See [the pedestrian environment pass](pedestrian-environment.md).

The source allowlists exclude ownership, editors, contacts and private notes. Both Town layers' captured copyright fields are blank; no named open-data licence is asserted. Metadata, factual-attribute attribution and the ODbL terms for the OSM-derived database remain separate from MIT application code. See [the published notice](../../data/arlington/streets/NOTICE.txt), [machine-readable source/matching/front audit](../../data/arlington/streets/report.json) and `profiles.json` for per-way Town record references and retained factual fields.

Checks cover opposing left/right direction, ambiguous matching, native-building/sidewalk exclusion, original OSM identities/coordinates/tags, precise pole positions, tile-boundary duplication, address-based corner orientation, photo precedence, and unchanged body/roof geometry. Browser checks cover desktop and emulated phone walking views, business signs and the existing photo/assessor/roof regressions.
