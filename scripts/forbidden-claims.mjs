// Claims that must never reach a rendered public page.
//
// Shared so the two gates that enforce them stay one list:
//   - scripts/validate-site-claims.mjs   (root *.html, the marketing site)
//   - scripts/validate-slice-voice.mjs   (dist/docs/**/*.html, the slice pages)

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const forbiddenClaims = [
  [/\b(?:4\.3\.0|2\.5\.0)\b/, "invented SDK upgrade version"],
  [/name="_webhook"/, "public form webhook"],
  [/TODO\(data\)/, "internal TODO exposed to visitors"],
  [/\bconnect(?:s|ed)?\s+(?:unchanged|unmodified)\b/i, "unscoped 'connect unchanged' / 'connect unmodified' claim"],
  [/\bwithout\s+modification\b/i, "unscoped 'without modification' claim"],
  [/every GIS standard/i, "unscoped 'every GIS standard' claim"],
  [/No true-ups, ever/i, "unsupported no-true-up promise"],
  [/capacity ceiling lifts entirely/i, "unsupported unlimited surge promise"],
  [/guaranteed capacity ceiling lift/i, "unsupported guaranteed surge promise"],
  [/license never touches a request/i, "incorrect license request-path claim"],
  [/production tooling/i, "prerelease migration tooling presented as production"],
  [/\b(?:open-core GIS server|ELv2 open core|open core:\s*ELv2|FCL open core|open core:\s*FCL|open-core and self-hostable)\b/i, "Fair Source server presented as open core"],
  [/fonts\.(?:googleapis|gstatic)\.com/, "external Google Font dependency"],
  [/href="https:\/\/demo\.honua\.io\/?"/, "demo host root used as a landing page"],
  [/100%\s+prompt[- ]injection\s+immune/i, "unsupported 100% prompt-injection immunity claim"],
  [/(?<!\bnot\s)\b(?:SOC\s*2\s+Type\s+II\s+certified|ISO(?:\/IEC)?\s*42001\s+certified|FedRAMP\s+authorized)\b/i, "un-audited third-party security certification claim"],
];

// Canonical cross-repository claim surfaces scanned whenever sibling checkouts exist.
export const siblingClaimDocuments = [
  ["honua-server", "README.md"],
  ["honua-server", "docs/reference/compatibility/geoservices-parity.md"],
  ["honua-migrate", "README.md"],
];

export function scanForbiddenClaims(text, sourceLabel) {
  const violations = [];
  for (const [pattern, description] of forbiddenClaims) {
    if (pattern.test(text)) {
      violations.push(`${sourceLabel}: ${description}`);
    }
  }
  return violations;
}

export function scanSiblingClaimDocuments(
  siteRoot,
  { exists = existsSync, readFile = (filePath) => readFileSync(filePath, "utf8") } = {},
) {
  const scanned = [];
  const failures = [];
  for (const [repo, relPath] of siblingClaimDocuments) {
    const fullPath = join(siteRoot, "..", repo, relPath);
    if (!exists(fullPath)) continue;
    const label = `../${repo}/${relPath}`;
    scanned.push(label);
    failures.push(...scanForbiddenClaims(readFile(fullPath), label));
  }
  return { scanned, failures };
}
