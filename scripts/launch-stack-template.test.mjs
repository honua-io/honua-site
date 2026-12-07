import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildBundle } from "./gen-slice-pages.mjs";
import { decodeHtmlEntities } from "./html-entities.mjs";

// Parameter, output and resource names of the installer's current templates; refresh it when the installer changes.
const template = JSON.parse(readFileSync(new URL("./fixtures/launch-stack-template.json", import.meta.url), "utf8"));
const guideHtml = () => buildBundle().get("guides/deploy/aws-launch-stack/index.html");

const namesNotInTemplate = new Set(["GPServer", "HonuaStack"]);

const retainedResourceWording = {
  AdminSecret: /the administrator credential/,
  ApplicationDatabaseCredentials: /application database credential/,
  ApplicationLogs: /the application, Batch, Console install and watchdog CloudWatch log groups/,
  AuditChainKeySecret: /the audit-chain key secret/,
  BackupVault: /the AWS Backup vault and its recovery points/,
  BatchLogs: /the application, Batch, Console install and watchdog CloudWatch log groups/,
  CognitoAdmin: /the first administrator/,
  CognitoAdminMembership: /that administrator&#39;s group membership/,
  CognitoAdmins: /its <code>admin<\/code> group/,
  CognitoUserPool: /the Cognito user pool, with deletion protection on/,
  ConfigHistoryBucket: /its history bucket and delivery policy/,
  ConfigHistoryBucketPolicy: /its history bucket and delivery policy/,
  ConfigRecorderRole: /its recorder role/,
  ConfigRecording: /the AWS Config recorder and delivery channel the stack created/,
  ConsoleBucket: /the Console bucket/,
  ConsoleDeployLogs: /the application, Batch, Console install and watchdog CloudWatch log groups/,
  DataProtectionKmsKey: /the two application encryption keys — the Data Protection key/,
  Database: /a final RDS snapshot/,
  DatabaseConnection: /database connection secrets/,
  DatabaseCredentials: /the generated database master credential/,
  FilesBucket: /the S3 buckets, including all object versions/,
  GuardDutyDetector: /a GuardDuty detector the stack created/,
  JobOutputsBucket: /the S3 buckets, including all object versions/,
  ProtectionTrail: /the created CloudTrail trail/,
  ProtectionTrailBucket: /the created CloudTrail trail and its bucket/,
  ProtectionTrailBucketPolicy: /the created CloudTrail trail and its bucket and delivery policy/,
  PublicDataBucket: /the S3 buckets, including all object versions/,
  SavedConnectionKmsKey: /the saved-connection key \(published together in <code>WrappingKmsKeyArns<\/code>\)/,
  StackKey: /the stack encryption key/,
  StudioTranscriptSigningKmsKey: /the transcript signing key \(<code>StudioTranscriptSigningKmsKeyArn<\/code>\)/,
  WatchdogCodeBucket: /the watchdog&#39;s code bucket/,
  WatchdogCopyLogs: /watchdog CloudWatch log groups/,
  WatchdogLogs: /watchdog CloudWatch log groups/,
  WatchdogProbeSecret: /its probe credential/,
  WatchdogState: /its state parameter in Systems Manager Parameter Store/,
};

function templateNames() {
  const names = new Set([...template.workload.resources, ...namesNotInTemplate]);
  for (const stack of Object.values(template)) {
    stack.outputs.forEach((name) => names.add(name));
    for (const [name, parameter] of Object.entries(stack.parameters)) {
      names.add(name);
      (parameter.allowed ?? []).forEach((value) => names.add(value));
    }
  }
  return names;
}

function normalizeDefault(text) {
  const first = text.split(" / ")[0].replaceAll("`", "").replaceAll(",", "");
  return { empty: "", off: "false" }[first] ?? first;
}

test("every template name the launch stack guide uses exists in the installer's templates", () => {
  const known = templateNames();
  const named = [...guideHtml().matchAll(/<code>([^<]+)<\/code>/g)]
    .flatMap(([, code]) => decodeHtmlEntities(code).split("="))
    .filter((token) => /^[A-Z][A-Za-z0-9_]*[a-z][A-Za-z0-9_]*$/.test(token));
  const unknown = [...new Set(named.filter((name) => !known.has(name)))];
  assert.deepEqual(unknown, [], `names missing from the installer's templates: ${unknown.join(", ")}`);
});

test("parameter defaults in the launch stack guide match the template", () => {
  const markdown = readFileSync(new URL("../docs/guides/deploy/aws-launch-stack/index.md", import.meta.url), "utf8");
  const headings = [...markdown.matchAll(/^- (`[A-Za-z0-9]+`.*?\)):/gm)].map(([, heading]) => heading);
  const bullets = headings.flatMap((heading) => [...heading.matchAll(/`([A-Za-z0-9]+)`(?: \/ `[A-Za-z0-9]+`)* \(([^)]*)\)/g)]);
  assert.ok(bullets.length > 25, "parameter bullets found");
  assert.ok(bullets.some(([, name]) => name === "WafSignInRateLimit"), "every default in a multi-parameter bullet is checked");
  for (const [, name, stated] of bullets.filter(([, , stated]) => !stated.startsWith("required"))) {
    const parameter = template.workload.parameters[name];
    assert.ok(parameter, `${name} is a template parameter`);
    assert.equal(normalizeDefault(stated), parameter.default ?? "", `${name} default`);
  }
});

test("the removal section lists every resource the template retains", () => {
  assert.deepEqual(Object.keys(retainedResourceWording).sort(), [...template.workload.retained].sort());
  const html = guideHtml();
  const removal = html.slice(html.indexOf('id="remove-the-install"'), html.indexOf('id="recover-a-delete-blocked-by-deletion-protection"'));
  for (const [resource, wording] of Object.entries(retainedResourceWording)) {
    assert.match(removal, wording, `${resource} is in the retained list`);
  }
  assert.match(removal, /--deletion-protection INACTIVE/);
});

test("removal deletes the ops-edge stack first and recovers a delete blocked by deletion protection", () => {
  const html = guideHtml();
  assert.match(html, /first delete the <code>ops-edge\.yaml<\/code> stack in us-east-1\. Then delete the main stack\. Then delete any separately created <code>waf\.yaml<\/code>/);
  assert.match(html, /three stacks, all from the same template version/);
  const recovery = html.slice(html.indexOf('id="recover-a-delete-blocked-by-deletion-protection"'), html.indexOf('id="clean-up-a-failed-creation"'));
  assert.match(recovery, /<code>DELETE_FAILED<\/code> cannot take the update/);
  assert.match(recovery, /clear <strong>Enable deletion protection<\/strong>/);
  assert.match(recovery, /turn off <strong>Deletion protection<\/strong>/);
  assert.match(recovery, /retry <strong>Delete<\/strong>/);
  assert.doesNotMatch(html, /OperationKeyRingSecretArn|MasterKeySecret|removes its user directory/);
});

test("an own domain outside Route 53 is validated through AWS Certificate Manager", () => {
  const html = decodeHtmlEntities(guideHtml());
  const domainSection = html.slice(html.indexOf('id="use-your-own-domain"'));
  assert.match(domainSection.slice(0, 4000), /AWS Certificate Manager<\/strong> in the deployment region, open that pending certificate and add its CNAME name and value/);
  assert.match(html, /open <strong>AWS Certificate Manager<\/strong> in the stack's region \(and in us-east-1 for the viewer certificate\)/);
});
