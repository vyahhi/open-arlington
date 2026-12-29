# Migration to the OpenMedford fork

The application builds OpenMedford's actual `medford/walk/src/app.mjs` and shared Open Cambridge modules in `viewer/`. It does not import the prototype renderer, materials or UI. The compiler records the module graph in `build-provenance.json`.

Medford is preferred because it already separates MassGIS parcels/buildings from municipal heights, trees and OSM streets. Cambridge has more location-specific source schemas, landmarks and corridors. Medford made the regional adaptation while retaining Cambridge's architecture, foliage, surfaces and lighting.

`arlington/build_data.py` converts the audited Arlington snapshot into upstream building/parcel tiles, terrain posts, feature buckets, height CSV, compact tree table, assessor fronts, address search and skyline contracts. Source identities and the complete Arlington catalog remain represented. Square 50 ft terrain display posts are interpolated from the georeferenced original grid; this adds no measurement accuracy.

The street renderer consumes sidewalk display polygons inferred from OSM centerlines/side tags, trimmed against carriageways and footprints. These are illustration, not municipal sidewalk surveys. Canopy widths are illustrative; positions, recorded heights and trunk diameters retain their source distinction.

The original 1,004 fitted LiDAR roof profiles remain in the pipeline snapshot. The Freeman Street pilot connects two accepted profiles to the upstream shell builder, preserving fitted slopes and ridge offsets and clipping both planes to the original footprint. The automated town-wide pass now connects 834 additional compatible fitted profiles to the same shell. Another 168 profiles are withheld by plan/terrain/floor guards. Other roofs use upstream illustrations, with observed gable form for the other 18 Freeman pilot houses. Read [Freeman pilot](freeman-pilot.md) for evidence and limits.

City paths, labels, camera views, source wording and small compatibility fixes are centralized in `arlington/build.mjs`. Selected shared-renderer source backports are now tracked in [the upstream update log](upstream-updates.md) and `arlington/upstream-updates.json`. Sound and city-specific live transit/reports without Arlington data are disabled. No music or sound is downloaded or deployed. Cambridge bridge/river/paving survey fixtures are replaced by empty profile data, so foreign geography is not drawn in Arlington.

The independent application and Git history are preserved in `vyahhi/open-arlington-prototype`. The new source is an actual GitHub fork of `natea/OpenMedford`. Deployment remains in the personal Pages repository's `open-arlington/` subfolder; the root link list and TIM remain intact. Legacy prototype parcel/building links redirect to the upstream atlas; coordinate views redirect to Walk.

Checks cover acquisition/privacy/roof support, upstream terrain/facades, module provenance, absence of audio, walking/share links, search, layer switches, atlas inspection and atlas-to-Walk navigation on desktop and phone viewports. A phone viewport is not a real-device performance test.

The inherited GitHub workflows are disabled in this fork: their checks and scheduled address refresh target Cambridge datasets and scripts. Run the Arlington checks in the root README; the personal Pages repository handles publication.

The [Center pass](center-pilot.md) adds five photo-guided building appearances and a separate OSM/USGS church tower component. Its helper emits triangles and prisms into the existing merged shell; native GIS rings/heights and the default start are preserved. Center main roof slopes and facade/tower ornament dimensions remain illustrative.
