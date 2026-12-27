import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";
import test from "node:test";

import template from "./cloudfront-site.template.json" with { type: "json" };
import rules from "./header-rules.json" with { type: "json" };
import productionStatus from "./production-status.json" with { type: "json" };

const resources = template.Resources;
const distribution = resources.SiteDistribution.Properties.DistributionConfig;

function matches(pattern, pathname) {
  if (pattern === "/*") return true;
  const expression = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replaceAll("*", ".*");
  return new RegExp(`^${expression}$`).test(pathname);
}

function selectedRule(pathname) {
  return rules.slice(1).find((rule) => matches(rule.match, pathname)) ?? rules[0];
}

function directives(policy) {
  return new Map(
    policy
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...values] = part.split(/\s+/);
        return [name, new Set(values)];
      }),
  );
}

test("CloudFront uses a private versioned S3 origin with OAC", () => {
  assert.equal(resources.SiteBucket.Properties.VersioningConfiguration.Status, "Enabled");
  assert.equal(resources.SiteBucket.Properties.PublicAccessBlockConfiguration.RestrictPublicBuckets, true);
  assert.equal(resources.OriginAccessControl.Properties.OriginAccessControlConfig.SigningBehavior, "always");
  assert.deepEqual(distribution.Origins[0].DomainName, {
    "Fn::GetAtt": ["SiteBucket", "RegionalDomainName"],
  });
});

test("distribution uses modern TLS and all three production aliases", () => {
  assert.deepEqual(distribution.Aliases, ["honua.io", "www.honua.io", "docs.honua.io"]);
  assert.match(template.Description, /honua\.io, www\.honua\.io, and docs\.honua\.io/);
  assert.match(
    template.Parameters.CertificateArn.Description,
    /honua\.io, www\.honua\.io, and docs\.honua\.io/,
  );
  assert.equal(distribution.ViewerCertificate.MinimumProtocolVersion, "TLSv1.2_2021");
  assert.equal(distribution.ViewerCertificate.SslSupportMethod, "sni-only");
  assert.equal(distribution.DefaultCacheBehavior.ViewerProtocolPolicy, "redirect-to-https");
});

test("production activation status is explicit and internally consistent", () => {
  assert.ok(
    ["github-pages", "aws-cloudfront"].includes(productionStatus.hostingProvider),
    "unknown production hosting provider",
  );
  assert.equal(typeof productionStatus.liveResponseHeaders, "boolean");
  if (productionStatus.hostingProvider === "github-pages") {
    assert.equal(productionStatus.liveResponseHeaders, false);
  } else {
    assert.equal(productionStatus.liveResponseHeaders, true);
  }
  assert.equal(
    productionStatus.activationIssue,
    "https://github.com/honua-io/honua-site/issues/38",
  );
});

test("every _headers path has an exact generated response policy and cache behavior", () => {
  const behaviors = [distribution.DefaultCacheBehavior, ...distribution.CacheBehaviors];
  assert.equal(behaviors.length, rules.length);
  const policyBySignature = new Map();

  for (const [index, rule] of rules.entries()) {
    const signature = JSON.stringify(rule.headers);
    if (!policyBySignature.has(signature)) {
      policyBySignature.set(signature, policyBySignature.size);
    }
    const policyIndex = policyBySignature.get(signature);
    const policyId = `ResponseHeadersPolicy${String(policyIndex).padStart(2, "0")}`;
    const policy = resources[policyId];
    assert.ok(policy, `missing response policy for ${rule.match}`);
    const config = policy.Properties.ResponseHeadersPolicyConfig;
    const expectedHeaders = new Map(rule.headers);
    assert.equal(
      config.SecurityHeadersConfig.ContentSecurityPolicy.ContentSecurityPolicy,
      expectedHeaders.get("Content-Security-Policy"),
    );
    assert.equal(
      config.CustomHeadersConfig.Items[0].Value,
      expectedHeaders.get("Permissions-Policy"),
    );
    assert.deepEqual(behaviors[index].ResponseHeadersPolicyId, {
      Ref: policyId,
    });
    if (index > 0) assert.equal(behaviors[index].PathPattern, rule.match);
  }

  const generatedPolicyCount = Object.values(resources).filter(
    ({ Type }) => Type === "AWS::CloudFront::ResponseHeadersPolicy",
  ).length;
  assert.equal(generatedPolicyCount, policyBySignature.size);
  assert.ok(generatedPolicyCount <= 20, "exceeds the default account policy quota");
});

test("template is account-neutral and maps missing S3 keys to the site 404", () => {
  const serialized = JSON.stringify(template);
  assert.doesNotMatch(serialized, /\b\d{12}\b/);
  assert.doesNotMatch(serialized, /\bE[A-Z0-9]{12,13}\b/);
  assert.deepEqual(
    distribution.CustomErrorResponses.map(({ ErrorCode, ResponseCode, ResponsePagePath }) => ({
      ErrorCode,
      ResponseCode,
      ResponsePagePath,
    })),
    [
      { ErrorCode: 403, ResponseCode: 404, ResponsePagePath: "/404.html" },
      { ErrorCode: 404, ResponseCode: 404, ResponsePagePath: "/404.html" },
    ],
  );
});

test("public demo configs and edge docs contain no hardcoded 12-digit AWS account IDs", () => {
  const checkedFiles = [
    "assets/demo/layers.json",
    "assets/demos/maui-3d/config.json",
    "edge/README.md",
  ];
  for (const relPath of checkedFiles) {
    const content = readFileSync(new URL(`../${relPath}`, import.meta.url), "utf8");
    assert.doesNotMatch(
      content,
      /(?:account[^0-9\n]{0,20}|honua-demo-data-|arn:aws:iam::)\d{12}\b/i,
      `${relPath} must not embed a live 12-digit AWS account ID`,
    );
  }
});

test("edge CSP does not block capabilities allowed by each page meta policy", async () => {
  const htmlFiles = (await readdir(new URL("../", import.meta.url))).filter((name) =>
    name.endsWith(".html"),
  );

  for (const filename of htmlFiles) {
    const html = await readFile(new URL(`../${filename}`, import.meta.url), "utf8");
    const meta = html.match(
      /<meta(?=[^>]*http-equiv="Content-Security-Policy")(?=[^>]*content="([^"]+)")[^>]*>/,
    );
    if (!meta) continue;

    const rule = selectedRule(`/${filename}`);
    const edgePolicy = new Map(rule.headers).get("Content-Security-Policy");
    const edgeDirectives = directives(edgePolicy);
    for (const [name, values] of directives(meta[1])) {
      if (values.has("'none'")) continue;
      const edgeValues = edgeDirectives.get(name);
      assert.ok(edgeValues, `${filename}: edge policy missing ${name}`);
      for (const value of values) {
        assert.ok(edgeValues.has(value), `${filename}: edge ${name} blocks ${value}`);
      }
    }
  }
});

test("demo.html reads only the demo server inside the shared connect-src", async () => {
  const html = await readFile(new URL("../demo.html", import.meta.url), "utf8");
  const headers = await readFile(new URL("../_headers", import.meta.url), "utf8");
  const meta = html.match(
    /<meta(?=[^>]*http-equiv="Content-Security-Policy")(?=[^>]*content="([^"]+)")[^>]*>/,
  );
  assert.ok(meta, "demo.html meta CSP missing");

  const headerBlock = headers.split(/^\/demo\.html\s*$/m)[1]?.split(/^\/\S/m)[0];
  const headerPolicy = headerBlock?.match(/Content-Security-Policy:\s*(.+)/)?.[1]?.trim();
  assert.ok(headerPolicy, "/demo.html _headers CSP missing");
  const edgePolicy = new Map(selectedRule("/demo.html").headers).get("Content-Security-Policy");

  const connectSrc = (policy) => {
    const directive = policy
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("connect-src "));
    assert.ok(directive, "connect-src missing");
    return directive.slice("connect-src ".length).split(/\s+/);
  };
  const allowed = [
    "'self'",
    "https://demo.honua.io",
    "https://www.google-analytics.com",
    "https://region1.google-analytics.com",
  ];
  assert.deepEqual(connectSrc(meta[1]), allowed);
  assert.deepEqual(connectSrc(headerPolicy), allowed);
  assert.deepEqual(connectSrc(edgePolicy), allowed);
  for (const source of allowed) {
    assert.notEqual(source, "https:");
    assert.notEqual(source, "*");
  }

  // The page never accepts a caller-supplied endpoint: the only text input is
  // the geocoder's address box, and every Honua URL is a constant in the page script.
  assert.doesNotMatch(html, /type="url"/);
  const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map((match) => match[0]);
  assert.deepEqual(inputs.map((input) => input.match(/\bid="([^"]+)"/)?.[1]), ["qs-address"]);

  // The SDK runtime is the vendored npm browser bundle, bound by its published SRI.
  assert.match(
    html,
    /<script defer integrity="sha256-[A-Za-z0-9+/=]+" src="assets\/sdk-samples\/0\.8\.0\/20ceeaa\/browser\/honua-sdk\.min\.js"><\/script>/,
  );
});

test("directory URLs resolve to an index.html object key on the private origin", () => {
  // DefaultRootObject only covers "/". Without a viewer-request rewrite, a REST
  // origin with OAC answers 403 for the key "docs/geoprocessing/" and
  // CustomErrorResponses turns that into the 404 page — so every page-directory
  // URL in the capability-slice bundle would break on activation.
  const fn = resources.DirectoryIndexFunction;
  assert.equal(fn.Type, "AWS::CloudFront::Function");
  assert.equal(fn.Properties.AutoPublish, true);
  assert.equal(fn.Properties.FunctionConfig.Runtime, "cloudfront-js-2.0");

  // Run the emitted source, so the test exercises the shipped code rather than
  // matching on it.
  const handler = new Function(`${fn.Properties.FunctionCode}; return handler;`)();
  const rewrite = (uri, host = "honua.io") =>
    handler({ request: { uri, headers: { host: { value: host } } } }).uri;
  assert.equal(rewrite("/docs/geoprocessing/"), "/docs/geoprocessing/index.html");
  assert.equal(rewrite("/docs/"), "/docs/index.html");
  assert.equal(rewrite("/"), "/index.html");
  // Real object keys are left alone, including the extensionless case, where a
  // rewrite would hide a genuine 404.
  assert.equal(rewrite("/index.html"), "/index.html");
  assert.equal(rewrite("/assets/slice.css"), "/assets/slice.css");
  assert.equal(rewrite("/docs/geoprocessing/index.md"), "/docs/geoprocessing/index.md");
  assert.equal(rewrite("/no-such-page"), "/no-such-page");

  // Host-keyed rewrite for docs.honua.io maps docs paths into /docs/* while
  // keeping shared root assets/top-level pages accessible and avoiding /docs/docs/.
  assert.equal(rewrite("/", "docs.honua.io"), "/docs/index.html");
  assert.equal(rewrite("/geoprocessing/", "docs.honua.io"), "/docs/geoprocessing/index.html");
  assert.equal(rewrite("/geoprocessing/index.md", "docs.honua.io"), "/docs/geoprocessing/index.md");
  assert.equal(rewrite("/geoprocessing/index.html", "DOCS.HONUA.IO:443"), "/docs/geoprocessing/index.html");
  assert.equal(rewrite("/playbooks/install-with-docker/", "docs.honua.io"), "/docs/playbooks/install-with-docker/index.html");
  assert.equal(rewrite("/docs/geoprocessing/", "docs.honua.io"), "/docs/geoprocessing/index.html");
  assert.equal(rewrite("/no-such-page", "docs.honua.io"), "/docs/no-such-page");
  assert.equal(rewrite("/assets/slice.css", "docs.honua.io"), "/assets/slice.css");
  assert.equal(rewrite("/data/capabilities.v1.json", "docs.honua.io"), "/data/capabilities.v1.json");
  assert.equal(rewrite("/schemas/slice.v1.schema.json", "docs.honua.io"), "/schemas/slice.v1.schema.json");
  assert.equal(rewrite("/.well-known/security.txt", "docs.honua.io"), "/.well-known/security.txt");
  assert.equal(rewrite("/capabilities.html", "docs.honua.io"), "/capabilities.html");
  assert.equal(rewrite("/index.html", "docs.honua.io"), "/index.html");
  assert.equal(rewrite("/robots.txt", "docs.honua.io"), "/robots.txt");
  assert.equal(rewrite("/sitemap.xml", "docs.honua.io"), "/sitemap.xml");
  assert.equal(rewrite("/llms.txt", "docs.honua.io"), "/llms.txt");
  assert.equal(rewrite("/llms-full.txt", "docs.honua.io"), "/llms-full.txt");
  assert.equal(rewrite("/styles.css", "docs.honua.io"), "/styles.css");
});

test("docs.honua.io receives the scoped /docs/* CSP on viewer-response", () => {
  const docsRule = rules.find((rule) => rule.match === "/docs/*");
  assert.ok(docsRule, "missing /docs/* rule in edge/header-rules.json");
  const docsCsp = new Map(docsRule.headers).get("Content-Security-Policy");
  assert.match(docsCsp, /\bframe-src https:\/\/samples\.honua\.io\b/);

  const defaultCsp = new Map(rules[0].headers).get("Content-Security-Policy");
  assert.doesNotMatch(defaultCsp, /\bframe-src\b/);

  const fn = resources.DocsResponseHeadersFunction;
  assert.equal(fn.Type, "AWS::CloudFront::Function");
  assert.equal(fn.Properties.AutoPublish, true);
  assert.equal(fn.Properties.FunctionConfig.Runtime, "cloudfront-js-2.0");

  const handler = new Function(`${fn.Properties.FunctionCode}; return handler;`)();
  const apply = (host, uri) => {
    const response = {
      headers: { "content-security-policy": { value: defaultCsp } },
    };
    return handler({
      request: { uri, headers: { host: { value: host } } },
      response,
    }).headers["content-security-policy"].value;
  };

  assert.equal(apply("docs.honua.io", "/docs/geoprocessing/index.html"), docsCsp);
  assert.equal(apply("DOCS.HONUA.IO:443", "/docs/index.html"), docsCsp);
  assert.equal(apply("docs.honua.io", "/index.html"), defaultCsp);
  assert.equal(apply("docs.honua.io", "/assets/slice.css"), defaultCsp);
  assert.equal(apply("honua.io", "/index.html"), defaultCsp);
  assert.equal(apply("honua.io", "/capabilities.html"), defaultCsp);
});

test("every cache behaviour carries the directory-index rewrite", () => {
  // A path-pattern behaviour without it would be a directory URL that 404s only
  // under that pattern — the hardest version of this bug to find.
  for (const behavior of [distribution.DefaultCacheBehavior, ...distribution.CacheBehaviors]) {
    const expected = [
      { EventType: "viewer-request", FunctionARN: { "Fn::GetAtt": ["DirectoryIndexFunction", "FunctionARN"] } },
    ];
    if (!behavior.PathPattern) {
      expected.push({
        EventType: "viewer-response",
        FunctionARN: { "Fn::GetAtt": ["DocsResponseHeadersFunction", "FunctionARN"] },
      });
    }
    assert.deepEqual(
      behavior.FunctionAssociations,
      expected,
      `${behavior.PathPattern ?? "default"} has unexpected function associations`,
    );
  }
});
