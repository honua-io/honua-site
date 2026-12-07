import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import {
  findUnexportedSubpaths,
  renderSubpathsSection,
  replaceGeneratedRegion,
  validateSubpathsData,
} from "./gen-sdk-subpaths.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function readRepoFile(relPath) {
  return readFileSync(join(REPO_ROOT, relPath), "utf8");
}

function loadSubpathsFixture() {
  return JSON.parse(readRepoFile("data/sdk-subpaths.v1.json"));
}

function extractFormatMauiDate(relPath) {
  const source = readRepoFile(relPath);
  const start = source.indexOf("function formatMauiDate(value)");
  assert.notEqual(start, -1, `${relPath} must define formatMauiDate(value)`);
  let depth = 0;
  let end = -1;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  assert.notEqual(end, -1, `${relPath} formatMauiDate closing brace not found`);
  const fnSource = source.slice(start, end);
  return vm.runInNewContext(`(${fnSource})`, { Intl, Date, Number, String });
}

test("data/sdk-subpaths.v1.json aligns with published SDK version and covers every export", () => {
  const data = loadSubpathsFixture();
  const availability = JSON.parse(readRepoFile("data/sdk-availability.v1.json"));
  const docsVersions = JSON.parse(readRepoFile("data/sdk-docs-versions.v1.json"));
  const sdkJs = availability.sdks.find((entry) => entry.productArea === "sdk-js");

  const failures = validateSubpathsData(data, {
    availabilityVersion: sdkJs.publishedVersion,
    docsLatestRelease: docsVersions.manifest.latestRelease,
  });
  assert.deepEqual(failures, []);
});

test("validateSubpathsData rejects removed subpaths and missing exports", () => {
  const withRemoved = loadSubpathsFixture();
  withRemoved.groups[0].rows[0].imports.push({ package: "@honua/sdk-js", subpath: "./interactions" });
  const removedFailures = validateSubpathsData(withRemoved);
  assert.ok(removedFailures.some((msg) => msg.includes("@honua/sdk-js/interactions")));

  const withMissing = loadSubpathsFixture();
  withMissing.groups = withMissing.groups.map((group) => ({
    ...group,
    rows: group.rows.filter(
      (row) => !row.imports.some((imp) => imp.package === "@honua/sdk-js" && imp.subpath === "./admin"),
    ),
  }));
  const missingFailures = validateSubpathsData(withMissing);
  assert.ok(missingFailures.some((msg) => msg.includes("@honua/sdk-js/admin")));
});

test("demo-webmap-app matches generated subpath table and names no unexported subpaths", () => {
  const data = loadSubpathsFixture();
  const html = readRepoFile("demo-webmap-app.html");
  const expected = replaceGeneratedRegion(html, renderSubpathsSection(data));
  assert.equal(html, expected);

  for (const relPath of [
    "demo-webmap-app.html",
    "assets/demos/webmap-app/webmap-app.js",
    "assets/demos/webmap-app/sdk/honua-webmap-entry.mjs",
    "assets/demos/webmap-app/sdk/claim-legend.mjs",
  ]) {
    assert.deepEqual(findUnexportedSubpaths(readRepoFile(relPath), relPath, data), []);
  }
});

test("findUnexportedSubpaths flags removed 0.3.7 subpaths", () => {
  const data = loadSubpathsFixture();
  const stale = [
    "@honua/sdk-js/interactions",
    "@honua/sdk-js/filter-registry",
    "@honua/sdk-js/query-planner",
    "@honua/sdk-js/expr",
    "@honua/sdk-js/exploration",
    "@honua/sdk-js/pmtiles",
    "@honua/sdk-js/stac",
    "@honua/sdk-js/cog",
    "@honua/sdk-js/webmap",
  ].join(" ");
  const failures = findUnexportedSubpaths(stale, "fixture.html", data);
  assert.equal(failures.length, 9);
});

test("site uses one JS SDK version (0.7.0) with RC.2 pin only on client-compatibility.html", () => {
  const availability = JSON.parse(readRepoFile("data/sdk-availability.v1.json"));
  const version = availability.sdks.find((entry) => entry.productArea === "sdk-js").publishedVersion;
  assert.equal(version, "0.7.0");

  const mustUseCurrent = [
    "demo.html",
    "assets/demos/quickstart/quickstart.js",
    "demo-webmap-app.html",
    "assets/demos/webmap-app/webmap-app.js",
    "slices/geoprocessing.json",
    "docs/geoprocessing/index.md",
    "docs/playbooks/install-with-docker/index.md",
    "docs/playbooks/publish-a-service/index.md",
  ];
  for (const relPath of mustUseCurrent) {
    const content = readRepoFile(relPath);
    assert.match(content, new RegExp(version.replaceAll(".", "\\.")), `${relPath} should reference ${version}`);
    assert.doesNotMatch(content, /@honua\/sdk-js(?:@|\s+)0\.(?:3\.7|4\.0|5\.2)\b/, `${relPath} has stale JS SDK pin`);
  }

  for (const relPath of ["docs.html", "claims.html"]) {
    const content = readRepoFile(relPath);
    assert.doesNotMatch(content, /\b0\.5\.2\b/, `${relPath} should not repeat the RC.2 JS SDK pin`);
    assert.match(content, /client-compatibility\.html#rc-clients/, `${relPath} should link to client-compatibility.html#rc-clients`);
  }

  const compat = readRepoFile("client-compatibility.html");
  assert.match(compat, /id="rc-clients"/);
  assert.match(compat, /<code>0\.5\.2<\/code>/);
  assert.match(compat, /<code>0\.7\.0<\/code>/);
});

test("demo date formatting converts evening HST edits into Pacific/Honolulu instead of tomorrow UTC", () => {
  for (const relPath of [
    "assets/demos/editing/app.js",
    "assets/demos/webmap-app/webmap-app.js",
  ]) {
    const formatMauiDate = extractFormatMauiDate(relPath);
    // 2026-12-06 18:30 HST is 2026-12-07 04:30 UTC; must display 2026-12-06 HST, not 2026-12-07.
    assert.equal(formatMauiDate("2026-12-07T04:30:00.000Z"), "2026-12-06 HST", relPath);
    assert.equal(formatMauiDate(Date.parse("2026-12-07T04:30:00.000Z")), "2026-12-06 HST", relPath);
    // Midday HST on 2026-12-06 is 2026-12-06 22:00 UTC.
    assert.equal(formatMauiDate("2026-12-06T22:00:00.000Z"), "2026-12-06 HST", relPath);
    // Non-date text passes through cleanly.
    assert.equal(formatMauiDate("unknown"), "unknown", relPath);
  }
});
