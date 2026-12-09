#!/usr/bin/env node
/**
 * Legacy-compatible CLI wrapper over owasp, credentials, and devsecops scanners.
 * Preserves --path, --json, --fail-on, --help and { rule, severity, file, line, message } findings.
 * @module security-smoke-scan
 */

import fs from 'node:fs';
import path from 'node:path';
import { SEVERITY_ORDER, shouldFail } from './lib/scan-core.mjs';
import { run as runOwasp } from './owasp/scan.mjs';
import { run as runCredentials } from './credentials/scan.mjs';
import { run as runDevsecops } from './devsecops/scan.mjs';

function parseArgs(argv) {
  const options = { root: '.', json: false, failOn: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--path') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --path');
      }
      options.root = argv[++i];
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--fail-on') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --fail-on');
      }
      options.failOn = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.help && options.failOn !== null && !Object.hasOwn(SEVERITY_ORDER, options.failOn)) {
    throw new Error('--fail-on must be one of: low, medium, high');
  }
  return options;
}

function printHelp() {
  console.log(`security-smoke-scan

Usage:
  node security-smoke-scan.mjs --path . [--fail-on high] [--json]

Options:
  --path DIR       Directory to scan. Defaults to current directory.
  --fail-on LEVEL Exit with code 1 when findings at LEVEL or above exist.
  --json          Emit JSON instead of text.
  --help          Show this help.
`);
}

function toLegacyFinding(finding) {
  return {
    rule: finding.id,
    severity: finding.severity,
    file: finding.file,
    line: finding.line,
    message: finding.message,
  };
}

function runLegacyScan(root) {
  const groups = [runOwasp, runCredentials, runDevsecops];
  const findings = [];
  for (const run of groups) {
    const result = run({ root, checks: [], options: { readSensitive: false } });
    for (const finding of result.findings) {
      findings.push(toLegacyFinding(finding));
    }
  }
  return findings.sort((a, b) => {
    const severity = (SEVERITY_ORDER[b.severity] ?? -1) - (SEVERITY_ORDER[a.severity] ?? -1);
    if (severity !== 0) return severity;
    return `${a.file ?? ''}:${a.line ?? 0}`.localeCompare(`${b.file ?? ''}:${b.line ?? 0}`);
  });
}

function printText(findings) {
  if (findings.length === 0) {
    console.log('No smoke-scan findings.');
    return;
  }
  for (const finding of findings) {
    console.log(`${finding.severity.toUpperCase()} ${finding.rule} ${finding.file}:${finding.line}`);
    console.log(`  ${finding.message}`);
  }
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    process.exitCode = 0;
  } else {
    const root = path.resolve(options.root);
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      throw new Error(`Path is not a directory: ${root}`);
    }
    const findings = runLegacyScan(root);
    if (options.json) {
      console.log(JSON.stringify({ findings }, null, 2));
    } else {
      printText(findings);
    }
    process.exitCode = shouldFail(findings, options.failOn) ? 1 : 0;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
