import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('Privacy policy discloses self-hosted zero-geodata residency, opt-in SupportTelemetry (OFF), and ticket-scoped support-role.yaml', () => {
  const privacy = read('privacy.html');
  assert.match(privacy, /id="self-hosted-deployments"/);
  assert.match(privacy, /id="optional-telemetry-and-support"/);
  assert.match(privacy, /SupportTelemetry/);
  assert.match(privacy, /SupportTelemetryPushOptions\.Enabled=false/);
  assert.match(privacy, /Zero PII, zero geospatial features or attributes/i);
  assert.match(privacy, /support-role\.yaml/);
  assert.match(privacy, /sts:ExternalId/);
  assert.match(privacy, /zero standing vendor IAM trust/i);
  assert.match(privacy, /Preview trial enquiry/);
});
