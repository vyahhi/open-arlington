# Property API pilot

Checked 2026-12-29. The owner skipped RentCast on 2026-12-30 UTC after signing
in: plan activation presented card entry and recurring terms. No plan or API key
was activated, and no property API request was made. Keep this optional importer
offline unless the owner explicitly resumes it. The implemented open-data
alternative is documented in [historic-styles.md](historic-styles.md).

## RentCast: prepared for the first sample

The [property endpoint](https://developers.rentcast.io/reference/property-records)
accepts city/state, up to 500 records per request, offset pagination and a total
count header. The prepared request is `GET https://api.rentcast.io/v1/properties`
with `city=Arlington`, `state=MA`, `limit=500`, `offset=0`,
`includeTotalCount=true`. It is one paginated batch, not a random town sample.

The [schema](https://developers.rentcast.io/reference/property-data-schema)
provides architectural type, exterior type, floors, foundation and garage type.
It does not promise current paint colors, measured facade openings or porch
geometry. Frame, Wood Frame, generic Wood, mixed and unspecified exteriors do
not count as known siding. Roof fields are deliberately outside this pilot.

The [API licence](https://www.rentcast.io/terms-api) permits stored data,
derivatives and public distribution, subject to its remaining conditions and
applicable third-party terms. This is proprietary licensed data, not MIT/CC0.
Pilot data stays private; no bulk property response is published in Git.

[Billing documentation](https://developers.rentcast.io/reference/billing-and-pricing)
lists 50 included requests/month on Developer and automatic overage billing.
There is no provider-side hard cap. Before a live call, inspect the account plan
and remaining included quota. The importer defaults to offline, makes one call
per invocation, caches successful queries, refuses redirects, never retries
errors, and reserves a persistent ceiling of at most five attempts (or the smaller
verified free quota) before requests. That ceiling cannot expand on reruns. Errors
and timeouts consume that local ceiling too. This local cap does not monitor
other users/tools sharing the account; the dashboard quota must be rechecked.

Keep the approved credential in
`~/Library/Application Support/Open Arlington/rentcast-api-key`, mode 0600,
or supply `RENTCAST_API_KEY` privately. Never use a command-line key, public
browser code or tracked env file. Activate only the free Developer plan for
this pilot; new credentials or plan agreements require the appropriate browser
confirmation. No account, plan or key has been created by this importer.

Run after dashboard verification, substituting the actual free quota for `N`:

```sh
.venv/bin/python arlington/property_api/rentcast.py --fetch --free-calls-remaining N
```

The sanitized sample and audit go to
`~/Library/Caches/open-arlington/property-api/rentcast/`, mode 0600. Owners,
contacts, financial/transaction fields, photos and unknown fields are discarded
in memory. A cached sample can be audited with `--sample PATH` without API use.

Matches require a unique native parcel supported by an exact normalized APN
and point containment, or exact site address and containment when the APN
representation is unavailable. APN/address conflicts, ambiguous parcels,
condominium/unit records, duplicate buildings and unsafe whole-building joins
are withheld. The existing assessor catalogue supplies the eligible main
building identity, retaining the Medford fork and `cities/arlington.py` grid.
No provider floor count replaces native whole-building evidence automatically.

The audit reports field completeness, matched structures, existing rich-assessor
overlap, potential new clear cladding, disagreements and withheld reasons. It
does not apply anything to the renderer. Evaluate the first sample before any
additional page: if exteriors are empty or mostly frame labels, stop rather
than spending the remaining quota. Compare disagreements with the existing
273 rich assessor records and preserve photo/source precedence in any later
rendering adapter. Town coverage and API value remain unmeasured until that run.

## Zillow / Bridge: access application needed

The official [public-record API](https://www.zillowgroup.com/developers/api/public-data/public-records-api/)
is invite-only, aimed at commercial use, with use-case-specific terms. Its
research datasets are regional statistics, not house exteriors. The available
Zillow ChatGPT plugin supports individual searches/details, but does not
establish bulk extraction or image/model reuse rights. No plugin was installed.

Prepared application description, not submitted:

> Open Arlington is a public, noncommercial 3D model of Arlington, Massachusetts,
> based on an OpenMedford/Open Cambridge code fork. We seek a licensed public
> records sample for architectural style, exterior cladding, above-ground story
> count and building/subarea characteristics, joined to existing municipal
> parcels. Please confirm permitted persistent storage, public derived 3D
> appearance and any attribution or redistribution limits. Ownership, contact,
> lending and valuation data are unnecessary. Listing photographs and floorplan
> rights would need separate explicit permission. Project:
> https://vyahhi.github.io/open-arlington/

## ATTOM: trial terms are unsuitable for durable town enrichment

The [dictionary](https://api.developer.attomdata.com/docs) includes exterior wall
covering and other building characteristics. However, its published
[trial/site licence](https://api.developer.attomdata.com/legal), sections 1.2–1.3,
limits use to internal evaluation, restricts database creation/enrichment and
publication, and restricts storage beyond 24 hours. A trial key is not permission
to put its data in this public town model. A separate agreement covering durable
derived models is needed before importing it into the application. No ATTOM
account, key, purchase, API call or persistent data cache was created.

## Current status

- RentCast: owner skipped live acquisition; importer remains offline, with no plan/key activation or API calls.
- Zillow: official route and application text prepared; no request sent.
- ATTOM: useful fields identified; public/persistent use needs a separate licence.
- Existing public town data and deployed application are unchanged by this pilot.
