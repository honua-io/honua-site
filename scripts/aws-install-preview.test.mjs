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
  supportsDmzParameters,
  validateConfig,
  wafTemplateUrl,
} from '../assets/install-aws-core.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const HTML_ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>' };
const decodeHtml = value => value.replace(/&(?:amp|lt|gt);/g, entity => HTML_ENTITIES[entity]);
const RC3_TEMPLATE_URL =
  'https://honua-templates-us-east-1.s3.us-east-1.amazonaws.com/templates/2026.1-rc.3/deploy.yaml';

test('Published install-aws.html presets stay in sync with PRESETS and starter parameter files', () => {
  const html = read('install-aws.html');
  assert.doesNotMatch(html, /noindex/);
  assert.match(html, /rel="canonical" href="https:\/\/honua\.io\/install-aws\.html"/);
  assert.match(html, /script type="module" src="assets\/install-aws\.js"/);
  assert.match(html, /id="aws-configurator"/);
  assert.match(html, /100% browser-local/);
  assert.doesNotMatch(html, /Esri|ArcGIS/i);

  for (const [key, preset] of Object.entries(PRESETS)) {
    assert.ok(html.includes(preset.label), `preset card present: ${preset.label}`);
    const match = html.match(new RegExp(`data-preset-launch="${key}" href="([^"]+)"`));
    assert.ok(match, `preset launch link present for ${key}`);
    assert.equal(decodeHtml(match[1]), buildLaunchUrls(preset).workloadUrl, `preset ${key} URL matches builder`);

    const file = `data/aws/params-${key}.json`;
    assert.ok(html.includes(`href="${file}"`), `starter JSON linked: ${file}`);
    const parsed = JSON.parse(read(file));
    assert.deepEqual(parsed, buildParameters(preset), `${file} matches buildParameters(PRESETS.${key})`);
    assert.ok(!parsed.some(item => item.ParameterKey === 'ServerImageUri'), `${file} omits ServerImageUri`);
  }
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
  assert.match(west2.workloadUrl, /param_WatchdogMode=Off/);
});

test('DMZ perimeter parameters are gated on RC.3+ templates and template filename is validated before companion rendering', () => {
  assert.equal(supportsDmzParameters(DEFAULT_TEMPLATE_URL), false);
  assert.equal(supportsDmzParameters(RC3_TEMPLATE_URL), true);

  const rc2DmzDefault = validateConfig(PRESETS.dmz);
  assert.deepEqual(rc2DmzDefault.errors, []);
  const rc2DmzMap = new Map(buildParameters(PRESETS.dmz).map(entry => [entry.ParameterKey, entry.ParameterValue]));
  assert.equal(rc2DmzMap.get('ConsoleBundleVersion'), 'off');
  assert.equal(rc2DmzMap.has('AdminAccess'), false);
  assert.equal(rc2DmzMap.get('OidcAuthority'), 'https://login.example.org/realms/honua');
  assert.equal(rc2DmzMap.get('OidcClientId'), 'honua-console');
  assert.equal(rc2DmzMap.get('OidcClientSecretArn'), '<PASTE_SECRETS_MANAGER_ARN>');

  const rc2WithAdminAccess = validateConfig({
    ...PRESETS.dmz,
    AdminAccess: 'IpAllowlist',
    AdminAllowedCidrs: '203.0.113.0/24',
  });
  assert.ok(rc2WithAdminAccess.errors.some(msg => /2026\.1-rc\.3\+/.test(msg)));

  const rc3WithAdminAccess = {
    ...PRESETS.dmz,
    templateUrl: RC3_TEMPLATE_URL,
    AdminAccess: 'IpAllowlist',
    AdminAllowedCidrs: '203.0.113.0/24',
  };
  assert.deepEqual(validateConfig(rc3WithAdminAccess).errors, []);
  const rc3Map = new Map(buildParameters(rc3WithAdminAccess).map(entry => [entry.ParameterKey, entry.ParameterValue]));
  assert.equal(rc3Map.get('AdminAccess'), 'IpAllowlist');
  assert.equal(rc3Map.get('AdminAllowedCidrs'), '203.0.113.0/24');

  const customFilename = validateConfig({
    ...PRESETS.starter,
    region: 'us-west-2',
    templateUrl: 'https://honua-templates-us-east-1.s3.us-east-1.amazonaws.com/templates/2026.1-rc.2/custom.yaml',
  });
  assert.ok(customFilename.errors.some(msg => /deploy\.yaml/.test(msg)));
  assert.match(buildCliCommand(customFilename.config), /Fix configuration errors/);

  assert.equal(wafTemplateUrl(DEFAULT_TEMPLATE_URL), DEFAULT_TEMPLATE_URL.replace('deploy.yaml', 'waf.yaml'));
  assert.equal(companionStackName('honua'), 'honua-waf');
  assert.equal(companionStackName('honua-waf'), 'honua-waf');
});
