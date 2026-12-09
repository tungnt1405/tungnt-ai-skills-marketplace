import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CATEGORY_TITLES, SEVERITY_ORDER, SCHEMA_VERSION,
  lineAt, maskSecret, isSensitivePath, makeFinding,
  collectFiles, matchRule, runGroup, summarize,
  formatText, formatMarkdown, formatJson, shouldFail,
  UsageError, parseCommonArgs,
} from '../../skills/security-and-hardening/scripts/lib/scan-core.mjs';
import { GROUP, probe, isLoopback } from '../../skills/security-and-hardening/scripts/probes/http.mjs';
import { run as runOwasp, GROUP as OWASP } from '../../skills/security-and-hardening/scripts/owasp/scan.mjs';
import { run as runAi, GROUP as AI } from '../../skills/security-and-hardening/scripts/ai/scan.mjs';
import { run as runPassword, GROUP as PASSWORD } from '../../skills/security-and-hardening/scripts/password/scan.mjs';
import { run as runCredentials, GROUP as CREDENTIALS } from '../../skills/security-and-hardening/scripts/credentials/scan.mjs';
import { run as runDevsecops, GROUP as DEVSECOPS } from '../../skills/security-and-hardening/scripts/devsecops/scan.mjs';
import { GROUPS, CHECKS_BY_GROUP } from '../../skills/security-and-hardening/scripts/groups.mjs';

assert.equal(SCHEMA_VERSION, 1);
assert.deepEqual({ ...SEVERITY_ORDER }, { low: 0, medium: 1, high: 2 });
assert.equal(CATEGORY_TITLES.A09, 'Security Logging and Alerting Failures');
assert.equal(CATEGORY_TITLES.A10, 'Mishandling of Exceptional Conditions');
assert.equal(CATEGORY_TITLES.LLM03, 'Excessive Agency');
assert.equal(CATEGORY_TITLES.ASI02, 'Tool Misuse and Exploitation');
assert.equal(CATEGORY_TITLES.API9, 'Improper Inventory Management');
assert.equal(lineAt('a\nb\nc', 2), 2);
assert.equal(lineAt('one\ntwo', 4), 2);
assert.equal(maskSecret('sk_live_abcdefghijkl'), 'sk_l…ijkl');
assert.equal(maskSecret('short'), '*****');
assert.equal(isSensitivePath('.env'), true);
assert.equal(isSensitivePath('config/.env.local'), true);
assert.equal(isSensitivePath('.env.example'), false);
assert.equal(isSensitivePath('config/.env.example'), false);
assert.equal(isSensitivePath('config\\.env.example'), false);
assert.equal(isSensitivePath('.ssh/id_ed25519'), true);
assert.equal(isSensitivePath('server.pem'), true);
assert.equal(isSensitivePath('.claude/settings.json'), true);
assert.equal(isSensitivePath('keys/id_rsa'), false);
const finding = makeFinding({
  id: 'DEMO-001', group: 'demo', category: 'A05', severity: 'high',
  file: 'a.js', line: 3, message: 'm', fix: 'f', evidence: 'e',
});
assert.equal(finding.categoryTitle, 'Injection');

assert.equal(Object.isFrozen(CATEGORY_TITLES), true);
assert.equal(Object.isFrozen(SEVERITY_ORDER), true);
assert.equal(Object.keys(CATEGORY_TITLES).length, 50);
assert.equal(lineAt('a\r\nb\r\nc', 4), 2);
assert.equal(lineAt('abc', 0), 1);
assert.equal(maskSecret('12345678'), '********');
assert.equal(maskSecret('123456789'), '1234…6789');
assert.equal(isSensitivePath('config\\.env'), true);
assert.equal(isSensitivePath('nested\\secrets.json'), true);
assert.equal(isSensitivePath('secrets.json'), true);
assert.equal(isSensitivePath('.claude'), true);
assert.equal(makeFinding({ category: 'CUSTOM' }).categoryTitle, 'CUSTOM');
assert.equal(makeFinding({ category: 'toString' }).categoryTitle, 'toString');

console.log('core: helpers ok');

const here = path.dirname(fileURLToPath(import.meta.url));
const coreFixture = path.join(here, 'fixtures', 'core');

const files = collectFiles(coreFixture, { extensions: ['.js'] });
assert.equal(files.length, 1);
assert.equal(files[0].rel, 'sample.js');

const result = runGroup({
  group: 'demo',
  root: coreFixture,
  checks: ['demo'],
  rules: [{
    id: 'DEMO-EVAL-001', check: 'demo', category: 'A05', severity: 'high',
    pattern: /\beval\s*\(/, message: 'eval sink', fix: 'remove eval',
  }],
  manual: [],
  extensions: ['.js'],
});
assert.equal(result.schemaVersion, 1);
assert.equal(result.group, 'demo');
assert.deepEqual(result.checks, ['demo']);
assert.equal(result.findings.length, 1);
assert.equal(result.findings[0].id, 'DEMO-EVAL-001');
assert.equal(result.findings[0].categoryTitle, 'Injection');
assert.equal(result.findings[0].line, 1);
assert.deepEqual(summarize(result.findings), {
  total: 1,
  bySeverity: { low: 0, medium: 0, high: 1 },
  byCategory: { A05: 1 },
});
console.log('core: group runner ok');

// Additional edge-case coverage for collectFiles, matchRule, runGroup, summarize
assert.deepEqual(summarize([]), {
  total: 0,
  bySeverity: { low: 0, medium: 0, high: 0 },
  byCategory: {},
});

const globalRule = { pattern: /\beval\s*\(/g };
assert.equal(matchRule(globalRule, 'eval(a)')?.index, 0);
assert.equal(matchRule(globalRule, 'eval(a)')?.index, 0);
assert.equal(matchRule({ pattern: /x{200}/ }, 'x'.repeat(200))?.evidence.length, 120);
assert.equal(matchRule({ pattern: /missing/ }, 'hello'), null);
assert.deepEqual(
  matchRule({ detect: (c) => ({ index: c.indexOf('secret'), evidence: 'sk_l…ijkl' }) }, 'x secret'),
  { index: 2, evidence: 'sk_l…ijkl' },
);
assert.equal(matchRule({ detect: () => null }, 'anything'), null);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-core-test-'));
try {
  fs.mkdirSync(path.join(tmpRoot, 'node_modules'), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, '.git'), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, '.ssh'), { recursive: true });
  fs.writeFileSync(path.join(tmpRoot, 'node_modules', 'ignored.js'), 'eval(x);');
  fs.writeFileSync(path.join(tmpRoot, '.git', 'ignored.js'), 'eval(x);');
  fs.writeFileSync(path.join(tmpRoot, 'app.min.js'), 'eval(x);');
  fs.writeFileSync(path.join(tmpRoot, 'Dockerfile'), 'FROM node:20\n');
  fs.writeFileSync(path.join(tmpRoot, 'sub', 'b.js'), '\n'.repeat(9) + 'eval(b);\n');
  fs.writeFileSync(path.join(tmpRoot, 'a.js'), 'lowSink();\nmediumSink();\n');
  fs.writeFileSync(path.join(tmpRoot, 'secrets.json'), '{"apiKey":"eval(secret)"}');
  fs.writeFileSync(path.join(tmpRoot, '.claude', 'settings.json'), '{"token":"abc"}');
  fs.writeFileSync(path.join(tmpRoot, '.env'), 'SECRET=1\n');
  fs.writeFileSync(path.join(tmpRoot, '.env.local'), 'SECRET=2\n');
  fs.writeFileSync(path.join(tmpRoot, '.ssh', 'id_ed25519'), 'PRIVATE KEY\n');

  const walked = collectFiles(tmpRoot, { extensions: ['.js', '.json'] });
  assert.deepEqual(
    walked.map((f) => [f.rel, Boolean(f.sensitive)]),
    [
      ['.claude/settings.json', true],
      ['.env', true],
      ['.env.local', true],
      ['.ssh/id_ed25519', true],
      ['Dockerfile', false],
      ['a.js', false],
      ['secrets.json', true],
      ['sub/b.js', false],
    ],
  );
  assert.equal(walked.find((f) => f.rel === 'secrets.json')?.content, '');
  assert.equal(walked.find((f) => f.rel === '.env')?.content, '');
  assert.equal(walked.find((f) => f.rel === '.env.local')?.content, '');
  assert.equal(walked.find((f) => f.rel === '.ssh/id_ed25519')?.content, '');

  const walkedWithSensitive = collectFiles(tmpRoot, {
    extensions: ['.json'],
    includeSensitive: true,
  });
  assert.equal(
    walkedWithSensitive.find((f) => f.rel === 'secrets.json')?.content,
    '{"apiKey":"eval(secret)"}',
  );

  let repoCheckCalls = 0;
  const groupOut = runGroup({
    group: 'edge',
    root: tmpRoot,
    checks: ['c1', 'c2'],
    extensions: ['.js', '.json'],
    rules: [
      { id: 'R-LOW', check: 'c1', category: 'A02', severity: 'low', pattern: /lowSink/, message: 'l', fix: 'f' },
      { id: 'R-MED', check: 'c1', category: 'A05', severity: 'medium', pattern: /mediumSink/, message: 'm', fix: 'f' },
      { id: 'R-HIGH', check: 'c2', category: 'A05', severity: 'high', pattern: /eval\(/, message: 'h', fix: 'f' },
      { id: 'R-SKIP', check: 'disabled', category: 'A01', severity: 'high', pattern: /FROM/, message: 'x', fix: 'f' },
    ],
    manual: [
      { id: 'M-1', check: 'c1', title: 'included' },
      { id: 'M-2', check: 'disabled', title: 'excluded' },
    ],
    repoChecks: [({ root, files: seen }) => {
      repoCheckCalls += 1;
      assert.equal(root, tmpRoot);
      assert.equal(seen.length, 8);
      return [
        {
          id: 'REPO-1',
          check: 'c2',
          category: 'SEC',
          severity: 'high',
          file: 'secrets.json',
          line: 1,
          message: 'sensitive file present',
          fix: 'remove from repo',
          evidence: 'secrets.json',
        },
        {
          id: 'REPO-NOFILE',
          check: 'c2',
          category: 'A03',
          severity: 'high',
          message: 'repo-level finding without file',
          fix: 'add lockfile',
          evidence: 'missing lockfile',
        },
      ];
    }],
  });

  assert.equal(repoCheckCalls, 1);
  assert.equal(groupOut.target, tmpRoot);
  assert.deepEqual(groupOut.manual, [{ id: 'M-1', check: 'c1', title: 'included' }]);
  assert.deepEqual(
    groupOut.findings.map((f) => `${f.severity}:${f.id}:${f.file ?? ''}:${f.line ?? ''}`),
    [
      'high:REPO-NOFILE::',
      'high:REPO-1:secrets.json:1',
      'high:R-HIGH:sub/b.js:10',
      'medium:R-MED:a.js:2',
      'low:R-LOW:a.js:1',
    ],
  );
  assert.equal(groupOut.findings[1].categoryTitle, 'Secrets and Credentials');
  assert.deepEqual(groupOut.summary, {
    total: 5,
    bySeverity: { low: 1, medium: 1, high: 3 },
    byCategory: { SEC: 1, A03: 1, A05: 2, A02: 1 },
  });
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
console.log('core: edge cases ok');

const sample = {
  schemaVersion: 1, group: 'demo', target: '.', checks: ['demo'], manual: [],
  findings: [{
    id: 'DEMO-EVAL-001', group: 'demo', category: 'A09',
    categoryTitle: 'Security Logging and Alerting Failures', severity: 'high',
    file: 'a.js', line: 3, message: 'm', fix: 'f', evidence: 'e',
  }],
  summary: { total: 1, bySeverity: { low: 0, medium: 0, high: 1 }, byCategory: { A09: 1 } },
};

assert.match(formatText(sample), /HIGH\s+DEMO-EVAL-001\s+a\.js:3/);
assert.match(formatText(sample), /Security Logging and Alerting Failures/);
assert.match(formatText(sample), /Total: 1 \(high: 1, medium: 0, low: 0\)$/);
assert.match(formatMarkdown(sample), /\| HIGH \| A09 Security Logging and Alerting Failures \|/);
assert.equal(JSON.parse(formatJson(sample)).findings[0].categoryTitle, 'Security Logging and Alerting Failures');
assert.equal(shouldFail(sample.findings, 'high'), true);
assert.equal(shouldFail(sample.findings, null), false);

// Edge cases for formatters and shouldFail
assert.equal(formatText({ findings: [] }), 'No findings.');
assert.equal(formatMarkdown({ findings: [] }), 'No findings.');

const probeResult = {
  schemaVersion: 1,
  group: 'web',
  target: 'https://example.com',
  checks: ['headers'],
  manual: [],
  findings: [
    {
      id: 'WEB-HDR-001',
      group: 'web',
      category: 'HDR',
      severity: 'medium',
      url: 'https://example.com/api',
      line: 0,
      message: 'Missing | CSP\nheader',
      fix: 'Set CSP | default-src',
    },
    {
      id: 'REPO-LOCK-001',
      group: 'deps',
      category: 'A03',
      categoryTitle: 'Software Supply Chain Failures',
      severity: 'low',
      message: 'No lockfile',
      fix: 'Add lockfile',
    },
  ],
};

const probeText = formatText(probeResult);
assert.match(probeText, /MEDIUM WEB-HDR-001 https:\/\/example\.com\/api\n/);
assert.match(probeText, /\n  Missing \| CSP\nheader\n  Fix: Set CSP \| default-src\n  Category: Security Headers/);
assert.match(probeText, /LOW REPO-LOCK-001\n/);
assert.match(probeText, /Total: 2 \(high: 0, medium: 1, low: 1\)$/);

const probeMd = formatMarkdown(probeResult);
assert.match(probeMd, /\| MEDIUM \| HDR Security Headers \| https:\/\/example\.com\/api \| Missing \\\| CSP header \| Set CSP \\\| default-src \|/);
assert.match(probeMd, /\| LOW \| A03 Software Supply Chain Failures \| - \| No lockfile \| Add lockfile \|/);

assert.equal(shouldFail(sample.findings, 'none'), false);
assert.equal(shouldFail(sample.findings, 'medium'), true);
assert.equal(shouldFail(sample.findings, 'low'), true);
assert.equal(shouldFail(probeResult.findings, 'high'), false);
assert.equal(shouldFail(probeResult.findings, 'medium'), true);
assert.equal(shouldFail(probeResult.findings, 'low'), true);
assert.equal(shouldFail([], 'low'), false);
assert.equal(shouldFail(sample.findings, 'toString'), false);

console.log('core: formatters ok');

const opts = parseCommonArgs(['--path', 'src', '--groups', 'probes', '--checks', 'cors,headers', '--fail-on', 'medium', '--format', 'markdown'], {
  validChecks: ['cors', 'headers'], validGroups: ['probes'], defaultGroups: [], validFormats: ['text', 'json', 'markdown'],
});
assert.equal(opts.root, 'src');
assert.deepEqual(opts.groups, ['probes']);
assert.deepEqual(opts.checks, ['cors', 'headers']);
assert.equal(opts.failOn, 'medium');
assert.equal(opts.format, 'markdown');

assert.throws(() => parseCommonArgs(['--checks', 'nope'], {
  validChecks: ['cors'], validGroups: ['probes'], defaultGroups: [], validFormats: ['text'],
}), (error) => error instanceof UsageError && /Unknown check/.test(error.message));

assert.throws(() => parseCommonArgs(['--groups', 'ghost'], {
  validChecks: [], validGroups: ['probes'], defaultGroups: [], validFormats: ['text'],
}), (error) => error instanceof UsageError && /Unknown group/.test(error.message));

assert.throws(() => parseCommonArgs(['--fail-on', 'critical'], {
  validChecks: [], validGroups: [], defaultGroups: [], validFormats: ['text'],
}), (error) => error instanceof UsageError);

// Edge cases for parseCommonArgs and UsageError
const defaultGroups = ['probes'];
const defaultOpts = parseCommonArgs([], {
  validChecks: ['cors'],
  validGroups: ['probes'],
  defaultGroups,
  validFormats: ['text', 'json', 'markdown'],
});
assert.deepEqual(defaultOpts, {
  root: '.',
  groups: ['probes'],
  checks: [],
  failOn: null,
  format: 'text',
  out: null,
  readSensitive: false,
  url: null,
  ownTarget: false,
  help: false,
});
defaultOpts.groups.push('mutated');
assert.deepEqual(defaultGroups, ['probes']);

const allFlagsOpts = parseCommonArgs([
  '--out', 'out.json',
  '--read-sensitive',
  '--url', 'https://example.com/app?x=1',
  '--i-own-this-target',
  '--fail-on', 'none',
], {
  validChecks: [],
  validGroups: [],
  defaultGroups: [],
  validFormats: ['text'],
});
assert.equal(allFlagsOpts.out, 'out.json');
assert.equal(allFlagsOpts.readSensitive, true);
assert.equal(allFlagsOpts.url, 'https://example.com/app?x=1');
assert.equal(allFlagsOpts.ownTarget, true);
assert.equal(allFlagsOpts.failOn, 'none');
assert.equal(shouldFail(sample.findings, allFlagsOpts.failOn), false);

assert.equal(parseCommonArgs(['--help'], { validFormats: ['json'] }).help, true);
assert.equal(parseCommonArgs(['-h'], { validFormats: ['json'] }).help, true);
assert.equal(parseCommonArgs(['--format=json', '--url=https://example.com?a=1']).format, 'json');
assert.equal(parseCommonArgs(['--format=json', '--url=https://example.com?a=1']).url, 'https://example.com?a=1');

const groupConfig = {
  validGroups: ['probes', 'code'],
  defaultGroups: ['probes'],
  validChecks: ['cors', 'headers', 'eval'],
  validChecksByGroup: {
    probes: ['cors', 'headers'],
    code: ['eval'],
  },
  validFormats: ['text', 'json'],
};
assert.deepEqual(parseCommonArgs(['--checks', 'cors'], groupConfig).checks, ['cors']);
assert.throws(
  () => parseCommonArgs(['--checks', 'eval'], groupConfig),
  (error) => error instanceof UsageError && error instanceof Error && error.name === 'UsageError' && /Unknown check/.test(error.message) && /eval/.test(error.message),
);
const codeOpts = parseCommonArgs(['--groups', 'code', '--checks', 'eval'], groupConfig);
assert.deepEqual(codeOpts.groups, ['code']);
assert.deepEqual(codeOpts.checks, ['eval']);
const bothOpts = parseCommonArgs(['--groups', 'probes,code', '--checks', 'cors,eval'], groupConfig);
assert.deepEqual(bothOpts.groups, ['probes', 'code']);
assert.deepEqual(bothOpts.checks, ['cors', 'eval']);

assert.throws(
  () => parseCommonArgs(['--bogus'], groupConfig),
  (error) => error instanceof UsageError && /--bogus/.test(error.message),
);
assert.throws(
  () => parseCommonArgs(['positional'], groupConfig),
  (error) => error instanceof UsageError && /positional/.test(error.message),
);
assert.throws(
  () => parseCommonArgs(['--format', 'xml'], groupConfig),
  (error) => error instanceof UsageError && /xml/.test(error.message),
);
assert.throws(
  () => parseCommonArgs(['--fail-on', 'critical'], groupConfig),
  (error) => error instanceof UsageError && /critical/.test(error.message),
);
for (const valueFlag of ['--path', '--groups', '--checks', '--fail-on', '--format', '--out', '--url']) {
  assert.throws(
    () => parseCommonArgs([valueFlag], groupConfig),
    (error) => error instanceof UsageError && error.message.includes(valueFlag),
  );
}
assert.throws(
  () => parseCommonArgs(['--path', '--format', 'json'], groupConfig),
  (error) => error instanceof UsageError && /--path/.test(error.message),
);

console.log('core: args ok');

assert.equal(isLoopback('127.0.0.1'), true);
assert.equal(isLoopback('localhost'), true);
assert.equal(isLoopback('[::1]'), true);
assert.equal(isLoopback('example.com'), false);

{
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Set-Cookie', 'sid=abc; Path=/');
    res.end('ok');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const result = await probe({ url: `http://127.0.0.1:${port}/`, checks: ['cors', 'headers', 'cookies'], allowNonLoopback: false });
  server.close();

  const ids = result.findings.map((finding) => finding.id);
  assert.equal(ids.includes('CORS-REFLECT-001'), true);
  assert.equal(ids.includes('HDR-MISSING-CSP-001'), true);
  assert.equal(ids.includes('CORS-COOKIE-001'), true);
  assert.equal(result.manual.length, 0);
  await assert.rejects(
    probe({ url: 'https://example.com/', checks: ['cors'], allowNonLoopback: false }),
    /refuses non-loopback target/,
  );

  // Extended probe coverage: GROUP, loopback variants, result shape, checks filtering, CORS/header/cookie/error variants
  assert.equal(GROUP.name, 'probes');
  assert.deepEqual([...GROUP.checks], ['cors', 'headers', 'cookies', 'errors']);
  assert.equal(GROUP.network, true);

  assert.equal(isLoopback('127.42.0.9'), true);
  assert.equal(isLoopback('LOCALHOST'), true);
  assert.equal(isLoopback('::1'), true);
  assert.equal(isLoopback('127.999.0.1'), false);
  assert.equal(isLoopback('localhost.evil.com'), false);
  assert.equal(isLoopback(''), false);

  assert.equal(result.schemaVersion, 1);
  assert.equal(result.group, 'probes');
  assert.equal(result.target, `http://127.0.0.1:${port}/`);
  assert.deepEqual(result.checks, ['cors', 'headers', 'cookies']);
  assert.equal(ids.includes('CORS-SAMESITE-001'), true);
  assert.equal(ids.includes('HDR-MISSING-NOSNIFF-001'), true);
  assert.equal(ids.includes('HDR-MISSING-FRAME-001'), true);
  assert.equal(ids.includes('HDR-MISSING-HSTS-001'), false);
  for (const f of result.findings) {
    assert.equal(f.url, `http://127.0.0.1:${port}/`);
    assert.equal(f.line, 0);
    assert.equal('file' in f, false);
    assert.equal(f.category, f.id.startsWith('CORS-') ? 'CORS' : 'HDR');
  }
  assert.deepEqual(result.summary, summarize(result.findings));

  // Second local server for wildcard CORS, secure headers/cookies, redirects, and error leaks
  let scenario = 'wildcred';
  const server2 = http.createServer((req, res) => {
    if (scenario === 'wildcred') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Content-Security-Policy', "default-src 'self'");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Set-Cookie', 'sid=abc; HttpOnly; SameSite=Lax');
      res.end('Traceback (most recent call last):\n  File "app.py", line 1');
      return;
    }
    if (scenario === 'wild-redirect') {
      res.statusCode = 302;
      res.setHeader('Location', 'https://other.example/next');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.end('redirecting');
      return;
    }
    if (scenario === 'same-host-redirect') {
      res.statusCode = 302;
      res.setHeader('Location', '/login');
      res.setHeader('Content-Security-Policy', "default-src 'self'");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.end('ok');
    }
  });
  await new Promise((resolve) => server2.listen(0, '127.0.0.1', resolve));
  const { port: port2 } = server2.address();
  const baseUrl2 = `http://127.0.0.1:${port2}/`;

  try {
    const defaultChecksResult = await probe({ url: baseUrl2 });
    assert.deepEqual(defaultChecksResult.checks, ['cors', 'headers', 'cookies', 'errors']);
    const wildCredIds = defaultChecksResult.findings.map((f) => f.id);
    assert.deepEqual(wildCredIds, ['CORS-WILDCRED-001', 'HDR-ERROR-LEAK-001']);

    const errorsOnly = await probe({ url: baseUrl2, checks: ['errors'] });
    assert.deepEqual(errorsOnly.checks, ['errors']);
    assert.deepEqual(errorsOnly.findings.map((f) => f.id), ['HDR-ERROR-LEAK-001']);

    scenario = 'wild-redirect';
    const wildRedirect = await probe({ url: baseUrl2, checks: ['cors', 'headers'] });
    const wrIds = wildRedirect.findings.map((f) => f.id);
    assert.equal(wrIds.includes('CORS-WILD-001'), true);
    assert.equal(wrIds.includes('HDR-REDIRECT-001'), true);

    scenario = 'same-host-redirect';
    const sameHost = await probe({ url: baseUrl2, checks: ['headers'] });
    assert.deepEqual(sameHost.findings, []);
  } finally {
    server2.close();
  }

  // Verify non-loopback refuses BEFORE any fetch, and HTTPS checks HSTS when allowNonLoopback is true
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return new Response('at handleRequest (server.js:12:4)', {
      status: 500,
      headers: {
        'Content-Security-Policy': "default-src 'self'",
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
      },
    });
  };
  try {
    await assert.rejects(
      probe({ url: 'https://example.com/', checks: ['cors'], allowNonLoopback: false }),
      /refuses non-loopback target/,
    );
    assert.equal(fetchCalls, 0);

    const httpsResult = await probe({
      url: 'https://example.com/api',
      checks: ['headers', 'errors'],
      allowNonLoopback: true,
    });
    assert.deepEqual(
      httpsResult.findings.map((f) => f.id),
      ['HDR-MISSING-HSTS-001', 'HDR-ERROR-LEAK-001'],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log('probe: ok');
}

{
  const cli = 'skills/security-and-hardening/scripts/run-security-checks.mjs';
  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--groups/);

  const usage = spawnSync(process.execPath, [cli, '--checks', 'ghost'], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /Unknown check/);

  const network = spawnSync(process.execPath, [cli, '--groups', 'probes'], { encoding: 'utf8' });
  assert.equal(network.status, 2);
  assert.match(network.stderr, /--url/);

  // Extended groups & CLI coverage
  assert.deepEqual(GROUPS.map((g) => g.GROUP.name), ['owasp', 'ai', 'password', 'credentials', 'devsecops', 'probes']);
  for (const entry of GROUPS) {
    assert.equal(typeof entry.run, 'function');
  }
  assert.deepEqual([...CHECKS_BY_GROUP.owasp], ['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08', 'a09', 'a10']);
  assert.deepEqual([...CHECKS_BY_GROUP.ai], [
    'llm01', 'llm02', 'llm03', 'llm04', 'llm05', 'llm06', 'llm07', 'llm08', 'llm09', 'llm10',
    'asi01', 'asi02', 'asi03', 'asi04', 'asi05', 'asi06', 'asi07', 'asi08', 'asi09', 'asi10',
  ]);
  assert.deepEqual([...CHECKS_BY_GROUP.password], [
    'storage', 'policy', 'reset', 'throttle', 'mfa', 'enumeration', 'defaults', 'session',
  ]);
  assert.deepEqual([...CHECKS_BY_GROUP.credentials], ['secrets', 'keys', 'logging', 'hashing']);
  assert.deepEqual([...CHECKS_BY_GROUP.devsecops], ['ci', 'container', 'iac', 'supply-chain', 'nhi']);
  assert.deepEqual([...CHECKS_BY_GROUP.probes], ['cors', 'headers', 'cookies', 'errors']);

  for (const flag of [
    '--path', '--groups', '--checks', '--fail-on', '--format',
    '--out', '--read-sensitive', '--url', '--i-own-this-target',
  ]) {
    assert.equal(help.stdout.includes(flag), true, `Missing ${flag} in --help output`);
  }

  const badGroup = spawnSync(process.execPath, [cli, '--groups', 'unknown'], { encoding: 'utf8' });
  assert.equal(badGroup.status, 2);
  assert.match(badGroup.stderr, /Unknown group/);

  const nonLoopback = spawnSync(process.execPath, [cli, '--groups', 'probes', '--url', 'https://example.com/'], { encoding: 'utf8' });
  assert.equal(nonLoopback.status, 2);
  assert.match(nonLoopback.stderr, /refuses non-loopback target/);

  const cleanDefault = spawnSync(
    process.execPath,
    [cli, '--path', path.join(here, 'fixtures', 'devsecops', 'clean'), '--format', 'json'],
    { encoding: 'utf8' },
  );
  assert.equal(cleanDefault.status, 0);
  const cleanJson = JSON.parse(cleanDefault.stdout);
  assert.equal(cleanJson.schemaVersion, 1);
  assert.equal(cleanJson.group, 'all');
  assert.equal(cleanJson.target, path.join(here, 'fixtures', 'devsecops', 'clean'));
  assert.deepEqual(cleanJson.checks, [...OWASP.checks, ...AI.checks, ...PASSWORD.checks, ...CREDENTIALS.checks, ...DEVSECOPS.checks]);
  assert.deepEqual(cleanJson.manual, ['llm07', 'asi09', 'throttle', 'enumeration']);
  assert.deepEqual(cleanJson.findings, []);
  assert.deepEqual(cleanJson.summary, { total: 0, bySeverity: { low: 0, medium: 0, high: 0 }, byCategory: {} });

  function runCliAsync(args) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cli, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.on('error', reject);
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  }

  const cliServer = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Set-Cookie', 'sid=xyz; Path=/');
    res.end('ok');
  });
  await new Promise((resolve) => cliServer.listen(0, '127.0.0.1', resolve));
  const { port: cliPort } = cliServer.address();
  const cliTargetUrl = `http://127.0.0.1:${cliPort}/`;
  const tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-out-test-'));

  try {
    const jsonRun = await runCliAsync(['--groups', 'probes', '--url', cliTargetUrl, '--format', 'json']);
    assert.equal(jsonRun.status, 0);
    const parsed = JSON.parse(jsonRun.stdout);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.group, 'all');
    assert.equal(parsed.target, '.');
    assert.deepEqual(parsed.checks, ['cors', 'headers', 'cookies', 'errors']);
    assert.deepEqual(parsed.manual, []);
    assert.equal(parsed.findings.some((f) => f.id === 'CORS-REFLECT-001'), true);
    assert.deepEqual(parsed.summary, summarize(parsed.findings));

    const failRun = await runCliAsync([
      '--path', 'custom-root',
      '--groups', 'probes',
      '--checks', 'cors',
      '--url', cliTargetUrl,
      '--format', 'json',
      '--fail-on', 'high',
    ]);
    assert.equal(failRun.status, 1);
    const failParsed = JSON.parse(failRun.stdout);
    assert.equal(failParsed.target, 'custom-root');
    assert.deepEqual(failParsed.checks, ['cors']);
    assert.deepEqual(failParsed.findings.map((f) => f.id), ['CORS-REFLECT-001']);

    const outFile = path.join(tmpOutDir, 'nested', 'report.md');
    const mdRun = await runCliAsync([
      '--groups', 'probes',
      '--checks', 'headers',
      '--url', cliTargetUrl,
      '--format', 'markdown',
      '--out', outFile,
    ]);
    assert.equal(mdRun.status, 0);
    assert.equal(mdRun.stdout, '');
    const mdContent = fs.readFileSync(outFile, 'utf8');
    assert.match(mdContent, /\| Severity \| Category \| Location \| Finding \| Fix \|/);
    assert.match(mdContent, /HDR Security Headers/);
  } finally {
    cliServer.close();
    fs.rmSync(tmpOutDir, { recursive: true, force: true });
  }

  console.log('cli: ok');
}

{
  assert.deepEqual(OWASP.checks, ['a01','a02','a03','a04','a05','a06','a07','a08','a09','a10']);
  const owaspVuln = runOwasp({ root: path.join(here, 'fixtures', 'owasp', 'vulnerable'), checks: [] });
  const vIds = new Set(owaspVuln.findings.map((f) => f.id));
  for (const id of [
    'A01-IDOR-001','A01-PATH-001','A01-SSRF-001','A02-DEBUG-001','A03-DEP-001',
    'A04-CRYPTO-001','A05-SQL-001','A05-EXEC-001','A05-EVAL-001','A05-HTML-001',
    'A06-RATE-001','A07-JWT-001','A07-PLAIN-001','A08-JWT-001','A08-DESER-001',
    'A09-SECRETLOG-001','A10-CATCH-001','A10-STACK-001',
  ]) {
    assert.equal(vIds.has(id), true, `owasp vulnerable missing ${id}`);
  }
  const owaspClean = runOwasp({ root: path.join(here, 'fixtures', 'owasp', 'clean'), checks: [] });
  assert.deepEqual(owaspClean.findings, []);
  assert.deepEqual(owaspClean.manual, []);

  const outFile = path.join(os.tmpdir(), `security-report-${process.pid}.md`);
  const cliRunClean = spawnSync(process.execPath, [
    'skills/security-and-hardening/scripts/run-security-checks.mjs',
    '--path', path.join(here, 'fixtures', 'owasp', 'clean'),
    '--groups', 'owasp', '--format', 'markdown', '--out', outFile,
  ], { encoding: 'utf8' });
  assert.equal(cliRunClean.status, 0);
  assert.equal(fs.readFileSync(outFile, 'utf8').trim(), 'No findings.');
  fs.unlinkSync(outFile);

  const cliRunVuln = spawnSync(process.execPath, [
    'skills/security-and-hardening/scripts/run-security-checks.mjs',
    '--path', path.join(here, 'fixtures', 'owasp', 'vulnerable'),
    '--groups', 'owasp', '--format', 'markdown', '--out', outFile,
  ], { encoding: 'utf8' });
  assert.equal(cliRunVuln.status, 0);
  assert.match(fs.readFileSync(outFile, 'utf8'), /\| Severity \| Category \|/);
  fs.unlinkSync(outFile);

  // Additional edge coverage: check subset filtering, A02-CORS-001, A01-IDOR-001 multi-query, and matchRule file arg
  assert.deepEqual(
    matchRule({ detect: (c, f) => ({ index: 0, evidence: `${f.rel}:${c}` }) }, 'ok', { rel: 'pkg/package.json' }),
    { index: 0, evidence: 'pkg/package.json:ok' },
  );
  const a01Only = runOwasp({ root: path.join(here, 'fixtures', 'owasp', 'vulnerable'), checks: ['a01'] });
  assert.deepEqual(a01Only.checks, ['a01']);
  assert.deepEqual(
    a01Only.findings.map((f) => f.id).sort(),
    ['A01-IDOR-001', 'A01-PATH-001', 'A01-SSRF-001'],
  );

  const owaspTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'owasp-edge-'));
  try {
    fs.writeFileSync(
      path.join(owaspTmp, 'cors-and-idor.js'),
      [
        "res.setHeader('Access-Control-Allow-Origin', '*');",
        'await db.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } });',
        'await db.findUnique({ where: { id: req.params.id } });',
      ].join('\n'),
    );
    const edgeResult = runOwasp({ root: owaspTmp, checks: ['a01', 'a02'] });
    assert.deepEqual(
      edgeResult.findings.map((f) => `${f.id}:${f.line}`),
      ['A01-IDOR-001:3', 'A02-CORS-001:1'],
    );
  } finally {
    fs.rmSync(owaspTmp, { recursive: true, force: true });
  }

  console.log('owasp: ok');
}

{
  assert.equal(AI.checks.length, 20);
  assert.deepEqual(AI.checks.slice(0, 2), ['llm01', 'llm02']);
  const aiVuln = runAi({ root: path.join(here, 'fixtures', 'ai', 'vulnerable'), checks: [] });
  const aIds = new Set(aiVuln.findings.map((f) => f.id));
  for (const id of [
    'LLM01-CONCAT-001','LLM02-SECRETPROMPT-001','LLM02-LOGPROMPT-001','LLM03-TOOL-001',
    'LLM03-APPROVAL-001','LLM04-MODEL-001','LLM04-MCP-001','LLM05-DATASET-001',
    'LLM06-MAXTOKENS-001','LLM08-SYSPROMPT-CLIENT-001','LLM08-RAW-001','LLM09-RAG-001',
    'LLM10-EVAL-001','ASI01-GOAL-001','ASI02-SHELL-001','ASI03-STATIC-001','ASI04-NPX-001',
    'ASI05-CHILDPROC-001','ASI06-MEMORY-001','ASI07-AUTH-001','ASI08-RETRY-001','ASI10-KILL-001',
  ]) {
    assert.equal(aIds.has(id), true, `ai vulnerable missing ${id}`);
  }
  const aiClean = runAi({ root: path.join(here, 'fixtures', 'ai', 'clean'), checks: [] });
  assert.deepEqual(aiClean.findings, []);
  assert.deepEqual(aiClean.manual, ['llm07', 'asi09']);

  // Additional edge coverage: LLM01-DIRECT-001, LLM10-SQL-001, check/manual filtering, and guard suppressions
  const aiSubset = runAi({
    options: { root: path.join(here, 'fixtures', 'ai', 'vulnerable') },
    checks: ['llm01', 'llm07'],
  });
  assert.deepEqual(aiSubset.checks, ['llm01', 'llm07']);
  assert.deepEqual(aiSubset.manual, ['llm07']);
  assert.deepEqual(aiSubset.findings.map((f) => f.id), ['LLM01-CONCAT-001']);

  const aiTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-edge-'));
  try {
    fs.writeFileSync(
      path.join(aiTmp, 'direct-and-sql.js'),
      [
        'const msg = { role: "user", content: req.body.question };',
        'const rows = await db.query(`SELECT * FROM docs WHERE id = ${completion.text}`);',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(aiTmp, 'guarded.ts'),
      [
        'const tool = { name: "run_command", approval: true };',
        'const mcp = { command: "npx", args: ["-y", "mcp-server-github@1.2.3"] };',
        'const res = await openai.chat.completions.create({ model: "gpt-4o-2024-08-06", messages, maxTokens: 400 });',
        'const interAgent = { from: "a", to: "b", hmac: sig };',
        'while (true) { if (signal.aborted) break; }',
      ].join('\n'),
    );
    const edgeAi = runAi({ root: aiTmp, checks: [] });
    assert.deepEqual(
      edgeAi.findings.map((f) => `${f.id}:${f.file}:${f.line}`),
      [
        'LLM10-SQL-001:direct-and-sql.js:2',
        'LLM03-TOOL-001:guarded.ts:1',
        'LLM01-DIRECT-001:direct-and-sql.js:1',
      ],
    );
  } finally {
    fs.rmSync(aiTmp, { recursive: true, force: true });
  }

  const aiScopedTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-scoped-npx-'));
  try {
    fs.writeFileSync(
      path.join(aiScopedTmp, 'unpinned-scoped.ts'),
      'const mcp = { command: "npx", args: ["-y", "@scope/pkg"] };\n',
    );
    fs.writeFileSync(
      path.join(aiScopedTmp, 'pinned-scoped.ts'),
      'const mcp = { command: "npx", args: ["-y", "@scope/pkg@1.0.0"] };\n',
    );
    const scopedAi = runAi({ root: aiScopedTmp, checks: ['asi04'] });
    assert.deepEqual(
      scopedAi.findings.map((f) => `${f.id}:${f.file}:${f.line}`),
      ['ASI04-NPX-001:unpinned-scoped.ts:1'],
    );
  } finally {
    fs.rmSync(aiScopedTmp, { recursive: true, force: true });
  }

  const aiCliClean = spawnSync(process.execPath, [
    'skills/security-and-hardening/scripts/run-security-checks.mjs',
    '--path', path.join(here, 'fixtures', 'ai', 'clean'),
    '--groups', 'ai', '--format', 'json',
  ], { encoding: 'utf8' });
  assert.equal(aiCliClean.status, 0);
  const aiCliJson = JSON.parse(aiCliClean.stdout);
  assert.deepEqual(aiCliJson.findings, []);
  assert.deepEqual(aiCliJson.manual, ['llm07', 'asi09']);

  console.log('ai: ok');
}

{
  assert.deepEqual(PASSWORD.checks, ['storage','policy','reset','throttle','mfa','enumeration','defaults','session']);
  const pVuln = runPassword({ root: path.join(here, 'fixtures', 'password', 'vulnerable'), checks: [] });
  const pIds = new Set(pVuln.findings.map((f) => f.id));
  for (const id of [
    'PWD-BCRYPT-001','PWD-MINLEN-001','PWD-MAXLEN-001','PWD-COMPOSITION-001',
    'PWD-RESET-RANDOM-001','PWD-RESET-BYTES-001','PWD-RESET-TTL-001','PWD-MFA-001',
    'PWD-DEFAULT-001','PWD-SESSION-001',
  ]) {
    assert.equal(pIds.has(id), true, `password vulnerable missing ${id}`);
  }
  const pClean = runPassword({ root: path.join(here, 'fixtures', 'password', 'clean'), checks: [] });
  assert.deepEqual(pClean.findings, []);
  assert.deepEqual(pClean.manual, ['throttle', 'enumeration']);

  // Additional edge coverage: PWD-ARGON-001, PWD-PBKDF2-001, TTL boundaries, and CLI group run
  const pwdTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pwd-edge-'));
  try {
    fs.writeFileSync(
      path.join(pwdTmp, 'kdf-and-ttl.ts'),
      [
        'const h1 = await argon2.hash(pw, { memoryCost: 4096, timeCost: 3 });',
        "const h2 = crypto.pbkdf2Sync(pw, salt, 100000, 64, 'sha512');",
        "const okTtl = { expiresIn: '1h' };",
        "const badTtl = { expiresIn: '61m' };",
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(pwdTmp, 'clean-kdf.ts'),
      [
        'const h1 = await argon2.hash(pw, { memoryCost: 19456, timeCost: 2 });',
        "const h2 = crypto.pbkdf2Sync(pw, salt, 600000, 64, 'sha512');",
        'const h3 = await argon2.hash(pw, { m: 19456, t: 1 });',
        "res.cookie('sid', await issueSession(user), { httpOnly: true, secure: true });",
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(pwdTmp, 'cookie-nested.js'),
      "res.cookie('sid', await issueSession(user), { secure: true });\n",
    );
    const edgePwd = runPassword({ options: { root: pwdTmp }, checks: ['storage', 'reset', 'session', 'throttle'] });
    assert.deepEqual(edgePwd.checks, ['storage', 'reset', 'session', 'throttle']);
    assert.deepEqual(edgePwd.manual, ['throttle']);
    assert.deepEqual(
      edgePwd.findings.map((f) => `${f.id}:${f.file}:${f.line}`),
      [
        'PWD-ARGON-001:clean-kdf.ts:3',
        'PWD-ARGON-001:kdf-and-ttl.ts:1',
        'PWD-PBKDF2-001:kdf-and-ttl.ts:2',
        'PWD-SESSION-001:cookie-nested.js:1',
        'PWD-RESET-TTL-001:kdf-and-ttl.ts:4',
      ],
    );
  } finally {
    fs.rmSync(pwdTmp, { recursive: true, force: true });
  }

  const pwdCliVuln = spawnSync(process.execPath, [
    'skills/security-and-hardening/scripts/run-security-checks.mjs',
    '--path', path.join(here, 'fixtures', 'password', 'vulnerable'),
    '--groups', 'password', '--format', 'json',
  ], { encoding: 'utf8' });
  assert.equal(pwdCliVuln.status, 0);
  const pwdCliJson = JSON.parse(pwdCliVuln.stdout);
  assert.equal(pwdCliJson.findings.length, 10);
  assert.deepEqual(pwdCliJson.manual, ['throttle', 'enumeration']);

  console.log('password: ok');
}

{
  assert.deepEqual(CREDENTIALS.checks, ['secrets','keys','logging','hashing']);
  const cVuln = runCredentials({ root: path.join(here, 'fixtures', 'credentials', 'vulnerable'), checks: [] });
  const cIds = new Set(cVuln.findings.map((f) => f.id));
  for (const id of [
    'SEC-KEY-001','SEC-ASSIGN-001','SEC-PUBLIC-001','KEY-PEM-001','KEY-MODE-001',
    'KEY-RSA-001','LOG-SECRET-001','LOG-BODY-001','HASH-MD5-001','HASH-COMPARE-001',
    'HASH-ECB-001','HASH-IV-001',
  ]) {
    assert.equal(cIds.has(id), true, `credentials vulnerable missing ${id}`);
  }
  const serializedFindings = JSON.stringify(cVuln.findings);
  assert.equal(serializedFindings.includes('AKIAIOSFODNN7EXAMPLE'), false, 'raw AWS key must not appear in findings');
  assert.equal(serializedFindings.includes('sk_demo_4eC39HqLyjWDarjtT1zdp7dc'), false, 'raw apiKey must not appear in findings');
  const secKeyFinding = cVuln.findings.find((f) => f.id === 'SEC-KEY-001');
  const secAssignFinding = cVuln.findings.find((f) => f.id === 'SEC-ASSIGN-001');
  assert.equal(secKeyFinding?.evidence, 'AKIA…MPLE');
  assert.match(secAssignFinding?.evidence ?? '', /sk_d…p7dc/);

  const cClean = runCredentials({ root: path.join(here, 'fixtures', 'credentials', 'clean'), checks: [] });
  assert.deepEqual(cClean.findings, []);
  assert.deepEqual(cClean.manual, []);

  // Additional edge coverage: SEC-EXAMPLE-001 (.env.example), RSA/compare boundaries, and CLI group run
  const credTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-edge-'));
  try {
    fs.writeFileSync(
      path.join(credTmp, '.env.example'),
      [
        '# Comment line',
        'PLACEHOLDER_A=your_api_key_here',
        'PLACEHOLDER_B=changeme_secret_123',
        'PLACEHOLDER_C=xxx_placeholder_value',
        'PLACEHOLDER_D=placeholder_value_123',
        'PLACEHOLDER_E=<insert-secret-here>',
        'SHORT_VAL=abc123',
        'STRIPE_SECRET=sk_demo_4eC39HqLyjWDarjtT1zdp7dc',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(credTmp, 'boundary.ts'),
      [
        'const strongKey = { modulusLength: 2048 };',
        'const lenCheck = actual.length === expected.length;',
        'const badCompare = signature === expected;',
      ].join('\n'),
    );
    const credEdge = runCredentials({ options: { root: credTmp }, checks: [] });
    assert.deepEqual(
      credEdge.findings.map((f) => `${f.id}:${f.file}:${f.line}`),
      ['SEC-EXAMPLE-001:.env.example:8', 'HASH-COMPARE-001:boundary.ts:3'],
    );
    assert.equal(credEdge.findings[0].evidence, 'STRIPE_SECRET=sk_d…p7dc');
    assert.equal(JSON.stringify(credEdge.findings).includes('sk_demo_4eC39HqLyjWDarjtT1zdp7dc'), false);
  } finally {
    fs.rmSync(credTmp, { recursive: true, force: true });
  }

  const sensitiveTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-sensitive-'));
  try {
    fs.writeFileSync(path.join(sensitiveTmp, '.env'), 'SECRET=supersecretvalue12345\n');
    const sensResult = runCredentials({ root: sensitiveTmp, checks: [] });
    assert.deepEqual(sensResult.sensitiveFiles, ['.env']);
    assert.equal(sensResult.findings.length, 1);
    assert.equal(sensResult.findings[0].id, 'SEC-SENSITIVE-001');
    assert.equal(sensResult.findings[0].check, 'secrets');
    assert.equal(sensResult.findings[0].category, 'SEC');
    assert.equal(sensResult.findings[0].severity, 'high');
    assert.equal(sensResult.findings[0].file, '.env');
    assert.equal(sensResult.findings[0].line, 0);
    assert.equal(sensResult.findings[0].evidence, '.env');
    assert.equal(JSON.stringify(sensResult).includes('supersecretvalue12345'), false);

    const sensCli = spawnSync(process.execPath, [
      'skills/security-and-hardening/scripts/run-security-checks.mjs',
      '--path', sensitiveTmp,
      '--groups', 'credentials', '--format', 'json',
    ], { encoding: 'utf8' });
    assert.equal(sensCli.status, 0);
    const sensCliJson = JSON.parse(sensCli.stdout);
    assert.deepEqual(sensCliJson.sensitiveFiles, ['.env']);
    assert.equal(sensCliJson.findings.length, 1);
    assert.equal(sensCliJson.findings[0].id, 'SEC-SENSITIVE-001');
    assert.equal(sensCliJson.findings[0].file, '.env');
    assert.equal(sensCliJson.findings[0].evidence, '.env');
    assert.equal(sensCli.stdout.includes('supersecretvalue12345'), false);

    // Check gating for keys vs secrets on sensitive files
    fs.writeFileSync(path.join(sensitiveTmp, 'server.pem'), '-----BEGIN PRIVATE KEY-----\n');
    const keysOnly = runCredentials({ root: sensitiveTmp, checks: ['keys'] });
    assert.deepEqual(keysOnly.sensitiveFiles, ['.env', 'server.pem']);
    assert.deepEqual(keysOnly.findings.map((f) => `${f.id}:${f.check}:${f.category}:${f.file}`), [
      'SEC-SENSITIVE-001:keys:KEY:server.pem',
    ]);
    const secretsOnly = runCredentials({ root: sensitiveTmp, checks: ['secrets'] });
    assert.deepEqual(secretsOnly.findings.map((f) => `${f.id}:${f.check}:${f.category}:${f.file}`), [
      'SEC-SENSITIVE-001:secrets:SEC:.env',
    ]);
  } finally {
    fs.rmSync(sensitiveTmp, { recursive: true, force: true });
  }

  const credCliVuln = spawnSync(process.execPath, [
    'skills/security-and-hardening/scripts/run-security-checks.mjs',
    '--path', path.join(here, 'fixtures', 'credentials', 'vulnerable'),
    '--groups', 'credentials', '--format', 'json',
  ], { encoding: 'utf8' });
  assert.equal(credCliVuln.status, 0);
  const credCliJson = JSON.parse(credCliVuln.stdout);
  assert.equal(credCliJson.findings.length, 12);
  assert.equal(credCliJson.findings.some((f) => JSON.stringify(f).includes('AKIAIOSFODNN7EXAMPLE')), false);

  console.log('credentials: ok');
}

{
  assert.deepEqual(DEVSECOPS.checks, ['ci','container','iac','supply-chain','nhi']);
  const dVuln = runDevsecops({ root: path.join(here, 'fixtures', 'devsecops', 'vulnerable'), checks: [] });
  const dIds = new Set(dVuln.findings.map((f) => f.id));
  for (const id of [
    'CICD-PRT-001','CICD-PIN-001','CICD-INSTALL-001','CICD-CURL-001','CICD-LOCK-001',
    'CICD-LATEST-001','CICD-ROOT-001','IAC-OPEN-001','IAC-ACL-001','NHI-OWNER-001',
  ]) {
    assert.equal(dIds.has(id), true, `devsecops vulnerable missing ${id}`);
  }
  const dClean = runDevsecops({ root: path.join(here, 'fixtures', 'devsecops', 'clean'), checks: [] });
  assert.deepEqual(dClean.findings, []);
  assert.deepEqual(dClean.manual, []);

  // Additional edge coverage: missing USER in Dockerfile, Action: "*" wildcard, lockfile check gating, and CLI run
  const devsecTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devsecops-edge-'));
  try {
    fs.writeFileSync(path.join(devsecTmp, 'Dockerfile'), 'FROM node:22-slim\nCOPY . .\n');
    fs.writeFileSync(path.join(devsecTmp, 'iam.yaml'), 'Statement:\n  - Action: "*"\n');
    fs.writeFileSync(path.join(devsecTmp, 'package.json'), '{"name":"edge"}');
    fs.writeFileSync(path.join(devsecTmp, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');

    const edgeDevsec = runDevsecops({ options: { root: devsecTmp }, checks: [] });
    assert.deepEqual(
      edgeDevsec.findings.map((f) => `${f.id}:${f.file}:${f.line}`),
      ['NHI-OWNER-001:iam.yaml:2', 'CICD-ROOT-001:Dockerfile:1'],
    );

    fs.rmSync(path.join(devsecTmp, 'pnpm-lock.yaml'));
    const noSupplyChain = runDevsecops({ root: devsecTmp, checks: ['ci'] });
    assert.deepEqual(noSupplyChain.findings, []);

    const supplyChainOnly = runDevsecops({ root: devsecTmp, checks: ['supply-chain'] });
    assert.deepEqual(supplyChainOnly.findings.map((f) => f.id), ['CICD-LOCK-001']);
  } finally {
    fs.rmSync(devsecTmp, { recursive: true, force: true });
  }

  const devsecCliVuln = spawnSync(process.execPath, [
    'skills/security-and-hardening/scripts/run-security-checks.mjs',
    '--path', path.join(here, 'fixtures', 'devsecops', 'vulnerable'),
    '--groups', 'devsecops', '--format', 'json',
  ], { encoding: 'utf8' });
  assert.equal(devsecCliVuln.status, 0);
  const devsecCliJson = JSON.parse(devsecCliVuln.stdout);
  assert.equal(devsecCliJson.findings.length, 10);

  console.log('devsecops: ok');
}

const legacy = spawnSync(process.execPath, [
  'skills/security-and-hardening/scripts/security-smoke-scan.mjs',
  '--path', path.join(here, 'fixtures', 'owasp', 'vulnerable'),
  '--json', '--fail-on', 'high',
], { encoding: 'utf8' });
assert.equal(legacy.status, 1);
const legacyPayload = JSON.parse(legacy.stdout);
assert.equal(Array.isArray(legacyPayload.findings), true);
assert.equal(legacyPayload.findings.some((f) => f.rule === 'A05-SQL-001'), true);
assert.equal(Object.hasOwn(legacyPayload.findings[0], 'categoryTitle'), false);
console.log('legacy wrapper: ok');
