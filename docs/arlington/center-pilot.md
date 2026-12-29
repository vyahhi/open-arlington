# Arlington Center appearance pass

The default Walk remains at local `[2874.7, -96.8]`, heading 100°, on Massachusetts Avenue. Five nearby structures now have a bounded photo overlay in the existing Medford renderer. Freeman's 20 houses and two fitted roofs remain enabled.

## Evidence and changes

| Native structure | Native parcel address | Correction |
| --- | --- | --- |
| 228287_907379 | 713–715 MASS AVE | One-storey brick shop row, flat roofline; suppress seeded changes of material, parapet, crown and awnings between invented sub-buildings. The source outline also overlaps the 705 parcel. |
| 228249_907384 | 727–733 MASS AVE | Two-storey red masonry corner building, pale trim, flat roof. |
| 228229_907407 | 735 MASS AVE | White clapboard nave, classical front, blue doors and tiered blue-capped tower. Separate OSM/LiDAR front projection fixes the omitted tower. |
| 228278_907306 | 730 MASS AVE | Town Hall: buff sandstone, two principal levels, three arched entrances facing Mass Ave, shallow roof and cornice. Follow the July 2024 photo without the upper lantern; current restoration status is unverified. |
| 228382_907297 | 680 MASS AVE | Robbins Library: retain native 680 address; display public address 700 Massachusetts Avenue separately. Six principal arch bays, central pedimented entrance, cornice and shallow slate roof. OSM way 31495194 overlaps this structure at IoU 0.804. |

Six images, preserved with per-image dates, URLs, licences and SHA-256 hashes, are listed in `data/arlington/pilot/center/catalogue.json`. Daderot's Commons photos are CC0; Tim Pierce's older Town Hall facade is CC BY 3.0; martinlaird's 15 December 2019 Mapillary image is CC BY-SA 4.0. Provider-sized downloads have no local image edits. The image-derived observations and appearance data are offered under CC BY-SA 4.0, separate from code and GIS terms.

One Commons shop image titled “705–797 Massachusetts Ave” actually depicts the pizza/burger frontage near Ramsdell Street. It was excluded after visual inspection, rather than assigned to 713–715 by its broad title.

## Why the church was too short

The retained 2011 MassGIS roofprint covers the nave but omits the projecting tower. Its 46.8-ft whole-footprint LiDAR estimate is consequently a nave height. OSM way 39561105 version 7 (13 July 2021) includes the projection. Within its four-corner front projection, the existing cached 2021 USGS EPT provides 146 class-6 roof returns. Their p99 minus the retained 60.8-ft NAVD88 ground-ring median is **90.61 ft**, with three returns within 0.25 ft of that peak and 85 returns above 55 ft.

`measure_tower.py` reproduces the measurement from cached EPT nodes, verifies support, and records node hashes. This uses ancestors through depth 10, not full-density data. It is an estimate, not independent survey accuracy. The p95 helps bound the approximate blue cupola below the supported peak/cross. Tier heights, exact widths and ornamental shapes are photo-guided, not individually surveyed.

The renderer adds the front projection and tower as a **separate component**, attributed to OSM contributors (ODbL) and USGS. The native MassGIS identity, ring, 46.8-ft height and assessor fields remain intact. `drawnTop` includes the additional component; the inspector explains both heights. Geometry mode retains the original source mass. This avoids silently changing a source record to match an image.

## Implementation and limits

`arlington/pilot/profile.mjs` indexes both pilots. The build adds guarded hooks to the original `fronts.mjs`, `buildings.mjs`, `shell.mjs`, `geo.mjs` and `ui.mjs` in memory. Shared renderer files remain unchanged on disk. The new landmark helper feeds Medford's merged shell triangles and prisms, sharing its materials, lighting, picking records and shadows; it is not a new viewer or engine.

Main landmark roofs are first triangulated inside their original concave roofprints and subdivided for shallow photo-guided hip/gable envelopes. They do not use bounding rectangles that stretch across missing corners. These five structures have **no accepted measured gable fit**. Main roof heights are retained, and the separate tower has its own LiDAR-supported envelope. Roof slopes, hidden elevations, exact windows, masonry joints, shop widths, paint and current tenants remain illustrative. Portrait views can crop a nearby tower; turn/step back to see it.

`?pilot=off` disables both appearance pilots for comparison. Default loading enables both; `?pilot=center` and `?pilot=freeman` are preserved in share URLs. The evidence page links to each record and the original illustration.

## Reproduce and verify

```sh
npm run pilot:data          # versioned observations, photos, source snapshot and tower profile
npm run center:measure      # optional: cached raw EPT + Python GIS dependencies required
npm run build              # versioned files only; no raw GIS cache or API key required
npm test
npm run test:e2e
```

Tests cover source identity/height preservation, the library address distinction, image licences/checksums, roof area/clipping, the separate tower envelope, uniform storefront overrides, unchanged non-target plans and opening location, share URLs, all evidence assets, and desktop/phone loading. Browser emulation is not a physical phone test.
