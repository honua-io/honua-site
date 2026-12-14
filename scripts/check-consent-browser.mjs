// Run against a local preview with an installed Playwright module:
// node scripts/check-consent-browser.mjs http://localhost:8000 /path/to/playwright/index.mjs
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [baseUrl, playwrightModule] = process.argv.slice(2);
if (!baseUrl || !playwrightModule) throw new Error("Provide a preview URL and Playwright module path");
const { chromium } = await import(pathToFileURL(playwrightModule).href);
const browser = await chromium.launch({ headless: true });
const FULL_SHELL = "main > section";
const WEBMAP_ROUTE = "demo-webmap-app.html";
const DESKTOP_WIDTH = 1440;
const DESKTOP_HEIGHT = 900;
const MIN_WEBMAP_WITH_BANNER = 650;
const MIN_WEBMAP_DISMISSED = 800;

const routes = [
  { path: "demo-editing.html", shell: FULL_SHELL, fullHeight: true },
  { path: "demo-maui-3d.html", shell: FULL_SHELL, fullHeight: true },
  { path: "demo-leaflet-geoservices.html", shell: FULL_SHELL, fullHeight: true },
  { path: "demo-spatial-analytics.html", shell: FULL_SHELL, fullHeight: true },
  { path: "demo-geoprocessing.html", shell: ".gp-shell", fullHeight: true },
  { path: WEBMAP_ROUTE, shell: "#wm-app", fullHeight: false },
];

async function checkBounds(page, route, viewport) {
  const bounds = await page.evaluate((shellSelector) => {
    const banner = document.querySelector("#honua-cookie-banner").getBoundingClientRect();
    const shell = document.querySelector(shellSelector).getBoundingClientRect();
    const mapWrap = document.querySelector(".wm-mapwrap")?.getBoundingClientRect() ?? null;
    return {
      bannerParent: document.querySelector("#honua-cookie-banner").parentElement?.tagName,
      bannerBottom: banner.bottom,
      top: shell.top,
      bottom: shell.bottom,
      mapHeight: mapWrap?.height ?? null,
      overflow: document.documentElement.scrollWidth > innerWidth,
      scrollable: getComputedStyle(document.body).overflowY === "auto",
    };
  }, route.shell);
  assert.equal(bounds.bannerParent, "BODY", `${route.path}: banner must attach directly under body`);
  assert.ok(bounds.bannerBottom <= bounds.top + 1, `${route.path}: ${JSON.stringify(bounds)}`);
  assert.equal(bounds.overflow, false, `${route.path}: horizontal overflow`);
  if (route.path === WEBMAP_ROUTE && viewport.width >= DESKTOP_WIDTH && viewport.height >= DESKTOP_HEIGHT) {
    assert.ok(bounds.bottom <= viewport.height + 2, `${route.path}: ${JSON.stringify(bounds)}`);
    assert.ok(bounds.mapHeight >= MIN_WEBMAP_WITH_BANNER, `${route.path}: map too short with banner: ${bounds.mapHeight}`);
  } else if (route.fullHeight && viewport.height >= DESKTOP_HEIGHT) {
    assert.ok(bounds.bottom <= viewport.height + 1, `${route.path}: ${JSON.stringify(bounds)}`);
  } else if (route.fullHeight) {
    assert.equal(bounds.scrollable, true, `${route.path}: short viewport must scroll`);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bottom = await page.locator(route.shell).evaluate((node) => node.getBoundingClientRect().bottom);
    assert.ok(bottom <= viewport.height + 1, `${route.path}: short viewport cannot reach bottom: ${bottom}`);
  }
}

async function checkConsent(route, viewport) {
  const page = await browser.newPage({ viewport });
  await page.route("**/www.googletagmanager.com/**", (r) => r.fulfill({ body: "" }));
  await page.goto(new URL(route.path, baseUrl).href, { waitUntil: "domcontentloaded" });
  await page.locator("#honua-cookie-banner").waitFor();
  await checkBounds(page, route, viewport);
  await page.locator("[data-cookie-decline]").click();
  if (route.path === WEBMAP_ROUTE && viewport.width >= DESKTOP_WIDTH && viewport.height >= DESKTOP_HEIGHT) {
    const mapHeight = await page.locator(".wm-mapwrap").evaluate((node) => node.getBoundingClientRect().height);
    assert.ok(mapHeight >= MIN_WEBMAP_DISMISSED, `${WEBMAP_ROUTE} map should fill first screen after consent: ${mapHeight}`);
  }
  await page.reload();
  assert.equal(await page.locator("#honua-cookie-banner").count(), 0);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator("[data-cookie-accept]").click();
  await page.goto(new URL("privacy.html", baseUrl).href, { waitUntil: "domcontentloaded" });
  await page.goBack({ waitUntil: "domcontentloaded" });
  assert.equal(await page.locator("#honua-cookie-banner").count(), 0);
  console.log(`PASS ${route.path} ${viewport.width}x${viewport.height}: bounds, scrolling, consent and back navigation`);
  await page.close();
}

try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 740, height: 400 }]) {
    for (const route of routes) await checkConsent(route, viewport);
  }
} finally {
  await browser.close();
}
