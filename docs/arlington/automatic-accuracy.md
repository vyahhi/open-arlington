# Automated town-wide roof pass

The fast route is to reuse measured data before reviewing more photographs. The current pass enables compatible profiles from all 1,004 accepted gable fits in the retained 2021 USGS snapshot, through the existing Medford shell. It adds no photo downloads, credentials, services, model calls or renderer replacement.

The deterministic audit takes under a second on the development machine. Runtime still loads and draws buildings by the existing distance/tile system; it does not draw the entire town at once.

## Coverage and guards

- 836 compatible main roofs, including the two already on Freeman Street: **834 additional roofs**.
- 168 profiles withheld: 167 leave less than the existing 8-ft floor-to-eave drawing guard under the current terrain/floor model; one has no suitable building plan.
- 175 inferred facade floor-line counts adjusted after fitting the roof.
- 138 applied roofs carry floor-count warnings, including condominium unit storey fields. These warnings do not establish errors in the source assessor record.

Arlington has 18,380 source structures. This is a geographically distributed improvement, not measured coverage for every roof. Slopes, ridge direction/offset and source identities come from accepted fits; exact hips, compound sections and dormers are not reconstructed. Source height and original roofprints remain unchanged. Roof triangles stay clipped inside those roofprints. No fit is applied to a body drawn only from assessor storeys when its source-height layer is disabled.

Floor lines are **inferred**, except for existing photo-pilot observations. The procedure keeps a whole-building assessor count when each floor fits a 7.2–15-ft drawing range under the fitted eave; otherwise it estimates a count around 10.5 ft per floor within that range. Those are renderer bounds, not a building-code or survey conclusion. Condominium use/style storey fields are not trusted as whole-building counts. Native assessor fields are retained and the inspector identifies this inference separately.

## Reproducibility

`npm run build` runs `arlington/accuracy/audit.mjs` before bundling. It reads versioned GIS, terrain, assessor and fitted-roof data. It writes `data/arlington/accuracy/report.json`: all 1,004 candidates, applied/withheld status, source identities, floor inferences, warnings and eight geographically distributed comparison examples. There is no dependence on raw EPT downloads for this pass.

The public `arlington/accuracy/` page exposes counts, rooftop comparison links and a searchable exception queue. `?pilot=off` keeps the original illustration for comparison, disabling both the automatic fits and the photo pilots. Default loading enables compatible roof fits alongside the Freeman/Center photo observations. Generic wall materials and paint are unchanged outside those photo pilots.

Tests check every candidate, retained source height and assessor fields, triangle clipping and area, withheld fallback, floor-count semantics, comparison modes, and desktop/phone loading at opposite ends of town. Fit residuals use the same LiDAR acquisition; they are not independent field accuracy.

## What still needs photos

Matching paint, cladding, exact window/door layouts, porch enclosures and renovations needs better facade evidence. A next scalable photo pass would group open images by sequence and building, estimate broad appearance automatically, retain source/licence/date/confidence, and send only low-confidence or conflicting cases to review. The audit queue provides the starting priorities. This pass does not claim to have run that photo-inference workflow.
