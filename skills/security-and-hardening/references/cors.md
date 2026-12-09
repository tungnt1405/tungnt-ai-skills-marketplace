# CORS Reference

Use this when reviewing Cross-Origin Resource Sharing behavior, browser-origin access, frontend/backend origin policy, cookie credentials, or `Access-Control-*` headers.

## Core Rules

| Concern | Rule |
| --- | --- |
| Authorization | CORS is not authorization. Protected resources still need authentication, object-level authorization, and CSRF controls where relevant. |
| Origins | Allow exact origins only: scheme, host, and port. Do not use broad suffix, prefix, substring, or unanchored regex checks (e.g., `^https://example\.com` matches `https://example.com.evil.com`). |
| Subdomains | Never wildcard-trust all subdomains (`*.example.com`) unless every subdomain is strictly controlled and free of XSS, dangling CNAMEs, or third-party SaaS hosting. |
| Credentials | Use `Access-Control-Allow-Credentials: true` only when cookies or HTTP auth are required. Never pair credentialed access with wildcard origins. |
| Wildcards | `Access-Control-Allow-Origin: *` is only acceptable for public, non-sensitive, non-credentialed resources. |
| Null origin | Do not allow `Origin: null` unless there is a specific documented reason and no sensitive data exposure; sandboxed `<iframe>`s and `file://` pages can forge `Origin: null`. |
| Dynamic origins | When returning a specific origin dynamically, include `Vary: Origin` and ensure CDNs/reverse proxies preserve it in the cache key so one origin's response is never served to another. |
| Simple vs Preflight | CORS does not block "simple" requests (`GET`, `HEAD`, `POST` with form/text content-types) from reaching the server — CSRF tokens or `SameSite` cookies are still mandatory for state changes. |
| Private networks | For browser-accessible local/internal services, enforce Private Network Access preflight checks and never expose loopback/intranet endpoints via permissive CORS. |
| Reflection | Do not reflect arbitrary `Origin` values into `Access-Control-Allow-Origin`. Reflect only after an exact allowlist match. |
| Preflight | Treat `OPTIONS` handling as policy, not as a bypass. Allowed methods and headers should be minimal. |
| Exposed headers | Expose only response headers that browser JavaScript actually needs. |

## Safe Pattern

```typescript
const ALLOWED_ORIGINS = new Set([
  'https://app.example.com',
  'https://admin.example.com',
]);

function corsHeaders(origin: string | undefined) {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return {};
  }

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Vary': 'Origin',
  };
}
```

Tighten the allowed methods and headers per route when the framework makes that practical.

## Dangerous Patterns

```typescript
// Reflects any attacker-controlled Origin.
res.setHeader('Access-Control-Allow-Origin', req.headers.origin);

// Substring checks can be bypassed by attacker-controlled hostnames.
if (origin.includes('example.com')) allow(origin);

// Credentials plus broad origin exposure leaks sensitive responses.
res.setHeader('Access-Control-Allow-Origin', origin);
res.setHeader('Access-Control-Allow-Credentials', 'true');
```

## Review Checklist

- [ ] Every protected endpoint enforces authorization independent of CORS.
- [ ] Allowed origins are exact strings, including scheme and port where applicable.
- [ ] Origin reflection occurs only after an allowlist match.
- [ ] `Access-Control-Allow-Credentials` is absent unless cookies or HTTP auth are required.
- [ ] Wildcard origin is used only for public, non-sensitive, non-credentialed resources.
- [ ] `Origin: null` is denied unless explicitly justified.
- [ ] Dynamic `Access-Control-Allow-Origin` responses include `Vary: Origin`.
- [ ] Allowed methods, allowed headers, and exposed headers are minimal.
- [ ] CSRF protections are present for cookie-authenticated state-changing requests.

## Live verification

Run the active HTTP CORS probe against a running loopback instance:

```bash
node skills/security-and-hardening/scripts/run-security-checks.mjs --groups probes --checks cors --url http://127.0.0.1:3000
```

- `probes --checks cors` sends an `OPTIONS` preflight request with a foreign `Origin` (`https://probe.invalid`) to a loopback target and reports arbitrary `Origin` reflection (`CORS-REFLECT-001`), wildcard `Access-Control-Allow-Origin: *` combined with `Access-Control-Allow-Credentials: true` (`CORS-WILDCRED-001`), and permissive wildcard responses (`CORS-WILD-001`); also inspect responses for missing `Vary: Origin` whenever a specific origin is returned dynamically.
- Non-loopback targets are refused by default and require explicit `--i-own-this-target` authorization.

## Verified against

Verified against WHATWG Fetch Standard (CORS & Private Network Access), MDN CORS guide, PortSwigger Web Security Academy (CORS vulnerabilities), OWASP CORS Cheat Sheet, and OWASP Top 10 (`A02 Security Misconfiguration`).
