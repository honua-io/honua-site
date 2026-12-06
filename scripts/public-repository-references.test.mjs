import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Public honua-io repositories, plus renamed ones GitHub still redirects. A
// reference to any other honua-io repository points readers at a private one.
const PUBLIC_REPOSITORIES = new Set([
  '.allstar', '.github', 'geobench', 'geospatial-grpc', 'geospatial-mcp', 'honua-console', 'honua-demo-infra',
  'honua-devops', 'honua-evidence', 'honua-field', 'honua-helm', 'honua-iac', 'honua-migrate', 'honua-mobile',
  'honua-release', 'honua-samples', 'honua-sdk-dotnet', 'honua-sdk-js', 'honua-sdk-python', 'honua-server',
  'honua-site', 'honua-studio',
  'honua-collect', 'honua-esri-assess',
]);

const PUBLISHED_ROOTS = ['assets', 'data', 'docs', 'excel-addin', 'schemas', 'slices', '.well-known'];
const PUBLISHED_TOP_LEVEL = /\.(html|txt|xml|css)$/;
const TEXT_FILE = /\.(html|md|json|txt|xml|js|mjs|ts|css|svg)$/;
// A byte-for-byte copy whose digest validate-public-schemas.mjs pins; its wording changes upstream.
const PINNED_COPIES = new Set(['schemas/diagnostic-bundle.v1.json', 'schemas/diagnostic-bundle.v1.provenance.json']);

const REFERENCE_PATTERNS = [
  /(?<![\w.])github\.com\/honua-io\/([\w.-]+)/gi,
  /api\.github\.com\/repos\/honua-io\/([\w.-]+)/gi,
  /githubusercontent\.com\/honua-io\/([\w.-]+)/gi,
  /(?<![\w./-])honua-io\/([\w.-]+)/gi,
  /(?<![\w/-])(honua-[a-z0-9-]+)#\d+/gi,
];

export function repositoryReferences(text) {
  const names = new Set();
  for (const pattern of REFERENCE_PATTERNS) {
    for (const match of text.matchAll(pattern)) names.add(match[1].toLowerCase().replace(/\.git$|\.+$/, ''));
  }
  return [...names];
}

function publishedFiles() {
  const files = readdirSync(root).filter((name) => PUBLISHED_TOP_LEVEL.test(name) && statSync(path.join(root, name)).isFile());
  const walk = (relative) => {
    for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const child = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (TEXT_FILE.test(entry.name) && !PINNED_COPIES.has(child)) files.push(child);
    }
  };
  for (const directory of PUBLISHED_ROOTS) walk(directory);
  return files;
}

test('finds repository URLs, owner-qualified names and issue references', () => {
  const text = [
    'https://github.com/honua-io/honua-server/issues/1',
    'git+https://github.com/honua-io/honua-sdk-js.git@abc',
    'tracked in honua-io/private-thing and other-private#12',
    'https://nuget.pkg.github.com/honua-io/index.json',
    'ghcr.io/honua-io/honua-server@sha256:00',
    'honua-site#3',
    'See honua-io/honua-helm.',
    'https://github.com/Honua-IO/Other-Thing and https://api.github.com/repos/honua-io/third-thing/issues',
  ].join('\n');
  assert.deepEqual(repositoryReferences(text).sort(),
    ['honua-helm', 'honua-sdk-js', 'honua-server', 'honua-site', 'other-thing', 'private-thing', 'third-thing'].sort());
});

test('published pages and files reference only public honua-io repositories', () => {
  const offenders = [];
  for (const file of publishedFiles()) {
    for (const name of repositoryReferences(readFileSync(path.join(root, file), 'utf8'))) {
      if (!PUBLIC_REPOSITORIES.has(name)) offenders.push(`${file}: ${name}`);
    }
  }
  assert.deepEqual(offenders, []);
});
