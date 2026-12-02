import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('Trust Center publishes verifiable live badges and marks upcoming badges honestly as in progress', () => {
  const trust = read('trust.html');
  assert.match(trust, /id="badges"/);
  assert.match(trust, /https:\/\/scorecard\.dev\/viewer\/\?uri=github\.com\/honua-io\/honua-server/);
  assert.match(trust, /SLSA Build Provenance &amp; Sigstore Cosign/);
  assert.match(trust, /CycloneDX SBOM \+ OpenVEX/);
  assert.match(trust, /ADR-0028/);
  assert.match(trust, /AllowSelfApproval=false/);
  assert.match(trust, /security-agent-default-deny/);
  assert.match(trust, /In progress \/ targeted at 2026\.1 GA/i);
  for (const upcoming of ['OpenSSF Best Practices', 'CSA STAR Level 1', 'AWS Qualified Software / FTR']) {
    assert.ok(trust.includes(upcoming), `mentions upcoming badge: ${upcoming}`);
  }
  assert.match(trust, /Control-to-Evidence Alignment Only \(Not a Certification\)/);
  assert.match(trust, /honua-server\/issues\/9939/);
  assert.match(trust, /not claimed as shipped/i);
});

test('Trust Center includes 5 deterministic AI guardrail layers, Cosign verification, AWS checklist, and Top 12 CISO Q&A', () => {
  const trust = read('trust.html');
  for (let i = 1; i <= 5; i += 1) {
    assert.ok(trust.includes(`Layer 0${i}`), `contains Layer 0${i}`);
  }
  assert.match(trust, /cosign verify-blob/);
  assert.match(trust, /gitsign verify-tag[\s\S]*--certificate-identity-regexp/);
  assert.match(trust, /id="shared-responsibility-checklist"/);
  for (let i = 1; i <= 12; i += 1) {
    const label = `Q${String(i).padStart(2, '0')}`;
    assert.ok(trust.includes(`>${label}<`), `contains CISO ${label}`);
  }
  assert.doesNotMatch(trust, /github\.com\/honua-io\/honua-support/);
  assert.doesNotMatch(trust, /100%\s+prompt[- ]injection\s+immune/i);
  assert.doesNotMatch(trust, /\b(?:SOC\s*2\s+Type\s+II\s+certified|ISO(?:\/IEC)?\s*42001\s+certified|FedRAMP\s+authorized)\b/i);
});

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
