import {
  PRESETS,
  buildCliCommand,
  buildLaunchUrls,
  buildParameters,
  buildPresetLaunchUrl,
  validateConfig,
} from './install-aws-core.mjs';

const FIELD_MAP = [
  ['cfg-stack-name', 'stackName'],
  ['cfg-region', 'region'],
  ['cfg-template-url', 'templateUrl'],
  ['cfg-size', 'Size'],
  ['cfg-availability', 'Availability'],
  ['cfg-protection', 'Protection'],
  ['cfg-arch', 'CpuArchitecture'],
  ['cfg-idp', 'SignInMode'],
  ['cfg-oidc-authority', 'OidcAuthority'],
  ['cfg-admin-email', 'AdminEmail'],
  ['cfg-ops-email', 'OpsNotificationEmail'],
  ['cfg-domains', 'DomainNames'],
  ['cfg-console', 'ConsoleMode'],
  ['cfg-admin-access', 'AdminAccess'],
  ['cfg-admin-cidrs', 'AdminAllowedCidrs'],
  ['cfg-ai-provider', 'AiProvider'],
];

const byId = id => document.getElementById(id);
const outputs = { json: '[]', url: '', cli: '' };

function readFormState() {
  const state = {};
  for (const [id, key] of FIELD_MAP) state[key] = byId(id).value.trim();
  return state;
}

const SAFE_CONSOLE_ORIGINS = new Map([
  ['https://us-east-1.console.aws.amazon.com', 'https://us-east-1.console.aws.amazon.com'],
  ['https://us-east-2.console.aws.amazon.com', 'https://us-east-2.console.aws.amazon.com'],
  ['https://us-west-2.console.aws.amazon.com', 'https://us-west-2.console.aws.amazon.com'],
]);

function setSafeConsoleHref(link, rawUrl) {
  const parsed = new URL(rawUrl);
  const safeOrigin = SAFE_CONSOLE_ORIGINS.get(parsed.origin);
  if (!safeOrigin || !parsed.pathname.startsWith('/cloudformation/home')) {
    throw new Error('Refused non-AWS Console URL');
  }
  const region = encodeURIComponent(parsed.searchParams.get('region') || 'us-east-1');
  const hashQuery = parsed.hash.replace(/^#\/stacks\/create\/review\?/, '');
  const safePairs = [];
  for (const [key, value] of new URLSearchParams(hashQuery)) {
    safePairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  link.setAttribute('href', `${safeOrigin}/cloudformation/home?region=${region}#/stacks/create/review?${safePairs.join('&')}`);
}

function hydratePresetLinks() {
  for (const link of document.querySelectorAll('[data-preset-launch]')) {
    const preset = PRESETS[link.dataset.presetLaunch];
    if (preset) setSafeConsoleHref(link, buildPresetLaunchUrl(preset));
  }
}

function applyPreset(presetKey) {
  const preset = PRESETS[presetKey];
  if (!preset) return;
  for (const [id, key] of FIELD_MAP) byId(id).value = preset[key] ?? '';
  for (const btn of document.querySelectorAll('[data-preset-pill]')) {
    const active = btn.dataset.presetPill === presetKey;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('is-active', active);
  }
  render();
}

function setStatusList(container, items, cssClass) {
  container.innerHTML = '';
  container.hidden = items.length === 0;
  for (const text of items) {
    const p = document.createElement('p');
    p.className = cssClass;
    p.textContent = text;
    container.appendChild(p);
  }
}

function renderLaunchSection(state, errors) {
  const workloadLink = byId('cfg-launch-workload');
  const companionWrap = byId('cfg-companion-wrap');
  const companionLink = byId('cfg-launch-companion');
  const urlReadout = byId('cfg-out-url');
  if (errors.length > 0) {
    outputs.url = '';
    workloadLink.removeAttribute('href');
    workloadLink.setAttribute('aria-disabled', 'true');
    workloadLink.classList.add('is-disabled');
    companionWrap.hidden = true;
    urlReadout.textContent = 'Fix the validation error above to generate the AWS Launch Stack URL.';
    return;
  }
  const { companionUrl, workloadUrl } = buildLaunchUrls(state);
  outputs.url = workloadUrl;
  setSafeConsoleHref(workloadLink, workloadUrl);
  workloadLink.removeAttribute('aria-disabled');
  workloadLink.classList.remove('is-disabled');
  workloadLink.textContent = companionUrl
    ? `2. Launch Workload Stack (${state.region}) ↗`
    : `Launch Stack in AWS Console (${state.region}) ↗`;
  companionWrap.hidden = !companionUrl;
  if (companionUrl) setSafeConsoleHref(companionLink, companionUrl);
  urlReadout.textContent = companionUrl
    ? `Step 1 (us-east-1 WAF):\n${companionUrl}\n\nStep 2 (${state.region} Workload):\n${workloadUrl}`
    : workloadUrl;
}

function render() {
  const state = readFormState();
  const oidcGroup = byId('cfg-oidc-authority-group');
  if (oidcGroup) oidcGroup.hidden = state.SignInMode !== 'External';
  const cidrGroup = byId('cfg-cidrs-group');
  if (cidrGroup) cidrGroup.hidden = state.AdminAccess !== 'IpAllowlist';
  const { errors, warnings } = validateConfig(state);
  setStatusList(byId('cfg-errors'), errors, 'h-cfg-msg h-cfg-msg-err');
  setStatusList(byId('cfg-warnings'), warnings, 'h-cfg-msg h-cfg-msg-warn');
  outputs.json = JSON.stringify(buildParameters(state), null, 2);
  byId('cfg-out-json').textContent = outputs.json;
  outputs.cli = buildCliCommand(state, 'parameters.json');
  byId('cfg-out-cli').textContent = outputs.cli;
  renderLaunchSection(state, errors);
}

async function copyText(button, text) {
  if (!text) return;
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  button.textContent = 'Copied';
  window.setTimeout(() => { button.textContent = original; }, 1600);
}

function downloadParametersJson() {
  const stack = (byId('cfg-stack-name').value.trim() || 'honua').replace(/[^a-zA-Z0-9-]/g, '-');
  const url = URL.createObjectURL(new Blob([`${outputs.json}\n`], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `params-${stack}.json` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function init() {
  const root = byId('aws-configurator');
  if (!root) return;
  hydratePresetLinks();
  for (const field of root.querySelectorAll('input, select')) {
    field.addEventListener('input', render);
    field.addEventListener('change', render);
  }
  for (const btn of document.querySelectorAll('[data-preset-pill]')) {
    btn.addEventListener('click', () => applyPreset(btn.dataset.presetPill));
  }
  for (const btn of document.querySelectorAll('[data-load-preset]')) {
    btn.addEventListener('click', () => {
      applyPreset(btn.dataset.loadPreset);
      byId('configurator')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  byId('cfg-copy-url')?.addEventListener('click', e => copyText(e.currentTarget, outputs.url));
  byId('cfg-copy-json')?.addEventListener('click', e => copyText(e.currentTarget, outputs.json));
  byId('cfg-copy-cli')?.addEventListener('click', e => copyText(e.currentTarget, outputs.cli));
  byId('cfg-download-json')?.addEventListener('click', downloadParametersJson);
  for (const btn of document.querySelectorAll('[data-copy-target]')) {
    btn.addEventListener('click', () => copyText(btn, byId(btn.dataset.copyTarget)?.textContent || ''));
  }
  applyPreset('starter');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
