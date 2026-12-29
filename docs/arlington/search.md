# Public-place search

The Medford fork's search UI and address/street loaders remain in use. Arlington's
build adapter adds 118 public places from the already pinned business/place OSM
extract: schools, libraries, parks, civic facilities, museums and other named
landmarks. It previously indexed only six featured places plus business listings.
No new API calls, photo analysis or directory scraping are needed.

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
location collapse to one result. The same matching rules and 111 unambiguous
point-in-parcel associations are available in Atlas.

Place coordinates come from map nodes or representative polygon points; they
are not observed entrances. Walk uses its existing address navigation to stand
on the nearby pedestrian network facing the landmark. Atlas selects the native
parcel containing the place point; seven places without such a parcel are
searchable only in Walk. These features do not change the pedestrian graph,
building shapes, facade evidence or the six featured start views.

Regression coverage includes Bishop School, Robbins Library, Fox Branch,
Stratton, typo handling, full street names, cinema search, stable parcel IDs and
desktop/phone navigation in both Walk and Atlas.
