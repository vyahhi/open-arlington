# Windows, doors and porches

This pass uses the existing Medford window, glass, door and porch generators through guarded Arlington build adapters. Shared `medford/walk/src/` and `viewer/` files are unchanged. It adds no facade reconstruction service and does not rebuild the app.

## What data actually supports

The existing FY2026 assessor import supplies whole-building house forms and, for 273 verified exterior records, some aggregate open-porch areas. The known public assessment cards have dimensioned component/area **plan sketches**, not elevations identifying facade window or door positions. No accessible town-wide sketch/subarea geometry export was found. The refused WebPro portal was not retried, enumerated through another host or bypassed. No raw card, sketch graphic, photograph, owner information or financial field is published.

The current public Arlington structure layer schema was checked: it has native structure identifiers, geometry, structure type, area and elevation fields, but no window, door or porch component coordinates. The Town's separate `townhall_doorways` line layer describes a single photo-supported landmark, not residential town-wide coverage. Existing landmark photo evidence takes precedence.

A pinned OSM query covers the complete Arlington boundary plus neighboring context. It returns 43 entrance records, of which 14 are outside Arlington and one lacks a native wall within 10 ft. The remaining 28 match native structures. A separate query returns **zero mapped windows, zero porch features and five unrelated building parts**, which are not used as facade or roof evidence. Metadata, exact queries, as-of times and raw-download checksums are in [catalogue.json](../../data/arlington/openings/catalogue.json).

Sources: [Town public-card notice](https://www.arlingtonma.gov/Home/Components/News/News/12812/16?cftype=News), [prior rich-export audit](bulk-export-search.md), [Town structure schema](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Structures_%28view%29/FeatureServer/4), [OSM entrance tagging](https://wiki.openstreetmap.org/wiki/Key:entrance), [OSM window tagging](https://wiki.openstreetmap.org/wiki/Key:window).

## What changed across town

8,155 drawable main-building plans use house-style window families: 3,469 Colonial, 1,352 Cape, 1,294 conventional, 1,102 Ranch, 515 Victorian, 201 Tudor, 128 modern, 90 apartment and four Federal. Condominium unit forms do not substitute for whole-building form, secondary buildings do not inherit the main house's details, and all 25 photo overrides retain precedence.

An explicit traditional style now selects traditional details even when the source construction year is after 1960. Previously, the upstream period selector treated every post-1960 house as modern before checking Colonial or Cape style. Traditional houses get proportionate single double-hung windows instead of automatic six-foot twin groups; window patterns stay consistent across one building's bays and floors. Nearby relief and distant masks use the same family policy and opening centers, with the upstream's simpler distant trim retained. Model-era parameters select the illustration and **never overwrite raw construction years**. Dimensions, sash/muntin patterns and window counts remain inferred.

Unsupported seeded shutters, two-storey projecting box bays and random side entrances are suppressed on supported profiles. Door sidelights and transoms follow the same broad style policy. Random columned porticos give way to the existing simpler hood where no supporting component geometry is available. These are conservative visual choices, not observations of each house.

18 mapped entrances can be rendered on 13 buildings after photo precedence, commercial storefront protection, native-wall/corner checks and near-duplicate suppression. They are placed at their projected wall coordinates rather than snapping to the nearest procedural window bay. A unique `entrance=main` can override the inferred address-street front; emergency/service doors cannot. Existing shop door layouts and business signs are retained. The inspector gives the OSM node link and projection distance. Source points and projection offsets remain distinct; door width, style and ground-floor elevation are still illustrative unless supported by separate facts.

Porches use the existing complete OFP-area evidence. The recorded total constrains the budget for one inferred front portion; it does not establish front location, enclosure, dimensions or number of stacked/rear components. Width stays within the native wall and total area; depth reserves space for terrain-dependent steps and the estimated outer sidewalk edge. A zero OFP area suppresses an open porch without asserting absence of an enclosed porch/deck. Unknown area remains unknown. Missing sketch orientation is not guessed into a new measured building component.

The [offline report](../../data/arlington/openings/report.json) records actual coverage, rendered porch-budget checks, mapped entrances, comparison views and limitations. Original source footprints, body/floor geometry, elevations and main roofs are unchanged.

## Repeat and verify

Normal `npm ci && npm run build` is offline and uses committed derivative facts. `npm run openings:data` reassembles from `~/Library/Caches/open-arlington/openings/`; `arlington/openings/fetch.py` explicitly refreshes public OSM facts. Acquisition stops on errors. Only allowlisted entrance/door/accessibility/level/dimension tags survive publication; OSM editor identities and unrelated tags are omitted.

`npm test`, the Python pipeline tests and desktop/phone browser tests check source-field preservation, unchanged roofs/bodies, photo/condominium precedence, window policy and proportions, inferred porch area/clearance, ambiguous building matches, mapped door projection and inspector evidence. Existing business/street/photo regressions still run. For a controlled visual comparison, use the same view hash with `?openings=off` versus the default.

Town factual attribute terms remain separate from MIT application code. No named Town open-data licence is invented. OSM-derived entrance data retains ODbL 1.0 and attribution. See [NOTICE.txt](../../data/arlington/openings/NOTICE.txt). No new sketch graphics or external photographs are redistributed.

To replace illustration with measured opening positions, an authorized exterior-elevation dataset or geographically matched reusable street imagery is still needed. An authorized CAMA sketch export could improve attached porch/wing plan geometry, but it cannot supply window elevations that were never recorded in those sketches.
