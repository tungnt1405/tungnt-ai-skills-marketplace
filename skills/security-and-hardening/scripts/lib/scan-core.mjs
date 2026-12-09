/**
 * Core constants, category taxonomy, file walker, rule matcher, group runner, and formatters for security scanners.
 * @module scan-core
 */

import fs from 'node:fs';
import path from 'node:path';

/** Current JSON output schema version emitted by security scanners. */
export const SCHEMA_VERSION = 1;

/** Numeric ordering of finding severities from lowest to highest. */
export const SEVERITY_ORDER = Object.freeze({
  low: 0,
  medium: 1,
  high: 2,
});

/** Frozen map of OWASP and security domain category codes to human-readable titles. */
export const CATEGORY_TITLES = Object.freeze({
  A01: 'Broken Access Control',
  A02: 'Security Misconfiguration',
  A03: 'Software Supply Chain Failures',
  A04: 'Cryptographic Failures',
  A05: 'Injection',
  A06: 'Insecure Design',
  A07: 'Authentication Failures',
  A08: 'Software or Data Integrity Failures',
  A09: 'Security Logging and Alerting Failures',
  A10: 'Mishandling of Exceptional Conditions',
  LLM01: 'Prompt Injection',
  LLM02: 'Sensitive Information Disclosure',
  LLM03: 'Excessive Agency',
  LLM04: 'Supply Chain',
  LLM05: 'Data and Model Poisoning',
  LLM06: 'Unbounded Consumption',
  LLM07: 'Misinformation',
  LLM08: 'Hidden Context Exposure',
  LLM09: 'Vector and Embedding Weaknesses',
  LLM10: 'Improper Output Handling',
  ASI01: 'Agent Goal Hijack',
  ASI02: 'Tool Misuse and Exploitation',
  ASI03: 'Identity and Privilege Abuse',
  ASI04: 'Agentic Supply Chain Vulnerabilities',
  ASI05: 'Unexpected Code Execution',
  ASI06: 'Memory and Context Poisoning',
  ASI07: 'Insecure Inter-Agent Communication',
  ASI08: 'Cascading Failures',
  ASI09: 'Human-Agent Trust Exploitation',
  ASI10: 'Rogue Agents',
  API1: 'Broken Object Level Authorization',
  API2: 'Broken Authentication',
  API3: 'Broken Object Property Level Authorization',
  API4: 'Unrestricted Resource Consumption',
  API5: 'Broken Function Level Authorization',
  API6: 'Unrestricted Access to Sensitive Business Flows',
  API7: 'Server Side Request Forgery',
  API8: 'Security Misconfiguration',
  API9: 'Improper Inventory Management',
  API10: 'Unsafe Consumption of APIs',
  PWD: 'Password and Authentication',
  SEC: 'Secrets and Credentials',
  KEY: 'Keys and Key Management',
  LOG: 'Logging and Alerting',
  HASH: 'Hashing MAC and Randomness',
  CICD: 'CI/CD Pipeline',
  IAC: 'Infrastructure as Code',
  NHI: 'Non-Human Identity',
  CORS: 'Cross-Origin Resource Sharing',
  HDR: 'Security Headers',
});

const SENSITIVE_PATH_PATTERNS = [
  /(^|\/)\.env(\.|$)/,
  /\.pem$/,
  /(^|\/)secrets\.json$/,
  /(^|\/)\.ssh\/id_/,
  /(^|\/)\.claude(\/|$)/,
];

/**
 * Compute the 1-based line number for a character offset in text.
 * @param {string} content
 * @param {number} index
 * @returns {number}
 */
export function lineAt(content, index) {
  return content.slice(0, index).split(/\r?\n/).length;
}

/**
 * Redact a secret value, keeping up to four leading and trailing characters for long values.
 * @param {string} value
 * @returns {string}
 */
export function maskSecret(value) {
  if (value.length <= 8) {
    return '*'.repeat(value.length);
  }
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

/**
 * Check whether a relative path refers to a sensitive file or directory.
 * @param {string} relPath
 * @returns {boolean}
 */
export function isSensitivePath(relPath) {
  const normalized = relPath.replaceAll('\\', '/');
  if (/(^|\/)\.env\.example$/.test(normalized)) {
    return false;
  }
  return SENSITIVE_PATH_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * Build a finding record enriched with its resolved categoryTitle.
 * @param {Record<string, unknown> & { category: string }} parts
 * @returns {Record<string, unknown> & { category: string, categoryTitle: string }}
 */
export function makeFinding(parts) {
  const categoryTitle = Object.hasOwn(CATEGORY_TITLES, parts.category)
    ? CATEGORY_TITLES[parts.category]
    : parts.category;
  return {
    ...parts,
    categoryTitle,
  };
}

const DEFAULT_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  'vendor',
]);

/**
 * Recursively collect scannable files under root.
 * Skips configured directories and `.min.` files; protects sensitive paths when includeSensitive is false.
 * @param {string} root
 * @param {{ extensions?: Iterable<string>, skipDirs?: Iterable<string>, includeSensitive?: boolean }} [opts]
 * @returns {Array<{ abs: string, rel: string, content: string, sensitive?: boolean }>}
 */
export function collectFiles(root, opts = {}) {
  const {
    extensions = [],
    skipDirs = DEFAULT_SKIP_DIRS,
    includeSensitive = false,
  } = opts;
  const resolvedRoot = path.resolve(root);
  const extSet = extensions instanceof Set ? extensions : new Set(extensions);
  const skipSet = skipDirs instanceof Set ? skipDirs : new Set(skipDirs);
  const collected = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skipSet.has(entry.name)) {
          walk(path.join(dir, entry.name));
        }
        continue;
      }
      if (!entry.isFile()) continue;
      const abs = path.join(dir, entry.name);
      const rel = path.relative(resolvedRoot, abs).split(path.sep).join('/');
      if (!includeSensitive && isSensitivePath(rel)) {
        collected.push({ abs, rel, content: '', sensitive: true });
        continue;
      }
      if (entry.name.includes('.min.')) continue;
      if (entry.name !== 'Dockerfile' && !extSet.has(entry.name) && !extSet.has(path.extname(entry.name))) {
        continue;
      }
      const content = fs.readFileSync(abs, 'utf8');
      collected.push({ abs, rel, content });
    }
  }

  walk(resolvedRoot);
  collected.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return collected;
}

/**
 * Execute a rule against file content using rule.detect or rule.pattern.
 * @param {{ detect?: (content: string, file?: { abs: string, rel: string, content: string }) => unknown, pattern?: RegExp }} rule
 * @param {string} content
 * @param {{ abs: string, rel: string, content: string }} [file]
 * @returns {{ index: number, evidence: string } | null}
 */
export function matchRule(rule, content, file) {
  if (typeof rule.detect === 'function') {
    const hit = rule.detect(content, file);
    if (!hit) return null;
    if (typeof hit === 'string') {
      const idx = content.indexOf(hit);
      return { index: idx >= 0 ? idx : 0, evidence: hit.slice(0, 120) };
    }
    const index = typeof hit.index === 'number' ? hit.index : 0;
    const rawEvidence = hit.evidence ?? hit[0] ?? '';
    return { index, evidence: String(rawEvidence).slice(0, 120) };
  }
  if (!rule.pattern) return null;
  if (rule.pattern.global || rule.pattern.sticky) {
    rule.pattern.lastIndex = 0;
  }
  const match = rule.pattern.exec(content);
  if (!match) return null;
  return {
    index: match.index,
    evidence: match[0].trim().slice(0, 120),
  };
}

/**
 * Summarize findings by total count, severity, and category.
 * @param {Array<{ severity: string, category?: string }>} findings
 * @returns {{ total: number, bySeverity: { low: number, medium: number, high: number }, byCategory: Record<string, number> }}
 */
export function summarize(findings) {
  const bySeverity = { low: 0, medium: 0, high: 0 };
  const byCategory = {};
  for (const finding of findings) {
    if (Object.hasOwn(bySeverity, finding.severity)) {
      bySeverity[finding.severity] += 1;
    }
    if (finding.category) {
      byCategory[finding.category] = Object.hasOwn(byCategory, finding.category)
        ? byCategory[finding.category] + 1
        : 1;
    }
  }
  return {
    total: findings.length,
    bySeverity,
    byCategory,
  };
}

/**
 * Run a scanner group specification against a target root directory.
 * @param {{
 *   group: string,
 *   root: string,
 *   checks?: string[],
 *   rules?: Array<Record<string, unknown>>,
 *   manual?: Array<string | Record<string, unknown>>,
 *   repoChecks?: Array<(ctx: { root: string, files: Array<unknown>, checks: string[] }) => unknown>,
 *   extensions?: Iterable<string>,
 *   skipDirs?: Iterable<string>,
 *   includeSensitive?: boolean,
 * }} spec
 */
export function runGroup(spec) {
  const checks = [...(spec.checks ?? [])];
  const checkSet = new Set(checks);
  const activeRules = (spec.rules ?? []).filter((rule) => checkSet.has(rule.check));
  const files = collectFiles(spec.root, {
    extensions: spec.extensions,
    skipDirs: spec.skipDirs,
    includeSensitive: spec.includeSensitive,
  });

  const findings = [];
  for (const file of files) {
    if (file.sensitive) continue;
    for (const rule of activeRules) {
      const hit = matchRule(rule, file.content, file);
      if (!hit) continue;
      findings.push(makeFinding({
        id: rule.id,
        group: spec.group,
        check: rule.check,
        category: rule.category,
        severity: rule.severity,
        file: file.rel,
        line: lineAt(file.content, hit.index),
        message: rule.message,
        fix: rule.fix,
        evidence: hit.evidence,
      }));
    }
  }

  for (const repoCheck of spec.repoChecks ?? []) {
    const items = repoCheck({ root: spec.root, files, checks });
    if (!items) continue;
    const list = Array.isArray(items) ? items : [items];
    for (const item of list) {
      if (!item) continue;
      if (item.check && !checkSet.has(item.check)) continue;
      findings.push(makeFinding({
        group: spec.group,
        ...item,
      }));
    }
  }

  findings.sort((a, b) => {
    const sevDiff = (SEVERITY_ORDER[b.severity] ?? -1) - (SEVERITY_ORDER[a.severity] ?? -1);
    if (sevDiff !== 0) return sevDiff;
    const aFile = a.file ?? '';
    const bFile = b.file ?? '';
    const fileDiff = aFile < bFile ? -1 : aFile > bFile ? 1 : 0;
    if (fileDiff !== 0) return fileDiff;
    return (a.line ?? 0) - (b.line ?? 0);
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    group: spec.group,
    target: spec.root,
    checks,
    manual: (spec.manual ?? []).filter((item) => checkSet.has(typeof item === 'string' ? item : item?.check)),
    sensitiveFiles: files.filter((f) => f.sensitive).map((f) => f.rel),
    findings,
    summary: summarize(findings),
  };
}

function resolveLocation(finding) {
  const loc = finding.file ?? finding.url ?? '';
  if (!loc) return '';
  return finding.line ? `${loc}:${finding.line}` : loc;
}

function resolveCategoryTitle(finding) {
  if (finding.categoryTitle) return finding.categoryTitle;
  if (finding.category && Object.hasOwn(CATEGORY_TITLES, finding.category)) {
    return CATEGORY_TITLES[finding.category];
  }
  return finding.category ?? '';
}

function escapeMarkdownCell(value) {
  return String(value ?? '').replaceAll('|', '\\|').replace(/\r?\n+/g, ' ').trim();
}

/**
 * Format a scan result object as human-readable plain text.
 * @param {{ findings?: Array<Record<string, unknown>>, summary?: { total?: number, bySeverity?: Record<string, number> } }} result
 * @returns {string}
 */
export function formatText(result) {
  const findings = result?.findings ?? [];
  if (findings.length === 0) {
    return 'No findings.';
  }

  const lines = [];
  for (const finding of findings) {
    const severity = String(finding.severity ?? '').toUpperCase();
    const location = resolveLocation(finding);
    lines.push([severity, finding.id, location].filter(Boolean).join(' '));
    if (finding.message) {
      lines.push(`  ${finding.message}`);
    }
    if (finding.fix) {
      lines.push(`  Fix: ${finding.fix}`);
    }
    const categoryTitle = resolveCategoryTitle(finding);
    if (categoryTitle) {
      lines.push(`  Category: ${categoryTitle}`);
    }
  }

  const summary = result?.summary ?? summarize(findings);
  const bySeverity = summary.bySeverity ?? {};
  lines.push(
    `Total: ${summary.total ?? findings.length} (high: ${bySeverity.high ?? 0}, medium: ${bySeverity.medium ?? 0}, low: ${bySeverity.low ?? 0})`,
  );
  return lines.join('\n');
}

/**
 * Format a scan result object as a Markdown findings table.
 * @param {{ findings?: Array<Record<string, unknown>> }} result
 * @returns {string}
 */
export function formatMarkdown(result) {
  const findings = result?.findings ?? [];
  if (findings.length === 0) {
    return 'No findings.';
  }

  const rows = [
    '| Severity | Category | Location | Finding | Fix |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const finding of findings) {
    const severity = String(finding.severity ?? '').toUpperCase();
    const category = finding.category ?? '';
    const categoryTitle = resolveCategoryTitle(finding);
    const categoryLabel = category && categoryTitle && categoryTitle !== category
      ? `${category} ${categoryTitle}`
      : (category || categoryTitle);
    const location = resolveLocation(finding) || '-';
    rows.push(
      `| ${escapeMarkdownCell(severity)} | ${escapeMarkdownCell(categoryLabel)} | ${escapeMarkdownCell(location)} | ${escapeMarkdownCell(finding.message)} | ${escapeMarkdownCell(finding.fix)} |`,
    );
  }
  return rows.join('\n');
}

/**
 * Serialize a scan result object as pretty-printed JSON.
 * @param {unknown} result
 * @returns {string}
 */
export function formatJson(result) {
  return JSON.stringify(result, null, 2);
}

/**
 * Determine whether findings should trigger a failing exit status for the given threshold.
 * @param {Array<{ severity?: string }>} findings
 * @param {string | null | undefined} failOn
 * @returns {boolean}
 */
export function shouldFail(findings, failOn) {
  if (!failOn || failOn === 'none') return false;
  if (!Array.isArray(findings) || findings.length === 0) return false;
  if (!Object.hasOwn(SEVERITY_ORDER, failOn)) return false;
  const threshold = SEVERITY_ORDER[failOn];
  return findings.some(
    (finding) => Object.hasOwn(SEVERITY_ORDER, finding?.severity) && SEVERITY_ORDER[finding.severity] >= threshold,
  );
}

const VALID_FAIL_ON = new Set(['low', 'medium', 'high', 'none']);

const VALUE_FLAG_TARGETS = Object.freeze({
  '--path': 'root',
  '--fail-on': 'failOn',
  '--format': 'format',
  '--out': 'out',
  '--url': 'url',
});

const CSV_FLAG_TARGETS = Object.freeze({
  '--groups': 'groups',
  '--checks': 'checks',
});

/** Error thrown when CLI arguments fail syntax or allowlist validation. */
export class UsageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function splitCsvArg(value, flag) {
  const items = value.split(',').map((item) => item.trim()).filter(Boolean);
  if (items.length === 0) {
    throw new UsageError(`Missing value for ${flag}`);
  }
  return items;
}

function resolveAllowedChecks(groups, validChecks, validChecksByGroup) {
  if (!validChecksByGroup) {
    return new Set(validChecks ?? []);
  }
  const allowed = new Set();
  for (const group of groups) {
    const groupChecks = validChecksByGroup instanceof Map
      ? validChecksByGroup.get(group)
      : (Object.hasOwn(validChecksByGroup, group) ? validChecksByGroup[group] : undefined);
    if (!groupChecks) continue;
    for (const check of groupChecks) {
      allowed.add(check);
    }
  }
  return allowed;
}

/**
 * Parse common scanner CLI flags and validate values against allowed groups, checks, formats, and fail thresholds.
 * @param {string[]} argv
 * @param {{
 *   validChecks?: Iterable<string>,
 *   validChecksByGroup?: Record<string, Iterable<string>> | Map<string, Iterable<string>> | null,
 *   validGroups?: Iterable<string>,
 *   defaultGroups?: Iterable<string>,
 *   validFormats?: Iterable<string>,
 * }} [config]
 * @returns {{
 *   root: string,
 *   groups: string[],
 *   checks: string[],
 *   failOn: string | null,
 *   format: string,
 *   out: string | null,
 *   readSensitive: boolean,
 *   url: string | null,
 *   ownTarget: boolean,
 *   help: boolean,
 * }}
 */
export function parseCommonArgs(argv = [], config = {}) {
  const {
    validChecks = [],
    validChecksByGroup = null,
    validGroups = [],
    defaultGroups = [],
    validFormats = ['text', 'json', 'markdown'],
  } = config;

  const opts = {
    root: '.',
    groups: [...defaultGroups],
    checks: [],
    failOn: null,
    format: 'text',
    out: null,
    readSensitive: false,
    url: null,
    ownTarget: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') {
      opts.help = true;
      continue;
    }
    if (raw === '--read-sensitive') {
      opts.readSensitive = true;
      continue;
    }
    if (raw === '--i-own-this-target') {
      opts.ownTarget = true;
      continue;
    }

    const eqIdx = raw.indexOf('=');
    const flag = eqIdx > 0 ? raw.slice(0, eqIdx) : raw;
    const isValueFlag = Object.hasOwn(VALUE_FLAG_TARGETS, flag) || Object.hasOwn(CSV_FLAG_TARGETS, flag);
    if (!isValueFlag) {
      throw new UsageError(`Unknown ${raw.startsWith('-') ? 'flag' : 'argument'}: ${raw}`);
    }

    let value;
    if (eqIdx > 0) {
      value = raw.slice(eqIdx + 1);
      if (value === '') {
        throw new UsageError(`Missing value for ${flag}`);
      }
    } else {
      const next = argv[i + 1];
      if (i + 1 >= argv.length || next === undefined || next === '' || next === '-h' || next.startsWith('--')) {
        throw new UsageError(`Missing value for ${flag}`);
      }
      value = next;
      i += 1;
    }

    if (Object.hasOwn(VALUE_FLAG_TARGETS, flag)) {
      opts[VALUE_FLAG_TARGETS[flag]] = value;
    } else {
      opts[CSV_FLAG_TARGETS[flag]] = splitCsvArg(value, flag);
    }
  }

  if (opts.help) {
    return opts;
  }

  const validGroupSet = new Set(validGroups ?? []);
  for (const group of opts.groups) {
    if (!validGroupSet.has(group)) {
      throw new UsageError(`Unknown group: ${group}`);
    }
  }

  const allowedChecks = resolveAllowedChecks(opts.groups, validChecks, validChecksByGroup);
  for (const check of opts.checks) {
    if (!allowedChecks.has(check)) {
      throw new UsageError(`Unknown check: ${check}`);
    }
  }

  if (opts.failOn !== null && !VALID_FAIL_ON.has(opts.failOn)) {
    throw new UsageError(`Invalid --fail-on value: ${opts.failOn}`);
  }

  const validFormatSet = new Set(validFormats ?? []);
  if (!validFormatSet.has(opts.format)) {
    throw new UsageError(`Unknown format: ${opts.format}`);
  }

  return opts;
}
