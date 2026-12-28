# Mailwoman Agent Skills

Official Agent Skills for integrating [Mailwoman](https://mailwoman.post) — the offline address intelligence platform for parsing, geocoding, record matching, and OGC APIs.

Compatible with [skills.sh](https://skills.sh) (`vercel-labs/skills`), Claude Code plugins, Cursor plugins, Codex, and Antigravity.

## Skills

| Skill | Focus | File |
| --- | --- | --- |
| `mailwoman-parse-and-geocode` | CLI, Node/TypeScript SDK (`mailwoman`), Python & Rust `mailwoman-client`, HTTP API (port `9895`), MapLibre control (`@mailwoman/maplibre-geocoder`), and key gotchas | [SKILL.md](./skills/mailwoman-parse-and-geocode/SKILL.md) |
| `mailwoman-self-host` | Docker/Podman (`:14.0.1-distroless`, UID `65532`), Helm (`0.3.1`), CloudFormation, Terraform, Render, Fly.io, Portainer, DuckDB, PostGIS, QGIS, and `@mailwoman/mcp` | [SKILL.md](./skills/mailwoman-self-host/SKILL.md) |
| `mailwoman-ogc-and-standards` | OGC API Common, Features Part 1, Search, and DGGS Part 1 (`h3`, `spatial-id-v1.2`, `plus-codes`, `digipin`), ISO 19160-3 register QA, and USPS Pub 28 / AFNOR / DIN 5008 / UPU S42 | [SKILL.md](./skills/mailwoman-ogc-and-standards/SKILL.md) |

## Installation

### skills.sh (Claude Code, Cursor, Codex, Antigravity, and other Agent Skills clients)

```sh
npx skills add mailwoman/skills
```

To inspect available skills before installing:

```sh
npx skills add mailwoman/skills --list
```

### Claude Code Plugin Marketplace

Inside Claude Code:

```text
/plugin marketplace add mailwoman/skills
/plugin install mailwoman@mailwoman-skills
```

Or from the CLI:

```sh
claude plugin marketplace add mailwoman/skills
claude plugin install mailwoman@mailwoman-skills
```

### Cursor Plugin Marketplace

Add `https://github.com/mailwoman/skills` as a custom plugin marketplace in Cursor (indexed via [`.cursor-plugin/marketplace.json`](./.cursor-plugin/marketplace.json) and [`.cursor-plugin/plugin.json`](./.cursor-plugin/plugin.json)), or install the skills directly with `npx skills add mailwoman/skills`.

### Manual Installation

Clone this repository and copy any directory under `skills/` into your agent's skills directory (for example `.claude/skills/`, `.cursor/skills/`, `.agents/skills/`, or `~/.codex/skills/`):

```sh
git clone https://github.com/mailwoman/skills.git
cp -R skills/skills/* .agents/skills/
```

## Validation

Run the repository validation suite locally (requires Node.js 24+):

```sh
node scripts/validate.mjs
```

It validates all Claude Code and Cursor JSON manifests, verifies `SKILL.md` YAML frontmatter fields against the [Agent Skills specification](https://agentskills.io), and checks relative Markdown links across the repository.

## License

The skill files, manifests, and validation scripts in this repository are licensed under the [MIT License](./LICENSE).

Mailwoman software packages (`mailwoman`, `@mailwoman/*`, `mailwoman-client`, `ghcr.io/sister-software/mailwoman`) are dual-licensed under `AGPL-3.0-only OR LicenseRef-Commercial`. See [mailwoman.post](https://mailwoman.post) or contact `hello@sister.software` for commercial licensing.
