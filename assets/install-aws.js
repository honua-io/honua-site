import {
  PRESETS,
  buildCliCommand,
  buildLaunchUrls,
  buildParameters,
  validateConfig,
} from './install-aws-core.mjs';

function byId(id) {
  return document.getElementById(id);
}

function readFormState() {
  return {
    stackName: byId('cfg-stack-name').value.trim(),
    region: byId('cfg-region').value,
    templateUrl: byId('cfg-template-url').value.trim(),
    Size: byId('cfg-size').value,
    Availability: byId('cfg-availability').value,
    Protection: byId('cfg-protection').value,
    CpuArchitecture: byId('cfg-arch').value,
    IdentityProvider: byId('cfg-idp').value,
    AdminEmail: byId('cfg-admin-email').value.trim(),
    OpsNotificationEmail: byId('cfg-ops-email').value.trim(),
    DomainNames: byId('cfg-domains').value.trim(),
    ConsoleMode: byId('cfg-console').value,
    AdminAccess: byId('cfg-admin-access').value,
    AdminAllowedCidrs: byId('cfg-admin-cidrs').value.trim(),
    AiProvider: byId('cfg-ai-provider').value,
  };
}

function applyPreset(presetKey) {
  const preset = PRESETS[presetKey];
  if (!preset) return;
  byId('cfg-stack-name').value = preset.stackName;
  byId('cfg-region').value = preset.region;
  byId('cfg-template-url').value = preset.templateUrl;
  byId('cfg-size').value = preset.Size;
  byId('cfg-availability').value = preset.Availability;
  byId('cfg-protection').value = preset.Protection;
  byId('cfg-arch').value = preset.CpuArchitecture;
  byId('cfg-idp').value = preset.IdentityProvider;
  byId('cfg-admin-email').value = preset.AdminEmail;
  byId('cfg-ops-email').value = preset.OpsNotificationEmail;
  byId('cfg-domains').value = preset.DomainNames;
  byId('cfg-console').value = preset.ConsoleMode;
  byId('cfg-admin-access').value = preset.AdminAccess;
  byId('cfg-admin-cidrs').value = preset.AdminAllowedCidrs;
  byId('cfg-ai-provider').value = preset.AiProvider;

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

function updateConditionalFields(state) {
  const cidrGroup = byId('cfg-cidrs-group');
  if (cidrGroup) {
    cidrGroup.hidden = state.AdminAccess !== 'IpAllowlist';
  }
}

let currentParamsJson = '[]';
let currentLaunchUrl = '';
let currentCliText = '';

function render() {
  const state = readFormState();
  updateConditionalFields(state);

  const { errors, warnings } = validateConfig(state);
  setStatusList(byId('cfg-errors'), errors, 'h-cfg-msg h-cfg-msg-err');
  setStatusList(byId('cfg-warnings'), warnings, 'h-cfg-msg h-cfg-msg-warn');

  const params = buildParameters(state);
  currentParamsJson = JSON.stringify(params, null, 2);
  byId('cfg-out-json').textContent = currentParamsJson;

  currentCliText = buildCliCommand(state, 'parameters.json');
  byId('cfg-out-cli').textContent = currentCliText;

  const workloadLink = byId('cfg-launch-workload');
  const companionWrap = byId('cfg-companion-wrap');
  const companionLink = byId('cfg-launch-companion');
  const urlReadout = byId('cfg-out-url');

  if (errors.length > 0) {
    currentLaunchUrl = '';
    workloadLink.removeAttribute('href');
    workloadLink.setAttribute('aria-disabled', 'true');
    workloadLink.classList.add('is-disabled');
    companionWrap.hidden = true;
    urlReadout.textContent = 'Fix the validation error above to generate the AWS Launch Stack URL.';
    return;
  }

  const { companionUrl, workloadUrl } = buildLaunchUrls(state);
  currentLaunchUrl = workloadUrl;
  workloadLink.href = workloadUrl;
  workloadLink.removeAttribute('aria-disabled');
  workloadLink.classList.remove('is-disabled');
  workloadLink.textContent = companionUrl
    ? `2. Launch Workload Stack (${state.region}) ↗`
    : `Launch Stack in AWS Console (${state.region}) ↗`;

  if (companionUrl) {
    companionWrap.hidden = false;
    companionLink.href = companionUrl;
    urlReadout.textContent = `Step 1 (us-east-1 WAF):\n${companionUrl}\n\nStep 2 (${state.region} Workload):\n${workloadUrl}`;
  } else {
    companionWrap.hidden = true;
    urlReadout.textContent = workloadUrl;
  }
}

async function copyText(button, text) {
  if (!text) return;
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    button.textContent = 'Copied';
  }
  window.setTimeout(() => {
    button.textContent = original;
  }, 1600);
}

function downloadParametersJson() {
  const stack = (byId('cfg-stack-name').value.trim() || 'honua').replace(/[^a-zA-Z0-9-]/g, '-');
  const blob = new Blob([`${currentParamsJson}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `params-${stack}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function init() {
  const root = byId('aws-configurator');
  if (!root) return;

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
      const target = byId('configurator');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  byId('cfg-copy-url')?.addEventListener('click', e => copyText(e.currentTarget, currentLaunchUrl));
  byId('cfg-copy-json')?.addEventListener('click', e => copyText(e.currentTarget, currentParamsJson));
  byId('cfg-copy-cli')?.addEventListener('click', e => copyText(e.currentTarget, currentCliText));
  byId('cfg-download-json')?.addEventListener('click', downloadParametersJson);

  for (const copyBtn of document.querySelectorAll('[data-copy-target]')) {
    copyBtn.addEventListener('click', () => {
      const target = byId(copyBtn.dataset.copyTarget);
      if (target) copyText(copyBtn, target.textContent || '');
    });
  }

  applyPreset('starter');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
