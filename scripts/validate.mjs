#!/usr/bin/env node
/**
 * Validates JSON manifests, SKILL.md YAML frontmatter, and relative Markdown links
 * in github.com/mailwoman/skills without external dependencies.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const errors = []

function fail(message) {
  errors.push(message)
}

function readJSON(relPath) {
  const fullPath = path.join(repoRoot, relPath)
  if (!existsSync(fullPath)) {
    fail(`Missing required manifest: ${relPath}`)
    return null
  }
  try {
    return JSON.parse(readFileSync(fullPath, "utf8"))
  } catch (err) {
    fail(`Invalid JSON in ${relPath}: ${err.message}`)
    return null
  }
}

function assertString(obj, field, file) {
  if (typeof obj?.[field] !== "string" || obj[field].trim().length === 0) {
    fail(`${file}: "${field}" must be a non-empty string`)
  }
}

function validateMarketplace(relPath, pluginManifestRelPath) {
  const manifest = readJSON(relPath)
  if (!manifest) return null

  assertString(manifest, "name", relPath)
  if (!manifest.owner || typeof manifest.owner.name !== "string" || !manifest.owner.name.trim()) {
    fail(`${relPath}: "owner.name" must be a non-empty string`)
  }
  if (!Array.isArray(manifest.plugins) || manifest.plugins.length === 0) {
    fail(`${relPath}: "plugins" must be a non-empty array`)
    return manifest
  }

  for (const [idx, entry] of manifest.plugins.entries()) {
    const prefix = `${relPath} plugins[${idx}]`
    assertString(entry, "name", prefix)
    assertString(entry, "description", prefix)
    assertString(entry, "source", prefix)

    if (typeof entry.source === "string") {
      const resolvedSource = path.resolve(repoRoot, entry.source)
      if (!resolvedSource.startsWith(repoRoot)) {
        fail(`${prefix}: "source" escapes repository root (${entry.source})`)
      } else if (!existsSync(resolvedSource) || !statSync(resolvedSource).isDirectory()) {
        fail(`${prefix}: "source" directory does not exist (${entry.source})`)
      } else {
        const pluginJSONPath = path.join(resolvedSource, pluginManifestRelPath)
        if (!existsSync(pluginJSONPath)) {
          fail(`${prefix}: expected plugin manifest at ${path.relative(repoRoot, pluginJSONPath)}`)
        } else {
          const pluginJSON = readJSON(path.relative(repoRoot, pluginJSONPath))
          if (pluginJSON && pluginJSON.name !== entry.name) {
            fail(`${prefix}: name "${entry.name}" does not match ${pluginManifestRelPath} name "${pluginJSON.name}"`)
          }
        }
        const skillsDir = path.join(resolvedSource, "skills")
        if (!existsSync(skillsDir) || !statSync(skillsDir).isDirectory()) {
          fail(`${prefix}: expected skills/ directory under ${entry.source}`)
        }
      }
    }
  }

  return manifest
}

function validatePluginManifest(relPath) {
  const manifest = readJSON(relPath)
  if (!manifest) return null

  assertString(manifest, "name", relPath)
  assertString(manifest, "version", relPath)
  assertString(manifest, "description", relPath)
  assertString(manifest, "license", relPath)
  assertString(manifest, "homepage", relPath)
  assertString(manifest, "repository", relPath)

  if (!manifest.author || typeof manifest.author.name !== "string" || !manifest.author.name.trim()) {
    fail(`${relPath}: "author.name" must be a non-empty string`)
  }
  if (typeof manifest.name === "string" && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.name)) {
    fail(`${relPath}: "name" must be kebab-case (${manifest.name})`)
  }
  return manifest
}

function parseSimpleFrontmatter(yamlBlock, relPath) {
  const data = {}
  const lines = yamlBlock.split(/\r?\n/)
  let currentMapKey = null

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue

    if (/^\s+/.test(rawLine)) {
      if (!currentMapKey) {
        fail(`${relPath}: unexpected indented YAML line ${i + 2}: ${rawLine}`)
        continue
      }
      const match = rawLine.match(/^\s+([A-Za-z0-9_-]+):\s*(.*)$/)
      if (!match) {
        fail(`${relPath}: malformed nested YAML line ${i + 2}: ${rawLine}`)
        continue
      }
      const [, subKey, rawVal] = match
      data[currentMapKey][subKey] = stripQuotes(rawVal.trim())
      continue
    }

    currentMapKey = null
    const match = rawLine.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!match) {
      fail(`${relPath}: malformed YAML frontmatter line ${i + 2}: ${rawLine}`)
      continue
    }
    const [, key, rawVal] = match
    const trimmedVal = rawVal.trim()
    if (trimmedVal === "") {
      data[key] = {}
      currentMapKey = key
    } else {
      data[key] = stripQuotes(trimmedVal)
    }
  }
  return data
}

function stripQuotes(value) {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1)
  }
  return value
}

function validateMarkdownLinks(relPath, content) {
  // Remove fenced code blocks before scanning Markdown links
  const withoutCode = content.replace(/```[\s\S]*?```/g, "")
  const linkRegex = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  let match
  while ((match = linkRegex.exec(withoutCode)) !== null) {
    const target = match[1]
    if (target.startsWith("http://") || target.startsWith("https://")) {
      try {
        new URL(target)
      } catch {
        fail(`${relPath}: invalid URL in Markdown link: ${target}`)
      }
      continue
    }
    if (target.startsWith("#") || target.startsWith("mailto:")) {
      continue
    }
    const cleanTarget = target.split("#")[0].split("?")[0]
    if (!cleanTarget) continue
    const resolved = path.resolve(path.dirname(path.join(repoRoot, relPath)), cleanTarget)
    if (!existsSync(resolved)) {
      fail(`${relPath}: broken relative link target "${target}"`)
    }
  }
}

function validateSkills() {
  const skillsRoot = path.join(repoRoot, "skills")
  if (!existsSync(skillsRoot) || !statSync(skillsRoot).isDirectory()) {
    fail("Missing skills/ directory at repository root")
    return []
  }

  const dirs = readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

  if (dirs.length === 0) {
    fail("skills/ directory contains no skill subdirectories")
    return []
  }

  const validated = []
  for (const dirName of dirs) {
    const relPath = path.join("skills", dirName, "SKILL.md")
    const fullPath = path.join(repoRoot, relPath)
    if (!existsSync(fullPath)) {
      fail(`Missing ${relPath}`)
      continue
    }

    const content = readFileSync(fullPath, "utf8")
    const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
    if (!fmMatch) {
      fail(`${relPath}: missing or malformed YAML frontmatter delimited by ---`)
      continue
    }

    const [, yamlBlock, body] = fmMatch
    const fm = parseSimpleFrontmatter(yamlBlock, relPath)

    if (typeof fm.name !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fm.name) || fm.name.length > 64) {
      fail(`${relPath}: frontmatter "name" must be 1-64 lowercase alphanumeric/hyphen characters`)
    } else if (fm.name !== dirName) {
      fail(`${relPath}: frontmatter "name" ("${fm.name}") must match directory name ("${dirName}")`)
    }

    if (typeof fm.description !== "string" || fm.description.trim().length === 0 || fm.description.length > 1024) {
      fail(`${relPath}: frontmatter "description" must be 1-1024 non-empty characters`)
    }

    if (typeof fm.license !== "string" || fm.license.trim().length === 0) {
      fail(`${relPath}: frontmatter "license" must be a non-empty SPDX string`)
    }

    if (typeof fm.compatibility !== "string" || fm.compatibility.trim().length === 0) {
      fail(`${relPath}: frontmatter "compatibility" must be a non-empty string`)
    }

    if (!fm.metadata || typeof fm.metadata !== "object") {
      fail(`${relPath}: frontmatter "metadata" mapping is required`)
    } else {
      assertString(fm.metadata, "author", `${relPath} metadata`)
      assertString(fm.metadata, "version", `${relPath} metadata`)
    }

    if (body.trim().length < 200) {
      fail(`${relPath}: Markdown body is unexpectedly short`)
    }

    validateMarkdownLinks(relPath, body)
    validated.push(fm.name)
  }

  return validated
}

// 1. Validate plugin and marketplace manifests
validatePluginManifest(".claude-plugin/plugin.json")
validateMarketplace(".claude-plugin/marketplace.json", ".claude-plugin/plugin.json")
validatePluginManifest(".cursor-plugin/plugin.json")
validateMarketplace(".cursor-plugin/marketplace.json", ".cursor-plugin/plugin.json")

// 2. Validate skills
const skills = validateSkills()

// 3. Validate README.md links and LICENSE presence
const readmePath = path.join(repoRoot, "README.md")
if (!existsSync(readmePath)) {
  fail("Missing README.md")
} else {
  validateMarkdownLinks("README.md", readFileSync(readmePath, "utf8"))
}
if (!existsSync(path.join(repoRoot, "LICENSE"))) {
  fail("Missing LICENSE")
}

if (errors.length > 0) {
  console.error(`Validation failed with ${errors.length} error(s):`)
  for (const error of errors) {
    console.error(`  - ${error}`)
  }
  process.exit(1)
}

console.log(
  `Validation passed: 4 manifests (.claude-plugin/*, .cursor-plugin/*) and ${skills.length} skills (${skills.join(", ")}).`
)
