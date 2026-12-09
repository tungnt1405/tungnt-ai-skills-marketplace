# Passwords and Authentication

Use this when changing login, registration, reset, MFA, session, or account recovery.

## Storage

Store passwords only as salted, memory-hard or work-factored digests so offline cracking stays slow even if the database leaks (`A07 Authentication Failures`, `A04 Cryptographic Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Weak or missing password KDF (MD5, SHA-1, unsalted SHA-256, plaintext) | Fast GPUs crack leaked hashes in seconds or plaintext leaks directly | Never store plaintext or fast digests; migrate on next login to Argon2id or bcrypt (OWASP Password Storage Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password,owasp --checks storage,a07` (`PWD-BCRYPT-001`, `PWD-ARGON-001`, `A07-PLAIN-001`) |
| Argon2id below minimum cost | Low memory or iteration counts reduce resistance to ASIC/GPU cracking | Use `argon2id` with at least `m=19456` KiB (19 MiB), `t=2` iterations, `p=1` parallelism (OWASP Password Storage Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks storage` (`PWD-ARGON-001`) |
| scrypt below minimum work factor | Insufficient memory-hardness weakens brute-force resistance | Use scrypt only when Argon2id is unavailable, with `N=2^17` (131072), `r=8`, `p=1` (OWASP Password Storage Cheat Sheet) | `manual`: inspect `crypto.scrypt` options (`N >= 131072`, `r >= 8`, `p >= 1`) in password hashing helpers |
| bcrypt with low cost factor | Cost factors under 10 are too fast on modern hardware | Use bcrypt with `cost >= 10` (12 recommended) and enforce a 72-byte input guard or pre-check (OWASP Password Storage Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks storage` (`PWD-BCRYPT-001`) |
| PBKDF2-HMAC-SHA256 with low iterations | Fewer than 600,000 iterations allow rapid offline guessing | Use PBKDF2-HMAC-SHA256 only for FIPS-constrained environments with `>= 600000` iterations (OWASP Password Storage Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks storage` (`PWD-PBKDF2-001`) |

```js
import argon2 from 'argon2';
import bcrypt from 'bcrypt';

// Preferred: Argon2id (m=19456 KiB, t=2, p=1)
const argon2Options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};
const argon2Hash = await argon2.hash(password, argon2Options);

// Acceptable fallback: bcrypt with cost >= 10 (12 recommended)
const bcryptHash = await bcrypt.hash(password, 12);
```

## Policy

Require length over complexity and block known-compromised passwords (`A07 Authentication Failures`, `API2 Broken Authentication`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Short password minimum | Short passwords fall to online spraying and offline cracking | Require `>= 15` characters without MFA, or `>= 8` characters when MFA is enforced (NIST SP 800-63B-4) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks policy` (`PWD-MINLEN-001`) |
| Truncated or low maximum length | Passphrases fail or get silently truncated at short limits | Allow a maximum length of `>= 64` characters without silent truncation (NIST SP 800-63B-4) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks policy` (`PWD-MAXLEN-001`) |
| Mandatory composition rules | Uppercase/symbol rules push users toward predictable patterns | Do not enforce character-class composition rules (NIST SP 800-63B-4) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks policy` (`PWD-COMPOSITION-001`) |
| Forced periodic password rotation | Arbitrary expiry induces incremental, weaker passwords | Do not require periodic rotation; rotate only on suspected or confirmed compromise (NIST SP 800-63B-4) | `manual`: inspect account policy config and scheduled jobs for password max-age expiry rules |
| Compromised password reuse | Credential-stuffing attacks succeed with leaked passwords | Screen new and changed passwords against a breached-password corpus before acceptance (NIST SP 800-63B-4, ASVS 5.0.0 V6) | `manual`: attempt registration with a known breached password and confirm rejection |
| Default or seeded credentials | Shared or factory passwords leave admin accounts exposed | Require unique setup credentials or immediate change before first use (`A02 Security Misconfiguration`, `A07 Authentication Failures`) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks defaults` (`PWD-DEFAULT-001`) |

## Reset and recovery

Issue high-entropy, short-lived, single-use reset tokens and hide whether an account exists (`A07 Authentication Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Predictable reset or OTP token | `Math.random()` or short tokens can be guessed before expiry | Generate at least 128 bits of entropy from a CSPRNG such as `randomBytes(32)` and store only its cryptographic hash (ASVS 5.0.0 V6) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks reset` (`PWD-RESET-RANDOM-001`, `PWD-RESET-BYTES-001`) |
| Long-lived or reusable reset tokens | Leaked emails or referer logs remain valid for hours or multiple resets | Expire reset tokens in `<= 15` minutes and invalidate them atomically on first use or password change (ASVS 5.0.0 V6) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks reset` (`PWD-RESET-TTL-001`); `manual`: replay a consumed reset token and expect 400/401 |
| Reset response leaks account state | Different responses reveal whether an email is registered | Return the same generic message and status for known and unknown identifiers (OWASP Forgot Password Cheat Sheet) | `manual`: submit reset for registered and unregistered addresses and compare status, body, and timing |

```js
import { createHash, randomBytes } from 'node:crypto';

const rawToken = randomBytes(32).toString('base64url');
const tokenHash = createHash('sha256').update(rawToken).digest('hex');
const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
```

## Throttle

Bound failed authentication, MFA, and recovery attempts per account and per source (`A07 Authentication Failures`, `A06 Insecure Design`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Unlimited login or reset attempts | Attackers spray passwords or brute-force OTP codes at full speed | Enforce per-account and per-IP rate limits with exponential backoff and a lockout or challenge signal (NIST SP 800-63B-4, ASVS 5.0.0 V6) | `manual`: send N failed attempts against login, MFA, and reset endpoints and expect HTTP 429 or lockout |
| Per-IP throttling only | Distributed botnets bypass IP caps against a single victim account | Combine sliding-window per-account limits with per-IP limits without allowing permanent unrecoverable DoS (OWASP Credential Stuffing Prevention Cheat Sheet) | `manual`: replay failures from distinct client IPs against one account and verify per-account throttle triggers |

## MFA and passkeys

Use phishing-resistant authentication for primary or high-privilege access and re-verify before sensitive changes (`A07 Authentication Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Password-only access on sensitive accounts | Phished or stuffed passwords grant full account takeover | Prefer WebAuthn/passkeys; allow TOTP authenticator apps as fallback; never allow SMS as the sole MFA factor (NIST SP 800-63B-4, ASVS 5.0.0 V6) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks mfa` (`PWD-MFA-001`) |
| No step-up authentication for critical actions | Stolen idle sessions can change email, MFA, keys, or payouts | Require fresh re-authentication (password, passkey, or MFA) before changing credentials, MFA, recovery options, or permissions (ASVS 5.0.0 V6) | `manual`: call password-change, MFA-disable, and email-change endpoints with an older session and confirm re-auth challenge |

## Enumeration

Eliminate timing and response differences across login, registration, and password reset (`A07 Authentication Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Distinct error messages or HTTP codes | Attackers harvest valid usernames and emails before spraying | Return identical generic status codes and error text for unknown users and wrong passwords (OWASP Authentication Cheat Sheet) | `manual`: probe login, signup, and reset with known vs unknown emails and compare response status and payload |
| Timing side-channel on missing user | Skipping password hashing on unknown accounts leaks account existence | Run a dummy constant-cost KDF verification when the account is not found so response times match (OWASP Authentication Cheat Sheet) | `manual`: measure median and p95 latency across known and unknown usernames to confirm parity |

## Session

Bind session identifiers to secure cookie attributes, bounded lifetimes, and rotation on trust transitions (`A07 Authentication Failures`, `A02 Security Misconfiguration`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Missing `httpOnly`, `secure`, or `sameSite` on session cookies | XSS reads cookies, HTTP leaks tokens on the wire, or CSRF rides ambient cookies | Set `httpOnly: true`, `secure: true`, and `sameSite: 'lax'` or `'strict'` on every session cookie (ASVS 5.0.0 V7) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks session` (`PWD-SESSION-001`) and `probes --checks cookies` |
| Unbounded session lifetime | Stolen session tokens stay valid indefinitely | Enforce both an idle timeout and an absolute maximum lifetime, plus server-side revocation on logout (ASVS 5.0.0 V7) | `manual`: inspect session store TTL config and verify a logged-out token is rejected server-side |
| Session fixation across login or role change | Pre-login session ID survives authentication or privilege elevation | Rotate the session identifier on login, MFA completion, password reset, and privilege change (ASVS 5.0.0 V7) | `manual`: capture session cookie before and after login/role change and confirm the identifier changes |

## Verification

Run the `password` group together or per check:

```bash
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks storage,policy,reset,mfa,defaults,session
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks throttle,enumeration
```

- Automated checks: `storage` (`PWD-BCRYPT-001`, `PWD-ARGON-001`, `PWD-PBKDF2-001`), `policy` (`PWD-MINLEN-001`, `PWD-MAXLEN-001`, `PWD-COMPOSITION-001`), `reset` (`PWD-RESET-RANDOM-001`, `PWD-RESET-BYTES-001`, `PWD-RESET-TTL-001`), `mfa` (`PWD-MFA-001`), `defaults` (`PWD-DEFAULT-001`), `session` (`PWD-SESSION-001`).
- Manual checks (`result.manual`): `throttle` (send N failed attempts and expect 429 or lockout) and `enumeration` (compare status, body, and timing for known vs unknown accounts).

## Verified against

Verified against NIST SP 800-63B (Digital Identity Guidelines), IETF RFC 9106 (Argon2), OWASP Password Storage Cheat Sheet, and OWASP ASVS (Authentication & Session Management).
