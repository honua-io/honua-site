import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_TEMPLATE_URL,
  PRESETS,
  buildCliCommand,
  buildLaunchUrls,
  buildParameters,
  companionStackName,
  validateConfig,
  wafTemplateUrl,
} from '../assets/install-aws-core.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Published install-aws.html includes 3 Launch Stack presets, starter JSON downloads, and zero-backend configurator', () => {
  const html = read('install-aws.html');
  assert.doesNotMatch(html, /noindex/);
  assert.match(html, /rel="canonical" href="https:\/\/honua\.io\/install-aws\.html"/);
  assert.match(html, /script type="module" src="assets\/install-aws\.js"/);
  assert.match(html, /id="aws-configurator"/);
  assert.match(html, /100% browser-local/);
  for (const label of ['Starter Small', 'Production Medium + Hardened', 'DMZ / Private Admin']) {
    assert.ok(html.includes(label), `preset card present: ${label}`);
  }
  for (const file of ['data/aws/params-starter.json', 'data/aws/params-prod.json', 'data/aws/params-dmz.json']) {
    assert.ok(html.includes(`href="${file}"`), `starter JSON linked: ${file}`);
    const parsed = JSON.parse(read(file));
    assert.ok(Array.isArray(parsed) && parsed.length >= 5, `${file} is a non-empty CloudFormation parameter array`);
    assert.ok(
      parsed.every(item => typeof item.ParameterKey === 'string' && typeof item.ParameterValue === 'string'),
      `${file} uses CloudFormation ParameterKey/ParameterValue entries`
    );
    assert.ok(
      !parsed.some(item => item.ParameterKey === 'ServerImageUri'),
      `${file} relies on template-pinned image digest`
    );
  }
  assert.doesNotMatch(html, /Esri|ArcGIS/i);
});

test('Entry-point pages link to published install-aws.html', () => {
  assert.match(read('index.html'), /href="install-aws\.html"/);
  assert.match(read('design-partners.html'), /href="install-aws\.html"/);
  assert.match(read('docs.html'), /href="install-aws\.html"/);
});

test('Launch Stack URL builder matches render-launch-stack-url.py for us-east-1 and two-stack regions', () => {
  const east1 = buildLaunchUrls(PRESETS.starter);
  assert.equal(east1.companionUrl, null);
  assert.match(east1.workloadUrl, /^https:\/\/us-east-1\.console\.aws\.amazon\.com\/cloudformation\/home\?region=us-east-1#\/stacks\/create\/review\?/);
  assert.match(east1.workloadUrl, /param_Size=Small/);
  assert.match(east1.workloadUrl, /param_Availability=Standard/);
  assert.match(east1.workloadUrl, /param_Protection=Contain/);
  assert.match(east1.workloadUrl, /param_CpuArchitecture=ARM64/);

  const west2 = buildLaunchUrls({ ...PRESETS.prod, region: 'us-west-2' });
  assert.ok(west2.companionUrl, 'us-west-2 requires a us-east-1 companion WAF URL');
  assert.match(west2.companionUrl, /^https:\/\/us-east-1\.console\.aws\.amazon\.com\/cloudformation\/home\?region=us-east-1#\/stacks\/create\/review\?/);
  assert.match(west2.companionUrl, /stackName=honua-prod-waf/);
  assert.match(west2.companionUrl, /waf\.yaml/);
  assert.match(west2.companionUrl, /param_Protection=Strict/);
  assert.doesNotMatch(west2.companionUrl, /param_Size=/);
  assert.match(west2.workloadUrl, /^https:\/\/us-west-2\.console\.aws\.amazon\.com\/cloudformation\/home\?region=us-west-2/);
  assert.match(west2.workloadUrl, /param_WatchdogMode=Off/);
});

test('DMZ preset and configurator validate CIDRs, template URLs, stack names, and render parameters + CLI', () => {
  const dmzCheck = validateConfig(PRESETS.dmz);
  assert.deepEqual(dmzCheck.errors, []);
  const dmzParams = buildParameters(PRESETS.dmz);
  const map = new Map(dmzParams.map(entry => [entry.ParameterKey, entry.ParameterValue]));
  assert.equal(map.get('ConsoleBundleVersion'), 'off');
  assert.equal(map.get('AdminAccess'), 'IpAllowlist');
  assert.equal(map.get('AdminAllowedCidrs'), '203.0.113.0/24');
  assert.equal(map.has('ServerImageUri'), false);

  const badCidr = validateConfig({ ...PRESETS.dmz, AdminAllowedCidrs: 'not-a-cidr' });
  assert.ok(badCidr.errors.some(msg => /IPv4 CIDR/.test(msg)));

  const badTemplate = validateConfig({ ...PRESETS.starter, templateUrl: 'http://example.com/deploy.yaml' });
  assert.ok(badTemplate.errors.some(msg => /HTTPS S3/.test(msg)));

  const badStack = validateConfig({ ...PRESETS.starter, stackName: '123-bad' });
  assert.ok(badStack.errors.some(msg => /Stack name/.test(msg)));

  assert.equal(wafTemplateUrl(DEFAULT_TEMPLATE_URL), DEFAULT_TEMPLATE_URL.replace('deploy.yaml', 'waf.yaml'));
  assert.equal(companionStackName('honua'), 'honua-waf');
  assert.equal(companionStackName('honua-waf'), 'honua-waf');

  const cli = buildCliCommand(PRESETS.starter, 'params-starter.json');
  assert.match(cli, /aws cloudformation create-stack/);
  assert.match(cli, /--capabilities CAPABILITY_IAM/);
  assert.match(cli, /--parameters file:\/\/params-starter\.json/);
});
