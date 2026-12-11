# tungnt-ai-skills

A collection of workflow and engineering skills for **Claude Code**, **Codex**, **GitHub Copilot CLI**, **Gemini CLI**, **Antigravity**, and **OpenCode**.

Each session automatically loads `using-tungnt-ai-skills`, then routes to the right workflow for investigation, brainstorming, planning, implementation, and review.

---

## Quick Start

**Requirement:** Node.js `>= 18` (`npm` / `npx`).

### Install

```bash
# Install for all detected/supported agents
npx tungnt-ai-skills install

# Preview changes without writing files
npx tungnt-ai-skills install --dry-run

# Install for a specific agent
npx tungnt-ai-skills install --agent claude
```

Valid `--agent` values: `claude`, `codex`, `copilot`, `gemini`, `opencode`, `agy`, `antigravity`, `antigravity-ide`, `antigravity-all`.

<details>
<summary>Force latest npm version (bypass npx cache)</summary>

```bash
npx --yes tungnt-ai-skills@latest install
npx --yes tungnt-ai-skills@latest update
```

</details>

### Update

```bash
# Update all installations managed by the installer
npx tungnt-ai-skills update

# Update a specific agent
npx tungnt-ai-skills update --agent claude
```

> **Switching back from `develop` to the official release:**
>
> - Copy mode: run `npx tungnt-ai-skills update` (or `npx --yes tungnt-ai-skills@latest update`).
> - Native mode (`--native`): pass `--ref main` so the agent's marketplace/config switches back from `develop` to the official `main` branch:
>   ```bash
>   npx tungnt-ai-skills update --agent claude --native --ref main
>   ```

<!-- github-only:start -->
<details>
<summary>Try unreleased changes (develop branch)</summary>

> If you are already on the official release and want to switch to `develop`, run `update` below (in `--native` mode, `--ref develop` re-points the agent's marketplace/config to `develop`).

```bash
# Install or update all supported agents from develop (--allow-git=all is required on npm >= 12)
npm exec --yes --allow-git=all --package=github:tungnt1405/tungnt-ai-skills-marketplace#develop -- tungnt-ai-skills install
npm exec --yes --allow-git=all --package=github:tungnt1405/tungnt-ai-skills-marketplace#develop -- tungnt-ai-skills update

# Native mode (add --ref develop)
npm exec --yes --allow-git=all --package=github:tungnt1405/tungnt-ai-skills-marketplace#develop -- tungnt-ai-skills install --agent claude --native --ref develop
npm exec --yes --allow-git=all --package=github:tungnt1405/tungnt-ai-skills-marketplace#develop -- tungnt-ai-skills update --agent claude --native --ref develop
```

</details>
<!-- github-only:end -->

---

## Native Plugin Mode

Use `--native` to install or update through an agent's built-in plugin system (supported for `claude`, `codex`, `copilot`, `opencode`, and `agy`; Gemini CLI and Antigravity IDE (`antigravity`, `antigravity-ide`) use file copies managed by the installer):

```bash
# Install
npx tungnt-ai-skills install --agent claude --native
npx tungnt-ai-skills install --agent codex --native
npx tungnt-ai-skills install --agent copilot --native
npx tungnt-ai-skills install --agent opencode --native
npx tungnt-ai-skills install --agent agy --native

# Update
npx tungnt-ai-skills update --agent claude --native
npx tungnt-ai-skills update --agent codex --native
npx tungnt-ai-skills update --agent copilot --native
npx tungnt-ai-skills update --agent opencode --native
npx tungnt-ai-skills update --agent agy --native
```

<details>
<summary>Direct native CLI commands (without npx)</summary>

#### Install

```bash
# Claude Code
claude plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace
claude plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace
claude plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace

# Codex
codex plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace
codex plugin add tungnt-ai-skills@tungnt-ai-skills-marketplace

# GitHub Copilot CLI
copilot plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace
copilot plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace

# Antigravity CLI (also works directly from GitHub before an npm release)
agy plugin install https://github.com/tungnt1405/tungnt-ai-skills-marketplace
agy plugin enable tungnt-ai-skills
```

#### Update

```bash
# Claude Code
claude plugin marketplace update tungnt-ai-skills-marketplace
claude plugin update tungnt-ai-skills@tungnt-ai-skills-marketplace

# Codex (refresh marketplace, then reinstall plugin)
codex plugin marketplace upgrade tungnt-ai-skills-marketplace
codex plugin remove tungnt-ai-skills@tungnt-ai-skills-marketplace
codex plugin add tungnt-ai-skills@tungnt-ai-skills-marketplace

# GitHub Copilot CLI
copilot plugin marketplace update tungnt-ai-skills-marketplace
copilot plugin update tungnt-ai-skills@tungnt-ai-skills-marketplace

# Antigravity CLI (re-installs latest from GitHub and ensures enabled)
agy plugin install https://github.com/tungnt1405/tungnt-ai-skills-marketplace
agy plugin enable tungnt-ai-skills
```

</details>

---

## Manual Installation (without Node.js)

Clone the repository and copy the package into your agent's plugin directory:

| Agent | Directory |
| --- | --- |
| Claude Code | `~/.claude/plugins/cache/tungnt-ai-skills-marketplace` |
| Codex | `~/.codex/plugins/tungnt-ai-skills-marketplace` |
| GitHub Copilot CLI | `~/.copilot/installed-plugins/tungnt-ai-skills-marketplace/tungnt-ai-skills` |
| Gemini CLI | `~/.gemini/extensions/tungnt-ai-skills` |
| Antigravity CLI | `~/.gemini/antigravity-cli/plugins/tungnt-ai-skills` |
| Antigravity IDE | `~/.gemini/config/plugins/tungnt-ai-skills` |
| OpenCode | `~/.config/opencode/tungnt-ai-skills` + `~/.config/opencode/plugins/tungnt-ai-skills.js` |

For OpenCode details, see [docs/README.opencode.md](docs/README.opencode.md). `--native` registers the plugin through OpenCode's global config (`~/.config/opencode/opencode.json`) because `opencode plugin add` accepts npm registry packages only.

---

## Verification & Configuration

Start a new session and request a coding task. The plugin is working when the agent automatically loads `using-tungnt-ai-skills` before selecting the next skill.

For policy and settings customization, see [docs/setting-configuration.md](docs/setting-configuration.md).

---

## Windows Support

Hooks run through Git Bash on Windows. Git for Windows also provides the `bash` used by Claude Code's shell tool. Verify with:

```bash
bash --version
```

If missing, install Git for Windows and restart your agent:

```bash
winget install Git.Git
```

Without Git Bash, hooks are skipped silently: skills and routing still work, but session-start bootstrap context is not injected automatically. Start each session manually with:

```text
/tungnt-ai-skills:using-tungnt-ai-skills
```

---

## License

MIT. Forked from [obra/superpowers](https://github.com/obra/superpowers).
