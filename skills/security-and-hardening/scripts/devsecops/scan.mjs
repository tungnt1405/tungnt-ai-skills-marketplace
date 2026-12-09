/**
 * Static DevSecOps security checks for CI/CD, containers, IaC, supply chain, and non-human identities.
 * @module devsecops/scan
 */

import fs from 'node:fs';
import path from 'node:path';
import { runGroup } from '../lib/scan-core.mjs';

/** Group metadata exported for CLI orchestration and check discovery. */
export const GROUP = Object.freeze({
  name: 'devsecops',
  checks: Object.freeze(['ci', 'container', 'iac', 'supply-chain', 'nhi']),
  description: 'CI/CD pipelines, container builds, IaC templates, supply chain lockfiles, and non-human identities.',
  runWhen: 'Any CI workflow, Dockerfile, Terraform/IaC, dependency manifest, or IAM policy change.',
  network: false,
});

const EXTENSIONS = Object.freeze(['.yml', '.yaml', '.tf', '.json']);
const MANUAL = Object.freeze([]);
const LOCKFILES = Object.freeze(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb']);

const ACTION_USES_PATTERN = /uses:\s*([^\s@]+)@([^\s#]+)/g;
const SHA_40_PATTERN = /^[0-9a-f]{40}$/;
const DOCKER_FROM_PATTERN = /^\s*FROM\s/m;
const DOCKER_USER_ROOT_PATTERN = /^\s*USER\s+root\s*$/m;
const DOCKER_USER_ANY_PATTERN = /^\s*USER\s+/m;
const IAC_OPEN_CIDR_PATTERN = /0\.0\.0\.0\/0/;
const IAC_ADMIN_PORT_PATTERN = /(?:from_port|port)\s*=\s*(?:22|3389)\b/;

const RULES = Object.freeze([
  {
    id: 'CICD-PRT-001',
    check: 'ci',
    category: 'CICD',
    severity: 'high',
    pattern: /pull_request_target/,
    message: 'Workflow triggers on pull_request_target, exposing secrets and write tokens to untrusted PRs.',
    fix: 'Prefer pull_request with read-only permissions, or strictly isolate untrusted checkout from privileged steps.',
  },
  {
    id: 'CICD-PIN-001',
    check: 'ci',
    category: 'CICD',
    severity: 'medium',
    detect(content) {
      ACTION_USES_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(ACTION_USES_PATTERN)) {
        if (!SHA_40_PATTERN.test(match[2])) {
          return { index: match.index ?? 0, evidence: match[0] };
        }
      }
      return null;
    },
    message: 'GitHub Action reference is not pinned to a full 40-character commit SHA.',
    fix: 'Pin third-party actions to an immutable 40-character commit SHA with a version comment.',
  },
  {
    id: 'CICD-INSTALL-001',
    check: 'ci',
    category: 'CICD',
    severity: 'medium',
    pattern: /\bnpm\s+install\b/,
    message: 'CI workflow runs non-deterministic "npm install" instead of lockfile-enforced "npm ci".',
    fix: 'Replace "npm install" with "npm ci" so builds use exact locked dependency versions.',
  },
  {
    id: 'CICD-CURL-001',
    check: 'supply-chain',
    category: 'CICD',
    severity: 'high',
    pattern: /curl[^\n|]*\|\s*(?:sudo\s+)?(?:ba)?sh/,
    message: 'Remote script downloaded via curl and piped directly to a shell without integrity verification.',
    fix: 'Download versioned artifacts, verify checksums or signatures, or install from a pinned package registry.',
  },
  {
    id: 'CICD-LATEST-001',
    check: 'container',
    category: 'CICD',
    severity: 'medium',
    pattern: /^\s*FROM\s+\S+:latest\b/im,
    message: 'Container base image uses mutable ":latest" tag instead of a pinned version or digest.',
    fix: 'Pin the base image to an explicit version tag and/or immutable SHA-256 digest.',
  },
  {
    id: 'CICD-ROOT-001',
    check: 'container',
    category: 'CICD',
    severity: 'medium',
    detect(content, file) {
      if (path.posix.basename(file?.rel ?? '') !== 'Dockerfile') return null;
      const fromMatch = DOCKER_FROM_PATTERN.exec(content);
      if (!fromMatch) return null;
      const rootUserMatch = DOCKER_USER_ROOT_PATTERN.exec(content);
      if (rootUserMatch) {
        return { index: rootUserMatch.index, evidence: rootUserMatch[0].trim() };
      }
      if (!DOCKER_USER_ANY_PATTERN.test(content)) {
        return { index: fromMatch.index, evidence: fromMatch[0].trim() };
      }
      return null;
    },
    message: 'Container image runs as root (explicit USER root or missing USER directive).',
    fix: 'Switch to a dedicated non-root user via "USER <non-root>" before CMD/ENTRYPOINT.',
  },
  {
    id: 'IAC-OPEN-001',
    check: 'iac',
    category: 'IAC',
    severity: 'high',
    detect(content) {
      if (!IAC_OPEN_CIDR_PATTERN.test(content)) return null;
      const portMatch = IAC_ADMIN_PORT_PATTERN.exec(content);
      if (!portMatch) return null;
      return { index: portMatch.index, evidence: portMatch[0] };
    },
    message: 'Infrastructure configuration exposes administrative port (22 or 3389) to 0.0.0.0/0.',
    fix: 'Restrict ingress CIDR blocks to trusted corporate/VPN ranges or use bastion/SSM session access.',
  },
  {
    id: 'IAC-ACL-001',
    check: 'iac',
    category: 'IAC',
    severity: 'high',
    pattern: /acl\s*=\s*['"]public-(?:read|read-write)['"]/,
    message: 'Storage bucket ACL grants public-read or public-read-write access.',
    fix: 'Set bucket ACL to private and block public access unless intentionally serving public static assets.',
  },
  {
    id: 'NHI-OWNER-001',
    check: 'nhi',
    category: 'NHI',
    severity: 'high',
    pattern: /roles\/owner|Action\s*[:=]\s*['"]\*['"]/,
    message: 'Over-privileged IAM role (roles/owner) or wildcard Action ("*") granted to identity.',
    fix: 'Apply least-privilege IAM roles scoped to specific actions and resources.',
  },
]);

const REPO_CHECKS = Object.freeze([
  ({ root, checks }) => {
    if (!checks.includes('supply-chain')) return [];
    if (!fs.existsSync(path.join(root, 'package.json'))) return [];
    if (LOCKFILES.some((lockfile) => fs.existsSync(path.join(root, lockfile)))) return [];
    return [{
      id: 'CICD-LOCK-001',
      check: 'supply-chain',
      category: 'CICD',
      severity: 'medium',
      file: 'package.json',
      line: 1,
      message: 'package.json exists without a committed lockfile (package-lock.json, pnpm-lock.yaml, yarn.lock, or bun.lockb).',
      fix: 'Generate and commit a lockfile and enforce deterministic installs in CI.',
      evidence: 'package.json',
    }];
  },
]);

/**
 * Run DevSecOps static checks against a target directory.
 * @param {{ root?: string, checks?: string[], options?: { root?: string, readSensitive?: boolean } }} [spec]
 */
export function run({ root, checks, options } = {}) {
  const targetRoot = root ?? options?.root ?? '.';
  const activeChecks = checks?.length ? checks : [...GROUP.checks];
  return runGroup({
    group: GROUP.name,
    root: targetRoot,
    checks: activeChecks,
    rules: RULES,
    manual: MANUAL,
    repoChecks: REPO_CHECKS,
    extensions: EXTENSIONS,
    includeSensitive: Boolean(options?.readSensitive),
  });
}
