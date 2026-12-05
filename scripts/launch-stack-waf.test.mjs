import assert from "node:assert/strict";
import test from "node:test";

import { buildBundle } from "./gen-slice-pages.mjs";

const rateParameters =
  /<code>WafRateLimit<\/code>[\s\S]*200,000[\s\S]*<code>WafEditRateLimit<\/code>[\s\S]*6,000[\s\S]*<code>WafSignInRateLimit<\/code>[\s\S]*600/;
const retiredFigures = /2,000|above 120|above 60\b|Those figures are fixed|has no rate-limit parameter/;

test("troubleshooting names the web ACL rate-limit parameters and their 429", () => {
  const html = buildBundle().get("guides/deploy/troubleshooting/index.html");
  assert.equal(typeof html, "string");
  const section = html.slice(html.indexOf('id="rate-limiting"'));
  assert.match(section, /answers <code>429<\/code> with <code>Retry-After<\/code>/);
  assert.match(section, /per IP per five minutes/);
  assert.match(section, rateParameters);
  assert.match(section, /challenged above 1,000 in that window, which is not a 429/);
  assert.doesNotMatch(section, retiredFigures);
});

test("launch stack guide names the web ACL rate-limit parameters", () => {
  const html = buildBundle().get("guides/deploy/aws-launch-stack/index.html");
  assert.equal(typeof html, "string");
  assert.match(html, /Per IP per five minutes, the stack&#39;s own web ACL answers <code>429<\/code>/);
  assert.match(html, rateParameters);
  assert.match(html, /challenges browser page loads above 1,000 in that window/);
  assert.match(html, /waf\.yaml/);
  assert.doesNotMatch(html, retiredFigures);
});
