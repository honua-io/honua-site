/**
 * Pure AWS CloudFormation Launch Stack configurator logic for Honua.
 * Zero network calls, zero credentials, zero browser storage.
 * Parameter names and console URL structure match honua-marketplace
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
  AdminAccess: ['Public', 'IpAllowlist', 'PrivateOnly'],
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
    AdminEmail: 'gis-admin@example.org',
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
    OpsNotificationEmail: 'gis-ops@example.org',
    DomainNames: 'gis.example.org',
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
    OpsNotificationEmail: 'gis-secops@example.org',
    DomainNames: 'gis.example.org',
    ConsoleMode: 'off',
    AdminAccess: 'IpAllowlist',
    AdminAllowedCidrs: '203.0.113.0/24',
    AiProvider: 'None',
    WatchdogMode: 'NotifyOnly',
  },
};

const S3_HOST_RE = /^[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;
const STACK_NAME_RE = /^[a-zA-Z][a-zA-Z0-9-]{0,127}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_LIST_RE = /^[a-zA-Z0-9][a-zA-Z0-9.-]+[a-zA-Z0-9](,[a-zA-Z0-9][a-zA-Z0-9.-]+[a-zA-Z0-9]){0,2}$/;
const IPV4_CIDR_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:[0-9]|[12]\d|3[0-2])$/;

export function isValidTemplateUrl(templateUrl) {
  try {
    const parsed = new URL(templateUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) return false;
    if (!S3_HOST_RE.test(parsed.hostname)) return false;
    return /\.(?:yaml|yml|json)$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function wafTemplateUrl(templateUrl) {
  if (!isValidTemplateUrl(templateUrl)) {
    throw new Error('Use an HTTPS S3 object URL for an approved, hosted template');
  }
  const parsed = new URL(templateUrl);
  const parts = parsed.pathname.split('/');
  const filename = parts.pop();
  if (!['deploy.yaml', 'deploy.yml', 'deploy.json'].includes(filename)) {
    throw new Error('Workload template URL must end in deploy.yaml, deploy.yml or deploy.json');
  }
  parts.push('waf.yaml');
  parsed.pathname = parts.join('/');
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

export function companionStackName(stackName) {
  const direct = stackName.endsWith('-waf') ? stackName : `${stackName}-waf`;
  if (STACK_NAME_RE.test(direct)) return direct;
  return `${stackName.slice(0, 123)}-waf`;
}

export function normalizeCidrs(raw) {
  return String(raw || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

export function validateConfig(raw) {
  const config = { ...PRESETS.starter, ...raw };
  const errors = [];
  const warnings = [];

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
    if (!allowed.includes(config[key])) {
      errors.push(`${key} must be one of: ${allowed.join(', ')}.`);
    }
  }

  const adminEmail = (config.AdminEmail || '').trim();
  const opsEmail = (config.OpsNotificationEmail || '').trim();
  if (config.IdentityProvider === 'Cognito') {
    if (!adminEmail || !EMAIL_RE.test(adminEmail)) {
      errors.push('AdminEmail must be a valid email address when IdentityProvider is Cognito.');
    }
  } else if (adminEmail && !EMAIL_RE.test(adminEmail)) {
    errors.push('AdminEmail must be empty or a valid email address.');
  }
  if (opsEmail && !EMAIL_RE.test(opsEmail)) {
    errors.push('OpsNotificationEmail must be empty or a valid email address.');
  }
  if (config.IdentityProvider === 'External' && !adminEmail && !opsEmail) {
    warnings.push('Set OpsNotificationEmail (or AdminEmail) so CloudWatch alarms and budget notices reach your team.');
  }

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

  if (config.AdminAccess !== 'Public') {
    warnings.push(
      'Native WAFv2 AdminAccess / AdminAllowedCidrs parameters are targeted for 2026.1-rc.3 (honua-marketplace#231). On 2026.1-rc.2, use ConsoleBundleVersion=off for API-only spokes or attach a custom companion waf.yaml via WebAclArn.'
    );
  }
  if (config.region !== 'us-east-1') {
    warnings.push(
      `Deploying in ${config.region} requires two stacks: deploy the companion waf.yaml stack in us-east-1 first, then pass its WebAclArn and WebAclMetricName outputs into the ${config.region} workload stack (with WatchdogMode=Off until the WAF token is added).`
    );
  }
  if (config.IdentityProvider === 'External') {
    warnings.push(
      'External OIDC requires OidcAuthority, OidcClientId, and OidcClientSecretArn (Secrets Manager ARN) — enter those directly in the AWS CloudFormation console or your private parameters file.'
    );
  }
  if (config.AiProvider === 'Bedrock') {
    warnings.push(
      'AiProvider=Bedrock also requires AiModel, AiWorkloadDataClassification, and a pre-created encrypted AiInvocationLogBucketName.'
    );
  } else if (config.AiProvider === 'OpenAI' || config.AiProvider === 'Anthropic') {
    warnings.push(
      `AiProvider=${config.AiProvider} also requires AiModel, AiWorkloadDataClassification, and AiCustomerSecretArn (Secrets Manager ARN — never paste API keys into parameters or URLs).`
    );
  }

  return { config, errors, warnings };
}

function encodeQuery(entries) {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value !== undefined && value !== null && String(value) !== '') {
      params.append(key, String(value));
    }
  }
  return params.toString();
}

export function buildParameters(raw) {
  const { config } = validateConfig(raw);
  const items = [
    { ParameterKey: 'Size', ParameterValue: config.Size },
    { ParameterKey: 'Availability', ParameterValue: config.Availability },
    { ParameterKey: 'Protection', ParameterValue: config.Protection },
    { ParameterKey: 'CpuArchitecture', ParameterValue: config.CpuArchitecture },
    { ParameterKey: 'IdentityProvider', ParameterValue: config.IdentityProvider },
  ];

  const adminEmail = (config.AdminEmail || '').trim();
  const opsEmail = (config.OpsNotificationEmail || '').trim();
  const domains = (config.DomainNames || '').trim();
  const cidrs = normalizeCidrs(config.AdminAllowedCidrs);

  if (adminEmail) items.push({ ParameterKey: 'AdminEmail', ParameterValue: adminEmail });
  if (opsEmail) items.push({ ParameterKey: 'OpsNotificationEmail', ParameterValue: opsEmail });
  if (domains) items.push({ ParameterKey: 'DomainNames', ParameterValue: domains });
  if (config.ConsoleMode === 'off') {
    items.push({ ParameterKey: 'ConsoleBundleVersion', ParameterValue: 'off' });
  }
  if (config.AdminAccess !== 'Public') {
    items.push({ ParameterKey: 'AdminAccess', ParameterValue: config.AdminAccess });
    if (config.AdminAccess === 'IpAllowlist' && cidrs.length > 0) {
      items.push({ ParameterKey: 'AdminAllowedCidrs', ParameterValue: cidrs.join(',') });
    }
  }
  if (config.AiProvider && config.AiProvider !== 'None') {
    items.push({ ParameterKey: 'AiProvider', ParameterValue: config.AiProvider });
  }
  if (config.region !== 'us-east-1') {
    items.push({ ParameterKey: 'WatchdogMode', ParameterValue: 'Off' });
    items.push({ ParameterKey: 'WebAclArn', ParameterValue: '<PASTE_WAF_STACK_WebAclArn_OUTPUT>' });
    items.push({ ParameterKey: 'WebAclMetricName', ParameterValue: '<PASTE_WAF_STACK_WebAclMetricName_OUTPUT>' });
  }
  if (config.IdentityProvider === 'External') {
    items.push({ ParameterKey: 'OidcAuthority', ParameterValue: 'https://login.example.org/realms/honua' });
    items.push({ ParameterKey: 'OidcClientId', ParameterValue: 'honua-console' });
    items.push({ ParameterKey: 'OidcClientSecretArn', ParameterValue: '<PASTE_SECRETS_MANAGER_ARN>' });
  }

  return items;
}

export function buildLaunchUrls(raw) {
  const { config, errors } = validateConfig(raw);
  if (errors.length > 0) {
    throw new Error(errors[0]);
  }

  const workloadEntries = [
    ['templateURL', config.templateUrl],
    ['stackName', config.stackName],
    ['param_Size', config.Size],
    ['param_Availability', config.Availability],
    ['param_Protection', config.Protection],
    ['param_CpuArchitecture', config.CpuArchitecture],
    ['param_IdentityProvider', config.IdentityProvider],
  ];

  const adminEmail = (config.AdminEmail || '').trim();
  const opsEmail = (config.OpsNotificationEmail || '').trim();
  const domains = (config.DomainNames || '').trim();
  const cidrs = normalizeCidrs(config.AdminAllowedCidrs);

  if (adminEmail) workloadEntries.push(['param_AdminEmail', adminEmail]);
  if (opsEmail) workloadEntries.push(['param_OpsNotificationEmail', opsEmail]);
  if (domains) workloadEntries.push(['param_DomainNames', domains]);
  if (config.ConsoleMode === 'off') workloadEntries.push(['param_ConsoleBundleVersion', 'off']);
  if (config.AdminAccess !== 'Public') {
    workloadEntries.push(['param_AdminAccess', config.AdminAccess]);
    if (config.AdminAccess === 'IpAllowlist' && cidrs.length > 0) {
      workloadEntries.push(['param_AdminAllowedCidrs', cidrs.join(',')]);
    }
  }
  if (config.AiProvider && config.AiProvider !== 'None') {
    workloadEntries.push(['param_AiProvider', config.AiProvider]);
  }
  if (config.region !== 'us-east-1') {
    workloadEntries.push(['param_WatchdogMode', 'Off']);
  }

  const workloadUrl =
    `https://${config.region}.console.aws.amazon.com/cloudformation/home?region=${config.region}` +
    `#/stacks/create/review?${encodeQuery(workloadEntries)}`;

  if (config.region === 'us-east-1') {
    return { companionUrl: null, workloadUrl };
  }

  const wafUrl = wafTemplateUrl(config.templateUrl);
  const companionEntries = [
    ['templateURL', wafUrl],
    ['stackName', companionStackName(config.stackName)],
    ['param_Protection', config.Protection],
  ];
  const companionUrl =
    'https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1' +
    `#/stacks/create/review?${encodeQuery(companionEntries)}`;

  return { companionUrl, workloadUrl };
}

export function buildCliCommand(raw, filename = 'parameters.json') {
  const { config, errors } = validateConfig(raw);
  if (errors.length > 0) {
    return `# Fix configuration errors before running AWS CLI:\n# - ${errors.join('\n# - ')}`;
  }

  const lines = [];
  if (config.region !== 'us-east-1') {
    const wafUrl = wafTemplateUrl(config.templateUrl);
    const wafName = companionStackName(config.stackName);
    lines.push(
      `# Step 1: Create companion CloudFront WAF stack in us-east-1`,
      `aws cloudformation create-stack \\`,
      `  --region us-east-1 \\`,
      `  --stack-name ${wafName} \\`,
      `  --template-url "${wafUrl}" \\`,
      `  --parameters ParameterKey=Protection,ParameterValue=${config.Protection}`,
      ``,
      `# Copy WebAclArn and WebAclMetricName outputs into ${filename}, then create the workload stack:`,
      `# Step 2: Create Honua workload stack in ${config.region}`
    );
  }

  lines.push(
    `aws cloudformation create-stack \\`,
    `  --region ${config.region} \\`,
    `  --stack-name ${config.stackName} \\`,
    `  --template-url "${config.templateUrl}" \\`,
    `  --capabilities CAPABILITY_IAM \\`,
    `  --parameters file://${filename}`
  );
  return lines.join('\n');
}
