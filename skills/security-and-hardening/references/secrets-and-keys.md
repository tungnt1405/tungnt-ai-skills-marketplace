# Secrets and Keys

Use this when handling `.env` files, API keys, service credentials, private keys, or secret rotation.

## Source and environment

Keep secrets out of source control, container build contexts, example files, and client-side bundles (`A02 Security Misconfiguration`, `A04 Cryptographic Failures`, `LLM02 Sensitive Information Disclosure`, `LLM08 Hidden Context Exposure`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| `.env` committed or copied into container images | Local credentials leak into git history or image layers | Add `.env` and `.env.*` (except templates) to `.gitignore` and `.dockerignore` (OWASP Secrets Management Cheat Sheet) | `manual`: inspect `.gitignore` and `.dockerignore` for `.env` rules and check `git ls-files '*.env*'` |
| Real secrets inside `.env.example` | Template files committed to git expose active keys | Keep only empty keys or clear placeholders such as `YOUR_API_KEY` or `<token>` in `.env.example` (OWASP Secrets Management Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks secrets` (`SEC-EXAMPLE-001`) |
| Secrets in client-bundled env prefixes (`NEXT_PUBLIC_`, `VITE_`, `REACT_APP_`) | Build tools inline these variables into browser JavaScript | Never store secrets, tokens, or private keys in `NEXT_PUBLIC_`, `VITE_`, or `REACT_APP_` variables (ASVS 5.0.0 V13) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks secrets` (`SEC-PUBLIC-001`) |
| Hardcoded API keys or cloud credentials in code | Repository readers and build logs gain long-lived access | Load runtime secrets from a secret manager or platform secret store, never literals in code (OWASP Secrets Management Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks secrets` (`SEC-KEY-001`, `SEC-ASSIGN-001`) |

```gitignore
# .gitignore
.env
.env.*
!.env.example
```

```dockerignore
# .dockerignore
.env
.env.*
*.pem
```

## Key material

Protect private key files, enforce strong key sizes, and isolate keys by environment and purpose (`A04 Cryptographic Failures`, `A02 Security Misconfiguration`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Private keys committed in source or config | Anyone with repo read access can forge signatures or decrypt traffic | Keep PEM private keys out of the repository and load them from KMS or a mounted secret store (OWASP Key Management Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks keys` (`KEY-PEM-001`) |
| Over-permissive key file modes (`0644`, `0755`) | Any local user or process on the host can read the private key | Restrict private key files to `chmod 600` (owner read/write only) with dedicated service-user ownership (ASVS 5.0.0 V13) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks keys` (`KEY-MODE-001`) |
| Weak RSA modulus (`< 2048` bits) | Short RSA keys can be factored with practical compute | Use RSA `>= 2048` bits (or Ed25519 / ECDSA P-256) for new keys and certificates (OWASP Key Management Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks keys` (`KEY-RSA-001`) |
| Shared keys across environments or purposes | Compromise in dev/staging or one signing feature breaks production confidentiality | Issue one key per environment (dev/staging/prod) and per purpose (signing vs encryption) (OWASP Key Management Cheat Sheet) | `manual`: inventory KMS/secret-store key IDs and verify separate keys per environment and usage |

## Rotation and revocation

Prefer short-lived federated identities over static secrets and keep rotation non-disruptive (`A07 Authentication Failures`, `A03 Software Supply Chain Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Long-lived static cloud keys in CI/CD | Leaked workflow secrets grant persistent cloud access outside CI | Configure CI/CD to use short-lived OIDC workload identity tokens instead of static cloud access keys (OWASP CI/CD Security) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups devsecops --checks nhi`; `manual`: inspect workflow auth steps for OIDC |
| Secrets lack expiry or rotation path | Compromised or departed-owner credentials stay valid indefinitely | Set expiration schedules, support dual-key overlap during rotation, and revoke unused service credentials on offboarding (OWASP NHI Top 10) | `manual`: verify rotation policy or TTL metadata in the secret manager and test rolling over a staging key |

## Exposure response

Treat any committed, logged, or leaked secret as compromised immediately (`A09 Security Logging and Alerting Failures`, `A02 Security Misconfiguration`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Deleting a secret from git without revoking it | Git history, forks, caches, and logs still retain the valid value | On exposure: revoke the leaked secret first, then rotate to a new value, then search audit/access logs for unauthorized use (OWASP Secrets Management Cheat Sheet) | `manual`: confirm revocation timestamp precedes new key issuance and inspect provider audit logs for prior usage |
| Scanners printing raw secret values | Triage logs and CI artifacts become a secondary secret leak | Mask secrets in any diagnostic output and never pass `--read-sensitive` without explicit user authorization (`LLM02 Sensitive Information Disclosure`) | `manual`: review CI/scanner logs for masked evidence only |

## Verification

```bash
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks secrets,keys
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups devsecops --checks nhi
```

- Automated checks: `secrets` (`SEC-KEY-001`, `SEC-ASSIGN-001`, `SEC-PUBLIC-001`, `SEC-EXAMPLE-001`), `keys` (`KEY-PEM-001`, `KEY-MODE-001`, `KEY-RSA-001`), `nhi` (`NHI-OWNER-001`).
- Sensitive paths (`**/.env`, `**/*.pem`, `**/.ssh/id_*`, `**/secrets.json`, `**/.claude/`) are reported by path only unless `--read-sensitive` is explicitly requested by the user.

## Verified against

Verified against NIST SP 800-57 (Key Management), MITRE CWE-798 (Hardcoded Credentials), OWASP Secrets Management Cheat Sheet, OWASP Key Management Cheat Sheet, OWASP Top 10 (`A02 Security Misconfiguration`, `A04 Cryptographic Failures`), and OWASP ASVS (Configuration & Data Protection).
