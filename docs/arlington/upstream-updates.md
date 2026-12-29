# Selected upstream updates — 2026-12-29

Compared Arlington's Medford base `ea11a70` with
[OpenMedford `83ef132`](https://github.com/natea/OpenMedford/commit/83ef1323d3d88a0d2f5052c22392249a481e4173)
and [Open Cambridge `5d76e899`](https://github.com/burhanazeem/open-cambridge/commit/5d76e899d2633bc1afcd50dec83ba4e4e9c5b27e).
Exact commits, source paths and adaptations are recorded in
`arlington/upstream-updates.json` and the deployed `build-provenance.json`.

## Applied

- Medford [`db9f165`](https://github.com/natea/OpenMedford/commit/db9f165eee696a5d537c6d2c3dfcbd1fa734b550):
  held-key walking can continue beside a wall on a narrow sidewalk. It retains
  collision checks and the existing Arlington pedestrian/barrier adapter.
- Medford [`70c48da`](https://github.com/natea/OpenMedford/commit/70c48daf157d5888e281f40082714d220b0b21e2):
  corner storefront floors consider other long street-facing walls, bounded to
  a three-foot adjustment. This prevents uphill doors/windows sinking into the
  sidewalk; native outlines, source heights and roof guards remain in force.
- Medford [`0dc4ce5`](https://github.com/natea/OpenMedford/commit/0dc4ce5899f4325d9e253e73c6668d532170f345):
  pedestrians have oval shoe soles instead of rectangular plates.
- Medford [`cc09a22`](https://github.com/natea/OpenMedford/commit/cc09a22009b194cc3fcb47076edecdc312bb7a0d):
  compact phone toolbar, a Display sheet, responsive portrait/landscape controls,
  and retention of the last rendered view during a distant phone jump. Controls
  move as the same DOM nodes and return to the desktop toolbar after resizing.
  The renderer exposes whether its street section reaches the destination.
  Arlington removes the absent sound control from the sheet's node list.
  The stylesheet URL is content-versioned so returning visitors load its matching
  layout together with the updated script.
- Cambridge [`93d67813`](https://github.com/burhanazeem/open-cambridge/commit/93d678136620abe0396bcd1e139a8b790adf452d):
  reuse consecutive terrain samples for corners of the same upright. Adapted
  to the existing synchronous detail draper and the Medford lamp/tree generator.
  The regression fixture needs two ground queries rather than three, with the
  same resulting coordinates, including transformed parents and level-top
  meshes. This is a work-reduction check, not a measured device speedup.

These are source-only backports/adaptations with upstream attribution, not a
full merge or history rewrite. The local build regenerates Arlington bundles.

## Intentionally left out

Medford's collection-day code/data describes its municipal street schedule,
not Arlington's. Detailed truck and rider work adds models, dependencies and
illustrative traffic beyond this compatibility pass. The newer Medford Atlas
changes its parcel-record contract; Arlington retains its existing public
allowlist and newly added landmark search instead of swapping schemas.

Cambridge's parking/crowd stability work targets `viewer/avenue-life.mjs`, not
the Medford `life.mjs` used here. Copying that renderer would replace the fork's
street-life architecture. Most other recent changes are researched Cambridge
buildings, bridge/river geometry, canopy datasets or optional simulation modes.
They are not Arlington evidence. The open Medford PR for per-wall ground
seating changes more building geometry and is not yet a merged upstream fix.

No upstream compiled bundles, foreign municipal layers, audio or music assets
were imported. Git inspection used blob-filtered fetches and explicit source
paths. Arlington's native records, commercial API pilot, private credentials,
untracked Mapillary prototype, personal homepage and TIM remain separate.

## Validation

The existing roof, assessor, facade, street and pedestrian audits remain in
place. New regressions cover narrow-corridor movement and wall collision,
bounded storefront floor adjustment, equivalent terrain draping, portrait and
landscape phone menu bounds, restoration of original control nodes, and distant
landmark navigation. Existing desktop/phone suites also cover the new compact
control paths through the Display menu.
