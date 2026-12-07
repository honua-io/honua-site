import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PRESETS, PRESET_LIMITS, buildParameters, buildPresetLaunchUrl } from "../assets/install-aws-core.mjs";
import { buildBundle } from "./gen-slice-pages.mjs";
import { decodeHtmlEntities } from "./html-entities.mjs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const templateParameters = JSON.parse(read("scripts/fixtures/launch-stack-template.json")).workload.parameters;

test("launch stack guide names the Studio assistant parameters and their account effects", () => {
  const html = buildBundle().get("guides/deploy/aws-launch-stack/index.html");
  assert.equal(typeof html, "string");
  for (const name of [
    "AiProvider",
    "AiModel",
    "AiInvocationLogBucketName",
    "AiCustomerSecretArn",
    "AiWorkloadDataClassification",
  ]) {
    assert.match(html, new RegExp(`<code>${name}</code>`));
  }
  assert.match(html, /<code>Bedrock<\/code>, <code>OpenAI<\/code> and <code>Anthropic<\/code> are the only other values/);
  const assistant = html.split('id="optional-studio-assistant"')[1].split('id="what-you-pay-aws"')[0];
  assert.doesNotMatch(assistant, /CustomerKey/);
  assert.match(html, /Invocation logging applies to the whole account in that region/);
  assert.match(html, /leaves that logging in place/);
  assert.match(html, /admin\.ai\.admission\.initialize/);
  assert.match(html, /startup does not resume it/);
  assert.match(html, /The default <code>AiProvider=None<\/code> adds neither/);
  assert.doesNotMatch(html, /\$\d/);
});

test("one-click presets and their parameter files carry no example addresses or domains", () => {
  const html = decodeHtmlEntities(read("install-aws.html"));
  for (const [key, preset] of Object.entries(PRESETS)) {
    assert.doesNotMatch(buildPresetLaunchUrl(preset), /example\.org/, `${key} launch URL`);
    assert.doesNotMatch(JSON.stringify(buildParameters(preset)), /example\.org/, `${key} parameters`);
    assert.doesNotMatch(read(`data/aws/params-${key}.json`), /example\.org/, `params-${key}.json`);
  }
  for (const [, href] of html.matchAll(/href="([^"]+)"/g)) assert.doesNotMatch(href, /example\.org/, href);
  assert.match(html, /<input id="cfg-admin-email" type="email" value="" /);
});

test("every configurator choice list equals the template's allowed values", () => {
  const configuratorOnly = new Set(["ConsoleMode", "SignInMode"]);
  for (const [key, values] of Object.entries(PRESET_LIMITS)) {
    if (!configuratorOnly.has(key)) assert.deepEqual(values, templateParameters[key]?.allowed, key);
  }
  const html = read("install-aws.html");
  const adminAccessOptions = [...html.match(/<select id="cfg-admin-access">([\s\S]*?)<\/select>/)[1].matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(adminAccessOptions, templateParameters.AdminAccess.allowed);
});
