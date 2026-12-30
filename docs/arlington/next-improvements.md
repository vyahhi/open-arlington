# Next Arlington improvements — 2026-12-30

These are proposed next passes, not changes shipped with the upstream update.
Prioritize ground contact and street placement over additional roof work.

## 1. Better contact with sloping ground

The walking terrain uses a 50-foot grid. The already cached USGS 2021 elevation
export has 1,025 × 1,025 samples across 20,300 × 15,400 feet, roughly 20 × 15
feet per sample. A denser renderer grid can recover more of that existing
signal without acquiring another provider or inspecting photos.

Pilot a steep residential street and Arlington Center. Rebuild terrain with
explicit pixel-center coordinates, preserve `adjustAspectRatio=false`, and
compare source samples and interpolated ground before changing building
seating. Check foundations, thresholds, paths, trunks and pole bases together;
retain native body heights, roof envelopes and measured overrides. Terrain is
not a curb-height survey. Cache the resampled grid and measure phone loading,
mesh size and walking stability before applying town-wide.

Source: `arlington/pipeline/sources/terrain-1025.bsq.source.json`, USGS 3DEP
`MA_CentralEastern_2021_B21`, EPSG:2249. Current rendered grid:
`data/arlington/layers/terrain.json`. No terrain changes in this upstream pass.

## 2. Better roadside placement from existing evidence

Combine the retained 2025 RGB-IR access candidates, native footprints, mapped
sidewalks, street widths and barrier gaps to reject overlapping parked cars,
street furniture and illustrative shrubs. Test narrow sidewalks and driveway
mouths first. Preserve recorded Town trees and poles; suppress an illustrative
prop when evidence is ambiguous instead of moving a recorded feature.

Do not turn an occluded aerial connection into a known driveway, entrance,
material classification or public walking route. Original Town curb/sidewalk
and planting-strip vectors would improve this substantially, but the export
remains unavailable; see [the acquisition audit](pavement-vectors.md). The
prepared Town request remains unsent.

## 3. Fuller trees with the complete upstream foliage pipeline

Adapt Cambridge's crown generation, packed buffers, leaf atlas, shader channels,
distance detail and picking together to Medford's `green-plan.mjs`. Add visual
fixtures at near/mid/far distances and profile phone frame time and memory.
Hold all Town trunk positions, species and source height/width constraints
fixed. This changes rendering realism, not the accuracy of tree observations.

## 4. Facade evidence rather than additional generic decoration

Property-specific siding, porches and openings still need an authorized bulk
assessor source or explicitly licensed observations. The current 273 rich
assessor records and 25 photo overrides do not establish complete town-wide
appearance. Extend exact parcel/card joins when more permitted records become
available, preserving observed-versus-template fields and photo precedence.
Copying Cambridge house models would not establish Arlington's actual facades.
Mapillary acquisition stays paused and RentCast remains skipped.
