#!/usr/bin/env node
/**
 * Unified CLI orchestrator for running security scanner groups and formatting results.
 * @module run-security-checks
 */

import fs from 'node:fs';
import path from 'node:path';
import { CHECKS_BY_GROUP, GROUPS } from './groups.mjs';
import {
  SCHEMA_VERSION,
  SEVERITY_ORDER,
  UsageError,
  formatJson,
  formatMarkdown,
  formatText,
  parseCommonArgs,
  shouldFail,
  summarize,
} from './lib/scan-core.mjs';

const FORMATTERS = Object.freeze({
  text: formatText,
  json: formatJson,
  markdown: formatMarkdown,
});

function printHelp() {
  const groupLines = GROUPS.map((entry) => {
    const tag = entry.GROUP.network ? ' (network, requires --url)' : '';
    return `  ${entry.GROUP.name}${tag}: ${entry.GROUP.checks.join(', ')}`;
  }).join('\n');

  console.log(`run-security-checks

Usage:
  node run-security-checks.mjs [options]

Options:
  --path DIR             Root directory to scan (default: .)
  --groups LIST          Comma-separated group names to run
  --checks LIST          Comma-separated check names within selected groups
  --fail-on LEVEL        Exit 1 if findings at LEVEL or above exist (low|medium|high|none)
  --format FMT           Output format: text, json, markdown (default: text)
  --out FILE             Write formatted output to FILE instead of stdout
  --read-sensitive       Allow reading sensitive files such as .env or keys
  --url URL              Target URL for network probe groups
  --i-own-this-target    Allow probing non-loopback URLs
  --help, -h             Show this help message

Groups:
${groupLines}
`);
}

async function runSelectedGroups(options) {
  const selectedSet = new Set(options.groups);
  const selectedGroups = GROUPS.filter((entry) => selectedSet.has(entry.GROUP.name));

  for (const entry of selectedGroups) {
    if (entry.GROUP.network && !options.url) {
      throw new UsageError(`group "${entry.GROUP.name}" requires --url`);
    }
  }

  const findings = [];
  const manual = [];
  const executedChecks = [];
  const sensitiveFilesSet = new Set();

  for (const entry of selectedGroups) {
    const groupChecks = options.checks.length > 0
      ? options.checks.filter((check) => entry.GROUP.checks.includes(check))
      : [];
    if (options.checks.length > 0 && groupChecks.length === 0) {
      continue;
    }

    const groupResult = await entry.run({
      options,
      checks: groupChecks,
    });

    if (Array.isArray(groupResult?.checks)) {
      for (const check of groupResult.checks) {
        if (!executedChecks.includes(check)) {
          executedChecks.push(check);
        }
      }
    }
    if (Array.isArray(groupResult?.manual)) {
      manual.push(...groupResult.manual);
    }
    if (Array.isArray(groupResult?.sensitiveFiles)) {
      for (const file of groupResult.sensitiveFiles) {
        sensitiveFilesSet.add(file);
      }
    }
    if (Array.isArray(groupResult?.findings)) {
      findings.push(...groupResult.findings);
    }
  }

  findings.sort((a, b) => (SEVERITY_ORDER[b.severity] ?? -1) - (SEVERITY_ORDER[a.severity] ?? -1));

  return {
    schemaVersion: SCHEMA_VERSION,
    group: 'all',
    target: options.root,
    checks: executedChecks,
    manual,
    sensitiveFiles: [...sensitiveFilesSet].sort(),
    findings,
    summary: summarize(findings),
  };
}

function writeOutput(formatted, outPath) {
  if (outPath) {
    const resolvedOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, `${formatted}\n`, 'utf8');
    return;
  }
  console.log(formatted);
}

async function main() {
  const options = parseCommonArgs(process.argv.slice(2), {
    validChecksByGroup: CHECKS_BY_GROUP,
    validGroups: GROUPS.map((entry) => entry.GROUP.name),
    defaultGroups: GROUPS.filter((entry) => !entry.GROUP.network).map((entry) => entry.GROUP.name),
    validFormats: Object.keys(FORMATTERS),
  });

  if (options.help) {
    printHelp();
    return;
  }

  const result = await runSelectedGroups(options);
  const formatted = FORMATTERS[options.format](result);
  writeOutput(formatted, options.out);
  process.exitCode = shouldFail(result.findings, options.failOn) ? 1 : 0;
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
