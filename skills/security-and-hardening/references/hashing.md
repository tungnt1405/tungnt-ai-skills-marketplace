# Hashing, Signatures, and Randomness

Use this when choosing a hash, MAC, cipher, key derivation function, random generator, constant-time comparison, or JWT verification.

## Choose the primitive

Pick the primitive that matches the security property required; encoding and hashing are not encryption (`A04 Cryptographic Failures`).

| Primitive | Reversibility | Secret / Key | Use for | Do not use for |
| --- | --- | --- | --- | --- |
| Cryptographic hash (SHA-256, SHA-384, SHA-512, SHA-3) | One-way | No key | File digests, content addressing, token hashing | Passwords (use Argon2id/bcrypt) or message authenticity |
| MAC (HMAC-SHA-256) | One-way | Shared secret key | Webhook verification, API request signing, tamper detection | Password storage or public-key signatures |
| Authenticated encryption (AES-256-GCM, ChaCha20-Poly1305) | Reversible | Secret key + unique nonce | Confidentiality and integrity of stored or transmitted data | Password storage or fixed-IV/ECB encryption |
| Encoding (Base64, Hex, URL encoding) | Reversible | None | Transport-safe representation | Confidentiality, integrity, or access control |

## Integrity

Use modern collision-resistant digests, key derivation, and authenticated ciphers (`A04 Cryptographic Failures`, `A08 Software or Data Integrity Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Weak digests (`md5`, `sha1`) for integrity or signatures | Collision attacks let attackers forge matching digests | Use SHA-256, SHA-384, SHA-512, or SHA-3 for integrity digests (OWASP Cryptographic Storage Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks hashing` (`HASH-MD5-001`) |
| ECB cipher mode (`aes-*-ecb`) | Identical plaintext blocks produce identical ciphertext blocks | Use authenticated encryption (`aes-256-gcm` or `chacha20-poly1305`), never ECB mode (ASVS 5.0.0 V11) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks hashing` (`HASH-ECB-001`) |
| Static or zeroed IV/nonce (`Buffer.alloc(16)`) | Reused nonces leak plaintext relationships or break GCM authentication | Generate a fresh CSPRNG nonce/IV per encryption operation and never reuse `(key, nonce)` pairs (ASVS 5.0.0 V11) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks hashing` (`HASH-IV-001`) |
| Ad-hoc key splitting or raw concatenation | Related keys or weak entropy undermine derived subkeys | Derive purpose-specific subkeys from a master secret using HKDF (`crypto.hkdfSync`) with distinct `info` labels (NIST SP 800-56C / ASVS 5.0.0 V11) | `manual`: inspect key-derivation helpers for `hkdf` / `hkdfSync` with domain-separated `info` strings |

## Authenticity

Authenticate webhooks, cookies, and service messages with keyed MACs rather than unkeyed digests (`A08 Software or Data Integrity Failures`, `A04 Cryptographic Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Unkeyed hash (`SHA256(secret + msg)`) for message auth | Length-extension attacks and missing key separation weaken verification | Use `HMAC-SHA-256` (`createHmac('sha256', key)`) for symmetric authenticity (OWASP Cryptographic Storage Cheat Sheet) | `manual`: inspect signing and webhook verification code to confirm `createHmac('sha256', ...)` rather than `createHash` |

## Comparison

Compare digests, MACs, and tokens in constant time after checking equal byte lengths (`A04 Cryptographic Failures`, `A07 Authentication Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Using `===` or `==` on digests, MACs, or signatures | Early-exit string comparison leaks matching prefix bytes via timing | Check buffer lengths first, then compare with `timingSafeEqual` (ASVS 5.0.0 V11) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks hashing` (`HASH-COMPARE-001`) |

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

const expected = createHmac('sha256', webhookSecret).update(rawBody).digest();
const actual = Buffer.from(signatureHex, 'hex');
const valid = actual.length === expected.length && timingSafeEqual(actual, expected);
```

## Randomness

Generate tokens, nonces, salts, and IDs from a cryptographic PRNG (`A04 Cryptographic Failures`, `A07 Authentication Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Using `Math.random()` for tokens, nonces, or keys | Non-cryptographic PRNG state can be predicted from observed outputs | Use a CSPRNG (`node:crypto` `randomBytes` or `randomUUID`) with `>= 128` bits of entropy; never use `Math.random()` for security values (ASVS 5.0.0 V11) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups password --checks reset` (`PWD-RESET-RANDOM-001`, `PWD-RESET-BYTES-001`) |

## JWT

Verify JWT signatures, restrict allowed algorithms, and enforce claims on every trust boundary (`A07 Authentication Failures`, `A08 Software or Data Integrity Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Using `jwt.decode(` for authentication or authorization | Unverified payloads can be forged by any client | Always call `jwt.verify(` with a trusted key; never trust `jwt.decode(` (OWASP JSON Web Token Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups owasp --checks a07` (`A07-JWT-001`) |
| Missing `algorithms` allowlist or `ignoreExpiration: true` | Algorithm confusion (`alg: none` or `RS256` to `HS256`) and expired tokens bypass checks | Pass an explicit `algorithms` allowlist plus `issuer` and `audience`, and never set `ignoreExpiration: true` (OWASP JSON Web Token Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups owasp --checks a08` (`A08-JWT-001`); `manual`: verify `algorithms` is set in every `jwt.verify(` call |

```js
import jwt from 'jsonwebtoken';

const claims = jwt.verify(token, publicKey, {
  algorithms: ['RS256'],
  issuer: 'https://auth.example.com',
  audience: 'api.example.com',
});
```

## Verification

```bash
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks hashing
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups owasp --checks a04,a07,a08
```

- Automated checks: `hashing` (`HASH-MD5-001`, `HASH-COMPARE-001`, `HASH-ECB-001`, `HASH-IV-001`), `a04` (`A04-CRYPTO-001`), `a07` (`A07-JWT-001`), `a08` (`A08-JWT-001`).
- Manual checks: verify HKDF usage for key derivation, `createHmac('sha256', ...)` for MACs, CSPRNG usage (`>= 128` bits) outside reset tokens, and explicit `algorithms` allowlists on all `jwt.verify(` calls.

## Verified against

Verified against IETF RFC 2104 (HMAC), RFC 5869 (HKDF), RFC 8725 (JWT Best Current Practices), NIST SP 800-131A, MITRE CWE-327/CWE-328, OWASP Cryptographic Storage Cheat Sheet, OWASP JSON Web Token Cheat Sheet, and OWASP ASVS (Cryptography).
