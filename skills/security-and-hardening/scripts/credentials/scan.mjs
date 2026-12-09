/**
 * Static credentials, keys, logging, and cryptography security checks.
 * @module credentials/scan
 */

import { maskSecret, runGroup } from '../lib/scan-core.mjs';

/** Group metadata exported for CLI orchestration and check discovery. */
export const GROUP = Object.freeze({
  name: 'credentials',
  checks: Object.freeze(['secrets', 'keys', 'logging', 'hashing']),
  description: 'Hardcoded secrets, private keys, sensitive logging, and weak cryptography checks.',
  runWhen: 'Any config, credential, key management, logging, or cryptographic code change.',
  network: false,
});

const EXTENSIONS = Object.freeze([
  '.js', '.ts', '.mjs', '.cjs', '.py', '.go', '.java', '.kt', '.php', '.rb',
  '.yml', '.yaml', '.toml', '.env.example',
]);

const MANUAL = Object.freeze([]);

const AWS_KEY_PATTERN = /AKIA[0-9A-Z]{16}/;
const SECRET_ASSIGN_PATTERN = /\b((?:api[_-]?key|secret|token|password|private[_-]?key|client[_-]?secret)\b\s*[:=]\s*)(['"])([^'"\n]{12,})\2/i;
const ENV_EXAMPLE_LINE_PATTERN = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*$/;
const ENV_PLACEHOLDER_PATTERN = /^(?:your|xxx|change|placeholder|<)/i;
const RSA_MODULUS_PATTERN = /modulusLength\s*:\s*(\d+)/g;
const HASH_COMPARE_PATTERN = /([\w.]+)\s*===?\s*([\w.]+)/g;
const HASH_VAR_HINT_PATTERN = /(?:digest|hash|mac|signature)/i;
const KEY_SENSITIVE_PATH_PATTERN = /(?:^|\/)\.ssh\/id_|\.pem$/;

const RULES = Object.freeze([
  {
    id: 'SEC-KEY-001',
    check: 'secrets',
    category: 'SEC',
    severity: 'high',
    detect(content) {
      const match = AWS_KEY_PATTERN.exec(content);
      if (!match) return null;
      return { index: match.index, evidence: maskSecret(match[0]) };
    },
    message: 'Hardcoded AWS access key ID detected in source.',
    fix: 'Revoke and rotate the exposed key, then load credentials from environment or secret manager.',
  },
  {
    id: 'SEC-ASSIGN-001',
    check: 'secrets',
    category: 'SEC',
    severity: 'high',
    detect(content) {
      const match = SECRET_ASSIGN_PATTERN.exec(content);
      if (!match) return null;
      return {
        index: match.index,
        evidence: `${match[1]}${match[2]}${maskSecret(match[3])}${match[2]}`,
      };
    },
    message: 'Hardcoded secret, token, password, or API key literal assigned in source.',
    fix: 'Move secrets out of source code into environment variables or a dedicated secrets manager.',
  },
  {
    id: 'SEC-PUBLIC-001',
    check: 'secrets',
    category: 'SEC',
    severity: 'high',
    pattern: /(?:NEXT_PUBLIC|VITE|REACT_APP)_[A-Z0-9_]*(?:SECRET|KEY|TOKEN|PASSWORD)/,
    message: 'Sensitive credential name uses a client-exposed public environment prefix.',
    fix: 'Keep secret environment variables server-side only without NEXT_PUBLIC_, VITE_, or REACT_APP_ prefixes.',
  },
  {
    id: 'SEC-EXAMPLE-001',
    check: 'secrets',
    category: 'SEC',
    severity: 'medium',
    detect(content, file) {
      if (!file?.rel?.endsWith('.env.example')) return null;
      let offset = 0;
      for (const rawLine of content.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (trimmed && !trimmed.startsWith('#')) {
          const match = ENV_EXAMPLE_LINE_PATTERN.exec(rawLine);
          if (match) {
            const key = match[1];
            const val = match[2].replace(/^(['"])(.*)\1$/, '$2');
            if (val.length >= 12 && !ENV_PLACEHOLDER_PATTERN.test(val)) {
              return { index: offset, evidence: `${key}=${maskSecret(val)}` };
            }
          }
        }
        offset += rawLine.length + (content[offset + rawLine.length] === '\r' ? 2 : 1);
      }
      return null;
    },
    message: 'Non-placeholder credential-like value found in .env.example template.',
    fix: 'Replace real values in .env.example with clearly synthetic placeholders such as <your-key>.',
  },
  {
    id: 'KEY-PEM-001',
    check: 'keys',
    category: 'KEY',
    severity: 'high',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
    message: 'PEM-encoded private key material embedded in repository file.',
    fix: 'Remove private keys from source control, rotate the keypair, and provision keys via secure runtime secrets.',
  },
  {
    id: 'KEY-MODE-001',
    check: 'keys',
    category: 'KEY',
    severity: 'medium',
    pattern: /chmod\s*\([^)]*0o?644/,
    message: 'World-readable file permission (0644) applied via chmod.',
    fix: 'Restrict sensitive key and credential file permissions to owner-only (0o600).',
  },
  {
    id: 'KEY-RSA-001',
    check: 'keys',
    category: 'KEY',
    severity: 'medium',
    detect(content) {
      RSA_MODULUS_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(RSA_MODULUS_PATTERN)) {
        if (Number(match[1]) < 2048) {
          return { index: match.index ?? 0, evidence: match[0] };
        }
      }
      return null;
    },
    message: 'RSA key modulusLength is below 2048 bits.',
    fix: 'Use at least 2048-bit RSA keys (3072+ for long-lived keys) or Ed25519/ECDSA P-256.',
  },
  {
    id: 'LOG-SECRET-001',
    check: 'logging',
    category: 'LOG',
    severity: 'high',
    pattern: /\b(?:console|logger)\.\w+\([^)]*\b(?:password|token|secret|apikey|authorization)\b/i,
    message: 'Log call references sensitive fields (password, token, secret, apiKey, or authorization).',
    fix: 'Redact or omit credentials, tokens, and authorization headers from application logs.',
  },
  {
    id: 'LOG-BODY-001',
    check: 'logging',
    category: 'LOG',
    severity: 'medium',
    pattern: /\b(?:console|logger)\.\w+\(\s*(?:req|request)\.body\s*\)/,
    message: 'Unfiltered request body logged directly, risking credential or PII disclosure.',
    fix: 'Log explicit allowlisted fields instead of raw request bodies.',
  },
  {
    id: 'HASH-MD5-001',
    check: 'hashing',
    category: 'HASH',
    severity: 'high',
    pattern: /createHash\(\s*['"](?:md5|sha1)['"]\s*\)/,
    message: 'Broken hash algorithm (MD5 or SHA-1) used via createHash().',
    fix: 'Use SHA-256 or SHA-512 for integrity digests, or Argon2id/scrypt/bcrypt for passwords.',
  },
  {
    id: 'HASH-COMPARE-001',
    check: 'hashing',
    category: 'HASH',
    severity: 'medium',
    detect(content) {
      HASH_COMPARE_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(HASH_COMPARE_PATTERN)) {
        const [, left, right] = match;
        if (left.includes('.length') || right.includes('.length')) continue;
        if (HASH_VAR_HINT_PATTERN.test(left) || HASH_VAR_HINT_PATTERN.test(right)) {
          return { index: match.index ?? 0, evidence: match[0] };
        }
      }
      return null;
    },
    message: 'Digest, hash, MAC, or signature compared with non-constant-time ==/=== operator.',
    fix: 'Compare cryptographic digests and signatures using crypto.timingSafeEqual() after checking buffer lengths.',
  },
  {
    id: 'HASH-ECB-001',
    check: 'hashing',
    category: 'HASH',
    severity: 'high',
    pattern: /aes-\d+-ecb/,
    message: 'Insecure AES-ECB block cipher mode leaks plaintext patterns.',
    fix: 'Use an authenticated encryption mode such as aes-256-gcm or chacha20-poly1305.',
  },
  {
    id: 'HASH-IV-001',
    check: 'hashing',
    category: 'HASH',
    severity: 'medium',
    pattern: /createCipheriv\([^)]*Buffer\.alloc\(\s*\d+\s*\)/,
    message: 'Static zero-filled IV/nonce passed to createCipheriv() via Buffer.alloc().',
    fix: 'Generate a fresh random IV/nonce per encryption operation with crypto.randomBytes().',
  },
]);

const REPO_CHECKS = Object.freeze([
  ({ files, checks }) => {
    const checkSecrets = checks.includes('secrets');
    const checkKeys = checks.includes('keys');
    if (!checkSecrets && !checkKeys) return [];

    const findings = [];
    for (const file of files) {
      if (!file?.sensitive) continue;
      const normalized = String(file.rel ?? '').replaceAll('\\', '/');
      const isKeyFile = KEY_SENSITIVE_PATH_PATTERN.test(normalized);
      if (isKeyFile && !checkKeys) continue;
      if (!isKeyFile && !checkSecrets) continue;

      findings.push({
        id: 'SEC-SENSITIVE-001',
        check: isKeyFile ? 'keys' : 'secrets',
        category: isKeyFile ? 'KEY' : 'SEC',
        severity: 'high',
        file: file.rel,
        line: 0,
        message: isKeyFile
          ? 'Blocked sensitive key file present in repository (content not read).'
          : 'Blocked sensitive credential or configuration file present in repository (content not read).',
        fix: isKeyFile
          ? 'Remove private key files from version control, rotate exposed keys, and add key patterns to .gitignore.'
          : 'Remove sensitive files from version control, rotate any exposed credentials, and add them to .gitignore.',
        evidence: file.rel,
      });
    }
    return findings;
  },
]);

/**
 * Run credentials, keys, logging, and hashing static checks against a target directory.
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
