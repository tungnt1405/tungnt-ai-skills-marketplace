/**
 * Loopback-guarded active HTTP probe for CORS, security headers, cookie flags, and error leaks.
 * @module probes/http
 */

import { SCHEMA_VERSION, SEVERITY_ORDER, makeFinding, summarize } from '../lib/scan-core.mjs';

const PROBE_ORIGIN = 'https://probe.invalid';
const ERROR_LEAK_PATTERN = /Traceback \(most recent call last\)|Exception in thread|at \S+ \(.*:\d+:\d+\)/;
const IPV4_LOOPBACK_PATTERN = /^127\.(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){2}$/;

/** Probe group metadata exported for CLI orchestration. */
export const GROUP = Object.freeze({
  name: 'probes',
  checks: Object.freeze(['cors', 'headers', 'cookies', 'errors']),
  network: true,
});

/**
 * Determine whether a hostname refers to a loopback address.
 * @param {string} hostname
 * @returns {boolean}
 */
export function isLoopback(hostname) {
  if (typeof hostname !== 'string') return false;
  const normalized = hostname.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1') {
    return true;
  }
  return IPV4_LOOPBACK_PATTERN.test(normalized);
}

function normalizeHeaders(headers) {
  const map = new Map();
  for (const [name, value] of headers.entries()) {
    map.set(name.toLowerCase(), value);
  }
  return map;
}

function resolveChecks(checks) {
  const requested = Array.isArray(checks) && checks.length > 0 ? checks : GROUP.checks;
  return [...new Set(requested.filter((check) => GROUP.checks.includes(check)))];
}

function createProbeFinding(url, details) {
  return makeFinding({
    group: GROUP.name,
    url,
    line: 0,
    ...details,
  });
}

function evaluateCors(url, corsHeaders) {
  if (!corsHeaders) return [];
  const acao = corsHeaders.get('access-control-allow-origin')?.trim() ?? '';
  if (!acao) return [];
  const acac = corsHeaders.get('access-control-allow-credentials')?.trim().toLowerCase() ?? '';

  if (acao === PROBE_ORIGIN) {
    return [createProbeFinding(url, {
      id: 'CORS-REFLECT-001',
      check: 'cors',
      category: 'CORS',
      severity: 'high',
      message: 'Access-Control-Allow-Origin reflects arbitrary untrusted Origin header.',
      fix: 'Validate Origin against an explicit allowlist before setting Access-Control-Allow-Origin.',
      evidence: `Access-Control-Allow-Origin: ${acao}${acac ? `; Access-Control-Allow-Credentials: ${acac}` : ''}`,
    })];
  }

  if (acao === '*' && acac === 'true') {
    return [createProbeFinding(url, {
      id: 'CORS-WILDCRED-001',
      check: 'cors',
      category: 'CORS',
      severity: 'high',
      message: 'Wildcard Access-Control-Allow-Origin combined with Access-Control-Allow-Credentials: true.',
      fix: 'Restrict Access-Control-Allow-Origin to trusted origins when credentials are enabled.',
      evidence: 'Access-Control-Allow-Origin: *; Access-Control-Allow-Credentials: true',
    })];
  }

  if (acao === '*') {
    return [createProbeFinding(url, {
      id: 'CORS-WILD-001',
      check: 'cors',
      category: 'CORS',
      severity: 'low',
      message: 'Wildcard Access-Control-Allow-Origin permits cross-origin reads from any site.',
      fix: 'Confirm the endpoint only serves public non-sensitive data or restrict allowed origins.',
      evidence: 'Access-Control-Allow-Origin: *',
    })];
  }

  return [];
}

function evaluateCookies(url, headers) {
  const setCookies = headers.getSetCookie?.() ?? [headers.get('set-cookie')].filter(Boolean);
  const findings = [];

  for (const rawCookie of setCookies) {
    const parts = rawCookie.split(';').map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    const cookieName = parts[0].split('=')[0].trim() || '(unnamed)';
    const attrs = parts.slice(1).map((attr) => attr.toLowerCase());

    if (!attrs.includes('httponly')) {
      findings.push(createProbeFinding(url, {
        id: 'CORS-COOKIE-001',
        check: 'cookies',
        category: 'CORS',
        severity: 'medium',
        message: `Cookie "${cookieName}" is missing the HttpOnly attribute.`,
        fix: 'Add the HttpOnly flag to session and sensitive cookies.',
        evidence: `Set-Cookie: ${cookieName}=...`,
      }));
    }

    if (!attrs.some((attr) => attr === 'samesite' || attr.startsWith('samesite='))) {
      findings.push(createProbeFinding(url, {
        id: 'CORS-SAMESITE-001',
        check: 'cookies',
        category: 'CORS',
        severity: 'low',
        message: `Cookie "${cookieName}" is missing the SameSite attribute.`,
        fix: 'Set SameSite=Lax or SameSite=Strict on cookies unless cross-site use requires SameSite=None; Secure.',
        evidence: `Set-Cookie: ${cookieName}=...`,
      }));
    }
  }

  return findings;
}

function evaluateHeaders(url, parsedUrl, status, headers) {
  const findings = [];

  if (!headers.has('content-security-policy')) {
    findings.push(createProbeFinding(url, {
      id: 'HDR-MISSING-CSP-001',
      check: 'headers',
      category: 'HDR',
      severity: 'low',
      message: 'Response is missing a Content-Security-Policy header.',
      fix: 'Configure a restrictive Content-Security-Policy header.',
      evidence: 'Missing Content-Security-Policy',
    }));
  }

  if (headers.get('x-content-type-options')?.trim().toLowerCase() !== 'nosniff') {
    findings.push(createProbeFinding(url, {
      id: 'HDR-MISSING-NOSNIFF-001',
      check: 'headers',
      category: 'HDR',
      severity: 'medium',
      message: 'Response is missing X-Content-Type-Options: nosniff.',
      fix: 'Set X-Content-Type-Options: nosniff on HTTP responses.',
      evidence: headers.get('x-content-type-options') ?? 'Missing X-Content-Type-Options',
    }));
  }

  if (!headers.has('x-frame-options')) {
    findings.push(createProbeFinding(url, {
      id: 'HDR-MISSING-FRAME-001',
      check: 'headers',
      category: 'HDR',
      severity: 'low',
      message: 'Response is missing an X-Frame-Options header.',
      fix: 'Set X-Frame-Options: DENY or SAMEORIGIN (or CSP frame-ancestors).',
      evidence: 'Missing X-Frame-Options',
    }));
  }

  if (parsedUrl.protocol === 'https:' && !headers.has('strict-transport-security')) {
    findings.push(createProbeFinding(url, {
      id: 'HDR-MISSING-HSTS-001',
      check: 'headers',
      category: 'HDR',
      severity: 'medium',
      message: 'HTTPS response is missing a Strict-Transport-Security header.',
      fix: 'Set Strict-Transport-Security with an appropriate max-age.',
      evidence: 'Missing Strict-Transport-Security',
    }));
  }

  if (status >= 300 && status < 400 && headers.has('location')) {
    const location = headers.get('location');
    try {
      const dest = new URL(location, parsedUrl);
      if (dest.hostname.toLowerCase() !== parsedUrl.hostname.toLowerCase()) {
        findings.push(createProbeFinding(url, {
          id: 'HDR-REDIRECT-001',
          check: 'headers',
          category: 'HDR',
          severity: 'medium',
          message: `Redirect response points to external host "${dest.hostname}".`,
          fix: 'Validate redirect targets against an allowlist of trusted hosts or relative paths.',
          evidence: `Location: ${location}`,
        }));
      }
    } catch {
      // Ignore malformed Location headers during cross-host comparison.
    }
  }

  return findings;
}

function evaluateErrorLeak(url, body) {
  const match = ERROR_LEAK_PATTERN.exec(body);
  if (!match) return [];
  return [createProbeFinding(url, {
    id: 'HDR-ERROR-LEAK-001',
    check: 'errors',
    category: 'HDR',
    severity: 'medium',
    message: 'Response body exposes stack trace or internal error details.',
    fix: 'Return generic error responses to clients and log detailed stack traces server-side.',
    evidence: match[0].slice(0, 120),
  })];
}

/**
 * Probe an HTTP(S) endpoint for CORS, header, cookie, and error-leak issues.
 * Refuses non-loopback targets unless allowNonLoopback is true.
 * @param {{ url: string, checks?: string[], allowNonLoopback?: boolean }} options
 */
export async function probe({ url, checks, allowNonLoopback = false } = {}) {
  const parsedUrl = new URL(url);
  if (!allowNonLoopback && !isLoopback(parsedUrl.hostname)) {
    throw new Error('probes refuses non-loopback target; pass --i-own-this-target');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`Unsupported probe protocol: ${parsedUrl.protocol}`);
  }

  const activeChecks = resolveChecks(checks);
  const checkSet = new Set(activeChecks);
  const findings = [];

  let optionsHeaders = null;
  if (checkSet.has('cors')) {
    const optionsRes = await fetch(parsedUrl, {
      method: 'OPTIONS',
      redirect: 'manual',
      headers: {
        Origin: PROBE_ORIGIN,
        'Access-Control-Request-Method': 'GET',
      },
    });
    optionsHeaders = normalizeHeaders(optionsRes.headers);
    await optionsRes.body?.cancel();
  }

  const needsGet = checkSet.has('headers')
    || checkSet.has('cookies')
    || checkSet.has('errors')
    || (checkSet.has('cors') && !optionsHeaders?.has('access-control-allow-origin'));

  let getRes = null;
  let getHeaders = null;
  let getBody = '';
  if (needsGet) {
    getRes = await fetch(parsedUrl, {
      method: 'GET',
      redirect: 'manual',
    });
    getHeaders = normalizeHeaders(getRes.headers);
    if (checkSet.has('errors')) {
      getBody = await getRes.text();
    } else {
      await getRes.body?.cancel();
    }
  }

  if (checkSet.has('cors')) {
    const corsHeaders = optionsHeaders?.has('access-control-allow-origin')
      ? optionsHeaders
      : getHeaders;
    findings.push(...evaluateCors(url, corsHeaders));
  }

  if (checkSet.has('headers') && getRes && getHeaders) {
    findings.push(...evaluateHeaders(url, parsedUrl, getRes.status, getHeaders));
  }

  if (checkSet.has('cookies') && getRes) {
    findings.push(...evaluateCookies(url, getRes.headers));
  }

  if (checkSet.has('errors')) {
    findings.push(...evaluateErrorLeak(url, getBody));
  }

  findings.sort((a, b) => (SEVERITY_ORDER[b.severity] ?? -1) - (SEVERITY_ORDER[a.severity] ?? -1));

  return {
    schemaVersion: SCHEMA_VERSION,
    group: GROUP.name,
    target: url,
    checks: activeChecks,
    manual: [],
    findings,
    summary: summarize(findings),
  };
}
