import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_TEMPLATE_URL,
  PRESETS,
  buildCliCommand,
  buildLaunchUrls,
  buildParameters,
  buildPresetLaunchUrl,
  companionStackName,
  supportsDmzParameters,
  validateConfig,
  wafTemplateUrl,
} from '../assets/install-aws-core.mjs';
import { decodeHtmlEntities as decodeHtml } from './html-entities.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const templateFixture = JSON.parse(read('scripts/fixtures/launch-stack-template.json'));
const RC3_TEMPLATE_URL =
  'https://honua-templates-us-east-1.s3.us-east-1.amazonaws.com/templates/2026.1-rc.3/deploy.yaml';

function extractLaunchUrlParams(url) {
  const hashQuery = new URL(url).hash.replace(/^#\/stacks\/create\/review\?/, '');
  return [...new URLSearchParams(hashQuery).entries()]
    .filter(([key]) => key.startsWith('param_'))
    .map(([key, value]) => [key.slice('param_'.length), value]);
}

function assertParametersInTemplate(entries, templateParams, context) {
  const seen = new Set();
  for (const [key, value] of entries) {
    assert.ok(Object.hasOwn(templateParams, key), `${context}: unknown template parameter ${key}`);
    assert.ok(!seen.has(key), `${context}: duplicate parameter ${key}`);
    seen.add(key);
    const allowed = templateParams[key].allowed;
    if (allowed && !value.startsWith('<')) {
      assert.ok(allowed.includes(value), `${context}: ${key}=${value} not in [${allowed.join(', ')}]`);
    }
  }
}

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
    assert.equal(decodeHtml(match[1]), buildPresetLaunchUrl(preset), `preset ${key} URL matches builder`);

    const file = `data/aws/params-${key}.json`;
    assert.ok(html.includes(`href="${file}"`), `starter JSON linked: ${file}`);
    const parsed = JSON.parse(read(file));
    assert.deepEqual(parsed, buildParameters(preset), `${file} matches buildParameters(PRESETS.${key})`);
    assert.ok(!parsed.some(item => item.ParameterKey === 'ServerImageUri'), `${file} omits ServerImageUri`);

    const snippetMatch = html.match(new RegExp(`<pre id="snippet-${key}"[^>]*>([\\s\\S]*?)</pre>`));
    assert.ok(snippetMatch, `inline snippet present for ${key}`);
    assert.deepEqual(JSON.parse(decodeHtml(snippetMatch[1])), parsed, `snippet-${key} matches ${file}`);
  }
  const initialJsonMatch = html.match(/<pre class="h-cfg-code" id="cfg-out-json"[^>]*>([\s\S]*?)<\/pre>/);
  assert.ok(initialJsonMatch, 'initial configurator JSON preview present');
  assert.deepEqual(JSON.parse(decodeHtml(initialJsonMatch[1])), buildParameters(PRESETS.starter), 'cfg-out-json matches starter');
});

test('Entry-point pages link to published install-aws.html', () => {
  assert.match(read('index.html'), /href="install-aws\.html"/);
  assert.match(read('design-partners.html'), /href="install-aws\.html"/);
  assert.match(read('docs.html'), /href="install-aws\.html"/);
});

test('Launch Stack URL builder matches render-launch-stack-url.py for us-east-1 and two-stack regions', () => {
  const east1 = buildLaunchUrls({ ...PRESETS.starter, AdminEmail: 'gis-admin@county.test' });
  assert.equal(east1.companionUrl, null);
  assert.match(east1.workloadUrl, /^https:\/\/us-east-1\.console\.aws\.amazon\.com\/cloudformation\/home\?region=us-east-1#\/stacks\/create\/review\?/);
  assert.match(east1.workloadUrl, /param_Size=Small/);
  assert.match(east1.workloadUrl, /param_Availability=Standard/);
  assert.match(east1.workloadUrl, /param_Protection=Contain/);
  assert.match(east1.workloadUrl, /param_CpuArchitecture=ARM64/);

  const west2 = buildLaunchUrls({ ...PRESETS.prod, region: 'us-west-2' });
  assert.ok(west2.companionUrl, 'us-west-2 requires a us-east-1 companion WAF URL');
  assert.match(west2.companionUrl, /^https:\/\/us-east-1\.console\.aws\.amazon\.com\/cloudformation\/home\?region=us-east-1#\/stacks\/create\/review\?/);
  assert.match(west2.companionUrl, /stackName=honua-prod-us-west-2-waf/);
  assert.match(west2.companionUrl, /waf\.yaml/);
  assert.match(west2.companionUrl, /param_Protection=Strict/);
  assert.doesNotMatch(west2.companionUrl, /param_Size=/);
  assert.match(west2.workloadUrl, /param_WatchdogMode=Off/);
  assert.doesNotMatch(west2.workloadUrl, /param_IdentityProvider=/);
  assert.doesNotMatch(west2.workloadUrl, /param_WebAclMetricName=/);

  const west2Cli = buildCliCommand({ ...PRESETS.prod, region: 'us-west-2' }, 'params-prod.json');
  assert.match(west2Cli, /--stack-name honua-prod-us-west-2-waf/);
  assert.doesNotMatch(west2Cli, /WebAclMetricName/);
});

test('DMZ perimeter parameters are gated on RC.3+ templates and template filename is validated before companion rendering', () => {
  assert.equal(supportsDmzParameters(DEFAULT_TEMPLATE_URL), false);
  assert.equal(supportsDmzParameters(RC3_TEMPLATE_URL), true);

  const rc2DmzDefault = validateConfig(PRESETS.dmz);
  assert.deepEqual(rc2DmzDefault.errors, []);
  const rc2DmzMap = new Map(buildParameters(PRESETS.dmz).map(entry => [entry.ParameterKey, entry.ParameterValue]));
  assert.equal(rc2DmzMap.get('ConsoleBundleVersion'), 'off');
  assert.equal(rc2DmzMap.has('AdminAccess'), false);
  assert.equal(rc2DmzMap.get('OidcAuthority'), '<PASTE_OIDC_ISSUER_URL>');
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
  assert.equal(companionStackName('honua', 'us-west-2'), 'honua-us-west-2-waf');
  assert.equal(companionStackName('honua', 'us-east-2'), 'honua-us-east-2-waf');
  assert.equal(companionStackName('honua-us-west-2-waf', 'us-west-2'), 'honua-us-west-2-waf');
  const longCompanion = companionStackName('a'.repeat(128), 'us-west-2');
  assert.ok(longCompanion.length <= 128 && longCompanion.endsWith('-us-west-2-waf'));
});

test('Every parameter key emitted by presets, parameter files, and buildParameters() exists in the template', () => {
  const workloadParams = templateFixture.workload.parameters;
  const wafParams = templateFixture.waf.parameters;
  const retired = new Set([
    'IdentityProvider',
    'WebAclMetricName',
    'DataProtectionKmsKeyArn',
    'SavedConnectionKmsKeyArn',
    'EnableBatch',
    'EnablePublicData',
    'BucketNamePrefix',
  ]);

  for (const [key, preset] of Object.entries(PRESETS)) {
    const fileParams = JSON.parse(read(`data/aws/params-${key}.json`)).map(item => [item.ParameterKey, item.ParameterValue]);
    assertParametersInTemplate(fileParams, workloadParams, `data/aws/params-${key}.json`);
    for (const [paramKey] of fileParams) {
      assert.ok(!retired.has(paramKey), `params-${key}.json must not emit retired ${paramKey}`);
    }

    const urlParams = extractLaunchUrlParams(buildPresetLaunchUrl(preset));
    assertParametersInTemplate(urlParams, workloadParams, `buildPresetLaunchUrl(PRESETS.${key})`);
    for (const [paramKey] of urlParams) {
      assert.ok(!retired.has(paramKey), `preset ${key} URL must not emit retired ${paramKey}`);
    }
  }

  const cases = [
    ['starter default', PRESETS.starter],
    ['starter cognito filled', { ...PRESETS.starter, AdminEmail: 'admin@county.test', OpsNotificationEmail: 'ops@county.test', DomainNames: 'gis.county.test' }],
    ['prod default', PRESETS.prod],
    ['prod external oidc filled', { ...PRESETS.prod, OidcAuthority: 'https://login.county.test/realms/honua', OpsNotificationEmail: 'ops@county.test', DomainNames: 'gis.county.test' }],
    ['prod us-west-2', { ...PRESETS.prod, region: 'us-west-2' }],
    ['prod us-east-2', { ...PRESETS.prod, region: 'us-east-2' }],
    ['dmz default', PRESETS.dmz],
    ['dmz rc3 allowlist', { ...PRESETS.dmz, templateUrl: RC3_TEMPLATE_URL, AdminAccess: 'IpAllowlist', AdminAllowedCidrs: '203.0.113.0/24', region: 'us-west-2' }],
    ['ai bedrock', { ...PRESETS.starter, AdminEmail: 'admin@county.test', AiProvider: 'Bedrock' }],
    ['ai openai', { ...PRESETS.starter, AdminEmail: 'admin@county.test', AiProvider: 'OpenAI' }],
    ['ai anthropic', { ...PRESETS.starter, AdminEmail: 'admin@county.test', AiProvider: 'Anthropic' }],
  ];

  for (const [label, config] of cases) {
    const built = buildParameters(config).map(item => [item.ParameterKey, item.ParameterValue]);
    assertParametersInTemplate(built, workloadParams, `buildParameters(${label})`);
    for (const [paramKey] of built) {
      assert.ok(!retired.has(paramKey), `buildParameters(${label}) must not emit retired ${paramKey}`);
    }
    const { errors } = validateConfig(config);
    if (errors.length > 0) continue;
    const { companionUrl, workloadUrl } = buildLaunchUrls(config);
    assertParametersInTemplate(extractLaunchUrlParams(workloadUrl), workloadParams, `buildLaunchUrls(${label}).workloadUrl`);
    if (companionUrl) {
      assertParametersInTemplate(extractLaunchUrlParams(companionUrl), wafParams, `buildLaunchUrls(${label}).companionUrl`);
    }
  }

  const externalWithIssuer = {
    ...PRESETS.prod,
    OidcAuthority: 'https://login.county.test/realms/honua',
    OpsNotificationEmail: 'ops@county.test',
  };
  const externalUrls = buildLaunchUrls(externalWithIssuer);
  assert.match(externalUrls.workloadUrl, /param_OidcAuthority=https%3A%2F%2Flogin\.county\.test%2Frealms%2Fhonua/);
  const badOidc = validateConfig({ ...PRESETS.prod, OidcAuthority: 'http://insecure.county.test' });
  assert.ok(badOidc.errors.some(msg => /OidcAuthority/.test(msg)));
});
