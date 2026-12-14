#!/usr/bin/env node
// Regenerate and validate the SDK subpath entry-point table on
// demo-webmap-app.html from data/sdk-subpaths.v1.json, which mirrors the
// published package.json exports maps of @honua/sdk-js and @honua/app-platform.
//
// Usage:
//   node scripts/gen-sdk-subpaths.mjs           rewrite generated region in place
//   node scripts/gen-sdk-subpaths.mjs --check   exit non-zero on drift or invalid imports
//   node scripts/gen-sdk-subpaths.mjs --verify-remote  check exports maps against npm

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fetchWithRetry } from "./fetch-retry.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_PATH = join(REPO_ROOT, "data", "sdk-subpaths.v1.json");
const AVAILABILITY_PATH = join(REPO_ROOT, "data", "sdk-availability.v1.json");
const DOCS_VERSIONS_PATH = join(REPO_ROOT, "data", "sdk-docs-versions.v1.json");
const PAGE_PATH = join(REPO_ROOT, "demo-webmap-app.html");
const SDK_DOCS_REPO = "https://github.com/honua-io/honua-sdk-js";
const AUDITED_FILES = [
  "demo-webmap-app.html",
  "assets/demos/webmap-app/webmap-app.js",
  "assets/demos/webmap-app/sdk/honua-webmap-entry.mjs",
  "assets/demos/webmap-app/sdk/claim-legend.mjs",
];

export const START_MARKER = "<!-- GENERATED:sdk-subpaths START -->";
export const END_MARKER = "<!-- GENERATED:sdk-subpaths END -->";

function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatImportSpecifier(pkg, subpath) {
  if (subpath === ".") return pkg;
  return `${pkg}/${subpath.replace(/^\.\//, "")}`;
}

function validateHeader(data, context) {
  const failures = [];
  if (data?.schemaVersion !== 1) failures.push("sdk-subpaths schemaVersion must be 1");
  const version = data?.sdkVersion;
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    failures.push(`invalid sdkVersion: ${version}`);
  }
  if (data?.sdkTag !== `js-sdk-v${version}`) {
    failures.push(`sdkTag ${data?.sdkTag} must match js-sdk-v${version}`);
  }
  if (context.availabilityVersion && context.availabilityVersion !== version) {
    failures.push(`sdkVersion ${version} disagrees with sdk-availability.v1.json (${context.availabilityVersion})`);
  }
  if (context.docsLatestRelease && context.docsLatestRelease !== version) {
    failures.push(`sdkVersion ${version} disagrees with sdk-docs-versions.v1.json (${context.docsLatestRelease})`);
  }
  return failures;
}

function validateDeclaredPackages(data, version) {
  const failures = [];
  const declaredByPackage = new Map();
  for (const pkg of ["@honua/sdk-js", "@honua/app-platform"]) {
    const entry = data?.packages?.[pkg];
    if (!entry || entry.version !== version) {
      failures.push(`packages[${pkg}].version must match ${version}`);
      continue;
    }
    if (!Array.isArray(entry.exports) || entry.exports.length === 0) {
      failures.push(`packages[${pkg}].exports must be a non-empty array`);
      continue;
    }
    const sorted = [...entry.exports].sort();
    if (JSON.stringify(sorted) !== JSON.stringify(entry.exports)) {
      failures.push(`packages[${pkg}].exports must be sorted`);
    }
    const unique = new Set(entry.exports);
    if (unique.size !== entry.exports.length) {
      failures.push(`packages[${pkg}].exports contains duplicates`);
    }
    declaredByPackage.set(pkg, unique);
  }
  return { failures, declaredByPackage };
}

function validateSubpathRow(row, groupCaption, state) {
  if (!Array.isArray(row.imports) || row.imports.length === 0) {
    state.failures.push(`group "${groupCaption}" has a row with no imports`);
    return;
  }
  for (const imp of row.imports) {
    const declared = state.declaredByPackage.get(imp.package);
    if (!declared) {
      state.failures.push(`unknown package "${imp.package}" in group "${groupCaption}"`);
    } else if (!declared.has(imp.subpath)) {
      state.failures.push(
        `${formatImportSpecifier(imp.package, imp.subpath)} is not in ${imp.package}@${state.version} exports`,
      );
    } else {
      state.coveredByPackage.get(imp.package).add(imp.subpath);
    }
  }
  if (!row.summary) state.failures.push(`row in "${groupCaption}" is missing a summary`);
  if (!Array.isArray(row.links) || row.links.length === 0) {
    state.failures.push(`row in "${groupCaption}" must include at least one link`);
  }
}

function findUncoveredExports(declaredByPackage, coveredByPackage, version) {
  const failures = [];
  for (const [pkg, declared] of declaredByPackage) {
    const covered = coveredByPackage.get(pkg);
    for (const subpath of declared) {
      if (!covered.has(subpath)) {
        failures.push(`${formatImportSpecifier(pkg, subpath)} is in ${pkg}@${version} exports but missing from the table`);
      }
    }
  }
  return failures;
}

export function validateSubpathsData(data, context = {}) {
  const version = data?.sdkVersion;
  const failures = validateHeader(data, context);
  const { failures: pkgFailures, declaredByPackage } = validateDeclaredPackages(data, version);
  failures.push(...pkgFailures);

  const coveredByPackage = new Map([...declaredByPackage.keys()].map((pkg) => [pkg, new Set()]));
  const state = { version, declaredByPackage, coveredByPackage, failures };
  for (const group of data?.groups ?? []) {
    if (!group.caption || !Array.isArray(group.rows) || group.rows.length === 0) {
      failures.push("every subpath group must have a caption and at least one row");
      continue;
    }
    for (const row of group.rows) validateSubpathRow(row, group.caption, state);
  }

  failures.push(...findUncoveredExports(declaredByPackage, coveredByPackage, version));
  return failures;
}

function renderImportsCell(imports) {
  let prevPackage = null;
  return imports
    .map((imp, index) => {
      const text =
        index > 0 && imp.package === prevPackage && imp.subpath !== "."
          ? `/${imp.subpath.replace(/^\.\//, "")}`
          : formatImportSpecifier(imp.package, imp.subpath);
      prevPackage = imp.package;
      return `<code>${esc(text)}</code>`;
    })
    .join(" · ");
}

function renderLinksCell(links, sdkTag) {
  return links
    .map((link) => {
      const href = link.docsPath ? `${SDK_DOCS_REPO}/blob/${sdkTag}/${link.docsPath}` : link.href;
      return `<a href="${esc(href)}">${esc(link.label)}</a>`;
    })
    .join(" · ");
}

export function renderSubpathsSection(data) {
  const version = esc(data.sdkVersion);
  const tag = esc(data.sdkTag);
  const tables = data.groups.map((group) => {
    const rows = group.rows.map(
      (row) =>
        `              <tr><td>${renderImportsCell(row.imports)}</td><td>${esc(row.summary)}</td><td>${renderLinksCell(row.links, data.sdkTag)}</td></tr>`,
    );
    return [
      `          <table class="wm-table">`,
      `            <caption>${esc(group.caption)}</caption>`,
      `            <thead><tr><th scope="col">Import</th><th scope="col">What it does</th><th scope="col">Docs · demo</th></tr></thead>`,
      `            <tbody>`,
      ...rows,
      `            </tbody>`,
      `          </table>`,
    ].join("\n");
  });

  return [
    START_MARKER,
    `        <!-- Generated by scripts/gen-sdk-subpaths.mjs from data/sdk-subpaths.v1.json`,
    `             schemaVersion=${data.schemaVersion} sdkVersion=${version}. Do not edit by hand. -->`,
    `        <div class="wm-breadth__head">`,
    `          <p class="wm-kicker">What's in the SDK</p>`,
    `          <h2 id="wm-breadth-heading">The ${version} entry points</h2>`,
    `          <p>Every row is a real subpath in the published <code>exports</code> map of <code>@honua/sdk-js@${version}</code> or of the application-platform package <code>@honua/app-platform@${version}</code>, which owns the app, controls, web-components, operator and collaboration surfaces. Docs links pin the <code>${tag}</code> tag.</p>`,
    `        </div>`,
    `        <div class="wm-breadth__grid" id="wm-breadth-grid">`,
    ...tables,
    `        </div>`,
    `        ${END_MARKER}`,
  ].join("\n");
}

export function findUnexportedSubpaths(source, fileLabel, data) {
  const failures = [];
  const allowedByPackage = new Map(
    Object.entries(data.packages).map(([pkg, info]) => [pkg, new Set(info.exports)]),
  );
  const pattern = /(@honua\/(?:sdk-js|app-platform))\/([a-z0-9][a-z0-9/_.-]*)/g;
  for (const match of source.matchAll(pattern)) {
    const pkg = match[1];
    const subpath = `./${match[2].replace(/[.,;:!?)]+$/, "")}`;
    const allowed = allowedByPackage.get(pkg);
    if (!allowed || !allowed.has(subpath)) {
      failures.push(`${fileLabel}: names ${pkg}/${match[2]} which is not exported by ${pkg}@${data.sdkVersion}`);
    }
  }
  return failures;
}

export function replaceGeneratedRegion(page, rendered) {
  const startIdx = page.indexOf(START_MARKER);
  const endIdx = page.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Could not find generated markers (${START_MARKER} ... ${END_MARKER})`);
  }
  return page.slice(0, startIdx) + rendered + page.slice(endIdx + END_MARKER.length);
}

async function verifyRemoteExports(data) {
  for (const [pkg, info] of Object.entries(data.packages)) {
    const url = `https://registry.npmjs.org/${pkg}/${info.version}`;
    const response = await fetchWithRetry(url, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`npm returned HTTP ${response.status} for ${pkg}@${info.version}`);
    const manifest = await response.json();
    const remoteExports = Object.keys(manifest.exports ?? {}).sort();
    if (JSON.stringify(remoteExports) !== JSON.stringify(info.exports)) {
      throw new Error(
        `${pkg}@${info.version} exports drift: committed=${JSON.stringify(info.exports)} npm=${JSON.stringify(remoteExports)}`,
      );
    }
  }
}

async function main() {
  const data = JSON.parse(readFileSync(DATA_PATH, "utf8"));
  const availability = JSON.parse(readFileSync(AVAILABILITY_PATH, "utf8"));
  const docsVersions = JSON.parse(readFileSync(DOCS_VERSIONS_PATH, "utf8"));
  const sdkJsAvailability = availability.sdks?.find((entry) => entry.productArea === "sdk-js");

  const failures = validateSubpathsData(data, {
    availabilityVersion: sdkJsAvailability?.publishedVersion,
    docsLatestRelease: docsVersions?.manifest?.latestRelease,
  });
  if (failures.length) {
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }

  const page = readFileSync(PAGE_PATH, "utf8");
  const next = replaceGeneratedRegion(page, renderSubpathsSection(data));
  const check = process.argv.includes("--check");
  const verifyRemote = process.argv.includes("--verify-remote");

  if (verifyRemote) {
    await verifyRemoteExports(data);
  }

  if (check) {
    if (next !== page) {
      console.error(
        "demo-webmap-app.html subpath table is out of date with data/sdk-subpaths.v1.json.\n" +
          "Run: node scripts/gen-sdk-subpaths.mjs",
      );
      process.exit(1);
    }
    const importFailures = [];
    for (const relPath of AUDITED_FILES) {
      const content = readFileSync(join(REPO_ROOT, relPath), "utf8");
      importFailures.push(...findUnexportedSubpaths(content, relPath, data));
    }
    if (importFailures.length) {
      console.error("Unexported SDK subpath references found:");
      for (const failure of importFailures) console.error(`- ${failure}`);
      process.exit(1);
    }
    console.log(
      `SDK subpaths table verified (${data.sdkVersion}: ${data.packages["@honua/sdk-js"].exports.length} sdk-js + ${data.packages["@honua/app-platform"].exports.length} app-platform exports).`,
    );
  } else {
    writeFileSync(PAGE_PATH, next);
    console.log(`Regenerated SDK subpaths table in demo-webmap-app.html (${data.sdkVersion}).`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
