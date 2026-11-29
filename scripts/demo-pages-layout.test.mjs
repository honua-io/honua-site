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
  assert.match(styles, /body\.cookie-banner-visible:is\([^)]*\.m3d-body[^)]*\.sa-body[^)]*\)/);
  assert.match(styles, /body\.cookie-banner-visible\.gp-body\s*>\s*\.gp-shell/);

  const webmapCss = read("assets/demos/webmap-app/webmap-app.css");
  assert.match(webmapCss, /body\.cookie-banner-visible\.wm-body\s+\.wm-app/);
  assert.match(webmapCss, /--honua-cookie-banner-space/);
});

test("spatial analytics map clamps fitBounds padding and resizes on load", () => {
  const script = read("assets/demos/spatial-analytics/spatial-analytics.js");
  assert.match(script, /if \(map\.loaded\(\)\) resolve\(\);/);
  assert.match(script, /map\.resize\(\);/);
  assert.match(script, /maxVert/);
  assert.match(script, /maxHoriz/);
});

test("demos.html and manifest omit the retired 311 and emergency cards", () => {
  const demos = read("demos.html");
  const manifest = JSON.parse(read("assets/samples/manifest.json"));
  const journeys = manifest.demoCenter.countyJourneys;
  assert.ok(!demos.includes("https://samples.honua.io/state-local/311/"));
  assert.ok(!demos.includes("https://samples.honua.io/state-local/emergency/"));
  assert.ok(!journeys.includes("https://samples.honua.io/state-local/311/"));
  assert.ok(!journeys.includes("https://samples.honua.io/state-local/emergency/"));
  assert.deepEqual(journeys, [
    "https://samples.honua.io/state-local/property/",
    "https://samples.honua.io/state-local/public-works/",
    "https://samples.honua.io/state-local/workbench/",
    "https://samples.honua.io/state-local/switching/",
  ]);
});
