# DevSecOps Gates

Use this reference when adding security into a development pipeline. The goal is early detection with the lightest gate that catches the risk.

## Gate Selection

| SDLC stage | Gate | Evidence to keep |
| --- | --- | --- |
| Design | Threat model with trust boundaries, assets, abuse cases, and privacy notes | Spec section, issue, or plan task |
| Pre-commit | Secret scan, lint, unit tests, local smoke scan | Local command output or pre-commit hook result |
| Build | Reproducible install, SCA/dependency audit, SAST/code scanning | CI job URL, SARIF/report, dependency diff |
| Package | Container image scan, Dockerfile hardening, SBOM if required | Image scan report, SBOM artifact |
| Infrastructure | IaC scan for Terraform, Helm, Kubernetes, cloud policies | IaC scan report and accepted-risk notes |
| Test | Negative auth tests, API security tests, DAST/IAST where an environment exists | Test report and target environment |
| Release | High/critical finding review, documented deferrals, owner and review date | Release checklist or risk register |
| Operate | Logging, alerting, vulnerability management, incident response hooks | Dashboards, alerts, runbook links |

## Minimum Policy

- Fail fast on committed secrets, production debug mode, missing lockfile in package-managed apps, or unauthenticated protected endpoints.
- Fail release on reachable critical/high vulnerabilities unless there is a documented compensating control and owner-approved deferral.
- Pin CI actions or equivalent workflow dependencies to immutable commit SHAs where the platform supports it.
- Prefer `npm ci`, `pnpm install --frozen-lockfile`, `yarn --frozen-lockfile`, or equivalent deterministic install commands in CI.
- Keep PR gates fast and high-signal (changed-scope SCA/SAST/secrets); run heavy full-repo DAST, container deep scans, and broad fuzzing on scheduled/release pipelines so developers do not bypass noisy gates (NIST SSDF SP 800-218).

## Supply Chain Provenance (SLSA & Sigstore)

- **Generate an SBOM and build provenance:** Emit CycloneDX/SPDX SBOMs and SLSA-aligned provenance attestations from an isolated, non-developer-controlled CI builder rather than developer laptops.
- **Sign and verify artifacts:** Sign container images and release packages (e.g., Sigstore Cosign / keyless OIDC signing) and verify signatures + `sha256:` digests before deployment, not just at build time.
- **Guard package registries:** Configure scoped `.npmrc` / registry allowlists and lockfile integrity checks to block dependency confusion and typosquatting.

## Finding Triage

Use this shape for accepted risk:

```markdown
- Finding:
- Severity:
- Reachability:
- Affected asset:
- Mitigation or compensating control:
- Owner:
- Review date:
```

Do not defer a finding only because the scanner is noisy. First determine whether the vulnerable path is reachable in production and whether the deployment context makes exploitation plausible.

## CI/CD hardening

Harden workflows against untrusted trigger execution, mutable dependencies, and over-broad pipeline tokens (`A03 Software Supply Chain Failures`, `A08 Software or Data Integrity Failures`, `CICD-SEC-3 Dependency Chain Abuse`, `CICD-SEC-8 Third-Party Services`, `CICD-SEC-9 Artifact Integrity`):

- **Pin third-party actions to a full commit SHA:** Never reference mutable tags like `@v4` or `@main` on third-party actions; pin to the 40-character commit SHA with a version comment.
- **Protect untrusted PR triggers:** Never use `pull_request_target` with a checkout of untrusted pull request code (`github.event.pull_request.head.*`). Use `pull_request` with read-only permissions for untrusted builds and isolate privileged steps into separate workflows without untrusted code execution.
- **Enforce deterministic installs:** Use `npm ci`, `pnpm install --frozen-lockfile`, `yarn --frozen-lockfile`, or equivalent locked install commands in CI so lockfiles cannot drift silently.
- **Scope `GITHUB_TOKEN` to least privilege:** Declare explicit `permissions:` at the workflow or job level (for example `contents: read`), never `write-all` or broad repo defaults.
- **Avoid unpinned remote execution:** Never run `curl ... | sh` or download unverified binaries from an unpinned URL; verify checksums or signatures against pinned releases.

Unsafe vs safe CI workflow pair:

```yaml
# UNSAFE: pull_request_target checks out untrusted PR code with write access and unpinned action
on: pull_request_target
permissions: write-all
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.pull_request.head.sha }}
      - run: npm install
      - run: curl -fsSL https://example.com/install.sh | sh
```

```yaml
# SAFE: untrusted PR trigger, read-only token, full-SHA pinned action, frozen install
on: pull_request
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@b4ffde65f46336ab88eb53be808477a3936bae11 # v4.1.1
      - run: npm ci
```

## Container

Build minimal, immutable, unprivileged container images (`A02 Security Misconfiguration`, `A03 Software Supply Chain Failures`):

- **Pin base images:** Pin images to an immutable `sha256:` digest or an exact version tag; never use `:latest`.
- **Run as non-root:** Declare a dedicated non-root `USER` in the `Dockerfile` and enforce `runAsNonRoot: true` in container runtime manifests.
- **Read-only root filesystem:** Set `readOnlyRootFilesystem: true` where possible, mounting ephemeral writable paths only for required temp/cache directories.
- **Drop privileges:** Never set `privileged: true`; drop Linux capabilities (`ALL`), disallow privilege escalation (`allowPrivilegeEscalation: false`), and enforce CIS Docker / Kubernetes Pod Security Standards (`restricted` profile where feasible; NIST SP 800-190).

## Infrastructure as code

Validate Terraform, Kubernetes, Helm, and cloud policies before provisioning (`A02 Security Misconfiguration`, `A01 Broken Access Control`):

- **No open administrative ingress:** Block security-group or firewall rules allowing ingress from `0.0.0.0/0` (or `::/0`) on administrative ports such as `22` (SSH) or `3389` (RDP); require bastion, VPN, or identity-aware proxies.
- **No public storage ACLs:** Deny public bucket ACLs and public bucket policies on object storage unless the bucket is explicitly dedicated to public static assets with review sign-off.
- **Least-privilege IAM policies:** Scope IAM roles and policies to specific actions and resource ARNs; forbid wildcard actions or resources in workload policies.

## Non-human identity

Manage service accounts, workload identities, bots, and machine tokens with the same rigor as human accounts (`A07 Authentication Failures`, `API9 Improper Inventory Management`, `ASI03 Identity and Privilege Abuse`):

- **Inventory every service account:** Maintain an owner, purpose, environment, and permission boundary for each non-human identity.
- **Prefer OIDC over static keys:** Use short-lived federated workload identity tokens (OIDC) in CI/CD and cloud workloads instead of long-lived static API keys or JSON credentials.
- **Scope to the workload:** Bind each identity to one service and one environment; never reuse one broad service account across staging and production or multiple microservices.
- **Expire and rotate:** Enforce short token TTLs, automated key rotation where static credentials cannot be eliminated, and zero-downtime overlap windows.
- **Deactivate on offboarding:** Revoke or reassign non-human identities and tokens owned by departing maintainers or retired services.
- **Ban overly broad roles:** Never grant `roles/owner`, `AdministratorAccess`, or `Action: "*"` to non-human identities.

## Verification

```bash
node skills/security-and-hardening/scripts/run-security-checks.mjs --path . --groups devsecops --checks ci,container,iac,supply-chain,nhi
```

| Domain | Automated check (`--groups devsecops`) | Manual verification |
| --- | --- | --- |
| CI/CD hardening | `--checks ci` | Inspect workflow triggers (`pull_request_target`), `permissions:`, action SHA pins, and `curl \| sh` usage across `.github/workflows/` |
| Container | `--checks container` | Verify base-image digests, `USER` directive (for `CICD-ROOT-001` base-image inheritance), `readOnlyRootFilesystem`, and absence of `privileged: true` |
| Infrastructure as code | `--checks iac` | Confirm no `0.0.0.0/0` ingress on ports `22`/`3389`, no public bucket ACLs, and scoped IAM resource ARNs in Terraform/Helm/Kubernetes manifests |
| Supply chain | `--checks supply-chain` | Verify committed lockfiles, frozen-lockfile installs, SBOM generation, and artifact signature/provenance checks |
| Non-human identity | `--checks nhi` | Audit service-account inventory, OIDC federation setup, token TTL/rotation policies, offboarding revocation, and absence of `roles/owner` or `Action: "*"` |

## Verified against

Verified against NIST SSDF (SP 800-218), NIST SP 800-190 (Container Security), SLSA (Supply-chain Levels for Software Artifacts), CIS Benchmarks (Docker, Kubernetes, Cloud), OWASP Top 10 (`A03 Software Supply Chain Failures`, `A08 Software or Data Integrity Failures`), OWASP CI/CD Security Top 10, and OWASP Non-Human Identities (NHI) Top 10.
