import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  scanForbiddenClaims,
  scanSiblingClaimDocuments,
  siblingClaimDocuments,
} from "./forbidden-claims.mjs";

test("rejects connect/connects/connected with unchanged or unmodified case-insensitively", () => {
  const cases = [
    "Existing clients connect unchanged.",
    "Desktop GIS CONNECTS UNCHANGED.",
    "Tools connected unchanged over GeoServices REST.",
    "Existing clients connect unmodified.",
    "Desktop GIS Connects\nUnmodified.",
    "Tools CONNECTED   UNMODIFIED over GeoServices REST.",
  ];
  for (const sample of cases) {
    const violations = scanForbiddenClaims(sample, "test.html");
    assert.ok(
      violations.some((v) => /connect unchanged|connect unmodified/.test(v)),
      `expected forbidden-claim hit for: ${JSON.stringify(sample)}`,
    );
  }
});

test("rejects 'without modification' case-insensitively", () => {
  for (const sample of [
    "Run existing clients without modification.",
    "Existing workflows run WITHOUT   MODIFICATION.",
    "Works without\nmodification on Honua.",
  ]) {
    const violations = scanForbiddenClaims(sample, "test.html");
    assert.ok(
      violations.some((v) => /without modification/.test(v)),
      `expected forbidden-claim hit for: ${JSON.stringify(sample)}`,
    );
  }
});

test("does not flag scoped or unrelated wording", () => {
  for (const sample of [
    "Connect supported clients to published GeoServices REST endpoints.",
    "Some client configurations need updates before connecting.",
    "Honua tracks documented compatibility gaps and known modifications.",
    "Reconnect modified clients after updating the service URL.",
  ]) {
    assert.deepEqual(scanForbiddenClaims(sample, "test.html"), [], sample);
  }
});

test("scans server README, GeoServices parity page, and migrate README when present", () => {
  assert.deepEqual(siblingClaimDocuments, [
    ["honua-server", "README.md"],
    ["honua-server", "docs/reference/compatibility/geoservices-parity.md"],
    ["honua-migrate", "README.md"],
  ]);

  const workspace = mkdtempSync(join(tmpdir(), "honua-claims-"));
  try {
    const siteRoot = join(workspace, "honua-site");
    mkdirSync(siteRoot, { recursive: true });

    // No sibling repos present: clean no-op.
    assert.deepEqual(scanSiblingClaimDocuments(siteRoot), {
      scanned: [],
      failures: [],
    });

    // Add all three sibling claim documents; seed distinct overclaims in each.
    const serverReadme = join(workspace, "honua-server", "README.md");
    const parityPage = join(
      workspace,
      "honua-server",
      "docs/reference/compatibility/geoservices-parity.md",
    );
    const migrateReadme = join(workspace, "honua-migrate", "README.md");
    mkdirSync(join(workspace, "honua-server", "docs/reference/compatibility"), { recursive: true });
    mkdirSync(join(workspace, "honua-migrate"), { recursive: true });

    writeFileSync(serverReadme, "Desktop apps connect unmodified.\n");
    writeFileSync(parityPage, "Clients run WITHOUT modification.\n");
    writeFileSync(migrateReadme, "Existing layers connected unchanged.\n");

    const result = scanSiblingClaimDocuments(siteRoot);
    assert.deepEqual(result.scanned, [
      "../honua-server/README.md",
      "../honua-server/docs/reference/compatibility/geoservices-parity.md",
      "../honua-migrate/README.md",
    ]);
    assert.equal(result.failures.length, 3, result.failures.join("\n"));
    assert.match(result.failures[0], /^\.\.\/honua-server\/README\.md:/);
    assert.match(
      result.failures[1],
      /^\.\.\/honua-server\/docs\/reference\/compatibility\/geoservices-parity\.md:/,
    );
    assert.match(result.failures[2], /^\.\.\/honua-migrate\/README\.md:/);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("skips absent sibling repositories cleanly when only a subset exists", () => {
  const workspace = mkdtempSync(join(tmpdir(), "honua-claims-partial-"));
  try {
    const siteRoot = join(workspace, "honua-site");
    mkdirSync(join(workspace, "honua-migrate"), { recursive: true });
    mkdirSync(siteRoot, { recursive: true });
    writeFileSync(join(workspace, "honua-migrate", "README.md"), "Supported endpoints are documented.\n");

    const result = scanSiblingClaimDocuments(siteRoot);
    assert.deepEqual(result, {
      scanned: ["../honua-migrate/README.md"],
      failures: [],
    });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
