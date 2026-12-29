# Freeman Street: 20-house pilot

Photo evidence and attribution appear in the existing Walk building cards; there is no separate public Freeman page.
Walk: https://vyahhi.github.io/open-arlington/arlington/walk/#freeman-pilot

The existing OpenMedford application, shared Cambridge renderer and controls remain the application. No second scene, renderer or walking system was introduced. All shared upstream files remain unchanged on disk. Guarded build adapters attach a bounded data overlay and route two supported roof profiles through the existing shell mesh builder.

## Selection and evidence

Twenty main residential structures are selected through original parcel overlap, largest-structure identity and Freeman Street site address: 19, 23–25, 26, 27–29, 30, 32, and 61–74 (the 14 houses in that northern group). There are no duplicate houses for condo units. Orvis-addressed corner buildings and the obstructed photos farther south are excluded.

Seven original 2048-pixel photos were obtained through the public Mapillary viewer's **Image details → Download image**, with photographer, date and CC BY-SA link visible. No API credential, Google imagery or real-estate photos were used. Photographer: **martinlaird**, capture date **18 December 2019**. The originals remain unchanged. Their source links, locations, hashes and image files are in `data/arlington/pilot/freeman/pilot.json`. Every house has a photo ID and a written image-location/evidence note. Images overlap and show several houses; the note identifies the intended frontage. These are manual visual associations, not an independent street survey or exact photogrammetric registration.

`arlington/pilot/observations.json` records broad siding/colour categories, two full storeys (attic excluded), gable form, and open porch tier counts only where judged visible. A null porch count remains unresolved and retains upstream illustration; zero suppresses an open porch where the view shows an enclosed front. Colours are approximate display interpretations, not calibrated paint values. Some distant/partly clipped observations have lower confidence, explicitly noted. The current property may differ from 2019.

Photo-derived appearances and observations are **CC BY-SA 4.0**, separately from MIT application code and source GIS/LiDAR terms. Image adaptations/data retain attribution and share-alike. Walk's footer links to the attributed evidence page; inspected pilot records link to their photo and method. No image textures are pasted onto buildings: their approximate appearances steer the existing upstream materials and porch generator.

## Measured roof support

Only **61 and 63 Freeman Street** have accepted simple-gable fits in the retained 2021 USGS sample. Their original structure IDs, heights, roof slopes, normal, ridge offset, fit residuals and return counts are unchanged. Each main roof is split at the fitted ridge, clipped to the original source footprint, and its end walls meet that profile. The existing top/height is retained and the display-terrain base is unchanged. The fit is not promoted to a complete roof survey: dormers, chimneys, compound sections and recent changes are unmodelled.

The other 18 houses use observed gable form but retain illustrative pitch/dimensions. The separate automated town-wide pass enables 834 additional compatible profiles; 168 remain withheld by drawing guards. Held-out residuals show agreement with the same sampled LiDAR acquisition, not independent real-world accuracy.

Whole-building visual floors are separate from raw assessor storey fields, especially condo records describing a single unit/floor. Original assessor records are never overwritten. GIS outlines, supported height values, source identities and positions are unchanged. Exact facade openings, rear elevations, porch widths/depths and dormers remain upstream illustration. Observed porch tiers are used only where upstream's existing width and street-clearance checks permit them.

## Reproduce and compare

`npm ci && npm run build` uses included data and needs no GIS downloads or API key. `npm run pilot:data` regenerates the catalogue from the versioned snapshot, references and observations using the local Python environment. `npm run data` regenerates the upstream contracts and then the pilot catalogue.

The Walk retains shared comparison viewpoints: `?pilot=freeman` enables the overlay, and `?pilot=off` uses the original seeded illustration. The appearance overlay is on by default for these 20 houses; town-wide fitted roofs remain active elsewhere. The Freeman Street Places entry opens the Walk directly. All photo files are hosted with the site, so opening the pilot makes no third-party runtime requests.

Checks verify 20 unique main-building identities, original GIS/height/assessor values, safe viewpoints, seven image checksums and licences, two faithful clipped roof profiles, unchanged non-pilot paint and source heights, inline source cards, comparison views and successful photo loading. Desktop and phone viewport checks exercise the existing application. Phone viewport checks do not establish real-device performance or independent facade accuracy.
