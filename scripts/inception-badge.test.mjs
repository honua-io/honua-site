// Guards how the site describes Honua's NVIDIA Inception membership.
// Membership is a program, not a partnership or an endorsement, and any page
// that shows it carries NVIDIA's trademark attribution.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const ATTRIBUTION =
  "NVIDIA, the NVIDIA logo, and NVIDIA Inception are trademarks and/or registered trademarks of NVIDIA Corporation in the U.S. and other countries.";
const pages = readdirSync(".").filter((f) => f.endsWith(".html"));
const text = (f) => readFileSync(f, "utf8").replace(/\s+/g, " ");

test("pages that show the Inception badge carry the NVIDIA trademark attribution", () => {
  for (const f of pages) {
    const html = text(f);
    if (!html.includes("nvidia-inception-member")) continue;
    assert.ok(html.includes(ATTRIBUTION), `${f} shows the badge without the attribution`);
    assert.ok(html.includes('alt="NVIDIA Inception Program member badge"'), `${f} badge needs its alt text`);
  }
});

test("no page presents NVIDIA as a partner or endorser", () => {
  const banned = [
    /NVIDIA\s+(?:partner|partnership|alliance)/i,
    /partner(?:ed|ship)?\s+with\s+NVIDIA/i,
    /(?<!not\s)(?:endorsed|certified|backed)\s+by\s+NVIDIA/i,
    // NVIDIA's writing rules: never "Nvidia", never reordered.
    /\bNvidia\b/,
    /Inception Program by NVIDIA/i,
  ];
  for (const f of pages) {
    const html = text(f).replace(/<[^>]+>/g, " ");
    for (const re of banned) assert.doesNotMatch(html, re, `${f}: ${re}`);
  }
});
