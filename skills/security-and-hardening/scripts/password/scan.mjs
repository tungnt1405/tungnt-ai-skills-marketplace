/**
 * Static password and authentication security checks (storage, policy, reset, mfa, defaults, session).
 * @module password/scan
 */

import { runGroup } from '../lib/scan-core.mjs';

/** Group metadata exported for CLI orchestration and check discovery. */
export const GROUP = Object.freeze({
  name: 'password',
  checks: Object.freeze([
    'storage', 'policy', 'reset', 'throttle',
    'mfa', 'enumeration', 'defaults', 'session',
  ]),
  description: 'Password storage, policy, reset tokens, MFA, defaults, and session cookie security checks.',
  runWhen: 'Any authentication, password handling, registration, password reset, MFA, or session cookie change.',
  network: false,
});

const EXTENSIONS = Object.freeze([
  '.js', '.ts', '.mjs', '.cjs', '.py', '.go', '.java', '.kt', '.php', '.rb',
]);

const MANUAL = Object.freeze(['throttle', 'enumeration']);

const BCRYPT_COST_PATTERN = /bcrypt\.(?:hash|hashSync)\([^,]+,\s*(\d+)/g;
const ARGON_MEMORY_PATTERN = /\b(?:memoryCost|m)\s*:\s*(\d+)/g;
const ARGON_TIME_PATTERN = /\b(?:timeCost|t)\s*:\s*(\d+)/g;
const PBKDF2_ITER_PATTERN = /pbkdf2(?:Sync)?\([^)]*?,\s*(\d+)\s*[,)]/g;
const MIN_LENGTH_PATTERN = /minLength\s*:\s*(\d+)/g;
const MAX_LENGTH_PATTERN = /maxLength\s*:\s*(\d+)/g;
const MATH_RANDOM_PATTERN = /Math\.random\(\)/g;
const RESET_TOKEN_HINT_PATTERN = /(?:token|reset|otp|nonce)/i;
const RANDOM_BYTES_PATTERN = /randomBytes\(\s*(\d+)/g;
const RESET_TTL_PATTERN = /expiresIn\s*:\s*['"](\d+)([smhd])['"]/g;
const TTL_UNIT_SECONDS = Object.freeze({ s: 1, m: 60, h: 3600, d: 86400 });
const COOKIE_CALL_START_PATTERN = /\.cookie\(/g;
const HTTP_ONLY_PATTERN = /httpOnly/;

/**
 * Extract the balanced-parenthesis argument list starting at openParenIndex.
 * @param {string} content
 * @param {number} openParenIndex
 * @returns {string}
 */
function extractCallArgs(content, openParenIndex) {
  let depth = 0;
  for (let i = openParenIndex; i < content.length; i += 1) {
    const ch = content[i];
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return content.slice(openParenIndex, i + 1);
      }
    }
  }
  return content.slice(openParenIndex, Math.min(content.length, openParenIndex + 200));
}

/**
 * Find the first global regex match whose numeric group 1 is strictly below threshold.
 * @param {string} content
 * @param {RegExp} pattern
 * @param {number} threshold
 * @returns {{ index: number, evidence: string } | null}
 */
function findBelowThreshold(content, pattern, threshold) {
  pattern.lastIndex = 0;
  for (const match of content.matchAll(pattern)) {
    if (Number(match[1]) < threshold) {
      return { index: match.index ?? 0, evidence: match[0] };
    }
  }
  return null;
}

const RULES = Object.freeze([
  {
    id: 'PWD-BCRYPT-001',
    check: 'storage',
    category: 'A07',
    severity: 'high',
    detect: (content) => findBelowThreshold(content, BCRYPT_COST_PATTERN, 10),
    message: 'bcrypt cost factor is below 10, weakening resistance to offline brute-force.',
    fix: 'Set bcrypt cost factor to at least 10 (12+ recommended) or migrate to Argon2id.',
  },
  {
    id: 'PWD-ARGON-001',
    check: 'storage',
    category: 'A07',
    severity: 'high',
    detect(content) {
      if (!content.includes('argon2.hash(')) return null;
      return (
        findBelowThreshold(content, ARGON_MEMORY_PATTERN, 19456)
        ?? findBelowThreshold(content, ARGON_TIME_PATTERN, 2)
      );
    },
    message: 'Argon2 hash parameters fall below OWASP minimum memory (19456 KiB) or timeCost (2).',
    fix: 'Configure argon2id with memoryCost >= 19456, timeCost >= 2, and parallelism >= 1.',
  },
  {
    id: 'PWD-PBKDF2-001',
    check: 'storage',
    category: 'A07',
    severity: 'high',
    detect: (content) => findBelowThreshold(content, PBKDF2_ITER_PATTERN, 600000),
    message: 'PBKDF2 iteration count is below 600,000.',
    fix: 'Increase PBKDF2 iterations to at least 600,000 (SHA-256) or use Argon2id.',
  },
  {
    id: 'PWD-MINLEN-001',
    check: 'policy',
    category: 'A07',
    severity: 'medium',
    detect: (content) => findBelowThreshold(content, MIN_LENGTH_PATTERN, 8),
    message: 'Password policy enforces a minimum length below 8 characters.',
    fix: 'Require at least 8 characters (15+ without MFA) and screen against breached password lists.',
  },
  {
    id: 'PWD-MAXLEN-001',
    check: 'policy',
    category: 'A07',
    severity: 'medium',
    detect: (content) => findBelowThreshold(content, MAX_LENGTH_PATTERN, 64),
    message: 'Password policy caps maximum length below 64 characters, blocking passphrases.',
    fix: 'Allow passphrases up to at least 64-128 characters (watch bcrypt 72-byte truncation).',
  },
  {
    id: 'PWD-COMPOSITION-001',
    check: 'policy',
    category: 'A07',
    severity: 'low',
    pattern: /require(?:Uppercase|Lowercase|Number|Symbol)\s*:\s*true/,
    message: 'Arbitrary character composition rules degrade usability without improving security.',
    fix: 'Drop character-class composition rules in favor of length and breached-password checks.',
  },
  {
    id: 'PWD-RESET-RANDOM-001',
    check: 'reset',
    category: 'A07',
    severity: 'high',
    detect(content) {
      MATH_RANDOM_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(MATH_RANDOM_PATTERN)) {
        const index = match.index ?? 0;
        const lineStart = content.lastIndexOf('\n', index) + 1;
        const rawEnd = content.indexOf('\n', index);
        const lineEnd = rawEnd === -1 ? content.length : rawEnd;
        const line = content.slice(lineStart, lineEnd);
        if (RESET_TOKEN_HINT_PATTERN.test(line)) {
          return { index, evidence: line.trim() };
        }
      }
      return null;
    },
    message: 'Password reset, OTP, or nonce value uses non-cryptographic Math.random().',
    fix: 'Generate reset tokens and OTPs with crypto.randomBytes() or crypto.randomInt().',
  },
  {
    id: 'PWD-RESET-BYTES-001',
    check: 'reset',
    category: 'A07',
    severity: 'high',
    detect: (content) => findBelowThreshold(content, RANDOM_BYTES_PATTERN, 16),
    message: 'Cryptographic token uses fewer than 16 random bytes (128 bits).',
    fix: 'Use at least 32 bytes (256 bits) from crypto.randomBytes() for reset and session tokens.',
  },
  {
    id: 'PWD-RESET-TTL-001',
    check: 'reset',
    category: 'A07',
    severity: 'medium',
    detect(content) {
      RESET_TTL_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(RESET_TTL_PATTERN)) {
        const seconds = Number(match[1]) * TTL_UNIT_SECONDS[match[2]];
        if (seconds > 3600) {
          return { index: match.index ?? 0, evidence: match[0] };
        }
      }
      return null;
    },
    message: 'Password reset or token expiration exceeds 1 hour (3600 seconds).',
    fix: 'Keep password reset tokens single-use with a short TTL (15-60 minutes).',
  },
  {
    id: 'PWD-MFA-001',
    check: 'mfa',
    category: 'A07',
    severity: 'high',
    pattern: /(?:mfa|requireMfa)[\s\S]{0,40}?required\s*:\s*false/i,
    message: 'Multi-factor authentication is explicitly disabled (required: false).',
    fix: 'Enforce MFA for sensitive accounts and privileged authentication flows.',
  },
  {
    id: 'PWD-DEFAULT-001',
    check: 'defaults',
    category: 'A02',
    severity: 'medium',
    pattern: /['"](?:admin|root)['"]\s*,\s*['"](?:admin|password|root|changeme)['"]/,
    message: 'Hardcoded default credential pair detected.',
    fix: 'Remove seeded default passwords and require secure provisioning or first-login setup.',
  },
  {
    id: 'PWD-SESSION-001',
    check: 'session',
    category: 'A07',
    severity: 'medium',
    detect(content) {
      COOKIE_CALL_START_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(COOKIE_CALL_START_PATTERN)) {
        const index = match.index ?? 0;
        const call = `.cookie${extractCallArgs(content, index + '.cookie'.length)}`;
        if (!HTTP_ONLY_PATTERN.test(call)) {
          return { index, evidence: call };
        }
      }
      return null;
    },
    message: 'Session or authentication cookie is set without the httpOnly flag.',
    fix: 'Set httpOnly: true, secure: true, and an explicit sameSite policy on session cookies.',
  },
]);

/**
 * Run password and authentication static checks against a target directory.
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
    extensions: EXTENSIONS,
    includeSensitive: Boolean(options?.readSensitive),
  });
}
