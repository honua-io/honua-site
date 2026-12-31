import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { digest, shownText, vendorNames } from "./vendor-names.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => readFileSync(join(root, file), "utf8");
const pages = (folder) => readdirSync(join(root, folder), { recursive: true }).filter((name) => name.endsWith(".html")).map((name) => join(folder, name));
const rootPages = readdirSync(root).filter((name) => name.endsWith(".html"));
const refused = new Set([digest("acmegis"), digest("acme maps")]);

test("No public page names a commercial GIS vendor or its products", () => {
  const found = [...rootPages, ...pages("docs")]
    .map((page) => [page, vendorNames(shownText(read(page)))])
    .filter(([, names]) => names.length > 0);
  assert.deepEqual(found, [], "say what kind of product it is, or name the protocol: GeoServices REST");
});

test("Sample gallery cards and marketing briefs name no vendor", () => {
  const manifest = JSON.parse(read("assets/samples/manifest.json"));
  const cards = [...manifest.journeys, ...manifest.recipes].map(({ title, blurb, userProblem, outcome, tags }) => [title, blurb, userProblem, outcome, tags].flat().join(" "));
  for (const text of [...cards, read("PRODUCT.md"), read("DESIGN.md")]) assert.deepEqual(vendorNames(text), []);
});

test("A name is found in prose, joined words, titles and labels", () => {
  assert.deepEqual(vendorNames("Move off AcmeGIS today", new Set([digest("acme gis")])), ["acme gis"]);
  assert.deepEqual(vendorNames(shownText('<title>AcmeGis</title>').toLowerCase(), refused), ["acmegis"]);
  assert.deepEqual(vendorNames(shownText('<a aria-label="Open Acme Maps">Open</a>'), refused), ["acme maps"]);
});

test("Code samples, URLs and media types are not prose", () => {
  assert.deepEqual(vendorNames(shownText('<code>acmegis</code><a href="x">https://acmegis.example</a> application/vnd.acmegis.tile'), refused), []);
});
