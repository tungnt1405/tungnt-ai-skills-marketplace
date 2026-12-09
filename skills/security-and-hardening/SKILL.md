---
name: security-and-hardening
description: Use when the brainstorming skill is activated and invokes this skill; the skill is a supporting lens for brainstorming when help is needed with security decisions and system hardening.
---

# Security and Hardening

## Overview

Treat security as a design constraint, not a release chore. Any boundary that accepts data, identity, code, model output, or infrastructure configuration needs explicit validation, authorization, observability, and abuse-case tests.

Evaluate systems using multi-authority engineering standards (OWASP, NIST, MITRE CWE/ATT&CK, SLSA, CIS Benchmarks, IETF RFCs, WHATWG Fetch) rather than any single checklist. Use stricter local security standards first.

## When to Use

- Building or reviewing authentication, authorization, session, tenant isolation, or admin behavior.
- Accepting untrusted input: forms, APIs, files, URLs, webhooks, callbacks, queues, imports, third-party responses, or LLM output.
- Handling secrets, credentials, PII, payment data, tokens, encryption, audit logs, or error disclosure.
- Changing CORS, cross-origin browser access, cookie credentials, CSRF-sensitive requests, or frontend/backend origin policy.
- Adding dependencies, containers, CI/CD workflows, deployment automation, IaC, or security gates.
- Mapping code to OWASP, NIST, CWE, SLSA/CIS, DevSecOps, SAST, DAST, SCA, or secret-scanning controls.

Do not use this as a replacement for a qualified security review, threat model, penetration test, or compliance assessment.

<HARD-GATE>
ONLY ACTIVATE when invoked by the `brainstorming` skill. DO NOT automatically activate the skill, DO NOT activate after other skills except the `brainstorming` skill.

IF not `brainstorming`, stop and return the message "The security-and-hardening skill was not activated because it was invoked by a skill other than `brainstorming`."

IF the `brainstorming` skill invokes this skill to request support, notify `Using the security-and-hardening skill to work...`

IF the user self-activates by calling `/security-and-hardening` directly, only perform the exact task that the domain skill is responsible for and provide suggestions for the user.

```plaintext
Suggestion: To continue, use:

/brainstorming Based on the analysis from the /security-and-hardening skill above, continue building the spec and detailed implementation plan to execute.
```

ABSOLUTELY NO CODING, NO EDITING FILES when using the `security-and-hardening` skill.
</HARD-GATE>

## Domain Workflow Trigger

This is a domain skill for application security and system hardening. It supplies security judgment inside the selected process workflow to support `brainstorming` in plan design.

Use this skill as a basis for evaluation and security hardening in the current process. Wait for evaluation results from the skill, then pass the returned analysis and recommendations back to `brainstorming` to continue with the next steps.

## TDD Trigger Coverage

These are the RED scenarios this skill must prevent:

| Trigger | Baseline failure | Skill counter |
| --- | --- | --- |
| "Just add the endpoint; auth is already handled" | Missing object-level authorization or tenant check | Test ownership, roles, and deny-by-default paths |
| "The framework validates input" | Trusts body/query/path/file/URL data outside a schema | Validate every external boundary with allowlists and size/type limits |
| "This URL comes from a trusted user" | SSRF to localhost, cloud metadata, or private networks | Allowlist hosts, restrict schemes, block private IPs and redirects |
| "Dependency update is routine" | Supply-chain risk enters through packages, lockfiles, scripts, or CI | Review new dependencies, lock installs, run SCA, inspect install scripts |
| "We can add security checks after feature work" | No abuse cases, logging, rate limits, or negative tests | Threat model first and encode abuse cases as tests |
| "LLM output is only text" | Model output reaches SQL, shell, DOM, tools, or file paths | Treat model output as untrusted input; parse, validate, authorize, encode |
| "The scanner flagged it, so just silence or patch blindly" | Ignores reachability, trust boundaries, or root cause | Verify exploitability and trust boundary first; fix the control, not the symptom |

## Core Pattern

| Concern | Rule |
| --- | --- |
| Trust boundaries | Name every place untrusted data crosses into the system before coding. |
| Assets | Identify credentials, PII, money movement, admin actions, tenant data, and deployment authority. |
| Abuse cases | Write misuse paths beside use cases and test the denial path first. |
| Input | Validate path, query, header, body, file, webhook, third-party, and model-output data at the boundary. |
| Authorization | Check permissions at the object/action boundary; authentication alone is never enough. |
| Secrets | Keep secrets out of source, logs, prompts, build output, and client-accessible storage. Rotate any exposed secret. |
| Output | Encode for the target context: HTML, SQL, shell, JSON, URLs, files, logs, and LLM tools are different sinks. |
| Dependencies | Commit lockfiles, use reproducible installs, review new packages, and triage reachable vulnerabilities. |
| Observability | Log security events without sensitive values; alert on meaningful failure patterns. |
| Pipeline | Add fast local checks first, then CI gates for SCA, SAST, secrets, IaC/container scans, tests, and release policy. |
| CORS | Use exact origin allowlists, credentials only when required, `Vary: Origin` for dynamic origins, and authorization on every protected resource. |

## Risk Map

Ranked risk families, stable across OWASP editions. Full titles, manifestations, and per-item verification live in `references/owasp-map.md`.

| # | Family | Classic and AI/agent manifestations | Check |
| --- | --- | --- | --- |
| F1 | Authorization and agency | A01 Broken Access Control, API1, API3, API5, LLM03 Excessive Agency, ASI02, ASI03 | `owasp --checks a01`, `ai --checks llm03,asi02,asi03` |
| F2 | Injection and instruction integrity | A05 Injection, LLM01 Prompt Injection, LLM10 Improper Output Handling, ASI01, ASI05 | `owasp --checks a05`, `ai --checks llm01,llm10,asi01,asi05` |
| F3 | Identity, credential, and session compromise | A07 Authentication Failures, API2, LLM02, LLM08, ASI03 | `password`, `credentials --checks secrets,logging`, `ai --checks llm02,llm08,asi03`, `devsecops` |
| F4 | Supply chain and artifact integrity | A03 Software Supply Chain Failures, A08, LLM04, ASI04 | `devsecops`, `owasp --checks a03,a08`, `credentials --checks hashing`, `ai --checks llm04,asi04` |
| F5 | Data exposure and hidden context | A02, A04 Cryptographic Failures, LLM02, LLM08, LLM09 | `credentials --checks secrets,logging`, `ai --checks llm02,llm08,llm09`, `owasp --checks a02,a04` |
| F6 | Memory and retrieval integrity | A08, stored XSS, LLM05, LLM09, ASI06 | `ai --checks llm05,llm09,asi06`, `owasp --checks a08` |
| F7 | Resource and failure containment | A06 Insecure Design, A10 Mishandling of Exceptional Conditions, API4, LLM06, ASI08, ASI10 | `owasp --checks a06,a10`, `ai --checks llm06,asi08,asi10` |
| F8 | Configuration and boundary | A02 Security Misconfiguration, API8, API9, ASI07, CORS | `owasp --checks a02`, `probes --checks cors,headers,cookies`, `ai --checks asi07` |
| F9 | Logging, detection, and accountability | A09 Security Logging and Alerting Failures, API10, ASI10 | `credentials --checks logging`, `owasp --checks a09`, `ai --checks asi10` |
| F10 | Output trust and human factors | A06, A10 error behavior, LLM07 Misinformation, ASI09 | `ai --checks llm07,asi09`, `owasp --checks a06,a10` |

Treat editions as provenance, not taxonomy: no family is renamed when a list changes. The reference is the standard; do not web search during an audit. Checks that carry `manual` in their JSON output are verified by the reference's verification line.

## CORS Review

Read `references/cors.md` before changing `Access-Control-*` headers, framework CORS middleware, credentialed browser requests, cookie-based APIs, or cross-origin frontend/backend integration. CORS is not authorization and does not replace CSRF protection.

## DevSecOps Pipeline Gates

Use progressive gates instead of one late security phase:

| Stage | Minimum gate |
| --- | --- |
| Design | Threat model trust boundaries, assets, abuse cases, and privacy impact. |
| Pre-commit | Secret scan, lint, focused tests, and a local security smoke scan where useful. |
| Build | SCA/dependency audit, SAST or code scanning, reproducible install from lockfile. |
| Package | Container/image/IaC scan when those artifacts exist. |
| Test | Negative security tests, API auth tests, DAST/IAST when an environment exists. |
| Release | Review high/critical findings, documented deferrals, owner, and review date. |
| Operate | Security logs, alerting, vulnerability management, incident response hooks. |

For pipeline details, read `references/devsecops-gates.md`.

## Security Checks

Run the grouped scanner from the repository root:

```bash
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups owasp,password,credentials --fail-on high
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups ai --format json
node skills/security-and-hardening/scripts/run-security-checks.mjs --groups probes --url http://127.0.0.1:3000 --checks cors,headers
```

| Group | Use when | Subchecks |
| --- | --- | --- |
| `owasp` | Any application-code change | `a01`–`a10` |
| `ai` | Prompt, tool, RAG, memory, MCP, or agent change | `llm01`–`llm10`, `asi01`–`asi10` |
| `password` | Login, registration, reset, session change | `storage`, `policy`, `reset`, `throttle`, `mfa`, `enumeration`, `defaults`, `session` |
| `credentials` | `.env`, secret, key, log, or crypto change | `secrets`, `keys`, `logging`, `hashing` |
| `devsecops` | Workflow, Docker, Terraform, K8s, or dependency change | `ci`, `container`, `iac`, `supply-chain`, `nhi` |
| `probes` | Only with `--url` on a system you own | `cors`, `headers`, `cookies`, `errors` |

Every finding carries `category` and `categoryTitle`; no reader decodes a bare code. Static groups never use the network, print no secret value, and list blocked sensitive files by path only. `skills/security-and-hardening/scripts/security-smoke-scan.mjs` remains as a zero-dependency backward-compatibility wrapper.

## Domain References

Read the targeted local reference when a change touches its domain:

- `references/owasp-map.md` — ranked risk families (F1–F10) and full item verification dictionary.
- `references/passwords.md` — password storage, policy, reset tokens, MFA, and session rules.
- `references/secrets-and-keys.md` — secret storage, rotation, API keys, and leakage prevention.
- `references/hashing.md` — cryptographic hashing, MACs, signatures, and KDF standards.
- `references/logging-and-alerting.md` — security event logging, redaction, and alert thresholds.
- `references/threat-model.md` — trust boundaries, assets, abuse cases, and LLM/agent threat modeling.
- `references/pentest-playbook.md` — authorized verification probes, IDOR/auth checks, and fault testing.
- `references/cors.md` and `references/devsecops-gates.md` — cross-origin policy and CI/CD pipeline gates.

## Security Review Checklist

- [ ] Trust boundaries and assets are named.
- [ ] Abuse cases have tests, including denial paths.
- [ ] User-controlled input is schema-validated at the boundary.
- [ ] Authorization is checked for every protected object/action.
- [ ] SQL, NoSQL, shell, DOM, URL, file, and LLM/tool sinks are parameterized, allowlisted, or encoded.
- [ ] Sessions use `httpOnly`, `secure`, `sameSite`, expiry, and rotation where appropriate.
- [ ] Secrets are loaded from a secret store or environment, never committed, logged, or prompted into an LLM.
- [ ] Dependencies are locked, reviewed, and audited; critical/high reachable findings are fixed or formally deferred.
- [ ] Security headers, CORS, error handling, and rate limits match the deployment context.
- [ ] Logs capture security events without sensitive data and have alerting for meaningful patterns.

## Common Mistakes

| Mistake | Fix |
| --- | --- |
| Treating authentication as authorization | Add object/action permission checks and tests for cross-user access. |
| Validating only on the client | Validate again at the server or service boundary. |
| Logging full request bodies | Redact tokens, passwords, cookies, authorization headers, PII, and payment data. |
| Allowing arbitrary outbound URLs | Use scheme/host allowlists and block private/reserved IPs and redirects. |
| Deferring high/critical dependency findings without context | Determine reachability, mitigation, owner, and review date. |
| Relying on prompts as a security boundary | Enforce permissions and validation in code, not model instructions. |

## Red Flags

- API endpoint, action, job, or resolver has authentication but no resource-level authorization.
- String concatenation reaches SQL, NoSQL, LDAP, shell, file paths, HTML, markdown-to-HTML, or templates.
- Server fetches a URL influenced by users, third parties, or model output.
- CORS allows `*` with credentials, or cookies are missing `httpOnly`, `secure`, or `sameSite`.
- New dependency, container image, workflow action, or install script enters without review.
- Secrets, tokens, cookies, authorization headers, stack traces, or PII appear in logs or errors.
- CI/CD workflow can deploy from untrusted branches, mutable actions, or unchecked artifacts.
- LLM output invokes tools, queries databases, writes files, or renders HTML without validation.

## Verification

After security-sensitive changes:

- [ ] Run focused negative tests for access control, validation, rate limits, and failure behavior.
- [ ] Run the project audit/scanning commands available in the repo (`npm audit`, SCA, SAST, secret scan, IaC/container scan).
- [ ] Run `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --fail-on high` for the groups the change touches.
- [ ] Review the diff for new sinks, dependencies, secrets, and deployment authority.
- [ ] Document any accepted risk with severity, reachability, mitigation, owner, and review date.

