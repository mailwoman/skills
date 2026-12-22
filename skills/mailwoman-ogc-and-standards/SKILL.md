---
name: mailwoman-ogc-and-standards
description: Use Mailwoman's OGC API Common, Features Part 1, Search, and DGGS Part 1 endpoints, run offline ISO 19160-3 address register QA in CI, and format or standardize addresses under USPS Pub 28, AFNOR NF Z 10-011, DIN 5008, and UPU S42. Use when integrating GIS/OGC standards, discrete global grids, postal standardization, or municipal register audits.
license: MIT
compatibility: Requires a Mailwoman HTTP + OGC server (mailwoman serve on port 9895), @mailwoman/codex for library formatting, or mailwoman/register-validate-action@v1 for GitHub Actions / GitLab CI.
metadata:
  author: sister-software
  version: "1.0.0"
---

# Mailwoman: OGC APIs, ISO 19160-3 Register QA, and Postal Standards

Mailwoman's unified server (`mailwoman serve`, port `9895`) exposes OGC API Common, OGC API Features Part 1, OGC Search, and read-only OGC API DGGS Part 1 routes alongside native formatting, standardization, and register-audit capabilities.

## 1. OGC API Common, Features Part 1, and Search

Every OGC resource negotiates JSON/GeoJSON or HTML via `?f=json`, `?f=html`, or the `Accept` header. Pass `--base-url https://example.org` behind a reverse proxy so link `href`s resolve to your public origin. Pass `--serve-items` to enable OGC API Features Part 1 item endpoints (tested continuously in CI against OGC TEAM Engine `ets-ogcapi-features10`).

```sh
npx mailwoman serve --port 9895 --serve-items --base-url https://geo.example.org
```

| Endpoint | Standard Surface | Behavior |
| --- | --- | --- |
| `GET /` | OGC API Common | Landing page linking `/api`, `/conformance`, `/collections`, `/dggs`, and `/search`. |
| `GET /conformance` | OGC API Common | Advertises OGC Common + DGGS Part 1 classes, plus Features Part 1 classes when `--serve-items` is enabled on a collection with an item source. |
| `GET /api` | OGC API Common | Emits OpenAPI 3.0 JSON (`application/vnd.oai.openapi+json;version=3.0`) or HTML docs. |
| `GET /collections` | OGC API Features Part 1 | Lists served collections (`addresses`, `streets`, `venues`, `postcodes`, `places`, `plus-codes`, `digipin`, `spatial-id`) reflecting opened layers plus always-available grid/place collections. |
| `GET /collections/{collectionId}` | OGC API Features Part 1 | Collection metadata, CRS84 extent, provenance, and license links. |
| `GET /collections/{collectionId}/items` | OGC API Features Part 1 | Paginated GeoJSON `FeatureCollection` (returns `404` unless `--serve-items` is enabled). |
| `GET /collections/{collectionId}/items/{featureId}` | OGC API Features Part 1 | Single GeoJSON `Feature` (returns `404` unless `--serve-items` is enabled). |
| `GET /search?q=...` | OGC Search (PDOK style) | Forward geocoding returning a GeoJSON `FeatureCollection`. |

### Key `GET /search` Query Parameters

```sh
curl "http://127.0.0.1:9895/search?q=1600+Pennsylvania+Ave+NW+Washington+DC&limit=5&include_iso19160_4=true&include_positions=true&profile=functional"
```

- `q` (required, max 1,024 chars), `limit`, `bbox` (`minLon,minLat,maxLon,maxLat`).
- `include_iso19160_4=true` attaches ISO 19160-4 / UPU S42 `U40.*` elements under `properties.iso19160_4`.
- `include_positions=true` and `position_preference=entrance|rooftop|parcel|access` expose ranked address-point placement candidates.
- `profile=legal` withholds coordinates for bare spatial grid references (`plus-codes`, `digipin`, `spatial-id`), whereas `profile=functional` (default) resolves them.

## 2. OGC API DGGS Part 1 (`/dggs`)

Mailwoman implements the read-only OGC API - DGGS Part 1 `core` and `root-dggs` conformance classes with pure-arithmetic zone codecs (no external grid database required):

- `GET /dggs` — lists registered Discrete Global Grid Reference Systems (DGGRSs).
- `GET /dggs/{dggrsId}` — returns definition, CRS84 axis bounds, resolution table, `hierarchySemantics`, and `linkTemplates`.
- `GET /dggs/{dggrsId}/zones/{zoneId}` — returns a GeoJSON `Feature` (`Polygon` footprint, `bbox`, `centroid`, `horizontal_uncertainty_m`, optional `altitude_bounds_m`, and `dggrs-zone-parent` / `dggrs-zone-child` navigation links).

### Registered DGGRS Identifiers

| `dggrsId` | System | Resolutions / Scope | Hierarchy Semantics | Zone Lookup Notes |
| --- | --- | --- | --- | --- |
| `h3` | Uber H3 hexagonal/pentagonal grid | Levels `0..15` (global) | `index_lineage` | When local H3 spatial layers (`poi`, `flood`, `zoning`, `soil`, `bdc`) are open, attaches `layer_summaries` with `layer_manifest` provenance links. |
| `spatial-id-v1.2` | Japan IPA Ouranos Spatial ID v1.2 (3D octree voxel) | Web Mercator `z/f/x/y` and Polar `-z/f/x/y` with vertical geoid bounds | `nested` | Percent-encode slashes in `zoneId`, e.g., `GET /dggs/spatial-id-v1.2/zones/20%2F0%2F931389%2F412906`. |
| `plus-codes` | Open Location Code (Plus Codes) | Full 10-digit and refined 11-digit codes (global) | `nested` | Short local codes require an external reference coordinate and are rejected by stateless zone lookup. |
| `digipin` | India Post DIGIPIN (4x4 grid) | 10-char fixed level (lat `2.5..38.5`, lon `63.5..99.5`) | `single_level` | Accepts both compact (`39J49LL8T4`) and hyphenated (`39J-49L-L8T4`) identifiers. |

Notes:
- South Korea's 3D Spatial Grid (`kr-grid3d-tta-2026-0684`) is reserved/deferred (`404` with deferral explanation pending an open normative encoding spec).
- S2 is not a registered `/dggs` DGGRS in Mailwoman; verify supported grids dynamically via `GET /dggs`.

```sh
curl "http://127.0.0.1:9895/dggs"
curl "http://127.0.0.1:9895/dggs/h3/zones/872a10728ffffff"
curl "http://127.0.0.1:9895/dggs/digipin/zones/39J-49L-L8T4"
curl "http://127.0.0.1:9895/dggs/spatial-id-v1.2/zones/20%2F0%2F931389%2F412906"
```

## 3. ISO 19160-3 Address Register QA (`mailwoman register validate`)

Audit a raw municipal CSV (auto-detects US DOT NAD, NENA NG911, OpenAddresses, and OS AddressBase Core headers, or accepts `--column-map`) or a sealed `detail.db` snapshot offline with no external geocoding API calls.

### CLI Usage

```sh
# Audit a raw CSV and fail CI on error-severity ISO 19160-3 defects
npx mailwoman register validate \
  --csv data/addresses.csv \
  --country US \
  --license CC0-1.0 \
  --format html \
  --out register-qa.html \
  --strict

# Audit a sealed detail.db and emit an incremental GeoJSON diff feed against a prior release
npx mailwoman register validate \
  --detail build/2026-12/detail.db \
  --diff-against build/2026-11/detail.db \
  --diff-out monthly.diff.geojson \
  --profile google-content-partners \
  --strict
```

### GitHub Actions (`mailwoman/register-validate-action@v1`)

```yaml
- name: Validate municipal address CSV
  uses: mailwoman/register-validate-action@v1
  with:
    input-csv: data/addresses.csv
    country: US
    license: CC0-1.0
    strict: "true"
    report-name: municipal-register-qa
```

- Pass `input-detail` instead of `input-csv` (mutually exclusive) for a sealed `detail.db`, and optionally set `diff-against` + `profile` (`standard` or `google-content-partners`).
- The action generates JSON and self-contained HTML ISO 19160-3 reports, writes a defect summary to `$GITHUB_STEP_SUMMARY`, uploads the report artifact before enforcing `strict`, and exposes outputs `verdict`, `error-count`, `warning-count`, `report-html`, `report-json`, `report-summary`, and `diff-geojson`.
- For GitLab CI and openCode.de, include `templates/.gitlab-ci.yml` from `mailwoman/register-validate-action` (writes JSON, HTML, and JUnit XML reports; copy locally with `include: local` for air-gapped runners).

## 4. Postal Formatting and Standardization Standards

Mailwoman separates pure envelope formatting from token-rewriting postal standardization. Five profiles are supported across `@mailwoman/codex`, the HTTP API, and the CLI:

| Profile ID | Standard | Scope & Behavior |
| --- | --- | --- |
| `national` | Country authority default | Dispatches US/territories to `usps-pub28`, FR/overseas territories to `afnor-nf-z-10-011`, DE to `din-5008`; applies UK/CA postcode and CA province rules plus national layout styling elsewhere. |
| `usps-pub28` | USPS Publication 28 | Street suffix/directional abbreviations, secondary designators, uppercase envelope lines, ZIP formatting. |
| `afnor-nf-z-10-011` | AFNOR NF Z 10-011 | French 6-line / 38-character envelope rules, uppercase locality/CEDEX formatting, explicit overflow diagnostics. |
| `din-5008` | DIN 5008 | German postal formatting conventions and street/postcode ordering. |
| `upu-s42` | UPU S42 / ISO 19160-4 | International template rendering plus `U40.*` element crosswalk (`s42Elements` enabled by default). |

Constraint violations (`line_length_exceeded`, `line_count_exceeded`, `unrecognized_postcode`, `unrecognized_state`, `missing_secondary_range`, `unsupported_s42_jurisdiction`) are reported explicitly in `issues` rather than silently truncated.

### Choose the Right Surface

1. **Pure component formatting / rule-based standardization (no gazetteer needed):**
   ```sh
   curl -X POST http://127.0.0.1:9895/format \
     -H "content-type: application/json" \
     -d '{
       "country": "US",
       "standard": "usps-pub28",
       "includeS42Elements": true,
       "components": {
         "house_number": "1600",
         "street": "Pennsylvania",
         "street_suffix": "Avenue",
         "street_post_directional": "Northwest",
         "locality": "Washington",
         "region": "District of Columbia",
         "postcode": "20500"
       }
     }'
   ```
   Or in TypeScript via `@mailwoman/codex/address/standardize` (`standardizeComponents`) and `@mailwoman/codex/address/format` (`formatAddress`).

2. **Register-verified standardization (compares against local address registers and returns `action`, `basis`, `field_provenance`, `corrections`, `formatting_changes`, `issues`):**
   ```sh
   curl -X POST http://127.0.0.1:9895/standardize \
     -H "content-type: application/json" \
     -d '{"address": "1600 Pennsylvania Avenue NW, Washington, DC 20500", "postal_standard": "usps-pub28"}'
   ```
   Or via CLI: `npx mailwoman geocode "1600 Pennsylvania Ave NW, Washington, DC 20500" --include-standardized --postal-standard usps-pub28`.

3. **OpenStreetMap share-alike guard:** `allow_osm_standardization` defaults to `false` on `POST /standardize`, `POST /geocode`, and CLI flags so ODbL-1.0 records do not silently rewrite proprietary address fields. Setting `allow_osm_standardization: true` under `MAILWOMAN_DATA_POLICY=no-share-alike` or `strict` returns HTTP `403` (`osm_standardization_refused`).
