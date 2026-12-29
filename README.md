# Open Arlington

**An Arlington adaptation of [OpenMedford](https://github.com/natea/OpenMedford), itself a fork of [Open Cambridge](https://github.com/burhanazeem/open-cambridge).**

Live: **[vyahhi.github.io/open-arlington/](https://vyahhi.github.io/open-arlington/)** · [Atlas](https://vyahhi.github.io/open-arlington/arlington/atlas.html)

**Businesses and venues** — 434 public OSM/Overture listings matched to 149 buildings, with 44 frontage-class corrections. Business names are searchable and available in building cards. [Capitol cinema](https://vyahhi.github.io/open-arlington/arlington/walk/#capitol-theatre) and [Regent performance venue](https://vyahhi.github.io/open-arlington/arlington/walk/#regent-theatre) have separately verified categories. Listings describe tenants; exact facades and sign positions remain approximate. [Sources and matching](docs/arlington/businesses.md).

**[Assessor appearance pass](https://vyahhi.github.io/open-arlington/arlington/accuracy/#assessor)** — FY2026 house forms across 10,452 eligible main buildings; 273 verified detailed exterior records currently apply 251 paint colors and 266 siding finishes. Recorded open-porch areas steer the existing porch illustration. Color/material coverage is partial: the portal returned HTTP 403 and acquisition stopped. An authorized bulk-export importer is included. [Method, coverage and import contract](docs/arlington/assessor-implementation.md).

**[Sidewalk walking, crossings, fences and tree improvements](docs/arlington/pedestrian-environment.md)** — a separate pedestrian graph, mapped sidewalk priority, imported crossing/signal nodes and barriers, and LiDAR-informed crown envelopes. Configured through `cities/arlington.py`; Medford renderer retained, Mapillary paused.

**[Automated town-wide roof pass](https://vyahhi.github.io/open-arlington/arlington/accuracy/)** — 836 compatible LiDAR-fitted gable roofs, up from two, plus 175 adjusted floor-line counts. An automated audit checks every accepted candidate and withholds 168 incompatible profiles. No new photos or manual photo review. [Method and limits](docs/arlington/automatic-accuracy.md).

**[Arlington Center · opening-block photo pass](https://vyahhi.github.io/open-arlington/arlington/pilot/center/)** — five buildings around the unchanged default walking start: two storefront buildings, the historic church, Town Hall and Robbins Library. Open photographs steer materials and principal facades. A separately attributed OSM/USGS component restores the church's roughly 91-foot tower, omitted by the older native roofprint. [Method and limits](docs/arlington/center-pilot.md).

**[Freeman Street photo improvements](https://vyahhi.github.io/open-arlington/arlington/walk/#freeman-pilot)** — seven attributed, openly licensed 2019 Mapillary photos steer siding, broad colours, gables, full-storey counts and supported porch tiers. Two main roofs use our retained 2021 LiDAR gable fits. Photo references, credits and source evidence are available in the Walk building cards. [Method and limits](docs/arlington/freeman-pilot.md).

This uses the actual Medford/Cambridge renderer and interface: detailed buildings and storefronts, windows and rooms, branched trees and leaves, textured streets, lighting, shadows, street life, walking, cycling, rooftops and a minimap. The independent prototype renderer is replaced; its history is preserved in [open-arlington-prototype](https://github.com/vyahhi/open-arlington-prototype).

Medford is the closer starting point because its MassGIS parcels/buildings and separate municipal heights/trees match Arlington's sources. The Arlington adapter changes data contracts, paths, labels and source descriptions. Shared renderer modules remain in their upstream locations for reviewable upstream updates.

![Arlington through the upstream renderer](docs/arlington/fork-walk.png)

## Run and build

Node 24 is recommended. Versioned Arlington data is included; no GIS software, API key or paid service is needed to build and run.

```sh
npm ci
npm run build
npm run dev
```

Open <http://127.0.0.1:5182/>. `dist/` is ready to copy into the personal Pages repository's `open-arlington/` folder. Asset and data paths work beneath that prefix.

```sh
npm test
npx playwright install chromium
npm run test:e2e
```

On macOS, browser checks use installed Chrome with ANGLE Metal. Phone tests emulate a viewport, not physical phone hardware. Original upstream tests remain as reference; some require Medford-specific datasets. The Arlington target exercises the same helpers against Arlington contracts plus the preserved acquisition checks.

## Arlington records

- 18,380 structures: 15,186 MassGIS outlines and 3,194 additional town outlines.
- 17,671 supported heights: 13,491 USGS LiDAR estimates and 4,180 town elevation differences, including 986 filled gaps. Existing LiDAR estimates and source IDs are preserved.
- 12,592 native parcels and 15,655 public site addresses. No owner or mailing information.
- 10,927 planted public shade trees without removal dates, retaining species, recorded height and trunk diameter.
- 13,787 background LiDAR canopy peaks after suppressing nearby duplicate inventory crowns.
- 186 Walk tiles, USGS terrain and separately attributed OpenStreetMap streets, paths, parks and water.
- Town-informed widths for 683 road sections, 6,243 recorded pole positions and address-street entrance orientation for 10,968 building plans; 1,507 selected fronts changed. See [street-data methods](docs/arlington/street-data-pass.md).
- Style-informed windows/doors on 8,155 main-building plans, 18 mapped entrances on 13 buildings, and porch dimensions constrained by available OFP totals and sidewalk clearance. Exact openings remain inferred; see [facade methods](docs/arlington/facade-openings.md).

Derived sidewalk edges, furniture models, people, vehicles and crown widths are **illustration**. Facades use supported FY2026 assessor house forms and available exterior attributes, with remaining fields generic. The explicitly dated Freeman/Center observations take precedence, alongside 836 compatible fitted main roofs across town. The Center church tower has a separate OSM/LiDAR-supported height envelope; its tier proportions remain approximate. Another 168 accepted profiles are withheld by terrain/floor/plan guards. Window placement, paint shades, exact porch dimensions, compound roof details and hidden elevations remain illustrative. Geometry mode shows the retained source masses. No audio or external runtime services are included.

## Pipeline and upstream

`arlington/pipeline/` preserves acquisition, height estimation, municipal matching, privacy filters, checksums and validation. `arlington/build_data.py` converts that audited snapshot into existing OpenMedford contracts. It reads public assessor style/storey fields for upstream facades. The separate assessor overlay decodes full-floor story codes, excludes condominium unit floors and retains the raw values; see the appearance import notes above.

For a data rebuild, create `.venv` with Python 3.13 and install `arlington/pipeline/requirements.txt`. Raw downloads belong in ignored `arlington/pipeline/sources/`. Run that pipeline before `npm run data`. See [data methods](docs/arlington/data-and-methods.md), [municipal checks](arlington/pipeline/public/data/town-validation.json) and [migration notes](docs/arlington/fork-migration.md).

`npm run pilot:data` regenerates the Freeman and Center catalogues from reviewed observations and the versioned snapshot; it does not need raw downloads. `npm run center:measure` optionally reproduces the church component measurement from cached raw EPT data. Images retain individual licences; image-derived appearance data has separate CC BY-SA 4.0 terms in each pilot's `LICENSE.txt`. OSM geometry retains ODbL terms.

Upstream base: `natea/OpenMedford@ea11a70fa5941bbb8d761645ad777114b2d0620e`. The build emits `build-provenance.json` listing bundled modules and city adapters. Original guidance remains in `README_UPSTREAM.md` and `UPSTREAM_AGENTS.md`.

MIT credits remain with the Cambridge parcel atlas contributors and other upstream authors. Three.js, Earcut, Boston Drive cloud shaders and CC0 vehicle models retain their notices in the deployed licence file and vehicle README. Town of Arlington GIS, MassGIS, USGS and OpenStreetMap data retain their own terms; the code licence does not relicense them.
