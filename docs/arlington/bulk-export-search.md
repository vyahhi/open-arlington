# Search for a town-wide assessor exterior export

Checked 29 December 2026. Outcome: **no publicly accessible bulk export containing
Arlington house colors and exterior materials was found.** Existing rich exterior
coverage remains 273 verified buildings; the live application has not gained
town-wide colors/materials from this search.

## Public datasets checked

The service schemas, field aliases, layer/table lists, attached item-resource
lists and aggregate counts were examined. No new taxpayer rows were downloaded.
See [machine-readable schema audit](bulk-export-schema-audit.json).

| Source | Fields | Result |
| --- | ---: | --- |
| [Parcels with Assessor Info](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Parcels_with_Assessor_Info/FeatureServer/0) | 59 | BuildingType, StoryHgt and public record links; no color, siding, exterior-wall material or porch fields. No additional tables or item resources. |
| [Parcels with CAMA](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Parcels%20with%20CAMA/FeatureServer/0) | 42 | Parcel IDs, use and building type; no rich exterior fields. No additional tables or item resources. |
| [Parcels with Current Site Address](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Arlington_Parcels_with_Current_Site_Address_(view)/FeatureServer/1) | 30 | Address/parcel joins; no rich exterior fields. |
| [Residential Units Per Parcel — Assessor 2021](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Residential_Units_Per_Parcel___Assessor_2021/FeatureServer/0) | 26 | Unit-count layer; no rich exterior fields. |
| [Historic Commission Inventory view](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Historic_Commission_Inventory_view/FeatureServer/0) | 25 | Inventory metadata, not a town-wide assessor exterior export. No rich exterior columns. |
| [MassGIS Arlington FY2026 parcel download](https://www.mass.gov/info-details/massgis-data-property-tax-parcels) | 37 in Assess; 6 DBF tables total | Inspected every DBF field descriptor in the existing local archive, including Misc, OthLeg, TaxPar and lookup tables. No color, cladding, wall, exterior or porch columns. |

The current [Address and Property Viewer web map](https://www.arcgis.com/home/item.html?id=9b2ec68c02684248a9ee74a392d284f1)
uses the same 59-field public service, rather than a separate richer assessor table.
Searching the Town publisher's public ArcGIS catalogue returned 39 property,
parcel or assessor-related items. The relevant services above did not expose
additional rich exterior tables or downloadable item resources.

## Other routes checked

- [Town GIS Hub](https://gis-arlingtonma.opendata.arcgis.com/): public data catalogue
  points to the same parcel/account services, not a CAMA exterior table.
- The Town's separately published enterprise GIS server advertises a public
  service catalogue. Relevant deeper folders (including GISDATA and
  Collaboration) returned `499 Token Required`. They were not queried further
  or accessed with guessed credentials.
- [Legacy MapsOnline viewer](https://www.mapsonline.net/arlingtonma/index.html):
  its public page links the new GIS Hub and sets `allow_data_export` to `no`.
  No disabled export was invoked or re-enabled.
- [Public WebPro notice](https://www.arlingtonma.gov/Home/Components/News/News/12812/16?cftype=News):
  documents individual record cards, not an advertised bulk exterior download.
  The portal's earlier HTTP 403 refusal was not retried or bypassed.
- Public web and GitHub code searches for Arlington CAMA/color/primary-wall
  exports found no usable full-town file. Older publicly indexed property cards
  and permit-analysis research are not a complete or current bulk exterior source.
- [LeadCruncher's Arlington page](https://leadcruncher.com/assessors-data/locations/massachusetts/middlesex/arlington)
  advertises a paid assessor-roll export, but does not establish populated
  color/siding fields or public-rendering rights. No account, purchase or paid
  API call was made; this is not a verified substitute.

## Next action

Obtain an existing export from Arlington Assessors/GIS, with exterior attributes,
native parcel/building/card IDs and code dictionaries. An import path already
exists in `arlington/assessor/assemble.py`; a native export may need a small
normalization adapter once its actual schema is available. Do not manufacture
colors/materials or label the current partial coverage complete.

A concrete [request to the Town](assessor-export-request.md) is ready for review.
It asks for an existing electronic export, excludes unrelated personal/financial
fields and requires a fee estimate before chargeable work. It has not been sent.
The current Medford fork and live site remain unchanged by this investigation.
