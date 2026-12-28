---
name: mailwoman-self-host
description: Self-host and integrate Mailwoman across Docker/Podman containers, Kubernetes Helm, CloudFormation, Terraform, Render, Fly.io, Portainer, TrueNAS SCALE, DuckDB, PostgreSQL/PostGIS, QGIS, the stdio MCP server, Dify, and n8n. Use when deploying Mailwoman infrastructure or wiring local database, GIS, workflow, or AI agent integrations.
license: MIT
compatibility: Requires Docker/Podman (linux/amd64 or linux/arm64), Helm 3, Kubernetes, DuckDB >=1.2, PostgreSQL 14-18, QGIS >=3.34, or an MCP-compatible client depending on the chosen target.
metadata:
  author: sister-software
  version: "1.0.0"
---

# Mailwoman: Self-Host and Integrations

Mailwoman is designed for offline, zero-egress self-hosting. Container images bake in the neural model weights and boot cleanly in parse-only mode on port `9895`; mount a read-only geographic data directory at `/data` to enable forward geocoding, batch geocoding, and reverse geocoding.

## 1. Docker and Podman (`ghcr.io/sister-software/mailwoman`)

Two multi-arch (`linux/amd64`, `linux/arm64`) image variants are published per release:

| Image Tag | Base | UID:GID | Entrypoint |
| --- | --- | --- | --- |
| `ghcr.io/sister-software/mailwoman:14.0.1` (`:latest`) | `node:24-slim` | `1000:1000` (`node`) | Default shell/Node |
| `ghcr.io/sister-software/mailwoman:14.0.1-distroless` | `gcr.io/distroless/nodejs24-debian13:nonroot` | `65532:65532` | `/nodejs/bin/node` (no shell or package manager) |

### Stage Data and Run Hardened Distroless

```sh
# 1. Pull geographic data into a local data root
npx mailwoman data pull places --data-root ./mailwoman-data
npx mailwoman data pull us --only dc --data-root ./mailwoman-data

# 2. Ensure files are readable by UID 65532 (distroless) or UID 1000 (slim)
chmod -R a+rX ./mailwoman-data

# 3. Run read-only with dropped capabilities on port 9895
docker run -d --name mailwoman -p 127.0.0.1:9895:9895 \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  -v "$PWD/mailwoman-data:/data:ro" \
  ghcr.io/sister-software/mailwoman:14.0.1-distroless
```

- **Bind address and port:** Configure the HTTP listener with `MAILWOMAN_HOST` (default `::`) and `MAILWOMAN_PORT` (default `9895`).
- **Distroless health check:** Because `-distroless` has no `curl` or shell, use Node's built-in `fetch`:
  ```json
  ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:9895/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
  ```
  Podman ignores embedded OCI `HEALTHCHECK` metadata on multi-arch attested images; pass `--health-cmd` explicitly or configure orchestrator HTTP probes against `GET /health`.
- **Verify data attachment:** `GET /health` returns `200` even when `/data` is empty (parse-only mode; `/geocode`, `/batch`, and `/reverse` return `503`). Follow `/health` with a `POST /geocode` check for a known covered address and confirm `resolution_tier` reaches `address_point` rather than falling back to `admin`.
- **SQLite `:ro` journal mode:** Published bundles use rollback journal mode so `/data:ro` works cleanly. Custom SQLite files left in WAL mode need a writable `-shm` file and silently fall back to coarser tiers when mounted `:ro`; convert custom DBs to rollback journal mode before mounting read-only.
- **Sizing & supply chain:** Budget ~400–600 MB baseline RAM per worker. Verify signatures with `cosign verify` against the `sister-software/mailwoman` `docker-publish.yml` OIDC identity, and mirror into air-gapped registries by digest with `oras copy --recursive` or `skopeo copy --all --preserve-digests`.

## 2. Kubernetes Helm (`mailwoman/helm-charts`, Artifact Hub)

Install from the OCI chart registry (indexed on Artifact Hub; defaults to parse-only mode with Kubernetes `restricted` Pod Security Standard compliance):

```sh
helm upgrade --install mailwoman oci://ghcr.io/mailwoman/charts/mailwoman \
  --version 0.3.1 \
  --namespace mailwoman \
  --create-namespace \
  --wait

helm test mailwoman --namespace mailwoman --logs
```

To enable full geocoding, populate a `ReadOnlyMany` PVC (for example on EFS, NFS, or CephFS) and mount it read-only:

```yaml
# values-geocoding.yaml
replicaCount: 3
data:
  enabled: true
  existingClaim: mailwoman-gazetteer-ro
  readOnly: true
env:
  MAILWOMAN_CANDIDATE_DB: /data/wof/candidate.db
  MAILWOMAN_DATA_POLICY: no-share-alike
```

```sh
helm upgrade --install mailwoman oci://ghcr.io/mailwoman/charts/mailwoman \
  --version 0.3.1 \
  --namespace mailwoman \
  -f values-geocoding.yaml \
  --wait
```

## 3. Cloud IaC and 1-Click Platforms (`github.com/mailwoman/cloud-deploy`)

The `mailwoman/cloud-deploy` repository maintains production-hardened templates targeting port `9895`, `/health`, read-only `/data`, and offline `MAILWOMAN_LICENSE_KEY` (`mwl1`) injection with zero outbound phone-home:

- **AWS CloudFormation:** `aws/cloudformation/mailwoman-ecs-fargate.yaml` (ECS Fargate `X86_64` / `ARM64`, ALB `/health`, optional EFS `/data:ro`, Secrets Manager license key).
- **Terraform:** `aws/terraform/ecs-fargate/` (ECS Fargate) and `aws/terraform/eks-helm/` (EKS + OCI Helm chart `0.3.1`).
- **Cloud Marketplace BYOL blueprints:** `aws-marketplace/`, `gcp-marketplace/`, and `azure-marketplace/`.
- **Render:** `render.yaml` Blueprint deploying `ghcr.io/sister-software/mailwoman:14.0.1-distroless` on port `9895`.
- **Fly.io:** `fly/fly.toml` (`fly launch --copy-config --no-deploy`, attach a `/data` volume, `fly deploy`).
- **Portainer (App Templates v3):** Point **Settings -> App Templates** to `https://raw.githubusercontent.com/mailwoman/cloud-deploy/main/portainer/templates.json`.
- **TrueNAS SCALE Community Apps:** Install directly from the [TrueNAS Apps catalog](https://apps.truenas.com/catalog/mailwoman_community/).

## 4. DuckDB ([Community Extension](https://duckdb.org/community_extensions/extensions/mailwoman.html), `github.com/mailwoman/duckdb-mailwoman`)

Pure-Rust DuckDB C-API extension (`C_STRUCT` ABI `v1.2.0`) running `mailwoman-parse` in-process over SQL tables and GeoParquet (native OS builds only; browser DuckDB-Wasm is unsupported because browsers cannot load local 22+ MB `MWN1` weights):

```sql
INSTALL mailwoman FROM community;
LOAD mailwoman;
INSTALL spatial;
LOAD spatial;

-- Point to local model.mwn1 + model-card.json (or set MAILWOMAN_MODEL_DIR / MAILWOMAN_DATA_ROOT)
SELECT mw_set_model_dir('/var/lib/mailwoman/weights/en-us');

SELECT
  mw_normalize_address('1600 PENNSYLVANIA AVE NW, WASHINGTON DC 20500') AS normalized,
  mw_parse_address('1600 Pennsylvania Ave NW, Washington, DC 20500', 'US') AS parsed;
```

`mw_parse_address(raw [, locale [, model_dir]])` returns a `STRUCT` with `house_number`, `street`, `unit`, `locality`, `dependent_locality`, `region`, `postcode`, `country`, `venue`, `normalized_text`, and `locale_country`. It runs the neural parser only; use `mailwoman serve` or CLI batch mode for coordinate geocoding.

## 5. PostgreSQL and PostGIS (`github.com/mailwoman/pg_mailwoman`)

Native `pgrx` Rust extension for PostgreSQL 14–18 plus a queue-backed PostGIS geocoding worker:

```sql
CREATE EXTENSION pg_mailwoman;
SET mailwoman.model_dir = '/var/lib/mailwoman/weights/en-us';
SELECT mw_model_version();

SELECT mw_parse_address('350 5th Ave, New York, NY 10118');
SELECT mw_parse_address('10 Rue de la Paix, 75002 Paris', 'fr-FR');
SELECT mw_normalize_address('350 5TH AVE, NEW YORK, NY 10118');
```

- **Expression indexes:** `mw_parse_address` is `STABLE PARALLEL SAFE` because upgrading `model.mwn1` can change outputs. Create a version-pinned `IMMUTABLE` SQL wrapper for expression indexes and run `REINDEX INDEX CONCURRENTLY` after every model upgrade.
- **PostGIS coordinate enrichment:** Apply `companion/schema.sql`, enqueue addresses with `SELECT mw_enqueue_geocode('350 5th Ave, New York, NY 10118', 'en-US', true);`, and run the worker against `mailwoman serve`:
  ```sh
  node companion/worker.mjs \
    --database-url "$DATABASE_URL" \
    --mailwoman-url http://127.0.0.1:9895
  ```
  Pass `--once` for cron/CI drains. The worker claims rows with `FOR UPDATE SKIP LOCKED`, calls `POST /geocode`, and writes `geometry(Point, 4326)`.

## 6. QGIS (`github.com/mailwoman/qgis`)

Install **Mailwoman Address Geocoder** from the QGIS Plugins Repository (QGIS 3.34–4.x, Qt5 and Qt6, pure HTTP client licensed `GPL-2.0-or-later`):

- **Local managed mode (default):** Automatically launches `mailwoman serve --host 127.0.0.1 --port 9895 --cpus 1` via globally installed `mailwoman` or `npx`, or adopts an existing server on port `9895`.
- **Remote mode:** Connects to your team's Mailwoman server using `QgsAuthManager` credentials or a Bearer token (do not point QGIS at `api.mailwoman.post`, which returns HTTP `403` to desktop clients).
- **Tools included:** Search & Inspect panel, click-to-reverse-geocode tool (`GET /reverse`), `mw ` Locator bar filter (`Ctrl+K`), and four streaming Processing algorithms under **Mailwoman -> Addresses** (`Geocode addresses`, `Parse addresses into components`, `Reverse geocode points`, `Format and canonicalize addresses`).

## 7. Local MCP Server (`@mailwoman/mcp`, Official MCP Registry `post.mailwoman/mailwoman`)

Expose offline Mailwoman tools to Claude Code, Cursor, Codex CLI, or Claude Desktop over stdio (published in the Official MCP Registry as `post.mailwoman/mailwoman`):

```sh
npm install mailwoman @mailwoman/mcp
export MAILWOMAN_DATA_ROOT="$HOME/mailwoman-data"
npx mailwoman data pull places
```

Register `mailwoman-mcp` in `mcpServers` JSON (use an absolute `MAILWOMAN_DATA_ROOT` path):

```json
{
  "mcpServers": {
    "mailwoman": {
      "command": "npx",
      "args": ["mailwoman-mcp"],
      "env": {
        "MAILWOMAN_DATA_ROOT": "/absolute/path/to/mailwoman-data"
      }
    }
  }
}
```

Default read-only tools (`readOnlyHint: true`, `openWorldHint: false`):

1. `mailwoman_parse` — parse addresses (no gazetteer needed unless `poi: true`).
2. `mailwoman_geocode` — forward geocode against `$MAILWOMAN_DATA_ROOT`.
3. `mailwoman_places_in_bbox` — WOF admin places intersecting a WGS-84 bbox (`admin-global-priority.db`, optional `wof-polygons*.db`).
4. `mailwoman_poi_search` — venue search against `poi.db` (`mailwoman data pull poi`).
5. `mailwoman_poi_aggregate` — city/region/country POI rankings against `poi-rollups.db` (`mailwoman gazetteer build poi rollups`).
6. `mailwoman_overpass_export` — generates country-scoped OverpassQL without executing it.
7. `mailwoman_layer_manifest` — inspects provenance and coverage metadata from a layer SQLite file.

Pass `--telecom` in `args` to additionally enable the four US FCC broadband/filer tools.

## 8. Workflow Platforms (Dify and n8n)

- **Dify Marketplace (`mailwoman/dify-plugin-mailwoman`):** Install the Mailwoman tool plugin from the Dify Marketplace and point it at your `mailwoman serve` URL.
- **n8n Community Node (`mailwoman/n8n-nodes-mailwoman`):** Install the Mailwoman community node in n8n to parse, geocode, reverse geocode, format, and standardize addresses against your self-hosted instance.
