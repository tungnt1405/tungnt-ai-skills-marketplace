/**
 * Static OWASP Top 10 security checks (a01-a10) for application source and manifests.
 * @module owasp/scan
 */

import { runGroup } from '../lib/scan-core.mjs';

/** Group metadata exported for CLI orchestration and check discovery. */
export const GROUP = Object.freeze({
  name: 'owasp',
  checks: Object.freeze(['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08', 'a09', 'a10']),
  description: 'Web application risks mapped to durable families.',
  runWhen: 'Any application-code change, PR review, or release gate.',
  network: false,
});

const EXTENSIONS = Object.freeze([
  '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs',
  '.py', '.go', '.java', '.kt', '.php', '.rb', '.json',
]);

const MANUAL = Object.freeze([]);

const IDOR_QUERY_PATTERN = /(?:findUnique|findFirst|findById|findOne|get)\s*\(\s*\{[^}]*req\.params\.\w+[^}]*\}/g;
const IDOR_OWNER_SCOPE_PATTERN = /(?:tenantId|userId|ownerId|accountId)/;
const UNPINNED_DEP_PATTERN = /"[\w@/.-]+"\s*:\s*"(?:latest|\*)"/;
const AUTH_FLOW_ROUTE_PATTERN = /\.(?:post|put|patch)\(\s*['"][^'"]*(?:login|signin|checkout|payment)/;
const RATE_LIMIT_PATTERN = /(?:rateLimit|rate-limit|slowDown|throttle)/;

const RULES = Object.freeze([
  {
    id: 'A01-IDOR-001',
    check: 'a01',
    category: 'A01',
    severity: 'high',
    detect(content) {
      IDOR_QUERY_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(IDOR_QUERY_PATTERN)) {
        if (!IDOR_OWNER_SCOPE_PATTERN.test(match[0])) {
          return { index: match.index ?? 0, evidence: match[0] };
        }
      }
      return null;
    },
    message: 'Record lookup by route parameter lacks an ownership or tenant scope filter.',
    fix: 'Scope the query by authenticated tenantId, userId, ownerId, or accountId.',
  },
  {
    id: 'A01-PATH-001',
    check: 'a01',
    category: 'A01',
    severity: 'high',
    pattern: /path\.(?:join|resolve)\s*\([^)]*\breq\.(?:query|params|body)\b/,
    message: 'File path constructed directly from request input risks path traversal.',
    fix: 'Resolve against a fixed root, verify canonical path prefix, or map via an allowlist.',
  },
  {
    id: 'A01-SSRF-001',
    check: 'a01',
    category: 'A01',
    severity: 'high',
    pattern: /await\s+(?:fetch|axios(?:\.\w+)?|got|request)\s*\(\s*req\.(?:query|params|body)\./,
    message: 'Outbound HTTP request directly uses user-supplied URL input (SSRF risk).',
    fix: 'Validate target scheme and host against an explicit allowlist and block private IP ranges.',
  },
  {
    id: 'A02-DEBUG-001',
    check: 'a02',
    category: 'A02',
    severity: 'medium',
    pattern: /\bdebug\s*:\s*true\b/,
    message: 'Hardcoded debug: true configuration may expose verbose diagnostics in production.',
    fix: 'Disable debug mode by default and control it via environment-specific configuration.',
  },
  {
    id: 'A02-CORS-001',
    check: 'a02',
    category: 'A02',
    severity: 'medium',
    pattern: /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*/,
    message: 'Wildcard Access-Control-Allow-Origin permits cross-origin reads from any origin.',
    fix: 'Restrict Access-Control-Allow-Origin to an explicit allowlist of trusted origins.',
  },
  {
    id: 'A03-DEP-001',
    check: 'a03',
    category: 'A03',
    severity: 'high',
    detect(content, file) {
      if (!file?.rel?.endsWith('package.json')) return null;
      const match = UNPINNED_DEP_PATTERN.exec(content);
      return match ? { index: match.index, evidence: match[0] } : null;
    },
    message: 'Dependency in package.json uses unpinned "*" or "latest" version range.',
    fix: 'Pin dependencies to specific vetted versions and commit the lockfile.',
  },
  {
    id: 'A04-CRYPTO-001',
    check: 'a04',
    category: 'A04',
    severity: 'high',
    pattern: /createCipher\s*\(|rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/,
    message: 'Weak or deprecated cryptography or disabled TLS certificate verification detected.',
    fix: 'Use createCipheriv with authenticated encryption (e.g. AES-GCM) and keep TLS verification enabled.',
  },
  {
    id: 'A05-SQL-001',
    check: 'a05',
    category: 'A05',
    severity: 'high',
    pattern: /\b(?:query|execute|raw)\s*\(\s*`[^`]*\$\{/,
    message: 'SQL query uses template literal interpolation, exposing a SQL injection sink.',
    fix: 'Use parameterized queries or prepared statements instead of string interpolation.',
  },
  {
    id: 'A05-EXEC-001',
    check: 'a05',
    category: 'A05',
    severity: 'high',
    pattern: /exec(?:Sync)?\s*\([^)]*(?:req\.|body|query|params|input|argv)/,
    message: 'Shell execution passes external input directly, risking command injection.',
    fix: 'Use execFile/spawn with shell: false and pass validated arguments as an array.',
  },
  {
    id: 'A05-EVAL-001',
    check: 'a05',
    category: 'A05',
    severity: 'high',
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(/,
    message: 'Dynamic code evaluation (eval / new Function) can execute arbitrary code.',
    fix: 'Replace dynamic evaluation with safe data parsing or an explicit operation dispatch table.',
  },
  {
    id: 'A05-HTML-001',
    check: 'a05',
    category: 'A05',
    severity: 'medium',
    pattern: /\.(?:innerHTML|outerHTML)\s*=|\bdocument\.write\s*\(/,
    message: 'Direct DOM HTML sink can introduce cross-site scripting (XSS) vulnerabilities.',
    fix: 'Use textContent or safe DOM APIs, or sanitize untrusted HTML before rendering.',
  },
  {
    id: 'A06-RATE-001',
    check: 'a06',
    category: 'A06',
    severity: 'medium',
    detect(content) {
      const match = AUTH_FLOW_ROUTE_PATTERN.exec(content);
      if (!match || RATE_LIMIT_PATTERN.test(content)) return null;
      return { index: match.index, evidence: match[0] };
    },
    message: 'Sensitive authentication or payment route file lacks visible rate limiting.',
    fix: 'Apply rate-limiting middleware (such as express-rate-limit) to sensitive endpoints.',
  },
  {
    id: 'A07-JWT-001',
    check: 'a07',
    category: 'A07',
    severity: 'high',
    detect(content) {
      const idx = content.indexOf('jwt.decode(');
      if (idx === -1 || content.includes('jwt.verify(')) return null;
      return { index: idx, evidence: 'jwt.decode(' };
    },
    message: 'JWT payload is decoded with jwt.decode() without signature verification.',
    fix: 'Verify token signature, issuer, audience, and expiration with jwt.verify().',
  },
  {
    id: 'A07-PLAIN-001',
    check: 'a07',
    category: 'A07',
    severity: 'high',
    pattern: /\bpassword\s*===?\s*(?:stored|req\.body|req\.query|body\.|input)/,
    message: 'Plaintext password comparison detected instead of constant-time hash verification.',
    fix: 'Hash passwords with Argon2id or bcrypt and verify via timing-safe comparison.',
  },
  {
    id: 'A08-JWT-001',
    check: 'a08',
    category: 'A08',
    severity: 'high',
    pattern: /ignoreExpiration\s*:\s*true/,
    message: 'JWT verification disables expiration enforcement via ignoreExpiration: true.',
    fix: 'Remove ignoreExpiration: true so expired tokens are rejected.',
  },
  {
    id: 'A08-DESER-001',
    check: 'a08',
    category: 'A08',
    severity: 'high',
    pattern: /\b(?:unserialize|pickle\.loads|yaml\.load)\s*\(/,
    message: 'Unsafe deserialization call can execute arbitrary code or tamper with data integrity.',
    fix: 'Use safe parsers (such as JSON.parse or yaml.safe_load) and validate parsed schemas.',
  },
  {
    id: 'A09-SECRETLOG-001',
    check: 'a09',
    category: 'A09',
    severity: 'high',
    pattern: /\b(?:console|logger)\.\w+\([^)]*\b(?:password|token|secret|apikey|authorization)\b/i,
    message: 'Logging statement references sensitive credential or token fields.',
    fix: 'Redact or omit credentials, tokens, and authorization headers from log output.',
  },
  {
    id: 'A10-CATCH-001',
    check: 'a10',
    category: 'A10',
    severity: 'medium',
    pattern: /catch\s*(?:\([^)]*\))?\s*\{\s*\}/,
    message: 'Empty catch block silently swallows errors and hides failure conditions.',
    fix: 'Log or handle the error explicitly and fail closed on security-relevant operations.',
  },
  {
    id: 'A10-STACK-001',
    check: 'a10',
    category: 'A10',
    severity: 'high',
    pattern: /(?:res|reply|response)(?:\.\w+\([^)]*\))?\.(?:send|json)\([^)]*\b(?:err|error)\.stack/,
    message: 'HTTP response serializes internal error stack trace to the client.',
    fix: 'Return a generic error message and correlation ID while logging stack traces server-side.',
  },
]);

/**
 * Run OWASP static checks against a target directory.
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
