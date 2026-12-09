# Logging and Alerting

Use this when adding security logging, audit trails, redaction, log storage, or alert rules.

## Events to log

Capture security-relevant successes and failures so incidents can be reconstructed and attributed (`A09 Security Logging and Alerting Failures`, `ASI10 Rogue Agents`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Missing authentication or session audit events | Brute-force, credential stuffing, and session hijack attempts leave no trail | Log authentication success and failure, MFA challenges, and session failures such as invalid/expired tokens (OWASP Logging Cheat Sheet) | `manual`: trigger login success, login failure, and invalid-session calls and inspect emitted log events |
| Missing authorization or validation failure logs | Enumeration, IDOR probing, and injection attempts go undetected | Log authorization denials (HTTP 403 / policy rejections) and schema validation failures with failure reason codes (OWASP Logging Cheat Sheet) | `manual`: send an unauthorized cross-tenant request and malformed payload and confirm both log an event |
| Unaudited admin actions, key use, or data exports | Privilege abuse, key misuse, or bulk exfiltration cannot be investigated | Log every admin action, cryptographic/API key operation, and bulk data export with actor and target identifiers (ASVS 5.0.0 V16) | `manual`: run an admin mutation, key-use path, and export endpoint and confirm audit records exist |

## Data to exclude

Never write credentials, secrets, session material, or raw request payloads into logs (`A09 Security Logging and Alerting Failures`, `LLM02 Sensitive Information Disclosure`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Passwords, tokens, API keys, or session IDs in logs | Log readers or third-party log sinks gain live credentials | Never log passwords, bearer tokens, session IDs, cryptographic keys, or `Authorization` headers; allowlist safe fields (OWASP Logging Cheat Sheet) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials,owasp --checks logging,a09` (`LOG-SECRET-001`, `A09-SECRETLOG-001`) |
| Full request bodies or unredacted PII logged | Payment data, secrets, and personal records leak into log storage | Never log raw `req.body` or unredacted PII; redact or omit sensitive fields before serialization (ASVS 5.0.0 V16) | `node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks logging` (`LOG-BODY-001`) |

## Format

Emit single-line structured JSON with bounded, sanitized fields to prevent log injection (`A09 Security Logging and Alerting Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Unstructured text logs lacking correlation fields | Incident responders cannot correlate events across services or requests | Log structured JSON containing `eventId`, `actor`, `action`, `target`, `result`, `requestId`, and UTC `timestamp` (OWASP Logging Cheat Sheet) | `manual`: inspect emitted JSON logs for all seven required schema fields |
| Unsanitized newlines or unbounded user strings | Attackers forge fake log entries or bloat log storage (`CR`/`LF` injection) | Escape control characters and line delimiters (`\r`, `\n`, `\t`), and truncate user-controlled values to a bounded length (OWASP Logging Cheat Sheet) | `manual`: send an input containing `\n{"result":"allow"}` and confirm it is escaped and bounded inside one JSON line |

```json
{"eventId":"auth.login.failure","actor":"user:anon","action":"login","target":"account:alice@example.com","result":"deny","requestId":"req_9f3c2a1b","timestamp":"2026-12-09T02:30:00.000Z"}
```

## Integrity and access

Protect audit trails against tampering, truncation, and unauthorized reads (`A09 Security Logging and Alerting Failures`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| Logs modifiable by application or compromised host | Attackers delete or rewrite local log files to hide intrusion | Ship logs off-host to append-only or WORM storage with strict least-privilege read access (ASVS 5.0.0 V16) | `manual`: verify log-shipper IAM/ACL permissions forbid update/delete from application workloads |
| Drifting or local-timezone log timestamps | Cross-service timelines fail to align during incident triage | Synchronize clocks via NTP and record timestamps in UTC ISO-8601 format (OWASP Logging Cheat Sheet) | `manual`: inspect timestamps across services to confirm UTC `Z` suffix and clock alignment |

## Alerting

Turn high-signal audit events into routed, tested alerts (`A09 Security Logging and Alerting Failures`, `A10 Mishandling of Exceptional Conditions`).

| Problem | What goes wrong | Recommended control (source) | Verification |
| --- | --- | --- | --- |
| High-value security events logged without alerts | Active credential stuffing, privilege escalation, or exfiltration goes unnoticed for days | Define at least one alert rule per high-value event: auth failure spikes, repeated authorization denials, admin/privilege changes, anomalous key use, and bulk data exports (ASVS 5.0.0 V16) | `manual`: inspect alerting rules to confirm coverage for each high-value event class |
| Alert pipeline configured but never tested | Broken webhooks, silent throttling, or missing permissions fail silently during an incident | Test the full alert path end-to-end (emit event -> rule trigger -> on-call destination) on a regular schedule (OWASP Logging Cheat Sheet) | `manual`: trigger a synthetic test event in staging and confirm the alert reaches the target channel |

## Verification

```bash
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups credentials --checks logging
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups owasp --checks a09
```

- Automated checks: `logging` (`LOG-SECRET-001`, `LOG-BODY-001`) and `a09` (`A09-SECRETLOG-001`).
- Manual checks: confirm required event coverage (auth, authz, validation, session, admin, key use, data export), structured JSON schema with bounded/escaped fields, append-only restricted storage, and tested end-to-end alert delivery.

## Verified against

Verified against NIST SP 800-92 (Guide to Computer Security Log Management), MITRE CWE-117 (Log Injection) & CWE-532 (Sensitive Info in Logs), OWASP Logging Cheat Sheet, OWASP `A09 Security Logging and Alerting Failures`, and OWASP ASVS (Security Logging and Error Handling).
