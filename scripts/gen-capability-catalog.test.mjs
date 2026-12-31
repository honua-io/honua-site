import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { laneLabel } from "./capability-hub-render.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const policy = JSON.parse(readFileSync(join(repoRoot, "data", "capabilities.v1.json"), "utf8"));
const pageFor = (cap) => readFileSync(join(repoRoot, `evidence-${cap.key.replace(/\./g, "-")}.html`), "utf8");

test("non-CITE counts are labeled as attributed tests without invented pass ratios", () => {
  const nonCite = policy.capabilities.filter((cap) => cap.evidence.tests > 0 && cap.evidence.citeSuites.length === 0);
  assert.ok(nonCite.length > 0);
  for (const cap of nonCite) {
    const page = pageFor(cap);
    assert.match(page, /<td>Proving tests \(xUnit\)<\/td><td>honua-server capability matrix/);
    assert.match(page, new RegExp(`<td>${cap.evidence.tests} attributed tests<\\/td>`));
    assert.doesNotMatch(page, /<td>CITE \/ conformance suites?<\/td>/);
    assert.doesNotMatch(page, new RegExp(`${cap.evidence.tests}/${cap.evidence.tests} assertions`));
  }
});

test("interop rows retain each lane freshness state and observation date", () => {
  const clients = policy.capabilities.flatMap((cap) => cap.evidence.interopClients.map((client) => ({ cap, client })));
  assert.equal(clients.filter(({ client }) => client.freshness.state === "fresh").length, 0);
  assert.equal(clients.filter(({ client }) => client.freshness.state === "stale").length, 16);
  assert.equal(clients.filter(({ client }) => client.freshness.state === "unknown").length, 15);
  for (const { cap, client } of clients) {
    const page = pageFor(cap);
    const detail = [laneLabel(client.clientLane), client.protocol].filter(Boolean).join(" · ");
    assert.match(page, new RegExp(`<td>${detail}<\\/td>`));
    if (client.freshness.state === "stale") {
      assert.match(page, new RegExp(`past the 14-day freshness window · ${client.freshness.ageDays} days old<\\/td><td>${client.freshness.runDate.slice(0, 10)}`));
    } else {
      assert.match(page, /No dated run on file<\/td><td>—<\/td>/);
    }
  }
});

test("every proof-pending capability page surfaces its evidence status", () => {
  const pending = policy.capabilities.filter((cap) => cap.status === "proof-pending");
  assert.ok(pending.length > 0);
  for (const cap of pending) {
    assert.match(pageFor(cap), /<strong>Evidence status: Proof pending\.<\/strong> No public evidence artifact is published for this exact capability yet\./);
  }
  for (const cap of policy.capabilities.filter((c) => c.status !== "proof-pending")) {
    assert.doesNotMatch(pageFor(cap), /Evidence status: Proof pending/);
  }
});

test("a page with an evidence table never heads its status note with 'no test evidence'", () => {
  const hasEvidence = (cap) =>
    cap.evidence.tests > 0 ||
    cap.evidence.citeSuites.length > 0 ||
    cap.evidence.interopClients.length > 0 ||
    cap.evidence.benchmarks.length > 0;
  const withEvidence = policy.capabilities.filter(hasEvidence);
  assert.ok(withEvidence.length > 0);
  for (const cap of withEvidence) {
    const page = pageFor(cap);
    assert.match(page, /<h2>Receipts<\/h2>/);
    assert.doesNotMatch(page, /<h2>Why there is no test evidence yet<\/h2>/, cap.key);
  }
});

test("catalog-only capabilities distinguish metadata from matrix evidence", () => {
  const catalogOnly = policy.capabilities.filter((cap) => cap.catalogSource);
  assert.ok(catalogOnly.length > 0);
  for (const cap of catalogOnly) {
    const page = pageFor(cap);
    assert.ok(page.includes(`href="${cap.catalogSource}"`));
    assert.match(page, /Canonical capability catalog/);
    assert.match(page, /vocabulary and metadata; evidence for this key is pending/);
    assert.match(page, /No tests attributed to this key yet/);
  }
});
