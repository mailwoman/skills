---
name: mailwoman-parse-and-geocode
description: Integrate Mailwoman postal-address parsing, geocoding, reverse geocoding, formatting, and standardization using the CLI, Node/TypeScript SDK, Python or Rust HTTP clients, native HTTP API, or MapLibre GL JS geocoder control. Use when adding offline or self-hosted address parsing, geocoding, or map search to an application.
license: MIT
compatibility: Requires Node.js ^24.24 or >=26.15.1 for the mailwoman CLI/SDK, Python >=3.10 for mailwoman-client (PyPI), Rust >=1.82 for mailwoman-client (crates.io), or MapLibre GL JS >=4 for @mailwoman/maplibre-geocoder.
metadata:
  author: sister-software
  version: "1.0.0"
---

# Mailwoman: Parse and Geocode

Mailwoman parses free-text postal addresses into a nested labeled tree using an offline ~30 MB neural sequence labeler, and resolves coordinates against local SQLite gazetteer and address-point databases. Plain parsing works immediately after installation with no API key and no network calls.

## 1. CLI Quick Start

Install the CLI and library (bundles the runtime and `en-US` model weights; add `@mailwoman/neural-weights-fr-fr` for French weights):

```sh
npm install mailwoman
npx mailwoman doctor
```

On macOS or Linux, you can also install via Homebrew:

```sh
brew tap mailwoman/tap && brew install mailwoman
```

`mailwoman doctor` checks model weights, Node runtime, ONNX/native runner, `MAILWOMAN_DATA_ROOT`, admin gazetteer, POI layer, and locale overlays, printing a `fix:` command for each missing data layer. Exit status `0` means core parsing works even if geographic data layers are absent.

```sh
# Parse into structured JSON (formats: json, tuple, xml, outline)
npx mailwoman parse "1600 Amphitheatre Parkway, Mountain View, CA 94043"
npx mailwoman parse "350 5th Ave, New York, NY 10118" --format tuple

# Pull the global place gazetteer into $MAILWOMAN_DATA_ROOT and geocode
npx mailwoman data pull places
npx mailwoman geocode "1600 Pennsylvania Ave NW, Washington, DC 20500"

# Stream batch geocoding from stdin with parallel worker threads
cat addresses.txt | npx mailwoman geocode --stdin --workers 4 --format geojsonseq

# Reverse geocode a WGS-84 coordinate (requires admin-global-priority.db with place_bbox)
npx mailwoman reverse 38.8977 -77.0365

# Start the unified native HTTP + OGC API server on port 9895
npx mailwoman serve --port 9895
```

## 2. Node.js / TypeScript SDK (`mailwoman`)

Create one parser per process and reuse it across calls. Loading the neural weights is the expensive step; always dispose of the parser with `await using` (or `await parser[Symbol.asyncDispose]()` on shutdown).

```ts
import { createParser, decodeAsJSON, decodeAsTuples, flattenTreeNodes } from "mailwoman"

await using parser = await createParser({ locale: "en-US" })

const { tree, faults } = await parser.parse("1600 Amphitheatre Parkway, Mountain View, CA 94043")
console.log(decodeAsJSON(tree))
// { region: "CA", locality: "Mountain View", street: "Amphitheatre",
//   house_number: "1600", street_suffix: "Parkway", postcode: "94043" }

// Preserve repeated spans or byte offsets when flattening
const tuples = decodeAsTuples(tree)
const nodes = flattenTreeNodes(tree)
```

- **Geocoding in Node:** Import `geocodeAddress`, `parseForGeocode`, `geocodeStream`, `geocodeInputs`, and `createRegionDatabaseProvider` from `"mailwoman/geocode"`. Supply `loadBundledPlaceCountry()` from `"mailwoman/default/placer"` (or `"none"`) as `placeCountry` in `GeocodeDeps`.
- **Component vocabulary:** Read `ComponentTag` from `@mailwoman/codex/component` before assuming a tag name.
- **Confidence scores:** Default span scores are raw model scores rather than calibrated probabilities. If your application routes decisions on probability thresholds, apply `createCalibrator` from `@mailwoman/core/decoder` with the weights package's calibration table.

## 3. Native HTTP API (`mailwoman serve`, Port `9895`)

Start `mailwoman serve --port 9895` or run `ghcr.io/sister-software/mailwoman:14.0.1-distroless` (`:latest` for the slim image). Configure the listener with `MAILWOMAN_HOST` (default `::`) and `MAILWOMAN_PORT` (default `9895`). Fetch `GET /openapi.json` from a running instance for its exact OpenAPI 3.1 schema.

| Method & Path | Purpose | Key Input | Notes |
| --- | --- | --- | --- |
| `GET /health` | Liveness check | — | Returns `200` with `{ status: "ok", uptime_s }` even in parse-only mode without gazetteer data. |
| `GET /metrics` | Process counters | — | Returns JSON metrics snapshot. |
| `GET /parse`, `POST /parse` | Parse one address | `address`, optional `debug`, `input_mode` | Works with bundled weights and zero geographic data. |
| `POST /parse/batch` | Parse up to `MAILWOMAN_BATCH_MAX` rows | `{ addresses: string[], debug?, input_mode? }` | Default cap `1000` under `mailwoman serve` (`500` standalone); `413` above cap. |
| `POST /geocode` | Forward geocode one address | `{ address, bias?, parent?, include_tree?, outcome_hint?, outcome_filter?, include_positions?, position_preference?, profile?, include_standardized?, postal_standard? }` | Returns `503` when no gazetteer is mounted. |
| `POST /batch` | Batch forward geocode | `{ addresses: string[], input_mode? }` | Returns `503` without gazetteer; `413` above cap. |
| `GET /reverse`, `POST /reverse` | Reverse geocode WGS-84 point | `lat`, `lon`, optional `layers` (max 16), `limit` (`1..64`) | Requires `admin-global-priority.db` (`place_bbox`); returns `503` otherwise. |
| `POST /format` | Render components + canonical key | `{ components, country, standard?, includeS42Elements?, options? }` | Works without gazetteer data. |
| `POST /standardize` | Register-verified standardization | `{ address? \| components?, country?, postal_standard?, allow_osm_standardization? }` | Returns `action`, `basis`, `field_provenance`, `corrections`, `issues`. |
| `GET /search` | OGC Search forward geocode | Query `q`, optional `limit`, `bbox`, `include_positions`, `include_iso19160_4`, `profile` | Returns a GeoJSON `FeatureCollection`. |

### `POST /geocode` vs `GET /search`

- Use **`POST /geocode`** for application backends that need Mailwoman's structured native payload (`resolution_tier`, `epistemic_status`, `components`, optional `tree`, `standardized`, `bias` points, `parent` WOF scoping, or `outcome_hint` / `outcome_filter`).
- Use **`GET /search`** for OGC/GIS clients expecting a GeoJSON `FeatureCollection`, `bbox` filtering, collection weighting, or ISO 19160-4 (`include_iso19160_4=true`) feature properties.

### Drop-In Compatibility Servers

Mailwoman also ships wire-compatible HTTP servers when migrating existing clients:

- `@mailwoman/nominatim` (`npx @mailwoman/nominatim serve`): `GET /search`, `GET /reverse`, `GET /lookup`, `GET /status`
- `@mailwoman/photon` (`npx @mailwoman/photon serve`): `GET /api`, `GET /reverse` (GeoJSON)
- `@mailwoman/libpostal` (`npx @mailwoman/libpostal serve`): `GET`/`POST /parse`, `GET`/`POST /expand` (no gazetteer required)

A hosted Photon trial endpoint is available for quick tests with no local server:

```sh
curl "https://photon.mailwoman.post/api?q=berlin&limit=3"
```

## 4. Python Client (`mailwoman-client` on PyPI)

Install with `uv add mailwoman-client` or `pip install mailwoman-client` (or scaffold a starter project with `uvx copier copy gh:mailwoman/python-starter my-app`). Every endpoint module exposes `.sync`, `.sync_detailed`, `.asyncio`, and `.asyncio_detailed`.

```python
from mailwoman_client import MailwomanClient, PhotonClient
from mailwoman_client.mailwoman.api.geocoding import geocode_address, geocode_batch
from mailwoman_client.mailwoman.api.parsing import parse_address
from mailwoman_client.mailwoman.models import BatchRequest, GeocodeRequest, ParseRequest
from mailwoman_client.photon.api.geocoding import search as photon_search

# Works without a local server via the hosted Photon trial endpoint
photon = PhotonClient.hosted()
places = photon_search.sync(client=photon, q="berlin", limit=3)

# Local Mailwoman HTTP server on port 9895
client = MailwomanClient(base_url="http://127.0.0.1:9895")
parsed = parse_address.sync(
    client=client,
    body=ParseRequest(address="1600 Pennsylvania Ave NW, Washington, DC 20500"),
)
geocoded = geocode_address.sync_detailed(
    client=client,
    body=GeocodeRequest(address="1600 Pennsylvania Ave NW, Washington, DC 20500"),
)
batched = geocode_batch.sync(
    client=client,
    body=BatchRequest(addresses=[
        "1600 Pennsylvania Ave NW, Washington, DC 20500",
        "10 Downing Street, London SW1A 2AA, UK",
    ]),
)
```

## 5. Rust Client (`mailwoman-client` on crates.io)

Add with `cargo add mailwoman-client` (or scaffold with `cargo generate gh:mailwoman/rust-starter --name my-app --silent`). Built on `progenitor` and `reqwest` with `rustls`.

```rust
use anyhow::Result;
use mailwoman_client::mailwoman::types::{ParseRequest, ParseRequestAddress};

#[tokio::main]
async fn main() -> Result<()> {
    let photon = mailwoman_client::photon_hosted();
    let _places = photon
        .search(None, None, None, None, Some(3), None, None, Some("berlin"))
        .await?;

    let mailwoman = mailwoman_client::mailwoman_local(); // http://127.0.0.1:9895
    let address: ParseRequestAddress =
        "1600 Pennsylvania Ave NW, Washington, DC 20500".parse()?;
    let parsed = mailwoman
        .parse_address(&ParseRequest {
            address,
            debug: false,
            input_mode: None,
        })
        .await?
        .into_inner();

    println!("Parsed {} components", parsed.components.len());
    Ok(())
}
```

Use `mailwoman_client::mailwoman::Client::new(url)` for a custom server URL, or `nominatim_local()` / `libpostal_local()` for drop-in servers.

## 6. MapLibre GL JS Geocoder Control (`@mailwoman/maplibre-geocoder`)

Framework-agnostic `IControl` with zero React dependencies and WAI-ARIA 1.2 combobox navigation:

```sh
npm install @mailwoman/maplibre-geocoder maplibre-gl
```

```ts
import * as maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { MailwomanGeocoderControl } from "@mailwoman/maplibre-geocoder"
import "@mailwoman/maplibre-geocoder/styles.css"

const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.mailwoman.post/styles/light.json",
  center: [-73.9857, 40.7484],
  zoom: 12,
})

const geocoder = new MailwomanGeocoderControl({
  apiURL: "http://127.0.0.1:9895",
  includeTree: true,
  maplibre: maplibregl,
  onResult(feature) {
    const meta = feature.properties.mailwoman
    console.log(feature.place_name, feature.center, meta.resolution_tier)
  },
})

map.addControl(geocoder, "top-left")
```

Standalone `mailwoman serve` exposes `/geocode` without `/v1/autocomplete`; when `autocompleteURL` is omitted in `native` mode, pressing `Enter` submits directly to `POST /geocode`. For custom UIs or `@maplibre/maplibre-gl-geocoder`, import `createMailwomanGeocoderAPI` (`mode`: `"native"`, `"photon"`, `"nominatim"`, or `"custom"`) or `createMailwomanAPIClient` from `@mailwoman/maplibre-geocoder/api`.

## 7. Key Gotchas and Licensing

- **Offline weights vs. gazetteer data:** Model weights ship inside npm packages and container images; geographic databases (`places`, `poi`, country address points) live under `MAILWOMAN_DATA_ROOT` and are fetched separately via `mailwoman data pull`.
- **`MAILWOMAN_CANDIDATE_DB` override trap:** Entry points automatically resolve the active gazetteer in `$MAILWOMAN_DATA_ROOT/active.json` (or `$MAILWOMAN_DATA_ROOT/db/wof/candidate.db`). Pointing `MAILWOMAN_CANDIDATE_DB` to a nonexistent file does **not** fall back to the default path; unset it instead.
- **`api.mailwoman.post` is browser-demo only:** Desktop and server clients receive HTTP `403` (`origin not allowed`). Self-host `mailwoman serve` on port `9895` for production or local integrations.
- **Dual license (`AGPL-3.0-only OR LicenseRef-Commercial`):** Mailwoman packages, clients, and containers are AGPL-3.0-only for open-source use (network services must share source). Proprietary or commercial deployments without AGPL obligations require a commercial license (`hello@sister.software`), verified offline with an Ed25519 `mwl1` token in `MAILWOMAN_LICENSE_KEY`.
