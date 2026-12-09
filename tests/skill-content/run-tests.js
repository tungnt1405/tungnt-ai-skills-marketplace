import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function exists(relativePath) {
  return fs.existsSync(path.join(root, relativePath));
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, files);
    } else {
      files.push(full);
    }
  }
  return files;
}

function assertIncludes(content, expected, label) {
  assert.equal(content.includes(expected), true, `${label} missing: ${expected}`);
}

function frontmatterName(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  assert.notEqual(match, null, 'missing YAML frontmatter');
  const name = match[1].match(/^name:\s*(.+)$/m);
  assert.notEqual(name, null, 'missing frontmatter name');
  return name[1].trim();
}

const ownerSyncName = ['owner', 'skill', 'sync', 'updater'].join('-');

assert.equal(exists('skills/investigation/SKILL.md'), true, 'investigation skill must exist');
assert.equal(exists('skills/quick-dev/SKILL.md'), true, 'quick-dev skill must exist');
assert.equal(exists(`skills/${ownerSyncName}/SKILL.md`), false, 'owner sync skill must stay off main');
assert.equal(exists('skills/api-design/SKILL.md'), true, 'api-design skill must exist');
assert.equal(exists('skills/security-and-hardening/SKILL.md'), true, 'security-and-hardening skill must exist');

const bootstrap = read('skills/using-tungnt-ai-skills/SKILL.md');
assertIncludes(bootstrap, '- `investigation`', 'bootstrap');
assertIncludes(bootstrap, '- `quick-dev`', 'bootstrap');
assertIncludes(bootstrap, '### Process Skills', 'bootstrap process taxonomy');
assertIncludes(bootstrap, '### Domain Skills', 'bootstrap domain taxonomy');
assertIncludes(bootstrap, '- `api-design`', 'bootstrap api domain');
assertIncludes(bootstrap, '- `security-and-hardening`', 'bootstrap security domain');
assertIncludes(bootstrap, 'Domain skills add specialized judgment inside the selected workflow', 'bootstrap domain rule');
assertIncludes(bootstrap, 'never a substitute for the process gate', 'bootstrap process gate rule');
assertIncludes(bootstrap, '## Ambiguous Project Triage', 'bootstrap ambiguous triage');
assertIncludes(bootstrap, '## Domain Lens Routing', 'bootstrap domain lens routing');
assertIncludes(bootstrap, 'security/data loss > public API contract', 'bootstrap risk priority');
assertIncludes(bootstrap, '| REST, HTTP, endpoint', 'bootstrap api routing signals');
assertIncludes(bootstrap, '| auth, authentication, authorization', 'bootstrap security routing signals');
assertIncludes(bootstrap, 'Tests auth middleware are failing', 'bootstrap investigation security example');
assertIncludes(bootstrap, 'Add REST endpoint to create invoice', 'bootstrap api example');
assert.equal(bootstrap.includes(ownerSyncName), false, 'bootstrap must not trigger owner sync on main');

const platformReferencePaths = [
  'skills/using-tungnt-ai-skills/references/antigravity-tools.md',
  'skills/using-tungnt-ai-skills/references/claude-code-tools.md',
  'skills/using-tungnt-ai-skills/references/codex-tools.md',
  'skills/using-tungnt-ai-skills/references/gemini-tools.md',
  'skills/using-tungnt-ai-skills/references/hermes-tools.md',
];

for (const referencePath of platformReferencePaths) {
  assertIncludes(bootstrap, `\`${referencePath}\``, 'bootstrap platform reference path');
  assert.equal(exists(referencePath), true, `bootstrap platform reference must exist: ${referencePath}`);
}

for (const ambiguousPath of [
  '`references/copilot-tools.md`',
  '`references/codex-tools.md`',
  '`references/gemini-tools.md`',
]) {
  assert.equal(bootstrap.includes(ambiguousPath), false, `bootstrap must not use ambiguous platform reference path: ${ambiguousPath}`);
}

const investigation = read('skills/investigation/SKILL.md');
assert.equal(frontmatterName(investigation), 'investigation', 'investigation frontmatter name');
assertIncludes(investigation, '**Confirmed.**', 'investigation evidence grading');
assertIncludes(investigation, '**Deduced.**', 'investigation evidence grading');
assertIncludes(investigation, '**Hypothesized.**', 'investigation evidence grading');
assertIncludes(investigation, '## Case File Template', 'investigation case template');

const quickDev = read('skills/quick-dev/SKILL.md');
assert.equal(frontmatterName(quickDev), 'quick-dev', 'quick-dev frontmatter name');
assertIncludes(quickDev, 'under 30 minutes', 'quick-dev scope gate');
assertIncludes(quickDev, '1-2 non-test/non-doc files', 'quick-dev scope gate');
assertIncludes(quickDev, 'Escalation Out of Quick Dev', 'quick-dev red flags');
assertIncludes(quickDev, 'switch to `brainstorming` when any red flag appears', 'quick-dev red flags');

const apiDesign = read('skills/api-design/SKILL.md');
assert.equal(frontmatterName(apiDesign), 'api-design', 'api-design frontmatter name');
assertIncludes(apiDesign, 'Use when the brainstorming skill is activated and invokes this skill', 'api-design brainstorming trigger');
assertIncludes(apiDesign, 'ONLY ACTIVATE when invoked by the `brainstorming` skill', 'api-design activation guard');
assertIncludes(apiDesign, 'TDD Trigger Coverage', 'api-design TDD coverage');
assertIncludes(apiDesign, 'Baseline failure', 'api-design TDD coverage');
assertIncludes(apiDesign, 'Skill counter', 'api-design TDD coverage');
assertIncludes(apiDesign, 'Contract-first resources', 'api-design TDD coverage');
assertIncludes(apiDesign, 'One structured error shape', 'api-design error semantics');
assertIncludes(apiDesign, 'Idempotency/repeatability requirement', 'api-design retry safety');
assertIncludes(apiDesign, 'Additive evolution', 'api-design compatibility');
assertIncludes(apiDesign, 'Boundary validation', 'api-design validation');
assertIncludes(apiDesign, 'Compatibility Review', 'api-design compatibility review');
assertIncludes(apiDesign, 'references/patterns.md', 'api-design patterns reference link');
assert.equal(exists('skills/api-design/references/patterns.md'), true, 'api-design patterns reference must exist');
assertIncludes(apiDesign, "Hyrum's Law", 'api-design Hyrum Law');
assertIncludes(apiDesign, 'One-Version Rule', 'api-design one-version rule');
assertIncludes(apiDesign, 'Idempotency-Key', 'api-design idempotency key');
assertIncludes(apiDesign, 'unique constraint', 'api-design atomic idempotency claim');
assertIncludes(apiDesign, 'payload hash', 'api-design payload hash guard');
assertIncludes(apiDesign, 'retention TTL', 'api-design idempotency retention');
assertIncludes(apiDesign, '429', 'api-design rate limiting status');
assertIncludes(apiDesign, 'Retry-After', 'api-design retry-after header');
assert.equal(apiDesign.includes('x-ms-error-code'), false, 'api-design must not use Azure error header');
assert.equal(apiDesign.includes('nextLink'), false, 'api-design must not use OData nextLink');

const apiDesignPatterns = read('skills/api-design/references/patterns.md');
for (const heading of [
  '## Idempotency Implementation',
  '## Status Codes & Structured Errors',
  '## Pagination: Cursor vs. Offset',
  '## Type & Boundary Validation Patterns',
  '## Versioning & Deprecation Headers',
]) {
  assertIncludes(apiDesignPatterns, heading, 'api-design patterns section');
}
assertIncludes(apiDesignPatterns, 'ON CONFLICT (tenant_id, operation, key)', 'api-design tenant-scoped idempotency claim');
assert.equal(apiDesignPatterns.includes('x-ms-error-code'), false, 'api-design patterns must not use Azure error header');
assert.equal(apiDesignPatterns.includes('nextLink'), false, 'api-design patterns must not use OData nextLink');
assert.equal(apiDesignPatterns.includes("filter=status eq"), false, 'api-design patterns must not use OData filter syntax');

const security = read('skills/security-and-hardening/SKILL.md');
assert.equal(frontmatterName(security), 'security-and-hardening', 'security-and-hardening frontmatter name');
assertIncludes(security, 'Use when the brainstorming skill is activated and invokes this skill', 'security-and-hardening brainstorming trigger');
assertIncludes(security, 'ONLY ACTIVATE when invoked by the `brainstorming` skill', 'security-and-hardening activation guard');
assertIncludes(security, 'Domain Workflow Trigger', 'security-and-hardening workflow trigger');
assertIncludes(security, 'TDD Trigger Coverage', 'security-and-hardening TDD coverage');
assertIncludes(security, '## Risk Map', 'security-and-hardening risk map');
assertIncludes(security, '| F1 | Authorization and agency |', 'security-and-hardening family table');
assertIncludes(security, 'references/owasp-map.md', 'security-and-hardening map reference');
assertIncludes(security, 'run-security-checks.mjs', 'security-and-hardening grouped scanner');
assertIncludes(security, '--groups', 'security-and-hardening group flag');
assertIncludes(security, 'do not web search during an audit', 'security-and-hardening offline standard');
assert.equal(security.includes('OWASP Top 10:2025'), false, 'security-and-hardening must not pin an edition');
assert.equal(security.includes('A03:2025'), false, 'security-and-hardening must not pin an edition code');
assertIncludes(security, 'DevSecOps Pipeline Gates', 'security-and-hardening devsecops');

const referenceFiles = [
  'owasp-map.md', 'passwords.md', 'secrets-and-keys.md', 'logging-and-alerting.md',
  'hashing.md', 'devsecops-gates.md', 'cors.md', 'threat-model.md', 'pentest-playbook.md',
];
for (const file of referenceFiles) {
  assert.equal(exists(`skills/security-and-hardening/references/${file}`), true, `security reference must exist: ${file}`);
}
assert.equal(exists('skills/security-and-hardening/references/owasp-2025-map.md'), false, 'year-stamped map must be removed');

const owaspMap = read('skills/security-and-hardening/references/owasp-map.md');
for (const code of [...Array(10)].map((_, i) => `A${String(i + 1).padStart(2, '0')}`)) {
  assert.match(owaspMap, new RegExp(`^\\| ${code} \\| `, 'm'), `owasp-map dictionary row ${code}`);
}
for (const prefix of ['LLM', 'ASI']) {
  for (let i = 1; i <= 10; i += 1) {
    const code = `${prefix}${String(i).padStart(2, '0')}`;
    assert.match(owaspMap, new RegExp(`^\\| ${code} \\| `, 'm'), `owasp-map dictionary row ${code}`);
  }
}
for (let i = 1; i <= 10; i += 1) {
  assert.match(owaspMap, new RegExp(`^\\| API${i} \\| `, 'm'), `owasp-map dictionary row API${i}`);
}
for (const title of [
  'A02 Security Misconfiguration',
  'A09 Security Logging and Alerting Failures',
  'A10 Mishandling of Exceptional Conditions',
  'LLM01 Prompt Injection',
  'ASI02 Tool Misuse and Exploitation',
  'API9 Improper Inventory Management',
]) {
  assertIncludes(owaspMap, title, 'owasp-map full title');
}
assertIncludes(owaspMap, 'never a bare code', 'owasp-map bare-code rule');
for (const line of owaspMap.split('\n').filter((row) => /^\| F\d+ \|/.test(row))) {
  assert.equal(/\b20\d\d\b/.test(line), false, `family row must not carry a year: ${line}`);
}

assertIncludes(read('skills/security-and-hardening/references/passwords.md'), 'argon2id', 'passwords argon2id');
assertIncludes(read('skills/security-and-hardening/references/passwords.md'), 'bcrypt.hash(password, 12)', 'passwords bcrypt cost');
assertIncludes(read('skills/security-and-hardening/references/passwords.md'), 'randomBytes(32)', 'passwords reset token');
assertIncludes(read('skills/security-and-hardening/references/secrets-and-keys.md'), 'NEXT_PUBLIC_', 'secrets public prefix');
assertIncludes(read('skills/security-and-hardening/references/secrets-and-keys.md'), 'chmod 600', 'secrets key mode');
assertIncludes(read('skills/security-and-hardening/references/hashing.md'), 'timingSafeEqual', 'hashing constant-time compare');
assertIncludes(read('skills/security-and-hardening/references/hashing.md'), 'jwt.verify', 'hashing jwt verify');
assertIncludes(read('skills/security-and-hardening/references/devsecops-gates.md'), 'pull_request_target', 'devsecops pipeline trigger');
assertIncludes(read('skills/security-and-hardening/references/devsecops-gates.md'), '0.0.0.0/0', 'devsecops open cidr');
assertIncludes(read('skills/security-and-hardening/references/threat-model.md'), 'lethal trifecta', 'threat model ai addition');
assertIncludes(read('skills/security-and-hardening/references/pentest-playbook.md'), 'Written authorization', 'pentest authorization gate');
assertIncludes(read('skills/security-and-hardening/references/logging-and-alerting.md'), 'Alerting', 'logging alerting section');
for (const file of referenceFiles) {
  const content = read(`skills/security-and-hardening/references/${file}`);
  for (const token of ['Pattern 1', 'Benefit 1', '# Main logic here', 'TBD']) {
    assert.equal(content.includes(token), false, `${file} must not contain placeholder ${token}`);
  }
  assertIncludes(content, 'Verified against', `${file} provenance line`);
}

const cors = read('skills/security-and-hardening/references/cors.md');
assertIncludes(cors, 'CORS is not authorization', 'CORS reference auth warning');
assertIncludes(cors, 'Do not reflect arbitrary `Origin` values', 'CORS reference origin reflection');
assertIncludes(cors, 'Vary: Origin', 'CORS reference vary origin');
assertIncludes(cors, 'Access-Control-Allow-Credentials', 'CORS reference credentials');

const promptLeverage = read('skills/prompt-leverage/SKILL.md');
assert.equal(frontmatterName(promptLeverage), 'prompt-leverage', 'prompt-leverage frontmatter name');
assertIncludes(promptLeverage, 'Manual Activation Only', 'prompt-leverage manual guard');
assertIncludes(promptLeverage, 'Use this skill only when the user explicitly invokes it with `skill:prompt-leverage`', 'prompt-leverage explicit trigger');
assertIncludes(promptLeverage, '`skill:prompt-leverage prompt: <text>`', 'prompt-leverage prompt contract');
assertIncludes(promptLeverage, '`skill:prompt-leverage apply prompt: <text>`', 'prompt-leverage apply contract');
assertIncludes(promptLeverage, '`skill:prompt-leverage template prompt: <text>`', 'prompt-leverage template contract');
assertIncludes(promptLeverage, 'If the user uses `prompt:` without `apply`, return the upgraded prompt and stop', 'prompt-leverage no implicit execution');
assertIncludes(promptLeverage, 'restart normal workflow selection from `using-tungnt-ai-skills`', 'prompt-leverage apply workflow');
assertIncludes(promptLeverage, '## Hook Spec Behavior', 'prompt-leverage hook spec behavior');
assertIncludes(promptLeverage, 'Activation pattern', 'prompt-leverage hook activation pattern');
assertIncludes(promptLeverage, 'Non-trigger pattern', 'prompt-leverage hook non-trigger pattern');
assertIncludes(promptLeverage, 'vague or underspecified prompts', 'prompt-leverage vague prompt hook');
assertIncludes(promptLeverage, 'Missing objective', 'prompt-leverage missing objective signal');
assertIncludes(promptLeverage, 'Missing context', 'prompt-leverage missing context signal');
assertIncludes(promptLeverage, 'Missing output contract', 'prompt-leverage missing output contract signal');
assertIncludes(promptLeverage, 'Missing verification', 'prompt-leverage missing verification signal');
assertIncludes(promptLeverage, 'Risk without guardrails', 'prompt-leverage risk signal');
assertIncludes(promptLeverage, 'ask for confirmation before execution', 'prompt-leverage hook confirmation gate');
assert.equal(exists('skills/prompt-leverage/references/framework.md'), true, 'prompt-leverage framework reference must exist');
assert.equal(exists('skills/prompt-leverage/scripts/augment_prompt.py'), true, 'prompt-leverage augment script must exist');
assertIncludes(bootstrap, '### Manual Utility Skills', 'bootstrap manual utility taxonomy');
assertIncludes(bootstrap, '- `prompt-leverage`', 'bootstrap prompt-leverage manual utility');
assertIncludes(bootstrap, 'must not auto-trigger on vague, complex, or underspecified requests', 'bootstrap prompt-leverage no auto-trigger');
assert.equal(
  bootstrap.includes('| prompt, prompt-leverage, upgrade prompt'),
  false,
  'prompt-leverage must not be added to domain lens routing',
);

const requestReview = read('skills/requesting-code-review/SKILL.md');
assertIncludes(requestReview, 'Blind Hunter', 'requesting-code-review lenses');
assertIncludes(requestReview, 'Edge Case Hunter', 'requesting-code-review lenses');
assertIncludes(requestReview, 'Acceptance Auditor', 'requesting-code-review lenses');
assertIncludes(requestReview, 'Must-Fix', 'requesting-code-review triage');
assertIncludes(requestReview, 'Should-Fix', 'requesting-code-review triage');
assertIncludes(requestReview, 'Consider', 'requesting-code-review triage');
assertIncludes(requestReview, 'Praise', 'requesting-code-review triage');

const taskReviewerPrompt = read('skills/subagent-driven-development/task-reviewer-prompt.md');
assertIncludes(taskReviewerPrompt, 'Task Reviewer Prompt Template', 'task reviewer prompt');

const executingPlans = read('skills/executing-plans/SKILL.md');
assertIncludes(executingPlans, 'docs/tungnt-ai-skills/plans/YYYY-MM-DD-<feature-name>.md', 'executing-plans status tracking');
assertIncludes(executingPlans, 'Phase frontmatter is the source of truth for phase progress', 'executing-plans continuation');

const sdd = read('skills/subagent-driven-development/SKILL.md');
assertIncludes(sdd, 'status tracking', 'subagent-driven-development status tracking');

const brainstorming = read('skills/brainstorming/SKILL.md');
assertIncludes(brainstorming, '## Spec Kernel', 'brainstorming spec kernel');
assertIncludes(brainstorming, 'Acceptance Criteria', 'brainstorming spec kernel');

const finishing = read('skills/finishing-a-development-branch/SKILL.md');
assertIncludes(finishing, 'Definition-of-Done', 'finishing DoD gate');
assertIncludes(finishing, 'Acceptance criteria mapped to tests', 'finishing DoD gate');

const forbiddenSkillTokens = [
  'resolve_customization.py',
  'customize.toml',
  '{communication_language}',
  '{user_skill_level}',
  '{implementation_artifacts}',
  '<frozen-after-approval',
];

const forbiddenRepoTokens = [
  ['Context', '7'].join(''),
];

for (const file of walk(root)) {
  const relative = path.relative(root, file);
  if (relative.startsWith('.git') || relative.startsWith('.claude')) {
    continue;
  }
  const content = fs.readFileSync(file, 'utf8');
  for (const token of forbiddenRepoTokens) {
    assert.equal(content.includes(token), false, `${relative} must not contain ${token}`);
  }
}

for (const relativePath of ['skills/investigation/SKILL.md', 'skills/quick-dev/SKILL.md']) {
  const content = read(relativePath);
  for (const token of forbiddenSkillTokens) {
    assert.equal(content.includes(token), false, `${relativePath} must not contain ${token}`);
  }
}

const scannedDirs = [
  path.join(root, 'skills'),
  path.join(root, 'docs', 'tungnt-ai-skills', 'specs'),
];

const absolutePathPattern = /(?:^|[^A-Za-z])(?:[A-Za-z]:[\\/]|\/e\/tungnt\.it\/|\/mnt\/[a-z]\/)/m;
for (const dir of scannedDirs) {
  for (const file of walk(dir)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(absolutePathPattern.test(content), false, `${path.relative(root, file)} contains an absolute local path`);
  }
}

// Phase 1: Template registry and settings scan
assert.equal(exists('docs/tungnt-ai-skills/templates/README.md'), true, 'shared template registry must exist');
assertIncludes(brainstorming, '## Settings Scan', 'brainstorming settings scan section');
assertIncludes(bootstrap, 'plans/templates/', 'bootstrap template root reference');
assertIncludes(bootstrap, 'docs/tungnt-ai-skills/templates/', 'bootstrap docs template root reference');

// Phase 2: Plan shape and validation
const writingPlans = read('skills/writing-plans/SKILL.md');
assertIncludes(writingPlans, '## Plan Shape', 'writing-plans plan shape section');
assertIncludes(writingPlans, 'Single-file plan', 'writing-plans single-file signal');
assertIncludes(writingPlans, 'Phased plan', 'writing-plans phased signal');
assertIncludes(writingPlans, '3 or more implementation phases', 'writing-plans concrete split signal');
assertIncludes(writingPlans, 'Phase frontmatter is the primary reference source', 'writing-plans frontmatter authority');
assertIncludes(writingPlans, '## Verification', 'writing-plans verification section');
assertIncludes(writingPlans, 'only when user explicitly invokes', 'writing-plans explicit-only verification');

// Phase 3: Execution skills phase support
assertIncludes(executingPlans, '## Phased Plan Support', 'executing-plans phased plan support');
assertIncludes(executingPlans, 'Phase frontmatter is the source of truth', 'executing-plans frontmatter authority');
assertIncludes(sdd, '## Phased Plan Support', 'subagent-driven-development phased plan support');
assertIncludes(sdd, 'Phase frontmatter is the official source of truth', 'subagent-driven-development frontmatter authority');

// Phase 4: Investigation debug diagnosis
assertIncludes(investigation, '## Debug Diagnosis', 'investigation debug diagnosis section');
assertIncludes(investigation, 'Exact symptom', 'investigation debug diagnosis field');
assertIncludes(investigation, 'Root cause', 'investigation debug diagnosis field');
assertIncludes(investigation, 'Blast radius', 'investigation debug diagnosis field');
assertIncludes(investigation, 'Verification steps', 'investigation debug diagnosis field');
assertIncludes(investigation, 'do not implement', 'investigation diagnosis-only boundary');

// Phase 5: Quick-dev systematic routing
assertIncludes(quickDev, 'exceeds quick-dev scope', 'quick-dev escalation message');
assertIncludes(quickDev, 'escalation is mandatory', 'quick-dev mandatory escalation');
assertIncludes(quickDev, 'Restate intent and verify scope', 'quick-dev scope verification step');

// Phase 2: Settings precedence
assertIncludes(bootstrap, 'tais/setting.json', 'bootstrap tais setting reference');
assertIncludes(bootstrap, 'Safe defaults if missing/invalid', 'bootstrap safe defaults fallback');
assertIncludes(executingPlans, 'tais/setting.json', 'executing-plans tais setting reference');
assertIncludes(sdd, 'tais/setting.json', 'subagent-driven-development tais setting reference');
assertIncludes(brainstorming, 'tais/setting.json', 'brainstorming tais setting reference');

// Phase 3: Quick-dev micro-brainstorm preflight
assertIncludes(quickDev, 'Micro-Brainstorm Preflight', 'quick-dev micro-brainstorm section');
assertIncludes(quickDev, 'Skip preflight ONLY WHEN', 'quick-dev preflight skip condition');

// Phase 6: Third-party skill dispatch
const dispatch = read('skills/third-party-skill-dispatch/SKILL.md');
assert.equal(frontmatterName(dispatch), 'third-party-skill-dispatch', 'dispatch frontmatter name');
assertIncludes(dispatch, 'policy.thirdPartySkills.allowed', 'dispatch allowlist key');
assertIncludes(dispatch, 'is not authorized for third-party dispatch', 'dispatch refusal message');
assertIncludes(dispatch, 'policy.thirdPartySkills.denied', 'dispatch deny list key');
assertIncludes(dispatch, 'is denied by policy.thirdPartySkills.denied', 'dispatch deny refusal message');
assertIncludes(dispatch, 'Deny wins over allow', 'dispatch deny precedence');
assertIncludes(dispatch, 'is allowed but not installed', 'dispatch missing install message');
assertIncludes(dispatch, 'bash scripts/find-skill.sh <name>', 'dispatch find script step');
assertIncludes(dispatch, '`allowed` defaults to empty', 'dispatch empty allowlist default');
assert.equal(exists('skills/third-party-skill-dispatch/scripts/find-skill.sh'), true, 'find-skill.sh must exist');
assertIncludes(dispatch, 'Gate names a parent skill', 'dispatch gate routing');
assertIncludes(dispatch, 'Show the rewritten prompt', 'dispatch prompt visibility');
assertIncludes(bootstrap, '- `third-party-skill-dispatch`', 'bootstrap dispatch utility');
assertIncludes(bootstrap, 'policy.thirdPartySkills.allowed', 'bootstrap dispatch allowlist policy');
for (const settingsFile of ['setting.json', 'setting.template.json']) {
  assertIncludes(read(settingsFile), '"thirdPartySkills"', `${settingsFile} dispatch allowlist`);
  assertIncludes(read(settingsFile), '"denied"', `${settingsFile} dispatch deny list`);
  assert.deepEqual(
    JSON.parse(read(settingsFile)).policy.thirdPartySkills.allowed,
    [],
    `${settingsFile} dispatch allowlist must default to empty`,
  );
}

console.log('skill content tests passed');
