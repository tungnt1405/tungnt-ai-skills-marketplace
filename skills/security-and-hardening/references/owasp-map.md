# OWASP Risk Map

## How to use this map

- `Check` is a local command run offline against the codebase, or an active probe against an explicitly authorized loopback/target URL.
- `manual` means follow the concrete verification step in the `Concrete verification` column (and the matching domain reference) for risks static rules cannot decide.
- The local references are the standard, so do not web search during an audit.

## Risk families (ranked)

Ranking criteria: blast radius, prevalence, detection difficulty, persistence across editions, automation gap. OWASP order is input, not authority.

| # | Family | Classic | AI and agent | Controls | Check |
| --- | --- | --- | --- | --- | --- |
| F1 | Authorization and agency | A01 Broken Access Control (IDOR, BFLA, tenant isolation, path traversal, SSRF); API1 Broken Object Level Authorization; API3 Broken Object Property Level Authorization; API5 Broken Function Level Authorization | LLM03 Excessive Agency; ASI02 Tool Misuse and Exploitation; ASI03 Identity and Privilege Abuse | Deny by default; ownership in the query; per-action authorization; least-privilege tools; execute in the user's context; approval for high-impact actions. | `owasp --checks a01` + `ai --checks llm03,asi02,asi03` |
| F2 | Injection and instruction integrity | A05 Injection (SQL/NoSQL/LDAP/OS/template/XSS) | LLM01 Prompt Injection; LLM10 Improper Output Handling; ASI01 Agent Goal Hijack; ASI05 Unexpected Code Execution | Parameterize; validate; encode per sink; schema-validate model output; separate data from instructions; strip invisible Unicode; sandbox; no `eval`/shell. | `owasp --checks a05` + `ai --checks llm01,llm10,asi01,asi05` |
| F3 | Identity, credential, and session compromise | A07 Authentication Failures; A02 Security Misconfiguration (default/shared accounts); API2 Broken Authentication; session/JWT flaws; NHI2 Secret Leakage | LLM02 Sensitive Information Disclosure (credentials); LLM08 Hidden Context Exposure; ASI03 Identity and Privilege Abuse | Password hashing + MFA/passkeys; secure sessions; secret manager; rotation/revocation; no secrets in prompts; redaction; short-lived scoped tokens. | `password` + `credentials --checks secrets,logging` + `ai --checks llm02,llm08,asi03` + `devsecops` |
| F4 | Supply chain and artifact integrity | A03 Software Supply Chain Failures; A08 Software or Data Integrity Failures; CICD-SEC-3 Dependency Chain Abuse; CICD-SEC-8 Third-Party Services; CICD-SEC-9 Artifact Integrity | LLM04 Supply Chain; ASI04 Agentic Supply Chain Vulnerabilities | SBOM/AI-BOM; SCA; lockfiles; pin and sign; provenance; vendor review; inspect install scripts; verify before deploy. | `devsecops` + `owasp --checks a03,a08` + `credentials --checks hashing` + `ai --checks llm04,asi04` |
| F5 | Data exposure and hidden context | A02 Security Misconfiguration; A04 Cryptographic Failures | LLM02 Sensitive Information Disclosure; LLM08 Hidden Context Exposure; LLM09 Vector and Embedding Weaknesses | Classify data; minimize context; tenant isolation; authorize retrieval; redact outputs/logs; keep secrets out of prompts; retention and deletion. | `credentials --checks secrets,logging` + `ai --checks llm02,llm08,llm09` + `owasp --checks a02,a04` |
| F6 | Memory and retrieval integrity | A08 Software or Data Integrity Failures; cache poisoning; stored XSS | LLM05 Data and Model Poisoning; LLM09 Vector and Embedding Weaknesses; ASI06 Memory and Context Poisoning | Provenance; validate before indexing; tenant isolation; approval for memory writes; TTL and rollback; version data/models. | `ai --checks llm05,llm09,asi06` + `owasp --checks a08` |
| F7 | Resource and failure containment | A06 Insecure Design; A10 Mishandling of Exceptional Conditions; API4 Unrestricted Resource Consumption; API6 Unrestricted Access to Sensitive Business Flows | LLM06 Unbounded Consumption; ASI08 Cascading Failures; ASI10 Rogue Agents | Quotas/rate limits; token/input/time limits; timeouts; bounded retries; circuit breakers; budgets; kill switch; fail closed; test failure paths. | `owasp --checks a06,a10` + `ai --checks llm06,asi08,asi10` |
| F8 | Configuration and boundary | A02 Security Misconfiguration; API8 Security Misconfiguration; API9 Improper Inventory Management; CORS, headers, TLS, debug mode, default services | ASI07 Insecure Inter-Agent Communication | Hardened defaults; exact CORS; security headers; TLS/mTLS; least exposure; config as code; segment networks; authenticate every endpoint. | `owasp --checks a02` + `probes --checks cors,headers,cookies` + `ai --checks asi07` |
| F9 | Logging, detection, and accountability | A09 Security Logging and Alerting Failures; API10 Unsafe Consumption of APIs; audit gaps; log injection; secrets in logs; NHI1 Improper Offboarding | ASI10 Rogue Agents (detection) | Structured logs; redaction; integrity/access control; alert thresholds; agent/tool action audit; retention; incident linkage. | `credentials --checks logging` + `owasp --checks a09` + `ai --checks asi10` |
| F10 | Output trust and human factors | A06 Insecure Design; A10 Mishandling of Exceptional Conditions (error behavior) | LLM07 Misinformation; ASI09 Human-Agent Trust Exploitation | Citations/provenance; expose uncertainty; human review for high stakes; generic errors; abuse cases; UI warnings; limit decision authority. | `ai --checks llm07,asi09` + `owasp --checks a06,a10` |

## Item dictionary

| Code | Official title | Family | Concrete verification |
| --- | --- | --- | --- |
| A01 | Broken Access Control | F1 | `owasp --checks a01`; manual: two-user IDOR, forced browsing |
| A02 | Security Misconfiguration | F8 | `owasp --checks a02` + `probes --checks headers,cors`; manual: debug mode, default accounts |
| A03 | Software Supply Chain Failures | F4 | `owasp --checks a03` + `devsecops`; manual: provenance review |
| A04 | Cryptographic Failures | F5 | `owasp --checks a04` + `credentials --checks hashing,keys` |
| A05 | Injection | F2 | `owasp --checks a05`; manual: per-sink payload class |
| A06 | Insecure Design | F7 | `owasp --checks a06`; manual: abuse-case review, idempotency |
| A07 | Authentication Failures | F3 | `owasp --checks a07` + `password` |
| A08 | Software or Data Integrity Failures | F4 | `owasp --checks a08` + `devsecops`; manual: artifact signature check |
| A09 | Security Logging and Alerting Failures | F9 | `credentials --checks logging` + `owasp --checks a09`; manual: alert routing |
| A10 | Mishandling of Exceptional Conditions | F7 | `owasp --checks a10`; manual: fault injection |
| LLM01 | Prompt Injection | F2 | `ai --checks llm01`; manual: indirect/RAG/tool-output injection |
| LLM02 | Sensitive Information Disclosure | F5 | `ai --checks llm02` + `credentials --checks secrets,logging` |
| LLM03 | Excessive Agency | F1 | `ai --checks llm03`; manual: tool authority review |
| LLM04 | Supply Chain | F4 | `ai --checks llm04` + `devsecops`; manual: model and MCP provenance |
| LLM05 | Data and Model Poisoning | F6 | `ai --checks llm05`; manual: dataset provenance |
| LLM06 | Unbounded Consumption | F7 | `ai --checks llm06`; manual: quota and budget review |
| LLM07 | Misinformation | F10 | manual: citation and human-review check |
| LLM08 | Hidden Context Exposure | F5 | `ai --checks llm08`; manual: client bundle and response inspection |
| LLM09 | Vector and Embedding Weaknesses | F6 | `ai --checks llm09`; manual: cross-tenant retrieval test |
| LLM10 | Improper Output Handling | F2 | `ai --checks llm10`; manual: sink enumeration |
| ASI01 | Agent Goal Hijack | F2 | `ai --checks asi01`; manual: objective-drift test |
| ASI02 | Tool Misuse and Exploitation | F1 | `ai --checks asi02`; manual: tool argument fuzzing |
| ASI03 | Identity and Privilege Abuse | F3 | `ai --checks asi03` + `devsecops`; manual: user-context propagation |
| ASI04 | Agentic Supply Chain Vulnerabilities | F4 | `ai --checks asi04`; manual: MCP server review |
| ASI05 | Unexpected Code Execution | F2 | `ai --checks asi05`; manual: sandbox escape review |
| ASI06 | Memory and Context Poisoning | F6 | `ai --checks asi06`; manual: poisoned-memory test |
| ASI07 | Insecure Inter-Agent Communication | F8 | `ai --checks asi07`; manual: message auth review |
| ASI08 | Cascading Failures | F7 | `ai --checks asi08`; manual: fault injection across agents |
| ASI09 | Human-Agent Trust Exploitation | F10 | manual: confirmation and warning review |
| ASI10 | Rogue Agents | F9 | `ai --checks asi10`; manual: kill-switch and revocation drill |
| API1 | Broken Object Level Authorization | F1 | `owasp --checks a01` |
| API2 | Broken Authentication | F3 | `password` + `owasp --checks a07` |
| API3 | Broken Object Property Level Authorization | F1 | `owasp --checks a01`; manual: mass-assignment test |
| API4 | Unrestricted Resource Consumption | F7 | `owasp --checks a06` |
| API5 | Broken Function Level Authorization | F1 | `owasp --checks a01`; manual: admin function test |
| API6 | Unrestricted Access to Sensitive Business Flows | F7 | `owasp --checks a06`; manual: anti-automation test |
| API7 | Server Side Request Forgery | F1 | `owasp --checks a01`; manual: metadata and private-IP test |
| API8 | Security Misconfiguration | F8 | `owasp --checks a02` + `probes` |
| API9 | Improper Inventory Management | F8 | `devsecops`; manual: old version and shadow host test |
| API10 | Unsafe Consumption of APIs | F9 | `owasp --checks a08`; manual: third-party response validation |

## Heuristic limits

- `A06 Insecure Design` (rate limit): the static rule reads one file at a time and cannot see upstream gateway or middleware rate limiters; this reference keeps the manual half (abuse-case and idempotency review).
- `A07 Authentication Failures` (JWT decode): the static rule reads one file for unverified decode calls without tracing wrapper helpers; this reference keeps the manual half (signature verification and algorithm allowlist review).
- `LLM03 Excessive Agency` (approval): the static rule reads one file to flag dangerous tool definitions lacking inline approval checks; this reference keeps the manual half (tool authority and cross-file confirmation flow review).
- `LLM06 Unbounded Consumption` (max tokens): the static rule reads one file for model/completion calls missing token or timeout bounds; this reference keeps the manual half (org-wide quota, concurrency, and budget review).
- `LLM09 Vector and Embedding Weaknesses` (tenant filter): the static rule reads one file for vector query calls missing a tenant filter in the call site; this reference keeps the manual half (cross-tenant retrieval isolation testing).
- `ASI04 Agentic Supply Chain Vulnerabilities` (pin): the static rule reads one file for unpinned MCP server or agent package references; this reference keeps the manual half (MCP server provenance, permissions, and update-channel review).
- `ASI07 Insecure Inter-Agent Communication` (message auth): the static rule reads one file for agent-to-agent dispatch lacking explicit sender/signature checks; this reference keeps the manual half (end-to-end message authentication and transport review).
- `ASI10 Rogue Agents` (kill switch): the static rule reads one file for agent loops lacking an abort/circuit-breaker guard; this reference keeps the manual half (kill-switch and credential revocation drill).
- `CICD-ROOT-001` (non-root container): the static rule reads one `Dockerfile` at a time and flags missing `USER` directives without resolving base-image defaults or runtime security contexts; the `devsecops-gates.md` reference keeps the manual half.

## Coverage rules

- Every code appears with its official title at least once: never a bare code in prose or tables.
- A code may appear short only in a command (`--checks a02`) or a rule ID (`CICD-ROOT-001`).
- Every family row names the full official title of each listed risk.
- A dropped-but-live risk stays in the map across edition updates (SQL injection is the canonical example).

## Verified against

Verified against OWASP Top 10, OWASP Top 10 for LLM Applications, OWASP Top 10 for Agentic Applications, OWASP API Security Top 10, OWASP ASVS, and MITRE CWE.
