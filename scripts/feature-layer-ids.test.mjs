import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

function loadFeatureLayers() {
  const sandbox = { setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read("assets/demos/feature-layers.js"), sandbox);
  return sandbox.HonuaFeatureLayers;
}

function fakeFetch(services) {
  const calls = [];
  const fetchFn = (url) => {
    calls.push(url);
    const match = /\/rest\/services\/(.+)\/FeatureServer\?f=json$/.exec(url);
    const layers = match && services[match[1]];
    return Promise.resolve(layers
      ? { ok: true, status: 200, json: () => Promise.resolve({ layers }) }
      : { ok: false, status: 404, json: () => Promise.resolve({}) });
  };
  return { fetchFn, calls };
}

// Site-owned text only: vendored SDK bundles and the SDK-published llms files are pinned copies,
// and this test names global ids on purpose.
function siteFiles() {
  const listed = execFileSync("git", ["ls-files", "-z", "--", ".", ":!assets/sdk-samples", ":!assets/vendor", ":!*.min.js", ":!*.map", ":!llms.txt", ":!llms-full.txt", ":!scripts/feature-layer-ids.test.mjs"], { cwd: root, encoding: "utf8" });
  return listed.split("\0").filter((path) => /\.(html|js|mjs|json|md)$/.test(path));
}

test("a layer is found by name in its service's own layer list, or as the only layer", () => {
  const layers = loadFeatureLayers();
  assert.equal(layers.layerIdFrom({ layers: [{ id: 0, name: "pts" }, { id: 1, name: "maui-zoning" }] }, "maui-zoning"), 1);
  assert.equal(layers.layerIdFrom({ layers: [{ id: 0, name: "anything" }] }, "maui-zoning"), 0);
  assert.throws(() => layers.layerIdFrom({ layers: [{ id: 0, name: "a" }, { id: 1, name: "b" }] }, "maui-zoning"), /no layer named/);
  assert.throws(() => layers.layerIdFrom({ error: { code: 404 } }, "maui-zoning"), /no layer named/);
});

test("demo configs follow the ids each service lists and keep their fallback when it cannot be read", async () => {
  const layers = loadFeatureLayers();
  const config = {
    layers: [
      { service: { serviceId: "maui-zoning", layerId: 2, path: "/rest/services/maui-zoning/FeatureServer/2" } },
      { service: { serviceId: "maui-missing", layerId: 0, path: "/rest/services/maui-missing/FeatureServer/0" } },
      { service: { serviceId: "maui-imagery", path: "/rest/services/maui-imagery/ImageServer" } },
    ],
    layer: { serviceId: "maui-zoning", layerId: 7 },
  };
  const { fetchFn, calls } = fakeFetch({ "maui-zoning": [{ id: 0, name: "maui-zoning" }] });
  const resolved = await layers.resolveConfig(config, "https://server.test", fetchFn);
  assert.deepEqual(JSON.parse(JSON.stringify(resolved.layers.map((layer) => layer.service))), [
    { serviceId: "maui-zoning", layerId: 0, path: "/rest/services/maui-zoning/FeatureServer/0" },
    { serviceId: "maui-missing", layerId: 0, path: "/rest/services/maui-missing/FeatureServer/0" },
    { serviceId: "maui-imagery", path: "/rest/services/maui-imagery/ImageServer" },
  ]);
  assert.equal(resolved.layer.layerId, 0);
  assert.equal(calls.filter((url) => url.includes("maui-zoning")).length, 1, "one layer-list read per service");
  assert.equal(await layers.layerUrl("https://server.test", "maui-zoning", fetchFn), "https://server.test/rest/services/maui-zoning/FeatureServer/0");
});

test("no demo, config or page addresses a Maui layer by a global id", () => {
  // Every Maui demo service publishes one layer, so its service-local index is 0. A larger
  // number is a global id from before FeatureServer routes took each service's own index.
  const offenders = [];
  for (const path of siteFiles()) {
    const text = read(path);
    for (const match of text.matchAll(/\/rest\/services\/(maui-[a-z0-9-]+)\/FeatureServer\/(\d+)/g)) {
      if (match[2] !== "0") offenders.push(`${path}: ${match[0]}`);
    }
    if (path.startsWith("assets/") && path.endsWith(".json")) {
      for (const match of text.matchAll(/"serviceId":\s*"(maui-[a-z0-9-]+)",\s*"layerId":\s*(\d+)/g)) {
        if (match[2] !== "0") offenders.push(`${path}: ${match[1]} layerId ${match[2]}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("every demo page that queries a FeatureServer loads the layer-id resolver first", () => {
  const pages = {
    "demo.html": "assets/demos/quickstart/quickstart.js",
    "demo-leaflet-geoservices.html": "assets/demos/leaflet-geoservices/leaflet-demo.js",
    "demo-maui-3d.html": "assets/demos/maui-3d/maui-3d.js",
    "demo-two-protocols.html": "assets/demos/two-protocols/two-protocols.js",
    "demo-webmap-app.html": "assets/demos/webmap-app/webmap-app.js",
  };
  for (const [page, script] of Object.entries(pages)) {
    const html = read(page);
    const resolver = html.indexOf('src="assets/demos/feature-layers.js"');
    assert.ok(resolver > 0 && resolver < html.indexOf(`src="${script}"`), `${page} loads feature-layers.js before ${script}`);
    assert.match(read(script), /HonuaFeatureLayers\.(resolveConfig|layerUrl)\(/, `${script} resolves layer ids`);
  }
});
