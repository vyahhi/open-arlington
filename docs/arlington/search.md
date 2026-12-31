# Arlington place and business search

The current town-wide directory is documented in [Search coverage](search-coverage.md).
Both Walk and Atlas now index 1,112 destinations, including all 16 Arlington
schools in the pinned MassGIS/DESE directory and all 434 existing facade-bound
businesses. The older OSM-only / one-supplement implementation below is retained
as history. Normal builds use the committed compact index; `search:data` rebuilds
the directory offline, and `search:fetch` verifies the pinned school archive.

---

# Original public-place search

The Medford fork's search UI and address/street loaders remain in use. Arlington's
build adapter adds 118 public places from the already pinned business/place OSM
extract plus one operator-verified Overture supplement: schools, libraries, parks, civic facilities, museums and other named
landmarks. It previously indexed only six featured places plus business listings.
Normal builds use cached data and committed verification facts; no live API calls,
photo analysis or directory scraping are needed.

`npm run search:data` rebuilds `data/arlington/search/places.json` offline from
`~/Library/Caches/open-arlington/businesses/osm-places.json`. The builder loads
the origin and projection from `cities/arlington.py`, filters to the native town
boundary, and publishes an explicit attribute allowlist. Contacts, operators,
ownership, opening hours and raw tags are omitted. Each record retains its OSM
URL, snapshot date and ODbL attribution. Closed/disused and explicitly private
records are excluded. This is a dated map inventory, not a claim of exhaustive
or current operating status.

Search accepts official names, supplied aliases and unordered word prefixes
(“bishop school”), normalizes common street abbreviations and Massachusetts/Mass,
and tolerates one spelling edit in words of at least four letters. Exact names
rank above partial/category matches across places, businesses and streets.
Numbers are never fuzzed. Duplicate featured and mapped places at the same
location collapse to one result. The same matching rules and 112 unambiguous
point-in-parcel associations are available in Atlas.

Place coordinates come from map nodes or representative polygon points; they
are not observed entrances. Walk uses its existing address navigation to stand
on the nearby pedestrian network facing the landmark. Atlas selects the native
parcel containing the place point; seven places without such a parcel are
searchable only in Walk. These features do not change the pedestrian graph,
building shapes, facade evidence or the six featured start views.

Regression coverage includes Bishop School, Robbins Library, Fox Branch,
Stratton, typo handling, full street names, cinema search, stable parcel IDs and
desktop/phone navigation in both Walk and Atlas, including RSM and its full-name aliases.

## Verified RSM supplement — 2026-12-30

Russian School of Mathematics was present in the cached Overture release but
excluded from the storefront business index: its generic `education` taxonomy
is outside the storefront categories, and its 0.77 source confidence is below
the normal 0.90 threshold. The original landmark index only read OSM, which had
no RSM entry. Its full name also does not automatically supply “math” or the
“RSM Arlington” branch alias.

The [official Arlington campus page](https://www.mathschool.com/locations/arlington)
confirms the branch and 50 Mill Street address. `arlington/search/verified.json`
records that verification, search aliases, the exact Overture ID and the pinned
cache digest/release. The existing source point falls unambiguously in native
parcel `F_748278_2977764`, whose address is `30-50 MILL ST`. The builder requires
operator, cached record and native parcel addresses to agree and rejects
closed records or changed source snapshots. The shared address-range matcher
remains in the business pipeline; its import now also works from this module.

The 0.77 confidence is retained as evidence. No general confidence threshold
is lowered and no other low-confidence place is automatically admitted. The
supplement identifies a tutoring tenant and a navigation point; it does not
claim a surveyed entrance or change the whole building's use or facade. It
is searchable as “russian school of math”, “Russian School of Mathematics”,
“RSM”, “RSM-Arlington” and “RSM Arlington” in both Walk and Atlas.

The record preserves its Overture/Foursquare contribution licences, source ID,
release, update dates, raw name/category/confidence and dated operator source.
The combined search database remains ODbL; individual Overture contributions
retain Apache 2.0 / CDLA Permissive 2.0. Notices link the existing full licence
copies and Foursquare NOTICE under `data/arlington/businesses/`. No contact
details, personal names, logos or photographs are added.

Validation for the RSM fix: production build, 79 JavaScript tests, 43 Python
tests, snapshot consistency, deterministic catalogue regeneration and 52
desktop/phone browser tests passed. Existing business, facade, roof, terrain
and horizontal street/route catalogues are unchanged.
