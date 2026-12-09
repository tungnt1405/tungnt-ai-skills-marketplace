/**
 * Static OWASP LLM Top 10 and Agentic AI security checks (llm01-llm10, asi01-asi10).
 * @module ai/scan
 */

import { runGroup } from '../lib/scan-core.mjs';

/** Group metadata exported for CLI orchestration and check discovery. */
export const GROUP = Object.freeze({
  name: 'ai',
  checks: Object.freeze([
    'llm01', 'llm02', 'llm03', 'llm04', 'llm05',
    'llm06', 'llm07', 'llm08', 'llm09', 'llm10',
    'asi01', 'asi02', 'asi03', 'asi04', 'asi05',
    'asi06', 'asi07', 'asi08', 'asi09', 'asi10',
  ]),
  description: 'OWASP LLM Top 10 and Agentic AI security risks (llm01-llm10, asi01-asi10).',
  runWhen: 'Any LLM integration, prompt handling, RAG, MCP server, tool calling, or agentic workflow change.',
  network: false,
});

const EXTENSIONS = Object.freeze(['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.py']);

const MANUAL = Object.freeze(['llm07', 'asi09']);

const RISKY_TOOL_NAME_PATTERN = /['"]?\bname['"]?\s*:\s*['"](?:run_command|execute_command|shell|exec|write_file)['"]/;
const APPROVAL_GUARD_PATTERN = /(?:requiresApproval|approval|confirm|humanInTheLoop)/i;
const CREATE_WITH_MESSAGES_PATTERN = /\.create\s*\([\s\S]{0,400}?\bmessages\b/;
const MAX_TOKENS_PATTERN = /(?:max_tokens|maxTokens|max_output_tokens)/;
const SIMILARITY_SEARCH_PATTERN = /similaritySearch\(/;
const RAG_SCOPE_PATTERN = /(?:tenantId|userId|namespace|filter\s*:)/;
const NPX_COMMAND_ARGS_PATTERN = /\bcommand\s*:\s*['"]npx['"][\s\S]{0,200}?\bargs\s*:\s*\[([^\]]*)\]/g;
const NPX_ARG_TOKEN_PATTERN = /(['"`])((?:\\.|(?!\1).)*)\1/g;
const NPX_PINNED_ARG_PATTERN = /[^/\s'"@]@[^\s'"]+/;
const INTER_AGENT_MSG_PATTERN = /(?:agentMessage|interAgent|agent_message)/;
const MESSAGE_AUTH_PATTERN = /(?:sign|hmac|verify)/i;
const AGENT_LOOP_PATTERN = /(?:while\s*\(\s*true\s*\)|for\s+await)/;
const LOOP_GUARD_PATTERN = /(?:abort|kill|signal|maxIterations)/i;

const RULES = Object.freeze([
  {
    id: 'LLM01-CONCAT-001',
    check: 'llm01',
    category: 'LLM01',
    severity: 'high',
    pattern: /(?:system|prompt|content)\s*[:=]\s*`[^`]*\$\{/,
    message: 'Prompt or message content interpolates variables via template literal concatenation.',
    fix: 'Separate trusted instructions from untrusted user data using structured message payloads or schemas.',
  },
  {
    id: 'LLM01-DIRECT-001',
    check: 'llm01',
    category: 'LLM01',
    severity: 'medium',
    pattern: /\bcontent\s*:\s*(?:req|request)\.body\b/,
    message: 'Model message content is bound directly from request body without framing or validation.',
    fix: 'Validate, sanitize, and delimit user-supplied fields before passing them as prompt content.',
  },
  {
    id: 'LLM02-SECRETPROMPT-001',
    check: 'llm02',
    category: 'LLM02',
    severity: 'high',
    pattern: /(?:system|systemPrompt)\s*[:=][\s\S]{0,200}(?:api[\s_-]?key|secret|password)/i,
    message: 'System prompt appears to embed secrets, passwords, or API keys.',
    fix: 'Never place credentials or secrets in prompts; inject them only inside server-side tool executors.',
  },
  {
    id: 'LLM02-LOGPROMPT-001',
    check: 'llm02',
    category: 'LLM02',
    severity: 'medium',
    pattern: /\b(?:console|logger)\.\w+\([^)]*\b(?:prompt|messages)\b/,
    message: 'Prompt or message history is written to logs, risking sensitive data disclosure.',
    fix: 'Redact PII, secrets, and raw user prompts before logging LLM telemetry.',
  },
  {
    id: 'LLM03-TOOL-001',
    check: 'llm03',
    category: 'LLM03',
    severity: 'high',
    pattern: /\bname\s*:\s*['"](?:run_command|execute_command|shell|exec|write_file)['"]/,
    message: 'Model is granted a high-risk shell execution or file write tool.',
    fix: 'Replace generic shell/file tools with narrow, purpose-built, least-privilege actions.',
  },
  {
    id: 'LLM03-APPROVAL-001',
    check: 'llm03',
    category: 'LLM03',
    severity: 'medium',
    detect(content) {
      const match = RISKY_TOOL_NAME_PATTERN.exec(content);
      if (!match || APPROVAL_GUARD_PATTERN.test(content)) return null;
      return { index: match.index, evidence: match[0] };
    },
    message: 'High-risk tool definition lacks an approval or human-in-the-loop gate.',
    fix: 'Require explicit user approval or confirmation before executing privileged tool calls.',
  },
  {
    id: 'LLM04-MODEL-001',
    check: 'llm04',
    category: 'LLM04',
    severity: 'medium',
    pattern: /\bmodel\s*:\s*['"][^'"]*latest['"]/,
    message: 'Model identifier uses a mutable "latest" alias instead of a pinned version.',
    fix: 'Pin the model identifier to an immutable snapshot or vetted version configured via environment.',
  },
  {
    id: 'LLM04-MCP-001',
    check: 'llm04',
    category: 'LLM04',
    severity: 'medium',
    pattern: /mcpServers?[\s\S]{0,300}?url\s*:\s*['"]https?:/,
    message: 'Remote HTTP/SSE MCP server configuration detected without visible allowlist or pinning.',
    fix: 'Restrict remote MCP endpoints to an explicit allowlist and verify server identity and tool schemas.',
  },
  {
    id: 'LLM05-DATASET-001',
    check: 'llm05',
    category: 'LLM05',
    severity: 'medium',
    pattern: /\b(?:readFileSync|readFile|createReadStream)\([^)]*\.(?:jsonl|csv|parquet)['"]/,
    message: 'Local dataset file is loaded without visible provenance or integrity verification.',
    fix: 'Verify dataset checksums/signatures and sanitize training or evaluation records before ingestion.',
  },
  {
    id: 'LLM06-MAXTOKENS-001',
    check: 'llm06',
    category: 'LLM06',
    severity: 'medium',
    detect(content) {
      const match = CREATE_WITH_MESSAGES_PATTERN.exec(content);
      if (!match || MAX_TOKENS_PATTERN.test(content)) return null;
      return { index: match.index, evidence: match[0] };
    },
    message: 'Chat completion request omits an explicit max_tokens / maxTokens output budget.',
    fix: 'Set an explicit max_tokens, maxTokens, or max_output_tokens cap on every model call.',
  },
  {
    id: 'LLM08-SYSPROMPT-CLIENT-001',
    check: 'llm08',
    category: 'LLM08',
    severity: 'high',
    pattern: /(?:NEXT_PUBLIC|VITE|REACT_APP)_[A-Z0-9_]*(?:SYSTEM|PROMPT)/,
    message: 'System prompt is exposed to client bundles via a public frontend environment variable.',
    fix: 'Keep system prompts on the server and remove NEXT_PUBLIC_/VITE_/REACT_APP_ prefixes.',
  },
  {
    id: 'LLM08-RAW-001',
    check: 'llm08',
    category: 'LLM08',
    severity: 'medium',
    pattern: /\bres\.json\(\s*messages\s*\)/,
    message: 'Full message array (potentially including system/hidden context) is serialized in HTTP response.',
    fix: 'Return only the user-facing assistant reply and vetted citations rather than raw message arrays.',
  },
  {
    id: 'LLM09-RAG-001',
    check: 'llm09',
    category: 'LLM09',
    severity: 'high',
    detect(content) {
      const match = SIMILARITY_SEARCH_PATTERN.exec(content);
      if (!match || RAG_SCOPE_PATTERN.test(content)) return null;
      return { index: match.index, evidence: match[0] };
    },
    message: 'Vector similaritySearch() lacks a visible tenant, user, namespace, or metadata filter.',
    fix: 'Scope vector retrieval with a verified tenantId, userId, namespace, or metadata filter.',
  },
  {
    id: 'LLM10-EVAL-001',
    check: 'llm10',
    category: 'LLM10',
    severity: 'high',
    pattern: /\b(?:eval|exec|execSync|Function)\s*\([^)]*\b(?:completion|response|output|llmResult|modelOutput)\b/,
    message: 'Model output is passed directly to eval, exec, or Function() code execution.',
    fix: 'Never execute LLM output as code; parse structured JSON and dispatch through an allowlist.',
  },
  {
    id: 'LLM10-SQL-001',
    check: 'llm10',
    category: 'LLM10',
    severity: 'high',
    pattern: /\b(?:query|execute|raw)\s*\(\s*`[^`]*\$\{[^}]*(?:completion|response|output)/,
    message: 'Model output is interpolated into a SQL query template literal.',
    fix: 'Use parameterized queries and strict schema validation for any model-generated filter values.',
  },
  {
    id: 'ASI01-GOAL-001',
    check: 'asi01',
    category: 'ASI01',
    severity: 'medium',
    pattern: /\bgoal\s*[:=][\s\S]{0,100}\b(?:req\.|body\.|input|message)/,
    message: 'Agent goal is assigned directly from untrusted request or message input.',
    fix: 'Keep agent objectives server-controlled and treat external inputs strictly as bounded data.',
  },
  {
    id: 'ASI02-SHELL-001',
    check: 'asi02',
    category: 'ASI02',
    severity: 'high',
    pattern: /\b(?:execute|executeCommand)\s*:\s*[^,}]*\b(?:exec|spawn)\s*\(/,
    message: 'Tool executor directly invokes child process exec() or spawn().',
    fix: 'Avoid shell/process spawning in tool handlers or enforce strict command allowlists and sandboxing.',
  },
  {
    id: 'ASI03-STATIC-001',
    check: 'asi03',
    category: 'ASI03',
    severity: 'medium',
    pattern: /Bearer\s+\$\{process\.env\.(?:SERVICE|AGENT)_/,
    message: 'Agent uses a shared static SERVICE_/AGENT_ bearer token instead of scoped delegation.',
    fix: 'Issue short-lived, least-privilege tokens scoped to the acting user and intended tool action.',
  },
  {
    id: 'ASI04-NPX-001',
    check: 'asi04',
    category: 'ASI04',
    severity: 'medium',
    detect(content) {
      NPX_COMMAND_ARGS_PATTERN.lastIndex = 0;
      for (const match of content.matchAll(NPX_COMMAND_ARGS_PATTERN)) {
        const argTokens = [...match[1].matchAll(NPX_ARG_TOKEN_PATTERN)].map((token) => token[2]);
        const isPinned = argTokens.some((arg) => NPX_PINNED_ARG_PATTERN.test(arg));
        if (!isPinned) {
          return { index: match.index ?? 0, evidence: match[0] };
        }
      }
      return null;
    },
    message: 'npx MCP/tool launcher invokes an unpinned package without an @version specifier.',
    fix: 'Pin the npx package to an exact version or use a verified pre-installed binary.',
  },
  {
    id: 'ASI05-CHILDPROC-001',
    check: 'asi05',
    category: 'ASI05',
    severity: 'high',
    pattern: /from\s+['"](?:node:)?child_process['"]/,
    message: 'Agent module imports child_process, creating an unexpected code execution surface.',
    fix: 'Remove child_process usage from agent code or isolate unavoidable execution in a sandbox.',
  },
  {
    id: 'ASI06-MEMORY-001',
    check: 'asi06',
    category: 'ASI06',
    severity: 'medium',
    pattern: /\bmemory\.(?:add|save|store|set)\([^)]*(?:req\.|body\.|input|message)/,
    message: 'Untrusted request or message input is persisted directly into agent memory.',
    fix: 'Sanitize, scope by user/session, and validate provenance before writing to persistent memory.',
  },
  {
    id: 'ASI07-AUTH-001',
    check: 'asi07',
    category: 'ASI07',
    severity: 'medium',
    detect(content) {
      const match = INTER_AGENT_MSG_PATTERN.exec(content);
      if (!match || MESSAGE_AUTH_PATTERN.test(content)) return null;
      return { index: match.index, evidence: match[0] };
    },
    message: 'Inter-agent message structure lacks visible signing or integrity verification.',
    fix: 'Authenticate and sign inter-agent messages (e.g. HMAC or mTLS identity verification).',
  },
  {
    id: 'ASI08-RETRY-001',
    check: 'asi08',
    category: 'ASI08',
    severity: 'medium',
    pattern: /\bretry\w*\s*:\s*(?:Infinity|\d{2,})/,
    message: 'Retry configuration allows unbounded or excessive retry attempts.',
    fix: 'Cap retries to a small bounded count with exponential backoff and circuit breaking.',
  },
  {
    id: 'ASI10-KILL-001',
    check: 'asi10',
    category: 'ASI10',
    severity: 'medium',
    detect(content) {
      const match = AGENT_LOOP_PATTERN.exec(content);
      if (!match || LOOP_GUARD_PATTERN.test(content)) return null;
      return { index: match.index, evidence: match[0] };
    },
    message: 'Agent execution loop lacks a visible abort signal, kill switch, or maxIterations bound.',
    fix: 'Enforce a maxIterations limit and honor an AbortSignal kill switch inside agent loops.',
  },
]);

/**
 * Run OWASP LLM & Agentic AI static checks against a target directory.
 * @param {{ root?: string, checks?: string[], options?: { root?: string, readSensitive?: boolean } }} [spec]
 */
export function run({ root, checks, options } = {}) {
  const targetRoot = root ?? options?.root ?? '.';
  const activeChecks = checks?.length ? checks : [...GROUP.checks];
  return runGroup({
    group: GROUP.name,
    root: targetRoot,
    checks: activeChecks,
    rules: RULES,
    manual: MANUAL,
    extensions: EXTENSIONS,
    includeSensitive: Boolean(options?.readSensitive),
  });
}
