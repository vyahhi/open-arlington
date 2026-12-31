# Arlington search coverage — 2026-12-31

The Medford renderer remains in use. Search now reads one town-wide directory
in both Walk and Atlas; the stricter facade/sign catalogue stays independent.
This pass changes names, aliases, source evidence and navigation destinations,
not roofs, building forms, facade assignments, trees, terrain or route geometry.

## Result

| Inventory | Before | After |
| --- | ---: | ---: |
| Walk destinations | 119 landmarks + 434 matched businesses | 1,112 directory destinations |
| Atlas place/business destinations | 119 | 1,112 |
| Explicit native parcel links | 112 landmark links | 1,080 directory links |
| State-listed Arlington schools covered | Not checked as a complete set | 16 of 16 |
| District schools, including Menotomy Preschool | Not checked as a complete set | 11 of 11 |
| Existing rendered business bindings | 434 | 434 |

The audit identifies 559 new destinations relative to the frozen pre-pass
name/location inventory, including 549 canonical names not previously indexed.
The two counts differ because new branches can share an existing brand name.
Examples include Kumon, Morningside Music Studio, CrossFit Accolade, Japanese
Language School of Greater Boston, and professional/health-service names such
as Minasian Becker. A listing does not establish present opening status.

See `data/arlington/search/coverage.json` for counts by category, admission rule,
source ID and exclusion reason. `arlington/search/baseline.json` pins the
previous published inventory at source commit `bf429f08`; the comparison does
not drift when the directory is rebuilt. Private/personal/residential
exclusions have aggregate reasons and redacted source IDs in the public audit.

## Sources and terms

- The existing pinned OSM extract has 957 named source elements across the
  surrounding bounding box. Its names, aliases and map points retain ODbL and
  per-element links/dates; only locations inside the native town boundary enter
  this directory.
- The existing Overture release `2026-12-16.0` has 3,540 source rows in that
  bounding box. Source confidence, category, operating-status value and licence
  contributions remain intact. Public output uses an explicit attribute
  allowlist, with no phone numbers, emails, staff/owner names or social profiles.
- The [MassGIS school directory](https://www.mass.gov/info-details/massgis-data-massachusetts-schools-pre-k-through-high-school),
  published November 2026, supplies all 16 pre-K–12 records physically in
  Arlington, including public and private schools. `cities/arlington.py` pins
  the archive SHA-256 and EPSG:26986 input. Only school code, name, address,
  town, type and point are read. MassGIS describes its data as public domain
  in its [reuse FAQ](https://www.mass.gov/info-details/massgis-frequently-asked-questions);
  its requested source credit is retained.

Raw archives and provider snapshots stay in the external cache. The combined
search database retains ODbL; source contributions retain their own grants.
The existing full Apache/CDLA licences and Foursquare NOTICE remain published.
The school directory does not establish a surveyed entrance or school-access
permission, and its mailing address can lag a physical move.

## General import rules

The renderer still uses its existing 0.90-confidence rule, commercial building
matching and reviewed venue corrections. Navigation search no longer requires
a listing to qualify for a shop facade before it can be found.

For additional Overture search destinations:

1. Require a supported organizational/place category, a point inside Arlington,
   consistent address town and no reported permanent closure. Reject personal
   names, holding entities and residential-only locations.
2. At confidence 0.90 or above, require a nonresidential location and an agreeing
   native address, or a contained nonresidential point without an address
   contradiction. High confidence alone is insufficient.
3. At confidence 0.75–0.90, require an agreeing nonresidential address plus a
   source status of open or corroboration from an independent mapped provider.
   Matching an already indexed entity can contribute aliases/provenance without
   inventing another venue. This rule applies town-wide.
4. Keep the original confidence and admission basis. Unknown, conflicting,
   residential, closed and unsupported records remain withheld and counted.

Additional OSM categories cover shops, offices, crafts, education, childcare,
fitness and other named facilities. They retain lifecycle, personal-name,
private-access, boundary and residential-location filters. Existing approved
render bindings are preserved independently of these directory admissions.

Formal school names reconcile against the current state directory. The state
school ID/location wins over a conflicting cached point. Formal school records
without a current directory match are withheld rather than presented as active
K–12 campuses. Supplementary tutoring/music/language providers use the broader
place rules. This does not claim exhaustive coverage of private programs.

## Reconciliation and spot checks

- Native parcel links use point containment or an unambiguous exact address
  near the source point. A guessed nearest parcel is never substituted.
- Exact/fuzzy names merge only at compatible locations/addresses. Shared
  aliases and provider IDs are retained. Separate known addresses remain
  separate branches; matching does not spread a tenant over an entire property.
- Search aliases include source short/alternate names, parenthesized acronyms,
  town suffixes, math/mathematics variants and legal-suffix variants. They are
  search aids, not invented legal business names.
- Menotomy's [current contact page](https://menotomy.arlington.k12.ma.us/apps/pages/index.jsp?pREC_ID=2405981&type=d&uREC_ID=2867910)
  confirms 12 Mill Brook Drive. The former 17 Irving Street state record stays
  in source evidence while a pinned OSM campus point supplies navigation.
- [Kumon's current operator page](https://www.kumon.com/arlington-ma/) confirms
  1351 Massachusetts Avenue. Its old OSM 1343 address is superseded explicitly,
  without creating a fictitious second branch.
- [New Covenant's history](https://www.newcovenantschool.org/mission-history)
  confirms its 2024 move to Lexington. The current-school reconciliation
  excludes its stale Arlington listing. Conflicting old Hardy/Lesley Ellis
  locations and former International School of Boston records stay out too.

The operator corrections in `verified.json` and `school-locations.json` are
small, auditable exceptions for discovered contradictions. They sit on top of
the general import; they are not the town-wide coverage mechanism.

## Runtime and rebuild

`npm run search:fetch` fetches/verifies only the pinned public school archive.
`npm run search:data` then builds offline from that archive, the retained OSM /
Overture caches, native parcels and the unchanged rendered-business catalogue.
It writes:

- `places.json`: complete, allowlisted directory with source evidence;
- `index.json`: compact runtime names/aliases/points/links, avoiding a full
  provenance payload in the renderer;
- `coverage.json`: reproducible before/after counts and input accounting;
- `NOTICE.txt`: attribution and limitations.

Walk preserves existing business cards and facade-bound views for the 434
rendered businesses. All other entries use existing landmark navigation.
Atlas indexes the same directory. The 32 destinations without a unique parcel
have point-only cards, source links, stable `#place=` deep links and an Open in
the Walk link; the map centers on their source point without selecting a false
parcel. Native `#lot=` / structure links continue to work.

Build with `npm run build`. Regressions cover all state school identities,
category and town-suffix queries, source/accounting/privacy rules, branch
separation, unchanged facade bindings, point-only Atlas deep links, and
portrait/desktop navigation. Run the renderer, pipeline and browser suites as
required in AGENTS.md.

Validation completed: production build, 84 JavaScript tests, 48 Python tests,
snapshot consistency and all 54 desktop/phone browser tests passed. Directory,
compact index, coverage audit and notice regenerate byte-for-byte identically.
All facade, roof, terrain, tree, aerial, street and route data files are unchanged.
