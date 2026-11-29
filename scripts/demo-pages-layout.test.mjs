import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

test("consent banner attaches only before a direct body > main child so nested app grids stay intact", () => {
  const analytics = read("assets/analytics.js");
  assert.match(analytics, /document\.querySelector\("body > main"\)/);
  assert.doesNotMatch(analytics, /document\.querySelector\("main"\)/);
  assert.match(analytics, /--honua-cookie-banner-space/);
});

test("full-height demo shells reserve vertical space when the consent banner is visible", () => {
  const styles = read("styles.css");
  assert.match(styles, /body\.cookie-banner-visible:is\([^)]*\.m3d-body[^)]*\.sa-body[^)]*\.gp-body[^)]*\)/);
  assert.match(styles, /body\.cookie-banner-visible\.gp-body\s*>\s*\.gp-shell/);

  const webmapCss = read("assets/demos/webmap-app/webmap-app.css");
  assert.match(webmapCss, /body\.cookie-banner-visible\.wm-body\s+\.wm-app/);
  assert.match(webmapCss, /--honua-cookie-banner-space/);
});

test("spatial analytics map clamps fitBounds padding and resizes on load", () => {
  const script = read("assets/demos/spatial-analytics/spatial-analytics.js");
  assert.match(script, /if \(map\.loaded\(\)\) resolve\(\);/);
  assert.match(script, /map\.resize\(\);/);
  assert.match(script, /function clampPadding\(/);
});

test("demos.html and manifest omit the retired 311 and emergency cards", () => {
  const demos = read("demos.html");
  const countyStart = demos.indexOf('<section id="county"');
  const countyEnd = demos.indexOf("</section>", countyStart);
  const countyHrefs = [...demos.slice(countyStart, countyEnd).matchAll(/<a class="route-card[^"]*" href="([^"]+)"/g)].map(
    (match) => match[1],
  );
  const allHrefs = new Set([...demos.matchAll(/\bhref="([^"]+)"/g)].map((match) => match[1]));
  const expectedJourneys = [
    "https://samples.honua.io/state-local/property/",
    "https://samples.honua.io/state-local/public-works/",
    "https://samples.honua.io/state-local/workbench/",
    "https://samples.honua.io/state-local/switching/",
  ];
  assert.deepEqual(countyHrefs, expectedJourneys);
  assert.equal(allHrefs.has("https://samples.honua.io/state-local/311/"), false);
  assert.equal(allHrefs.has("https://samples.honua.io/state-local/emergency/"), false);

  const manifest = JSON.parse(read("assets/samples/manifest.json"));
  assert.deepEqual(manifest.demoCenter.countyJourneys, expectedJourneys);
});
