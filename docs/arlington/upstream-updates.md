# Selected upstream updates — 2026-12-30

Checked [OpenMedford `c8ad4544`](https://github.com/natea/OpenMedford/commit/c8ad45446bdabdddcd02847b42dde37935f385d6)
and [Open Cambridge `fa545284`](https://github.com/burhanazeem/open-cambridge/commit/fa545284024f9805472c8c5ccb6302deb9bda17e).
This is a selective integration of compatible source changes into the Medford
fork. It does not rewrite the published history or replace Arlington's renderer
and municipal records. Exact revisions and paths are recorded in
`arlington/upstream-updates.json` and the generated `build-provenance.json`.

## Applied in this pass

- Cambridge [`3c7d2689`](https://github.com/burhanazeem/open-cambridge/commit/3c7d26893093fdb8ea00b455e9b03e819f037b23):
  use the existing numeric point index for wall candidates; containment-only
  queries skip nearest-edge projection and distance calculations. Courtyard
  holes and the existing two-foot movement clearance are preserved. The frozen
  containment fixture drops from 1,672 `Math.hypot` calls to zero; this measures
  work avoided, not device frame-rate improvement. New camera/route modes from
  the same commit are not imported.
- Medford [`16fa114d`](https://github.com/natea/OpenMedford/commit/16fa114dae8c7ca0bf7a00817a9236c78a644f9a):
  cap pedestrian arrivals on each physical side of a street according to its
  length. Opposite walking directions share the same side's capacity. This is
  an illustrative spawn limit, not measured footfall or a hard occupancy limit
  after pedestrians move between edges. The rule is extracted for testing.
- Medford [`179100f4`](https://github.com/natea/OpenMedford/commit/179100f4887f7b1011ee49935317c01b9c277209):
  offset walkers follow a nearby chord through a centerline bend instead of
  switching immediately between segment normals. Existing simple people and
  Arlington's independent pedestrian graph are retained.

Arlington follow-up: browser simulation found a sideways snap when a walker
reversed near a wall or traffic lane. Reversals now reset the direction-relative
lane offset and use the existing turn blend to retain the drawn foot position.
Read-only walker diagnostics expose identity, edge distance and direction for
trajectory regression checks. Neither change supplies observed pedestrian data.

## Reviewed and deferred

- Cambridge's fuller crowns and finer leaf shapes are worthwhile visual work,
  but need a complete compatibility pass. Its newer foliage buffers use packed
  half-floats and additional channels, while this fork's `green-plan.mjs`
  merges channels into Float32 arrays and fits the older five-vertex leaf cards.
  Importing only the tree generator would break that contract. Keep Town trunk
  coordinates, species and heights fixed when adapting generation, merging,
  shaders, distance detail and picking together.
- Cambridge's researched houses, landmarks, bridge geometry and municipal
  canopy records describe Cambridge. They are not evidence about Arlington.
- Medford's permit zones, collection days and police records require Arlington
  counterparts. The current snapshot has no active transit simulation routes,
  so transit-specific vehicle changes have no present effect here.
- Remote avatar collections add substantial assets and casting dependencies;
  they are not required for these movement fixes. Live weather requires an
  Arlington location and a separate service/availability decision.

No foreign municipal layers, compiled bundles, remote avatar collections or
upstream audio assets were imported. All changes rebuild from source.

## Validation for this pass

`arlington/tests/upstream-streets.test.mjs` covers courtyard containment,
frozen pre-update movement results, negative-coordinate index bins, physical
sidewalk spawn capacity, and continuous bend direction including reverse and
very short paths. `arlington/tests/e2e/street-life.spec.js` runs 300 actual life
frames on desktop and phone, checking finite trajectories, bounded unblended
movement, unchanged road/pedestrian graph data and the 10,927 Town trees.
Validation completed: production build, 75 JavaScript tests, 36 Python tests,
50 desktop/phone browser tests, snapshot consistency and no-audio asset checks.
Source/data geometry files and the data version remain unchanged.

See [the next improvement priorities](next-improvements.md) for accuracy work
beyond this integration.

---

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
