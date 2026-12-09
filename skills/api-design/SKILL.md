---
name: api-design
description: Use when the brainstorming skill is activated and invokes this skill; the skill is a supporting lens for brainstorming evaluation, design, and edits when working with APIs
---

# API Design

## Overview

Design the contract before implementation. A good API is resource-oriented, predictable, retryable, diagnosable, and stable over time.

Two laws govern every decision:

- **Hyrum's Law:** with enough users, every observable behavior — status codes, error text, field order, defaults, timing — becomes a dependency someone relies on. Design the observable surface as contract, not just the documented fields.
- **One-Version Rule:** extend the existing contract instead of shipping parallel versions. Every live version multiplies maintenance, testing, and client ambiguity; fork a version only for an unavoidable breaking change with a deprecation plan.

Use stricter local API standards first.

## When to Use

- Creating or changing REST/HTTP endpoints or public service contracts.
- Defining request, response, error, pagination, filtering, sorting, or SDK-facing schemas.
- Planning versioning, deprecation, idempotency, retries, long-running operations, rate limits, or compatibility.
- Reviewing an API for breaking changes or inconsistent behavior.

Do not use for private helpers unless they cross a team, package, process, or deployment boundary.

## Domain Workflow Trigger

<HARD-GATE>
ONLY ACTIVATE when invoked by the `brainstorming` skill. DO NOT automatically activate the skill, do not activate after other skills except the `brainstorming` skill.

IF not `brainstorming`, stop and return the message "The api-design skill was not activated because it was invoked by a skill other than `brainstorming`."

IF the `brainstorming` skill invokes to request support, notify `Using the api-design skill to work...`

IF the user self-activates by calling `/api-design` directly, only perform the exact task that the domain skill is responsible for and provide suggestions for the user.

```plaintext
Suggestion: To continue, use:

/brainstorming Based on the analysis from the /api-design skill above, continue building the spec and detailed implementation plan to execute.
```

ABSOLUTELY NO CODING, NO EDITING FILES when using the `api-design` skill.
</HARD-GATE>

This is a domain skill for API contract design. It supplies API design judgment inside the selected process workflow; it does not choose or replace `brainstorming` or review skills.

During `brainstorming`, invoke it when the work involves designing, creating, updating, or reviewing REST/HTTP API contracts. During execution or review, it is not auto-activated: the contract decisions produced during `brainstorming` are the passive checklist that implementation and review work against. If execution reveals a contract gap, stop and notify `brainstorming` to analyze it.

Do not invoke this skill for generic backend logic, private helpers, database-only changes, UI-only work, or implementation tasks that do not expose or change an API contract.

## TDD Trigger Coverage

These are the RED scenarios this skill must prevent:

| Trigger | Baseline failure | Skill counter |
| --- | --- | --- |
| "Just add a simple CRUD API quickly" | Verb URLs, handler-first design, no pagination | Contract-first resources, method semantics, list rules |
| "Ship now, document errors later" | Raw exceptions or mixed error shapes | One structured error shape and stable machine codes |
| "We can change this field; only our app uses it" | Breaking field/type/requiredness changes | Additive evolution and compatibility review |
| "POST is fine; clients can retry manually" | Duplicate side effects on retries | Idempotency/repeatability requirement |
| "Third-party API already validates this" | Untrusted external data enters logic | Boundary validation for all external input |
| "The gateway will throttle it; no need to say so" | Clients retry blind and amplify load | Explicit `429` + `Retry-After` contract |
| "The key check is probably fast enough" | Two concurrent retries both pass a read-then-write check | Atomic unique-constraint idempotency claim |

## Core Pattern

| Concern | Rule |
| --- | --- |
| Resources | Clear plural nouns and readable URLs; never verb paths such as `/createTask`. IDs are opaque strings. |
| Contract | Define typed request, response, and error schemas before handlers; separate Input from Output types. |
| Methods | `GET` reads, `PATCH` partially updates, `PUT` replaces, `POST` creates service-named resources or actions, `DELETE` removes. |
| Idempotency & Retries | Make every operation retry-safe. Risky `POST` requires an `Idempotency-Key` with an atomic claim, not a best-effort check. |
| Lists | Paginate from v1. Cursor for large or mutating sets; offset only for small static sets with page jumping. Filters and sort survive every page. |
| Validation | Validate at system edges only: path/query/headers/body, config/env, and every third-party response. Trust typed internal boundaries. |
| Errors & Status | One structured error shape everywhere. `400` malformed, `401` unauthenticated, `403` forbidden, `404` absent, `409` state conflict, `422` semantic/validation failure, `500` unexpected fault with no internals leaked. |
| Rate Limiting | Declare limits; return `429 Too Many Requests` with `Retry-After` and `RateLimit-*` headers, plus a stable `rate_limited` error code. |
| Evolution & Versioning | Add optional fields or extensible enum values; never remove fields, change meaning/type, or make optional data required. Prefer the One-Version Rule; publish `Deprecation`/`Sunset` dates for any breaking change. |
| Concurrency | Use `ETag`/`If-Match` (or equivalent version checks) whenever updates can conflict; return `409` or `412` on mismatch. |
| Async work | Return `202 Accepted` with a status monitor URL; the monitor supports `GET`, status, and `Retry-After` while incomplete. |

## Honouring Idempotency Keys

Six non-negotiable mechanics; worked code in [`references/patterns.md`](references/patterns.md#idempotency-implementation):

1. **Intent-derived key** — the key encodes the caller, intent, and attempt sequence, and is reused on every retry. Never generate `randomUUID()` or `Date.now()` per attempt.
2. **Atomic claim via unique constraint** — one `INSERT ... ON CONFLICT DO NOTHING` on `(tenant_id, operation, key)` (scoped to the authenticated tenant/caller so keys cannot collide across tenants). A `SELECT`-then-`INSERT` leaves a TOCTOU window where both duplicates execute.
3. **Payload hash guard** — store a payload hash of the canonical body; a known key with a different hash is key reuse and must fail `422`, never replay the old response.
4. **Explicit in-flight policy** — choose and document one per endpoint: `409 Conflict` with `Retry-After`, a bounded wait, or `202 Accepted` with a monitor.
5. **Three outcomes** — success and failure replay the stored result verbatim; *unknown* (stale `in_progress` claim) must be resolved explicitly, never assumed successful.
6. **Retention TTL** — keep idempotency records at least as long as the longest retry, queue redelivery, or DLQ replay chain. A shorter TTL reopens duplicate side effects.

## Example

```http
GET /api/tasks?cursor=eyJpZCI6InRhc2tfMTIzIn0&status=open&sort=-createdAt
200 OK
{
  "items": [{ "id": "task_124", "title": "Review contract", "status": "open", "etag": "\"67ab43\"" }],
  "nextCursor": "eyJpZCI6InRhc2tfMTI0In0"
}

PATCH /api/tasks/task_124
If-Match: "67ab43"
Content-Type: application/merge-patch+json
{ "title": "Review API contract" }

422 Unprocessable Entity
{ "error": { "code": "invalid_task_title", "message": "Task title must be 1-120 characters.", "details": [{ "field": "title", "code": "length", "message": "Must be 1-120 characters." }] } }
```

Why this works: the list is bounded with an opaque cursor, filters and sort survive into `nextCursor`, IDs are opaque strings, `PATCH` is partial and concurrency-explicit, and clients branch on a stable error code instead of parsing text.

## Compatibility Review

Before shipping, answer:

- What observable behavior might clients already depend on? (Hyrum's Law)
- Can existing clients adopt the new service or SDK version without code changes?
- Are new fields optional and safe for old clients to ignore?
- Are enum-like strings extensible, or will unknown values break generated clients?
- Is every retry path safe from duplicate side effects?
- Does a breaking change have a version strategy and `Deprecation`/`Sunset` dates?

## Verification

Binary pre-ship checklist — every line must be "yes":

- [ ] Every endpoint has a typed request, response, and error contract.
- [ ] Every list is paginated, bounded, and deterministically sorted.
- [ ] Every risky `POST` honours `Idempotency-Key` with an atomic claim and retention TTL.
- [ ] Every boundary (handler, config, third-party response) is validated.
- [ ] Status codes distinguish `400`/`422`/`409`/`429`/`500` and one error shape is used.
- [ ] Rate limits return `429` with `Retry-After`.
- [ ] Conflict-prone updates use `ETag`/`If-Match`.
- [ ] Deprecations carry `Deprecation`/`Sunset` and a successor link.

## Common Rationalizations

| Excuse | Reality |
| --- | --- |
| "Starting from handler code is faster" | The contract is the product; write the endpoint contract first. |
| "Return raw exceptions, clients can read them" | Map to the shared error shape and stable codes; internals are not contract and leak information. |
| "POST because it is convenient" | Use resource semantics; make `POST` repeatable with an idempotency key when it has side effects. |
| "The queue is at-least-once, duplicates are normal" | At-least-once delivery is exactly why consumers and endpoints must be idempotent. |
| "Retries are rare, so the duplicate window is fine" | Rare events happen at scale; a duplicate charge or order is a correctness failure, not a rarity. |
| "Only our app uses this field, we can change it" | Hyrum's Law: observable behavior becomes a dependency; additive evolution or a version bump. |
| "Adding a required field is a small change" | It breaks every existing client; add optional data or a new operation. |
| "We can keep v1 and v2 live forever" | The One-Version Rule: parallel versions double the surface; deprecate and sunset. |

## Red Flags

- Verb-first URLs, inconsistent path casing, or unclear resource names.
- List endpoints without pagination or with unbounded page sizes.
- Different success or error shapes across endpoints.
- External input or third-party responses used without validation.
- Removed fields, reinterpreted fields, narrowed enum values, or new required data.
- Idempotency implemented as a read-then-write check, or keys generated per attempt.
- No `429`/`Retry-After` contract for limited or expensive operations.
- No versioning, deprecation, or migration plan for a breaking change.

## Reference

Deep worked examples and code: [`references/patterns.md`](references/patterns.md) — idempotency claim and in-flight policy, status/error bodies, cursor vs. offset responses, boundary/type contracts, and versioning headers.
