#!/usr/bin/env node
// Regenerates data/capabilities.v1.json from honua-server's published
// capability artifacts (Phase A of honua-io/honua-server#2892):
//   - capability-matrix.v1.json  (evidence joins: proving tests, CITE, parity, interop, geobench)
//   - capability-keys.v1.json    (descriptions/display metadata)
// plus the curated overlay in data/capability-links.json (demo/sample links,
// which cannot be derived from server data).
//
// Honesty rules (claims.html vocabulary, enforced here):
//   - "source-backed"  only when the capability has proving tests AND all its
//     routes are implemented;
//   - "partial"        implemented routes but no per-capability proving tests
//     yet, or mixed maturity;
//   - "proof-pending"  no routes (no-surface) or nothing implemented yet.
// Numbers are copied verbatim from the server artifact — never invented here.
//
// Usage: node scripts/sync-capabilities-data.mjs [--check]
//   --check: fail (exit 2) on keys or text references absent from the canonical
//   key list. Other upstream content drift is informational.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fetchWithRetry } from "./fetch-retry.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUT_PATH = path.join(REPO_ROOT, "data", "capabilities.v1.json");
const LINKS_PATH = path.join(REPO_ROOT, "data", "capability-links.json");

// claims.html status vocabulary — badge classes are site policy, not server data.
const STATUS_VOCABULARY = {
  "source-backed": {
    "badge": "green",
    "label": "Source evaluation \u2014 counted proving tests",
    "meaning": "A dated, numbered proving-test count is published for this exact capability. CITE is named only when a separate suite receipt exists."
  },
  "source-evaluation": {
    "badge": "green",
    "label": "Source evaluation",
    "meaning": "Runnable and inspectable from public server trunk today; no aggregate test count is published for this exact capability yet."
  },
  "partial": {
    "badge": "amber",
    "label": "Partial coverage",
    "meaning": "Documented, operation-level coverage and gaps exist, but no aggregate test count is published for this exact capability yet."
  },
  "preview": {
    "badge": "amber",
    "label": "Preview",
    "meaning": "Implemented and disclosed, but pre-GA: disabled by default, opt-in only, and may change."
  },
  "proof-pending": {
    "badge": "gray",
    "label": "Proof pending",
    "meaning": "No public evidence artifact is published for this exact capability yet."
  }
};

const MATRIX_URL =
  process.env.CAPABILITY_MATRIX_URL ??
  "https://raw.githubusercontent.com/honua-io/honua-server/trunk/docs/gis/data/capability-matrix.v1.json";
const KEYS_URL =
  process.env.CAPABILITY_KEYS_URL ??
  "https://raw.githubusercontent.com/honua-io/honua-server/trunk/docs/gis/data/capability-keys.v1.json";

async function fetchJson(url) {
  const response = await fetchWithRetry(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response.json();
}

// The matrix is an evidence join, not the canonical vocabulary: it can lag a
// key retirement too. Check every input's own key against capability-keys.v1.json.
//
// Prose (reason/summary/description) is only deep-scanned for dangling
// capability-key mentions on documents this site authors itself
// (data/capabilities.v1.json, data/capability-links.json). honua-server's own
// free-text descriptions legitimately use other dotted identifiers — wire
// framing names like `transport.grpc` or manifest names like `jobs.runner` —
// that are never meant to resolve as capability keys, so scanning them there
// produces false positives unrelated to any real drift.
function validateVocabulary(keys, documents, links) {
  const canonical = new Set(keys.capabilities.map((cap) => cap.key));
  const failures = [];
  for (const [source, capabilities, scanProse] of documents) {
    for (const cap of capabilities) {
      if (!canonical.has(cap.key)) failures.push(`${source}: unknown capability key ${cap.key}`);
      if (!scanProse) continue;
      function checkText(value, field) {
        if (!value || typeof value !== "object") return;
        for (const [name, content] of Object.entries(value)) {
          if (["reason", "summary", "description"].includes(name) && typeof content === "string") {
            // Capability references use dotted lowercase identifiers. Only
            // inspect prose fields, never URLs, filenames or version metadata.
            const prose = content.replace(/https?:\/\/[^\s)<>]+/g, "");
            for (const [reference] of prose.matchAll(/\b[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+\b/g)) {
              if (/\.(?:md|json|html|mjs|js|cs|yaml|yml)$/.test(reference)) continue;
              if (!canonical.has(reference)) failures.push(`${source}: ${cap.key} ${field}${name} references unknown capability key ${reference}`);
            }
          } else if (content && typeof content === "object") {
            checkText(content, `${field}${name}.`);
          }
        }
      }
      checkText(cap, "");
    }
  }
  for (const key of Object.keys(links)) {
    if (!canonical.has(key)) failures.push(`data/capability-links.json: unknown capability key ${key}`);
  }
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exit(2);
  }
}

function deriveStatus(cap) {
  const implemented = cap.maturity?.implemented ?? 0;
  const entryCount = cap.entryCount ?? 0;
  if (cap.noSurface) return { status: "proof-pending", statusNote: cap.noSurface };
  if (entryCount === 0 || implemented === 0) return { status: "proof-pending", statusNote: null };
  if (cap.provingTestCount > 0 && implemented === entryCount) return { status: "source-backed", statusNote: null };
  if (cap.provingTestCount > 0) {
    return { status: "partial", statusNote: "Some routes for this capability are not yet implemented; counts cover the implemented surface." };
  }
  return { status: "partial", statusNote: "Routes are implemented but per-capability proving-test counts have not been attributed yet." };
}

export function sceneEvidenceProjection(scene, sceneEvidence) {
  if (!scene) return {};
  if (!sceneEvidence?.matrixUrl) {
    throw new Error("data/scene-evidence.v1.json is missing matrixUrl");
  }
  return { scopeNote: scene.scopeNote, evidenceSource: sceneEvidence.matrixUrl };
}

/** Upstream prefixes the portal entries with a vendor name; the public catalog names the surface only. */
function publicDisplayName(name) {
  return name.replace(/^\S+ (?=Portal (?:Sharing|Token)\b)/, "");
}

function deriveGaps(cap) {
  const gaps = [];
  for (const parity of cap.parity ?? []) {
    if (parity.parity && parity.parity !== "full") {
      gaps.push(`${parity.displayName ?? parity.serviceId} GeoServices parity: ${parity.parity} — see the GeoServices parity matrix.`);
    }
  }
  return gaps;
}

async function loadSceneEvidence() {
  try {
    return JSON.parse(await readFile(path.join(REPO_ROOT, "data/scene-evidence.v1.json"), "utf8"));
  } catch (err) {
    // Fixture runs copy this script without the reviewed overlay. The real
    // site always ships data/scene-evidence.v1.json.
    if (err?.code === "ENOENT") return { capabilities: {} };
    throw err;
  }
}

async function main() {
  const check = process.argv.includes("--check");
  const sceneEvidence = await loadSceneEvidence();
  const [matrix, keys] = await Promise.all([fetchJson(MATRIX_URL), fetchJson(KEYS_URL)]);
  const descriptions = new Map(keys.capabilities.map((k) => [k.key, k.description]));
  // Site-owned wording may be narrower than internal capability descriptions.
  // This changes copy only; status, entitlement and evidence stay source-owned.
  const publicSummaries = {
    // Summaries that name the protocol family or the open format; upstream descriptions name a vendor.
    "editing.featureserver-edits": "Create, update, and delete features through the GeoServices FeatureServer write surface — applyEdits, addFeatures, updateFeatures, deleteFeatures, and calculate.",
    "identity.portal-sharing": "Expose the read-only /sharing/rest Portal facade (info, portals/self, search, content/items) so portal-aware GeoServices clients can discover Honua services.",
    "identity.portal-token": "Expose POST/GET /sharing/rest/generateToken so portal-aware GeoServices clients can authenticate against Honua-secured /rest/services.",
    "import.geoservices": "Import layers from GeoServices REST services.",
    "serve.geoservices-featureserver": "Query and read features through the GeoServices FeatureServer surface (query, metadata, related records, domains, shared templates).",
    "serve.geoservices-geometry-service": "Server-side geometry operations (project, buffer, simplify, union, and related utilities) through the GeoServices GeometryServer surface.",
    "serve.geoservices-imageserver": "Serve raster imagery and coverage metadata through the GeoServices ImageServer surface.",
    "serve.geoservices-mapserver": "Serve map images, identify, and export through the GeoServices MapServer surface.",
    "serve.geoservices-vectortileserver": "Serve vector tile services through the GeoServices VectorTileServer surface.",
    "serve.vector-tiles": "Serve vector tiles (MVT), TileJSON descriptors, and PMTiles archives.",
    "process.geoprocessing": "Submit and poll geoprocessing tasks through the GeoServices GPServer surface. Print/export-specific tasks are gated by printing.* entitlement keys.",
  };
  let links = {};
  try {
    links = JSON.parse(await readFile(LINKS_PATH, "utf8")).links ?? {};
  } catch {
    // overlay is optional
  }

  const committed = check ? JSON.parse(await readFile(OUT_PATH, "utf8")) : null;
  validateVocabulary(keys, [
    ["capability-keys.v1.json", keys.capabilities, false],
    ["capability-matrix.v1.json", matrix.capabilities, false],
    ...(check ? [["data/capabilities.v1.json", committed.capabilities, true]] : []),
  ], links);

  const evidenceByKey = new Map(matrix.capabilities.map((cap) => [cap.key, cap]));
  const capabilities = keys.capabilities.map((metadata) => {
    const cap = evidenceByKey.get(metadata.key) ?? {
      ...metadata,
      noSurface: "The canonical catalog lists this capability, but its published evidence matrix entry is pending.",
    };
    const { status, statusNote } = deriveStatus(cap);
    const overlay = links[cap.key] ?? {};
    const scene = sceneEvidence.capabilities?.[cap.key];
    const slug = cap.key.replace(/\./g, "-");
    return {
      key: cap.key,
      displayName: publicDisplayName(cap.displayName),
      category: cap.category,
      edition: (cap.edition ?? "community").toLowerCase(),
      status,
      statusNote,
      summary: scene?.summary ?? publicSummaries[cap.key] ?? descriptions.get(cap.key) ?? "",
      ...(!evidenceByKey.has(cap.key) ? { catalogSource: KEYS_URL } : {}),
      // Scene pages cite the reviewed snapshot in scene-evidence.v1.json.
      // MATRIX_URL defaults to trunk, so deriving the link from it drops the pin.
      ...sceneEvidenceProjection(scene, sceneEvidence),
      evidence: {
        tests: cap.provingTestCount ?? 0,
        citeSuites: (cap.cite ?? []).map((c) => `${c.suite} (${c.passed}/${c.total})`),
        interopClients: cap.interop ?? [],
        benchmarks: cap.geobench ?? [],
      },
      gaps: deriveGaps(cap),
      links: {
        ...(overlay.demo ? { demo: overlay.demo } : {}),
        ...(overlay.sample ? { sample: overlay.sample } : {}),
        docs: scene ? sceneEvidence.sourceDocs : overlay.docs ?? "docs.html",
        evidence: `evidence-${slug}.html`,
      },
    };
  });

  const doc = {
    schemaVersion: "capabilities.v1",
    statusVocabulary: STATUS_VOCABULARY,
    generatedAt: matrix.generatedAt ?? new Date().toISOString().slice(0, 10),
    source: `${MATRIX_URL} (schemaVersion ${matrix.schemaVersion}); regenerate with scripts/sync-capabilities-data.mjs`,
    unjoinedCiteSuites: matrix.unjoinedCiteSuites ?? [],
    capabilities,
  };
  const rendered = JSON.stringify(doc, null, 2) + "\n";

  if (check) {
    // Content drift does NOT fail PRs: producers move constantly, and failing
    // unrelated site PRs on upstream motion makes every producer merge break
    // this repo. The scheduled/manual sync run refreshes and commits.
    if (JSON.stringify(committed) !== JSON.stringify(JSON.parse(rendered))) {
      console.log("notice: capabilities.v1.json differs from a fresh upstream sync; run scripts/sync-capabilities-data.mjs to refresh. (Not a PR failure.)");
    } else {
      console.log("capabilities.v1.json is in sync with upstream.");
    }
    return;
  }

  await writeFile(OUT_PATH, rendered, "utf8");
  console.log(`Wrote ${capabilities.length} capabilities to data/capabilities.v1.json.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`sync-capabilities-data: ${err.message}`);
    process.exit(1);
  });
}
