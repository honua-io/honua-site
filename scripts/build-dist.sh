#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dist_dir="${repo_root}/dist"

# Deterministic metadata, approved structured data/CSP, accessibility markers,
# and sitemap are prepared before the deployable HTML is copied.
node "${repo_root}/scripts/prepare-marketing-pages.mjs"
node "${repo_root}/scripts/ai-assurance.mjs" --check

rm -rf "${dist_dir}"
mkdir -p "${dist_dir}"

find "${repo_root}" -maxdepth 1 -name "*.html" -exec cp {} "${dist_dir}" \;
node "${repo_root}/scripts/paused-pages.mjs" --into "${dist_dir}"
cp "${repo_root}/styles.css" "${dist_dir}/styles.css"
cp "${repo_root}/CNAME" "${dist_dir}/CNAME"
cp "${repo_root}/.nojekyll" "${dist_dir}/.nojekyll"
cp "${repo_root}/_headers" "${dist_dir}/_headers"
cp "${repo_root}/robots.txt" "${dist_dir}/robots.txt"
cp "${repo_root}/sitemap.xml" "${dist_dir}/sitemap.xml"
cp "${repo_root}/llms.txt" "${dist_dir}/llms.txt"
cp "${repo_root}/llms-full.txt" "${dist_dir}/llms-full.txt"
cp -R "${repo_root}/assets" "${dist_dir}/assets"
cp -R "${repo_root}/data" "${dist_dir}/data"
cp -R "${repo_root}/schemas" "${dist_dir}/schemas"
cp -R "${repo_root}/excel-addin" "${dist_dir}/excel-addin"
cp -R "${repo_root}/.well-known" "${dist_dir}/.well-known"

# The capability-slice bundle is a page directory per slice. Generate it into
# the artifact so relative evidence links resolve against the same build.
node "${repo_root}/scripts/gen-slice-pages.mjs" --out "${dist_dir}/docs"
node "${repo_root}/scripts/sdk-docs-versions.mjs" --project "${dist_dir}"

# Customer policies linked from support.html ship with the site so the
# published text stays reachable without access to the source repository.
mkdir -p "${dist_dir}/policies"
cp "${repo_root}"/docs/policies/*.md "${dist_dir}/policies/"

echo "Built static artifact at ${dist_dir}"
