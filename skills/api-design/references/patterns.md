# API Design Patterns Reference

Worked, vendor-neutral examples for the rules in `SKILL.md`. Language-agnostic HTTP plus TypeScript/JSON Schema; no framework boilerplate, no GraphQL, no HATEOAS.

## Idempotency Implementation

### 1. Derive the key from intent, not from a clock or a container

The client (or the caller building the request) generates the key from the *intent* plus a stable caller-scoped identifier, then reuses that exact key for every retry of the same intent.

```ts
// Good: stable across retries of the same business operation.
const key = `order:create:${tenantId}:${cartId}:${attemptSeq}`;
headers["Idempotency-Key"] = key;

// Anti-pattern: a new key per attempt defeats the whole mechanism.
headers["Idempotency-Key"] = randomUUID(); // retries look like new requests
headers["Idempotency-Key"] = String(Date.now()); // never identical twice
```

Rules:

- Key scope is the endpoint or operation, not the whole API.
- A retry of the same intent MUST reuse the key. A genuinely new intent MUST get a new key.
- Key length is bounded (for example 8-255 printable characters); reject garbage with `400`.

### 2. Claim the key atomically, never `SELECT`-then-`INSERT`

The idempotency record is claimed by a single statement whose unique constraint decides the winner. A read followed by a write leaves a TOCTOU window where two concurrent retries both see "absent" and both execute.

```sql
-- Good: one statement; a unique index on (tenant_id, operation, key) decides the winner.
INSERT INTO idempotency_keys (tenant_id, operation, key, request_hash, state, created_at)
VALUES ($1, $2, $3, $4, 'in_progress', now())
ON CONFLICT (tenant_id, operation, key) DO NOTHING
RETURNING id;
-- Row returned  -> this request owns the claim, do the work.
-- No row        -> another request already claimed it, follow the in-flight policy.
```

Scope the claim by the authenticated tenant/caller, not by the key string alone: the key value is client-supplied, so an unscoped `(operation, key)` index lets two tenants that send the same key collide (and can replay one tenant's stored response to another).

```ts
// Anti-pattern: two concurrent retries both pass the check.
const existing = await db.findKey(op, key); // TOCTOU window opens here
if (!existing) await db.insertKey(op, key);
```

### 3. Guard against a reused key with a different body

Store a hash of the canonical request payload with the claim. If the key already exists but the hash differs, the caller reused a key for a different intent: reject with `422 Unprocessable Entity` (or `409 Conflict` if your standard treats key reuse as a state conflict). Never silently return the old response to a different request.

```http
POST /api/orders
Idempotency-Key: order:create:t_42:cart_9:1
Content-Type: application/json

{ "cartId": "cart_9", "total": 4200 }

422 Unprocessable Entity
{ "error": { "code": "idempotency_key_reused", "message": "This Idempotency-Key was already used with a different request body." } }
```

### 4. Have an explicit in-flight duplicate policy

A retry can arrive while the first request is still running. Pick one policy per endpoint and document it:

| Policy | Response while first request is in flight | Use when |
| --- | --- | --- |
| Reject | `409 Conflict` with `Retry-After` | Work is short and the client can retry shortly |
| Bounded wait | Hold the duplicate until the first completes (server timeout, then `409`) | Work is short and a fast duplicate response is valuable |
| Async accept | `202 Accepted` with a status monitor URL | Work is long-running or queued |

```http
409 Conflict
Retry-After: 2
{ "error": { "code": "idempotency_in_progress", "message": "An identical request is still being processed." } }
```

### 5. Model three outcomes, not two

Every idempotent operation must distinguish success, failure, and *unknown* (claim exists, outcome not yet recorded, for example the process crashed mid-work).

- **Success:** replay the stored status and body verbatim, including the same resource ID.
- **Failure:** replay the stored error. Do not re-run work whose side effects may be partial.
- **Unknown:** the claim is `in_progress` past its lease, or the worker died. Resolve it explicitly (recover, mark failed, or ask the client to retry with a new key); never treat unknown as success.

### 6. Retain keys longer than the longest retry chain

Keep idempotency records for at least as long as any client, proxy, queue, or DLQ can replay the request — the longest of: client retry budget, gateway retry window, queue redelivery, DLQ replay policy. A TTL shorter than that chain reopens the duplicate-side-effect window.

```sql
DELETE FROM idempotency_keys
WHERE created_at < now() - interval '7 days'; -- >= longest retry/DLQ chain
```

Also index the keys by `(tenant_id, operation, key)` and by `created_at` so the sweep is cheap and the claim is O(log n).

## Status Codes & Structured Errors

Use the status code for the class of outcome and the body for the machine-readable detail. Never encode the outcome only in the body, and never leak stack traces, SQL, or internal identifiers into `500`.

| Status | Meaning | Typical trigger |
| --- | --- | --- |
| `400 Bad Request` | Malformed request | Bad JSON, missing required header, wrong content type |
| `401 Unauthorized` | Not authenticated | Missing or expired credentials |
| `403 Forbidden` | Authenticated, not allowed | Scope, role, or tenant policy denies the action |
| `404 Not Found` | Resource absent (or hidden by policy) | Unknown ID, or caller may not know it exists |
| `409 Conflict` | State conflict | Version mismatch, key in flight, duplicate unique value |
| `422 Unprocessable Entity` | Well-formed but semantically invalid | Field validation, business rule, idempotency hash mismatch |
| `429 Too Many Requests` | Rate or quota limit | Include `Retry-After` and `RateLimit-*` headers |
| `500 Internal Server Error` | Unexpected server fault | Log the detail; return a generic message and correlation ID |

One shape everywhere:

```json
{
  "error": {
    "code": "order_total_exceeds_limit",
    "message": "Order total exceeds the tenant limit.",
    "details": [
      { "field": "total", "code": "max_exceeded", "message": "Must be <= 100000." }
    ]
  }
}
```

`code` is stable, snake_case, and part of the contract; `message` is human-facing and may change; `details` is optional and structured, never a stringified exception.

Rate limiting response:

```http
429 Too Many Requests
Retry-After: 30
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 30
{ "error": { "code": "rate_limited", "message": "Too many requests. Retry after 30 seconds." } }
```

## Pagination: Cursor vs. Offset

| Situation | Choose | Why |
| --- | --- | --- |
| Large or mutating collection, infinite scroll, sync/export | Cursor | Stable under inserts/deletes; no deep-offset cost |
| Small, mostly static table with page numbers and random jump | Offset | `page`/`pageSize` and total counts are natural |
| Need an exact total count on a big set | Cursor + separate count endpoint/cached count | Counting every page is expensive |

Cursor response — the cursor is opaque and encodes the sort key, and filters are preserved:

```http
GET /api/tasks?status=open&sort=-createdAt&cursor=eyJpZCI6InRhc2tfMTIzIn0&limit=50

200 OK
{
  "items": [
    { "id": "task_124", "title": "Ship contract", "status": "open", "createdAt": "<ISO-8601-UTC>" }
  ],
  "nextCursor": "eyJpZCI6InRhc2tfMTI0In0",
  "hasMore": true
}
```

Offset response — keep the same filters and sort on every page:

```http
GET /api/tasks?status=open&sort=-createdAt&page=2&pageSize=50

200 OK
{
  "items": [ { "id": "task_074", "title": "Review schema", "status": "open" } ],
  "pagination": { "page": 2, "pageSize": 50, "totalItems": 312, "totalPages": 7 }
}
```

Rules for both:

- Bound `limit` or `pageSize` server-side; reject or clamp values above the maximum.
- Sort must be deterministic and end with a unique tiebreaker (`id`), or pages can duplicate/skip rows.
- Treat cursors as opaque. Reject malformed or tampered cursors with `400`.
- Document whether `sort` fields are indexed; an unindexed sort on a big table defeats pagination.

## Type & Boundary Validation Patterns

Validate at system edges only: route handlers, queue consumers, config/env, and *every* third-party response (it is untrusted data, not a trusted type). Trust typed internal boundaries instead of re-validating the same object in every layer.

```ts
// 1. Route handler: parse raw input into a typed value or fail with 400/422.
const CreateTaskBody = z.object({
  title: z.string().min(1).max(120),
  priority: z.enum(["low", "normal", "high"]),
  dueAt: z.string().datetime().optional(),
});

export async function createTask(raw: unknown) {
  const body = CreateTaskBody.safeParse(raw);
  if (!body.success) return problem(422, "validation_failed", body.error.issues); // returns { error: { code, message, details } }
  return tasks.create(body.data);
}
```

```ts
// 2. Third-party response: validate before use, even though the SDK is typed.
const VendorInvoice = z.object({ id: z.string(), amount: z.number().int().nonnegative() });

const res = await vendor.fetchInvoice(id);
const invoice = VendorInvoice.parse(await res.json()); // throws/turns into 502 on drift
```

```ts
// 3. Separate Input and Output schemas; never reuse the DB row as the API type.
type TaskInput = { title: string; priority: Priority; dueAt?: string };
type TaskOutput = { id: TaskId; title: string; priority: Priority; status: TaskStatus; createdAt: string };

// 4. Discriminated unions for state variants — impossible states stay unrepresentable.
type Task =
  | { status: "open"; assigneeId?: UserId }
  | { status: "done"; assigneeId: UserId; completedAt: string }
  | { status: "cancelled"; reason: string };

// 5. Branded IDs so a userId cannot be passed where a taskId is expected.
type Brand<T, B> = T & { readonly __brand: B };
type TaskId = Brand<string, "TaskId">;
type UserId = Brand<string, "UserId">;
```

Naming: consistent casing per API (usually `camelCase` in JSON), `is`/`has`/`can` prefixes for booleans, and plural collection names. IDs are opaque strings; never expose auto-increment integers as public identifiers.

## Versioning & Deprecation Headers

Prefer additive evolution under the One-Version Rule: extend the existing contract instead of forking parallel versions. When a breaking change is unavoidable, pick one version mechanism and use it consistently.

| Mechanism | Example | Trade-off |
| --- | --- | --- |
| URL path | `GET /v2/orders` | Obvious, cache/proxy friendly, duplicates routes |
| Header | `Accept: application/vnd.acme.v2+json` | Clean URLs, harder to test and cache |
| Query | `GET /orders?api-version=<YYYY-MM-DD>` | Simple, easy to forget, pollutes the query surface |

Deprecation sequence (at least one release of overlap):

```http
GET /v1/orders/ord_123

200 OK
Deprecation: <RFC-1123-deprecation-date>
Sunset: <RFC-1123-sunset-date>
Link: </v2/orders/ord_123>; rel="successor-version"
```

Rules:

- Announce deprecation with `Deprecation` and a removal date with `Sunset`; both dates are visible in docs and changelog.
- Point callers at the replacement with `Link: <url>; rel="successor-version"`.
- Keep the old behavior working until `Sunset`; do not change semantics while deprecating.
- Monitor usage of deprecated fields/versions before removing them; silent removal is a breaking change.
