/**
 * Pure AWS CloudFormation Launch Stack configurator logic for Honua.
 * Zero network calls, zero credentials, zero browser storage.
 * Parameter names and console URL structure match the installer template
 * aws/scripts/render-launch-stack-url.py and deploy.yaml.
 */

export const SUPPORTED_REGIONS = ['us-east-1', 'us-east-2', 'us-west-2'];

export const DEFAULT_TEMPLATE_URL =
  'https://honua-templates-us-east-1.s3.us-east-1.amazonaws.com/templates/2026.1-rc.2/deploy.yaml';

export const PRESET_LIMITS = {
  Size: ['Small', 'Medium', 'Large'],
  Availability: ['Standard', 'High'],
  Protection: ['Watch', 'Contain', 'Strict'],
  CpuArchitecture: ['ARM64', 'X86_64'],
  IdentityProvider: ['Cognito', 'External'],
  ConsoleMode: ['enabled', 'off'],
  AdminAccess: ['Public', 'IpAllowlist'],
  AiProvider: ['None', 'Bedrock', 'OpenAI', 'Anthropic'],
};

export const PRESETS = {
  starter: {
    id: 'starter',
    label: 'Starter Small',
    stackName: 'honua-starter',
    region: 'us-east-1',
    templateUrl: DEFAULT_TEMPLATE_URL,
    Size: 'Small',
    Availability: 'Standard',
    Protection: 'Contain',
    CpuArchitecture: 'ARM64',
    IdentityProvider: 'Cognito',
    AdminEmail: '',
    OpsNotificationEmail: '',
    DomainNames: '',
    ConsoleMode: 'enabled',
    AdminAccess: 'Public',
    AdminAllowedCidrs: '',
    AiProvider: 'None',
    WatchdogMode: 'NotifyOnly',
  },
  prod: {
    id: 'prod',
    label: 'Production Medium + Hardened',
    stackName: 'honua-prod',
    region: 'us-east-1',
    templateUrl: DEFAULT_TEMPLATE_URL,
    Size: 'Medium',
    Availability: 'High',
    Protection: 'Strict',
    CpuArchitecture: 'ARM64',
    IdentityProvider: 'External',
    AdminEmail: '',
    OpsNotificationEmail: '',
    DomainNames: '',
    ConsoleMode: 'enabled',
    AdminAccess: 'Public',
    AdminAllowedCidrs: '',
    AiProvider: 'None',
    WatchdogMode: 'NotifyOnly',
  },
  dmz: {
    id: 'dmz',
    label: 'DMZ / Private Admin',
    stackName: 'honua-dmz',
    region: 'us-east-1',
    templateUrl: DEFAULT_TEMPLATE_URL,
    Size: 'Medium',
    Availability: 'High',
    Protection: 'Strict',
    CpuArchitecture: 'ARM64',
    IdentityProvider: 'External',
    AdminEmail: '',
    OpsNotificationEmail: '',
    DomainNames: '',
    ConsoleMode: 'off',
    AdminAccess: 'Public',
    AdminAllowedCidrs: '',
    AiProvider: 'None',
    WatchdogMode: 'NotifyOnly',
  },
};

const S3_HOST_RE = /^[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;
const DEPLOY_FILE_RE = /\/deploy\.(?:yaml|yml|json)$/;
const STACK_NAME_RE = /^[a-zA-Z][a-zA-Z0-9-]{0,127}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_LIST_RE = /^[a-zA-Z0-9][a-zA-Z0-9.-]+[a-zA-Z0-9](,[a-zA-Z0-9][a-zA-Z0-9.-]+[a-zA-Z0-9]){0,2}$/;
const IPV4_CIDR_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:[0-9]|[12]\d|3[0-2])$/;
const RC2_TEMPLATE_RE = /\/2026\.1-rc\.[12]\//i;

export function isValidTemplateUrl(templateUrl) {
  try {
    const parsed = new URL(templateUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) return false;
    return S3_HOST_RE.test(parsed.hostname) && DEPLOY_FILE_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function supportsDmzParameters(templateUrl) {
  return isValidTemplateUrl(templateUrl) && !RC2_TEMPLATE_RE.test(templateUrl);
}

export function wafTemplateUrl(templateUrl) {
  if (!isValidTemplateUrl(templateUrl)) {
    throw new Error('Use an HTTPS S3 object URL ending in deploy.yaml, deploy.yml, or deploy.json');
  }
  const parsed = new URL(templateUrl);
  parsed.pathname = parsed.pathname.replace(DEPLOY_FILE_RE, '/waf.yaml');
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

export function companionStackName(stackName) {
  const direct = stackName.endsWith('-waf') ? stackName : `${stackName}-waf`;
  return STACK_NAME_RE.test(direct) ? direct : `${stackName.slice(0, 123)}-waf`;
}

export function normalizeCidrs(raw) {
  return String(raw || '').split(',').map(item => item.trim()).filter(Boolean);
}

function validateBaseFields(config, errors) {
  if (!STACK_NAME_RE.test(config.stackName || '')) {
    errors.push('Stack name must start with a letter and contain only letters, digits, or hyphens (max 128 chars).');
  }
  if (!SUPPORTED_REGIONS.includes(config.region)) {
    errors.push(`Region must be one of: ${SUPPORTED_REGIONS.join(', ')}.`);
  }
  if (!isValidTemplateUrl(config.templateUrl || '')) {
    errors.push('Template URL must be an HTTPS S3 object URL ending in deploy.yaml, deploy.yml, or deploy.json.');
  }
  for (const [key, allowed] of Object.entries(PRESET_LIMITS)) {
    if (!allowed.includes(config[key])) errors.push(`${key} must be one of: ${allowed.join(', ')}.`);
  }
}

function validateIdentityFields(config, errors, warnings) {
  const adminEmail = (config.AdminEmail || '').trim();
  const opsEmail = (config.OpsNotificationEmail || '').trim();
  if (config.IdentityProvider === 'Cognito' && (!adminEmail || !EMAIL_RE.test(adminEmail))) {
    errors.push('AdminEmail must be a valid email address when IdentityProvider is Cognito.');
  } else if (adminEmail && !EMAIL_RE.test(adminEmail)) {
    errors.push('AdminEmail must be empty or a valid email address.');
  }
  if (opsEmail && !EMAIL_RE.test(opsEmail)) {
    errors.push('OpsNotificationEmail must be empty or a valid email address.');
  }
  if (config.IdentityProvider === 'External' && !adminEmail && !opsEmail) {
    warnings.push('Set OpsNotificationEmail (or AdminEmail) so CloudWatch alarms and budget notices reach your team.');
  }
}

function validateNetworkAndDmz(config, errors, warnings) {
  const domains = (config.DomainNames || '').trim();
  if (domains && !DOMAIN_LIST_RE.test(domains)) {
    errors.push('DomainNames must be up to three comma-separated hostnames with no spaces (for example gis.example.org).');
  }
  if (config.Protection === 'Strict' && !domains) {
    warnings.push('Protection=Strict requires a custom DomainNames value (deploy.yaml refuses Strict on cloudfront.net).');
  }
  const cidrs = normalizeCidrs(config.AdminAllowedCidrs);
  if (config.AdminAccess === 'IpAllowlist') {
    if (cidrs.length === 0) {
      errors.push('Provide at least one IPv4 CIDR (for example 203.0.113.0/24) when AdminAccess is IpAllowlist.');
    } else if (cidrs.some(cidr => !IPV4_CIDR_RE.test(cidr))) {
      errors.push('Every entry in AdminAllowedCidrs must be a valid IPv4 CIDR (for example 203.0.113.0/24).');
    }
  }
  if (config.AdminAccess !== 'Public' && !supportsDmzParameters(config.templateUrl)) {
    errors.push(
      'AdminAccess and AdminAllowedCidrs require a 2026.1-rc.3+ template. Switch to an RC.3+ Template S3 URL or keep AdminAccess=Public with ConsoleBundleVersion=off on 2026.1-rc.2.'
    );
  }
}

function collectDeploymentWarnings(config, warnings) {
  if (config.region !== 'us-east-1') {
    warnings.push(
      `Deploying in ${config.region} requires three stacks: create the companion waf.yaml stack in us-east-1 first, then pass its WebAclArn and WebAclMetricName outputs into ${config.region} with WatchdogMode=Off, then create the ops-edge.yaml stack in us-east-1 from the workload outputs. Delete them in reverse order.`
    );
  }
  if (config.IdentityProvider === 'External') {
    warnings.push(
      'External OIDC requires OidcAuthority, OidcClientId, and OidcClientSecretArn (Secrets Manager ARN) — replace the placeholders in your parameters file or enter them in AWS CloudFormation.'
    );
  }
  if (config.AiProvider === 'Bedrock') {
    warnings.push('AiProvider=Bedrock also requires AiModel, AiWorkloadDataClassification, and an encrypted AiInvocationLogBucketName.');
  } else if (config.AiProvider === 'OpenAI' || config.AiProvider === 'Anthropic') {
    warnings.push(
      `AiProvider=${config.AiProvider} also requires AiModel, AiWorkloadDataClassification, and AiCustomerSecretArn (Secrets Manager ARN — never paste API keys into parameters or URLs).`
    );
  }
}

export function validateConfig(raw) {
  const config = { ...PRESETS.starter, ...raw };
  const errors = [];
  const warnings = [];
  validateBaseFields(config, errors);
  validateIdentityFields(config, errors, warnings);
  validateNetworkAndDmz(config, errors, warnings);
  collectDeploymentWarnings(config, warnings);
  return { config, errors, warnings };
}

function collectSelectedParameters(config) {
  const entries = [
    ['Size', config.Size],
    ['Availability', config.Availability],
    ['Protection', config.Protection],
    ['CpuArchitecture', config.CpuArchitecture],
    ['IdentityProvider', config.IdentityProvider],
  ];
  const pushIf = (key, val) => {
    const trimmed = String(val || '').trim();
    if (trimmed) entries.push([key, trimmed]);
  };
  pushIf('AdminEmail', config.AdminEmail);
  pushIf('OpsNotificationEmail', config.OpsNotificationEmail);
  pushIf('DomainNames', config.DomainNames);
  if (config.ConsoleMode === 'off') entries.push(['ConsoleBundleVersion', 'off']);
  if (config.AdminAccess !== 'Public' && supportsDmzParameters(config.templateUrl)) {
    entries.push(['AdminAccess', config.AdminAccess]);
    const cidrs = normalizeCidrs(config.AdminAllowedCidrs);
    if (config.AdminAccess === 'IpAllowlist' && cidrs.length > 0) {
      entries.push(['AdminAllowedCidrs', cidrs.join(',')]);
    }
  }
  if (config.AiProvider && config.AiProvider !== 'None') entries.push(['AiProvider', config.AiProvider]);
  if (config.region !== 'us-east-1') entries.push(['WatchdogMode', 'Off']);
  return entries;
}

export function buildParameters(raw) {
  const { config } = validateConfig(raw);
  const entries = collectSelectedParameters(config);
  if (config.IdentityProvider === 'Cognito' && !String(config.AdminEmail || '').trim()) {
    entries.push(['AdminEmail', '<YOUR_ADMIN_EMAIL>']);
  }
  if (config.Protection === 'Strict' && !String(config.DomainNames || '').trim()) {
    entries.push(['DomainNames', '<YOUR_DOMAIN>']);
  }
  if (config.IdentityProvider === 'External') {
    entries.push(
      ['OidcAuthority', '<PASTE_OIDC_ISSUER_URL>'],
      ['OidcClientId', 'honua-console'],
      ['OidcClientSecretArn', '<PASTE_SECRETS_MANAGER_ARN>']
    );
  }
  if (config.region !== 'us-east-1') {
    entries.push(
      ['WebAclArn', '<PASTE_WAF_STACK_WebAclArn_OUTPUT>'],
      ['WebAclMetricName', '<PASTE_WAF_STACK_WebAclMetricName_OUTPUT>']
    );
  }
  return entries.map(([ParameterKey, ParameterValue]) => ({ ParameterKey, ParameterValue }));
}

const CONSOLE_REVIEW_BASES = new Map([
  ['us-east-1', 'https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/review?'],
  ['us-east-2', 'https://us-east-2.console.aws.amazon.com/cloudformation/home?region=us-east-2#/stacks/create/review?'],
  ['us-west-2', 'https://us-west-2.console.aws.amazon.com/cloudformation/home?region=us-west-2#/stacks/create/review?'],
]);

function encodeReviewUrl(region, entries) {
  const base = CONSOLE_REVIEW_BASES.get(region);
  if (!base) throw new Error(`Unsupported AWS region: ${region}`);
  const query = entries
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  return `${base}${query}`;
}

function workloadEntries(config) {
  return [
    ['templateURL', config.templateUrl],
    ['stackName', config.stackName],
    ...collectSelectedParameters(config).map(([key, value]) => [`param_${key}`, value]),
  ];
}

// A one-click preset carries no administrator email: the AWS console form asks for it, and the
// template refuses to create a Cognito stack without one.
export function buildPresetLaunchUrl(preset) {
  return encodeReviewUrl(preset.region, workloadEntries(preset));
}

export function buildLaunchUrls(raw) {
  const { config, errors } = validateConfig(raw);
  if (errors.length > 0) throw new Error(errors[0]);
  const workloadUrl = encodeReviewUrl(config.region, workloadEntries(config));
  if (config.region === 'us-east-1') return { companionUrl: null, workloadUrl };
  const companionUrl = encodeReviewUrl('us-east-1', [
    ['templateURL', wafTemplateUrl(config.templateUrl)],
    ['stackName', companionStackName(config.stackName)],
    ['param_Protection', config.Protection],
  ]);
  return { companionUrl, workloadUrl };
}

export function buildCliCommand(raw, filename = 'parameters.json') {
  const { config, errors } = validateConfig(raw);
  if (errors.length > 0) {
    return `# Fix configuration errors before running AWS CLI:\n# - ${errors.join('\n# - ')}`;
  }
  const lines = [];
  if (config.region !== 'us-east-1') {
    lines.push(
      '# Step 1: Create companion CloudFront WAF stack in us-east-1',
      'aws cloudformation create-stack \\',
      '  --region us-east-1 \\',
      `  --stack-name ${companionStackName(config.stackName)} \\`,
      `  --template-url "${wafTemplateUrl(config.templateUrl)}" \\`,
      `  --parameters ParameterKey=Protection,ParameterValue=${config.Protection}`,
      '',
      `# Copy WebAclArn and WebAclMetricName outputs into ${filename}, then create the workload stack:`,
      `# Step 2: Create Honua workload stack in ${config.region}`
    );
  }
  lines.push(
    'aws cloudformation create-stack \\',
    `  --region ${config.region} \\`,
    `  --stack-name ${config.stackName} \\`,
    `  --template-url "${config.templateUrl}" \\`,
    '  --capabilities CAPABILITY_IAM \\',
    `  --parameters file://${filename}`
  );
  return lines.join('\n');
}
