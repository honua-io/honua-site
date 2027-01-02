import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simplePages } from './prepare-marketing-pages.mjs';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const nav = html => html.match(/<nav\b[^>]*\bid="primary-navigation"[^>]*>[\s\S]*?<\/nav>/i)?.[0];

test('The home page leads with what Honua is, and each word links to its page', () => {
  const html = read('index.html');
  assert.match(html, /<h1>Honua is a modern, <a href="ai-native\.html">AI-native<\/a> <a href="platform\.html">geospatial platform<\/a>\.<\/h1>/);
  for (const page of ['fast.html', 'trust.html', 'interoperability.html', 'cloud-native.html']) assert.ok(html.includes(`href="${page}"`), page);
});

test('Every simplified page shares one stylesheet, the site fonts and one short navigation', () => {
  for (const name of simplePages) {
    const html = read(name);
    assert.match(html, /<link rel="stylesheet" href="assets\/simple\.css" \/>/, name);
    assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic/, name);
    const primary = nav(html);
    assert.ok(primary, `${name}: primary navigation`);
    const order = ['platform.html', 'trust.html', 'license.html', 'https://docs.honua.io/', 'https://github.com/honua-io', 'about.html', 'index.html#partner'];
    let last = -1;
    for (const href of order) {
      const at = primary.indexOf(`href="${href}"`);
      assert.ok(at > last, `${name}: ${href} in order`);
      last = at;
    }
  }
  assert.match(read('assets/simple.css'), /url\("fonts\/geist-latin\.woff2"\)/);
});

test('Every page this navigation or the home page links to exists in the site', () => {
  for (const name of simplePages) {
    for (const [, href] of read(name).matchAll(/href="([\w-]+\.html)(?:#[\w-]+)?"/g)) {
      assert.doesNotThrow(() => read(href), `${name} links ${href}`);
    }
  }
});

test('Design partners can reach us from the home page form or by email', () => {
  const html = read('index.html');
  assert.match(html, /<section class="band ask" id="partner">/);
  assert.match(html, /<form id="contact" class="contact-form"[^>]*data-contact-form/);
  assert.match(html, /href="install-aws\.html"/);
  assert.match(html, /info@honua\.io/);
});

test('NVIDIA is named only as an Inception membership, with its badge and trademark line', () => {
  for (const name of simplePages) {
    const html = read(name);
    assert.match(html, /src="assets\/badges\/nvidia-inception-member\.svg"/, name);
    assert.match(html, /Honua Geo Inc\. is a member of NVIDIA Inception\./, name);
    assert.doesNotMatch(html, /NVIDIA partner|partnered with NVIDIA|endorsed by NVIDIA|Nvidia/, name);
  }
});

test('Pages that are not ready say so, and 3D is not called experimental', () => {
  assert.match(read('console.html'), /Preview/);
  assert.match(read('gpu.html'), /In development/);
  assert.doesNotMatch(read('interoperability.html'), /3D\.<\/b>[^<]*experimental/i);
});
