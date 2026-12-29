# FY2026 assessor appearance import

The existing OpenMedford fork renders this pass. Shared `medford/walk/src/` and
`viewer/` files remain unchanged. Arlington data, interpretation and build hooks
live under `arlington/assessor/`, `arlington/pilot/profile.mjs` and the city build
adapter. There is no new viewer or standalone Freeman report page.

## Actual published coverage

Acquired 29 December 2026. The Town's public `Parcels_with_Assessor_Info` ArcGIS
export supplied 15,747 account records, with a 27 December 2026 pull timestamp.
It has form/story codes but no exterior color, siding or porch columns. The
current WebPro site identifies its records as FY2026. That is an assessment
year, not an exterior inspection date.

- 11,791 eligible main-building joins; 10,452 have whole-building form labels.
- 1,255 condominium buildings have unit story/form fields withheld.
- 405 public WebPro exterior accounts were acquired. The portal then returned
  HTTP 403; acquisition was stopped, without changing identity, using proxies,
  switching hosts or attempting to evade the refusal.
- 273 buildings passed complete account/card/parcel checks for rich exteriors.
  There are 269 recorded colors and 269 recorded siding values, with unknown or
  mixed values conservatively withheld from drawing.
- The offline render audit finds 251 applied paint colors, 266 applied siding
  finishes, 10,418 form-steered plans and 150 adjusted floor counts after the business-frontage pass. Of 148 cards
  with open-porch areas, 146 occur on compatible drawn plans. Another 125 cards
  contain no OFP code, suppressing invented open porches.
- Existing 25 dated photo overrides retain precedence. All 836 applied measured
  roofs, 168 withheld roof fits and original source-height/footprint guards remain.

Full town-wide paint/material coverage is **not complete**. It requires a bulk
exterior export, rather than more requests to the refused portal. Missing records
retain Medford's illustration and say so in the existing building inspector.

## Matching and rendering rules

The Town publishes WebPro links in its GIS account export. Use their internal
account numbers; the printed assessment-card account number is a different ID.
Join CAMA parcel IDs to native parcel IDs and LOC_ID to the snapshot. Require the
largest building, at least 80% overlap and no second structure larger than 900 sq
ft and 60% of the main building. Reject multiple non-condo accounts, multiple or
unknown cards and PDF parcel mismatches. Never copy a main house's finish to all
detached garages. Condominiums need every unit acquired and field-by-field
consensus for exteriors; their unit floors/porches cannot describe the whole house.

Primary siding controls the existing boards/shingle/brick/stucco/block texture.
Vinyl and aluminum are board-like finishes, not a claim of wood construction.
`Frame` is retained separately. Named colors map to approximate palettes, with
case and light/dark variants normalized. Mixed colors, unknown materials,
arbitrarily painted brick and exact secondary-material placement are withheld.
Brick textures contain their own color; avoid multiplying them by a random
previous paint. Distant skyline tones follow the same supported facade values.

House forms steer existing window/detail styles: Tudor remains Tudor, Cape and
Colonial use their respective style words, and Ranch/Contemporary use modern
details. Dimensions and openings remain procedural. Story codes `A`, `H`, `T`
represent attic, half and three-quarter suffixes, not extra principal full floors.
Use decoded whole-building counts only when they fit usable wall height; infer
condo floor lines from height. Raw assessor values remain unchanged.

OFP is an aggregate card area. It does not establish street side, depth, width or
number of decks. Use at most one illustrative upstream porch tier where there is
room; tiny areas under 30 sq ft do not justify a full porch. A missing OFP code in
the complete table suppresses the generic **open** porch; it says nothing about
enclosed porches or decks. Other subarea categories are only partially extracted
in parser schema 1. Do not claim those categories were completely audited.

## Repeatable commands

Normal builds are offline, use only committed allowlisted facts and regenerate
both coverage reports:

```sh
npm ci
npm run build
npm test
npm run test:e2e
python3 arlington/pipeline/scripts/check_snapshot.py
.venv/bin/python -m unittest discover -s arlington/pipeline/tests -p 'test_*.py'
```

`python3 arlington/assessor/assemble.py` rebuilds the catalogue from the local
sanitized cache under `~/Library/Caches/open-arlington/assessor-fy2026`. It does
not contact the portal. `acquire.py` is a resumable public-endpoint fallback, with
four workers maximum, per-worker rate limits, error backoff and immediate batch
stop on 401/403/429. **Do not restart it to work around the current refusal.**
It retains no raw HTML/PDF cards, photos, sketches or unrelated personal fields.

For an authorized Town bulk export, normalize its labels/code dictionaries into
CSV with these headers (extra columns are ignored, never serialized):

```csv
AssessmentYear,CAMA_ID,LOC_ID,CardCount,BuildingType,StoryHgt,Color,PrimeWall,SecWall,Frame,RoofStructure,RoofCover,Foundation,YearBuilt,OpenPorchSqFt
```

Require `AssessmentYear=2026`, an exact current CAMA parcel ID, a single account
match, matching LOC_ID if provided, and explicit CardCount. Supply decoded label
strings, not undocumented numeric codes. Blank OpenPorchSqFt means unknown; an
explicit `0` means no open porch. Supply all unit records for condo consensus.
For multiple-building/card parcels, keep CardCount greater than one so they stay
withheld. No facade coordinates or porch location are invented by this import.

```sh
python3 arlington/assessor/assemble.py --bulk /absolute/path/to/normalized.csv
npm run build
```

Sanitized JSON in the acquisition record schema is also accepted. Bulk support
hashes identify the normalized factual row; portal support hashes identify the
downloaded exterior HTML and PDF, whose originals are not redistributed.

## Provenance, terms and verification

Sources:

- [Town assessor entry point](https://www.arlingtonma.gov/departments/finance/assessor)
- [FY2026 WebPro](https://arlington.patriotproperties.com/default.asp)
- [Published bulk GIS service](https://services2.arcgis.com/s1Sh73K7qtP9JdrG/arcgis/rest/services/Parcels_with_Assessor_Info/FeatureServer/0)
- [Town notice explaining public WebPro cards](https://www.arlingtonma.gov/Home/Components/News/News/12812/16?cftype=News)

Data © Town of Arlington, Massachusetts; site © Catalis Tax & CAMA, Inc. The user
authorized reuse of factual Town attributes. No explicit named open-data licence
was found; none is invented. No card graphics or photos are republished. The
public catalogue includes only exterior facts, joins, hashes and support dates;
ownership, mailing addresses, values, sales, staff, permits and comments are excluded.

The existing `/arlington/accuracy/#assessor` section reports partial coverage;
each existing Walk building card links its assessor support. `coverage.json`
records the actual render counts and three reproducible street views. For an
assessor-only comparison use `?pilot=off&assessor=off` versus `?pilot=off`, with the
same view hash. No photo-by-photo review is needed for this pass.
