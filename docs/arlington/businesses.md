# Public business listings in the existing Medford fork

The previous Arlington adapter fetched OSM streets/parks/water but no business
POIs, and wrote an empty `walk/fronts/signs.json.gz`. Medford's existing sign and
shopfront machinery therefore had no business names to render. Its assessor
classifier also did not recognize Arlington's `Comm. Block` style: Capitol's
mixed-use `202–218 MASS AVE` parcel, use `013`, became a house.

This pass uses public business/place data and keeps the actual Medford renderer.
No Google Maps/Yelp scraping, business photographs, logos, recorded audio or new
viewer is involved.

## Sources and coverage

- OpenStreetMap named shop/amenity/office/craft/place extract, 29 December 2026:
  957 named POIs in the bounding box before town-boundary and business filters.
- [Overture Places](https://docs.overturemaps.org/guides/places/), pinned release
  `2026-12-16.0`: 3,540 bounding-box places before filtering. Current taxonomy and
  `basic_category` fields are used; the removed legacy `categories` field is not.
- [Capitol operator](https://www.capitoltheatreusa.com/contact-us/): confirms a
  movie cinema at 204 Massachusetts Avenue.
- [Regent operator](https://regenttheatre.com/general-information/): confirms a
  performing-arts venue with live events and screenings at 7 Medford Street.
  The OSM cinema tag is retained as raw evidence; the verified theatre category
  takes precedence in the application.

After town-boundary clipping, category/privacy/closure/confidence filters,
deduplication and compatible footprint matching, **434 business listings match
149 native structures**, with **44 derived frontage-class corrections**.
These are listings and ground-floor uses, not 434 exclusive-use buildings or a
claim that every Arlington business is represented or still open.

The import withholds 1,426 low-confidence Overture entries, 108 closed/disused
records, 28 personal-name-only entries, a non-storefront legal entity and 61
unmatched or residential-incompatible listings. A hundred duplicate records are
merged, retaining each provider's IDs, licences and source dates. Counts describe
filtering stages; they are not mutually exclusive business totals.

## Matching and use in Walk

1. Retain only relevant named public business/venue categories. Overture needs
   confidence at least 0.9; permanently closed entries are excluded. A matching
   high-confidence closure signal can withhold a conflicting OSM listing.
2. Match contained/nearby native footprints, preferring compatible normalized
   site-address ranges across **all** intersecting parcels, not only rank 1.
   This matters for Regent: native structure `228768_907195` spans several
   parcels and businesses; its rank-1 address is on Broadway.
3. Ordinary listings cannot turn a residential house into a shop. Residential
   conversions require corroborating sources and an address match; home-service
   and unsupported professional/home-office entries are withheld. Existing
   reviewed Freeman/Center photo appearances retain precedence.
4. Business-aware frontage classification uses the existing shop/office plans.
   Converted house bodies retain their prior generic pitched-roof/material
   treatment where the assessor style does not establish a commercial block.
   Original source heights, footprints, raw assessor attributes and all 836
   compatible measured roofs remain retained.
5. Sign rows include their validated structure row. The upstream matcher is
   constrained to that structure, so a name cannot drift across the street to a
   different footprint. Office tenants in a mixed retail block are generally
   listed in the inspector rather than assigned a speculative ground-floor sign.
6. A point may locate the business somewhere inside a deep building rather than
   at its entrance. Where an address street is known, project to that street and
   the matched footprint edge to choose an illustrative sign/frontage and safe
   walking view. Massachusetts Avenue is retained even where OSM calls it a
   `trunk` road. Exact tenant partitions, doors and sign positions remain unknown.
7. Existing Walk search now finds business names and categories, moves to their
   walking view and opens a business card with source links. Native building
   cards list matched tenants. Capitol and Regent also appear in Places. Cinema
   and theatre tags steer the existing poster-style storefront display rather
   than a random shop display. No new standalone pilot/directory page is created.

## Reproduce

Normal builds are offline and use the committed catalogue and sign file:

```sh
npm ci
npm run build
npm test
npm run test:e2e
```

For an explicit refresh, use a Python environment with the pipeline requirements
and `arlington/businesses/requirements.txt`. Raw sources remain outside Git at
`~/Library/Caches/open-arlington/businesses`:

```sh
.venv/bin/python arlington/businesses/fetch.py
npm run business:data
npm run build
```

The fetch command reuses existing pinned cache files. Deliberately use a new
cache directory/release for a new snapshot and review the changed audit. It does
not silently replace a source during application builds. A general
`arlington/build_data.py` rebuild preserves the sign file rather than erasing it.

`data/arlington/businesses/catalogue.json` includes public facts, match methods,
review exceptions, source timestamps and source hashes. Private contact fields,
owner/financial data, social profiles and source photographs are not published.
The source files' complete schemas are not bundled into the app.

## Licences and limitations

OSM retains ODbL. Overture contributions retain per-record CDLA Permissive 2.0,
Apache 2.0 or CC0 terms. The combined derived database is offered under ODbL with
its source notices retained; this does not relicense assessor data or photos.
Complete CDLA/Apache texts and the Foursquare notice accompany the public data.

Names/categories do not establish facade measurements or prove present-day
operation. Sign typography/colors, storefront bays, poster-like displays and
interiors remain procedural illustrations. A single cinema or theatre listing
never labels every tenant or floor in a shared native footprint as that venue.
