# Next Arlington improvements — 2026-12-30

The ground-contact pass below is now implemented. The remaining items are proposed next passes.
Prioritize ground contact and street placement over additional roof work.

## 1. Better contact with sloping ground — implemented

The full corrected cached USGS raster now supplies a 25-foot terrain grid.
Foundations and entrance supports fit the finer surface, and mesh/path
triangulation agrees with the walker. Building bodies, floors and main roofs
retain their previous elevation anchors. See [source, methods and validation](ground-contact.md).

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
