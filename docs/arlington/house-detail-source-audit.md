# Sources for house colors, cladding, porches and building forms

Implementation follow-up: the FY2026 import and its partial exterior coverage are now documented in [assessor-implementation.md](assessor-implementation.md). The research below records the earlier baseline.

Research only. No renderer, data pipeline or deployed website changes are included in this audit.

## Main finding

Arlington's full assessor/CAMA records are substantially richer than the standardized MassGIS parcel export currently used by Walk. The current local MassGIS DBF has STYLE, STORIES, YEAR_BUILT and UNITS, but no COLOR, PRIME_WALL, EXT_WALL, ROOF_TYPE or PORCH columns under those names. Our adapter currently reads the basic style/storey/year/unit fields, so most facade finish and color choices remain seeded illustrations.

Two public town-hosted assessment cards were retrieved and checked, including a rendered exterior/sketch page. These demonstrate actual structured color/material fields; they do not establish town-wide field completeness or current paint conditions.

| Sample | Record vintage | Verified exterior facts |
| --- | --- | --- |
| 17 Chestnut Street, card 003812_01_2021 | FY2021 | Color YELLOW; Prime Wall Aluminum; Frame Wood; style Mixed Old; Sty Ht `2T - 2 & 3/4 Sty`; gable/asphalt shingle; dimensioned sketch with garage, deck and porch labels. |
| 1332-1338 Massachusetts Avenue, card 013119_01_2022 | FY2022 | Color GRAY; Prime Wall Vinyl; Frame Wood; 2 Story; flat/tar-and-gravel roof; enclosed porch item; dimensioned sketch. |

Sources:

- [Town announcement of WebPro, with property cards for every parcel](https://www.arlingtonma.gov/Home/Components/News/News/12812/16?cftype=News)
- [Current assessor entry point](https://www.arlingtonma.gov/departments/finance/assessor)
- [Patriot/WebPro portal](https://arlington.patriotproperties.com/)
- [17 Chestnut public record card](https://s3.amazonaws.com/documents.arlingtonma/patriot_propertycards/For2021/003812_01_2021.PDF)
- [Mass Ave public record card](https://s3.amazonaws.com/documents.arlingtonma/patriot_propertycards/For2022/013119_01_2022.PDF)
- [Town inspection explanation: exterior measurements, sketches and photos](https://www.arlingtonma.gov/home/showpublisheddocument/61781/637928138169370000)

The cards are searchable text PDFs with a sketch and an exterior photograph, not just scanned images. The sketch is a component/area drawing, not a room-by-room architectural floor plan. The archive's public bucket listing returns 403; individual published card URLs are accessible. No bucket enumeration, portal login, bulk crawl or outbound records request was performed. Raw cards contain unrelated ownership and financial fields and were kept outside the repository; this note retains only public site addresses and exterior/geometry observations.

## Source ranking

### 1. Arlington assessor/CAMA export — first choice

Use exterior color, primary/secondary wall cladding, style, story-height codes, foundation and subarea records. The subareas and sketches can distinguish the main house from an attached garage, deck, open porch, enclosed porch and lower wings. Do not confuse structural `Frame` with exterior `Prime Wall`: a wood-frame building can have aluminum, vinyl or masonry cladding.

Best access is a current structured export from Assessors/GIS, including the code dictionaries and parcel/building joins. WebPro or the text-PDF cards are a fallback. The town states that cards exist for every parcel, but color/material fill rates, record update dates, multiple-building associations and current bulk export access have not been measured. A FY2021 card's color is a dated assessment attribute, not proof that paint was observed in 2021 or remains unchanged today.

Bulk extraction rights, and reuse of the separate card photographs/sketch graphics, were not established in this audit. Preserve the distinction between factual attributes and reproducing a vendor's card/template or a photograph. The previously authorized Arlington building/tree GIS use does not itself label Patriot images as CC0. Prefer the structured facts; retain source/date/terms for every imported field.

### 2. MassGIS 2025 aerial imagery — footprint, additions and site geometry

[The 2025 imagery page](https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery) documents statewide spring/leaf-off imagery at 15 cm resolution outside Cape Cod, with bulk tile links, index files and web services. This is a newer source for exterior outlines, additions, decks, detached garages, driveways and vegetation context. Top-down imagery is not a dependable wall-paint source.

[MassGIS's FAQ](https://www.mass.gov/info-details/massgis-frequently-asked-questions) says its publicly funded data is public domain and requests MassGIS attribution. Preserve acquisition year and dataset-specific metadata. No Arlington image tiles were downloaded or model changes derived from them in this audit.

### 3. Mapillary — automate remaining facade evidence

Use geographically matched street images for missing colors, siding, porch enclosure, dormers, facade openings and recent alterations. Automate building/facade segmentation, image-to-building matching, broad color extraction, material/feature classification and cross-view agreement. Review ambiguous matches, occlusion, conflicting dates and weak predictions; do not manually inspect every frame.

[Official image licence](https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data): CC BY-SA with source/photographer attribution. Keep imagery-derived assets under compatible share-alike treatment, separately from code/GIS. API access and coverage must be audited through authorized access; the current project has only its small, explicitly attributed image samples. Do not assume Mapillary's ready-made detection classes already provide house paint or architectural features.

### 4. ATTOM / RentCast — structured commercial fallback

- [ATTOM's dictionary](https://api.developer.attomdata.com/docs) documents `building.construction.wallType`, foundation/construction attributes, roof form/material and building shape in relevant packages. [Property Characteristics](https://cloud-help.attomdata.com/article/497-property-characteristics) also describes porch-related data.
- [RentCast's schema](https://developers.rentcast.io/reference/property-data-schema) documents `features.architectureType`, `features.exteriorType`, foundation, garage and roof types, among other assessor-derived fields.

These are candidates for licensed API/bulk delivery if the town export is unavailable. No account was created, no paid endpoint was called, and Arlington-specific field fill rates were not tested. Verify a sample before paying and ensure the agreement covers stored derived appearance data and public rendering. Their documented structural attributes do not establish current paint colors or provide full architectural plans.

Follow-up: the [runnable property API pilot](property-api-pilot.md) prepares a
capped RentCast sample and native-parcel audit. ATTOM's published trial terms
permit internal evaluation only and restrict database enrichment, publication
and storage beyond 24 hours; a separate agreement is needed for this project.

### 5. Zillow / Redfin / MLS PIN — useful imagery, unsuitable as an assumed free bulk feed

[Zillow's current consumer terms](https://www.zillow.com/corporate/terms-of-use/) restrict automated queries and copying/redistribution of listing content. [Its official Public Records API page](https://www.zillowgroup.com/developers/api/public-data/public-records-api/) describes Bridge public-record access as invite-only, primarily commercial, with use-case-dependent terms. Access to records is distinct from rights to listing photographs, floor-plan images or derivative public 3D models.

[Redfin's terms](https://www.redfin.com/about/terms-of-use) likewise require express permission for automated crawling/querying. Listing sites may contain useful exterior photos, floor plans and porch/material descriptions, but public visibility is not a reuse licence.

[MLS PIN Data Services](https://mlspin.com/resources/data-services) is the relevant regional channel for broker/vendor data access and floor-plan/virtual-tour integration. Its standard IDX uses and [rules](https://www.mlspin.com/resources/rules-regulations/complete-rules-regulations) concern real-estate listing activities; a town-model/derived-geometry use case needs explicit approval. A broker/photographer/homeowner providing material they have rights to is another authorized source. Do not assume an IDX account or Zillow connector grants town-wide model-building/republication rights.

### 6. Permits and historical inventories — exceptions and changed buildings

[Arlington Inspectional Services](https://www.arlingtonma.gov/departments/inspectional-services) and the [OpenGov permitting portal](https://arlingtonma.portal.opengov.com/) are sources to investigate for additions, demolition/rebuild dates, renovation descriptions and available drawings. Public attachment/export access was not verified here. [The Town Public Records Center](https://www.arlingtonma.gov/departments/town-manager/public-records-center) is the published route for records not posted online; no request was sent.

[Arlington Historical Commission's research guide](https://www.arlingtonhistoricalcommission.org/researching-your-home) links its inventory, MACRIS, neighborhood surveys and historic photo collections. These can resolve distinctive older-house forms and changes. They are selective and dated; individual photo/document rights must be retained. The guide explicitly identifies permission/copyright on its photographs, so do not relabel the entire collection as open imagery.

## Concrete implementation path

1. Obtain the current CAMA building/subarea export and code dictionaries, with parcel/building identifiers and usable reuse terms. Import only needed exterior/geometry fields. Exclude owner/mailing/contact/financial and unrelated free-text fields.
2. Join by native parcel and building/card IDs. Handle multi-building parcels and condominium-unit records explicitly; address-only matching is insufficient.
3. Replace seeded facade finish/color with dated, sourced `Prime Wall`, `Sec Wall`, `Color` and foundation values where present. Named colors become approximate palettes, not calibrated paint codes. Unknowns remain labeled illustration.
4. Decode story-height labels and component sketches/subareas. Generate distinct main body, wings, garages, decks and porch enclosure types in the existing Medford renderer. Match sketch orientation/scale to the GIS outline and newer aerials; withhold ambiguous matches. Do not stretch one full-height house mass across every attached component.
5. Use 2025 aerials for additions/outbuildings and cross-source consistency. Use authorized Mapillary batches for missing facade details and disagreements. Store source, record/acquisition date, inference method, confidence and licence per attribute.
6. Measure field coverage and matching success on a stratified sample, then run town-wide. Spot-check a small sample and inspect the exception queue, rather than every photo. Do not invent a coverage percentage before the export/imagery audit.

Suggested CAMA request fields: native parcel/LOC_ID and CAMA parcel ID; building/card ID; site address; building style code/label; story-height code/label; foundation; frame; primary/secondary exterior wall code/label/percentage; exterior color; construction/remodel/inspection/update dates; subarea codes/descriptions/levels/areas; building/subarea sketch coordinates or dimensions; photo/card references; code dictionaries; access/reuse metadata. Ask for current data and any prior snapshots needed to explain changes.

## What this audit did not do

It did not change or deploy the app, scrape listing sites, purchase data, create accounts, contact the town, infer new house colors, or measure town-wide CAMA attribute completeness. The next high-value task is obtaining/auditing the rich assessor fields and using them in the existing renderer.
