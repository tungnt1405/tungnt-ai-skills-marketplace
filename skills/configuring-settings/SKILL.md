---
name: configuring-settings
description: Use this skill when the user needs to configure the security and workflow settings (setting.json) for tungnt-ai-skills, either globally or locally.
---

# Configuring Settings

## Overview
This skill helps the user configure the `setting.json` file that governs Auto-Commit, Auto-Test, blocked commands, sensitive files, and third-party skills. It is typically invoked during first-time installation, updates, or when explicitly requested by the user.

## Step 1: Ask Configuration Scope
If the user hasn't specified their preference, ask them:
"Bạn muốn cấu hình settings ở mức **Chung (Global)** (áp dụng cho mọi dự án dùng AI) hay **Cục bộ (Local)** (chỉ áp dụng cho dự án hiện tại)?"
*Recommendation:* Always recommend **Global** for first-time setup so the settings apply everywhere.

## Step 2: Determine File Path
- **Global**: The settings file must be saved at `~/.tais/setting.json` (`$HOME/.tais/setting.json` on Linux/macOS/Git Bash, `%USERPROFILE%\.tais\setting.json` on Windows). Create the `~/.tais` directory if it does not exist.
  - **Do NOT** save global settings inside `[Plugin Root]/setting.json` or an agent's plugin/npm cache directory (such as `~/.cache/opencode/...` or `~/.claude/plugins/cache/...`). Saving in `~/.tais/setting.json` ensures one shared global configuration applies across all agents (`.claude`, `.gemini`, `.agents`, `.opencode`, `.codex`, `.cursor`, `.hermes`, `.copilot`) and persists across plugin updates and cache clears.
- **Local**: The settings file must be saved at `tais/setting.json` relative to the user's current working directory (workspace root).

## Step 3: Ask Configuration Preferences
Ask the user for their preferences on each configuration key. You can use an interactive prompt or standard chat. 
Explicitly tell the user: *"Nếu bạn để trống, hệ thống sẽ tự động sử dụng giá trị mặc định an toàn."*

The keys to configure are:
1. **autoCommit**: `true` or `false` (Default: `false`)
2. **autoTest**: `true` or `false` (Default: `false`). When `false`, the AI must not auto-run tests, install dependencies, or create test files without the user's agreement.
3. **hookDebug**: `true` or `false` (Default: `false`). When enabled, Antigravity hooks append each invocation payload to a debug log (`~/.gemini/tais-hook-debug.log`, override with `TAIS_HOOK_DEBUG_LOG`). The installer flag `--debug` also sets this key to `true` in the installed `setting.json`.
4. **dangerousCommands.blocked**: A list of blocked shell commands (Default: `["rm -rf /", "rm -rf *", "mkfs", "dd", "chmod -R 777 /", "chown -R"]`)
5. **sensitiveFiles.blocked**: A list of blocked sensitive file patterns (Default: `["**/.env", "**/*.pem", "**/.ssh/id_*", "**/secrets.json"]`)
6. **thirdPartySkills.allowed**: A list of third-party skill names authorized for dispatch by `third-party-skill-dispatch`, or `["*"]` to allow all installed skills (Default: `[]` — nothing is dispatched until configured)
7. **thirdPartySkills.denied**: A list of third-party skill names refused for dispatch before any prompt is written. Deny wins over allow, including `["*"]` (Default: `[]`)

## Step 4: Write Configuration
Create or update the target `setting.json` file using the JSON template below. Substitute the placeholders with the user's choices. If the user provided no input for a specific key, substitute the placeholder with the default values listed in Step 3.

```json
{
  "policy": {
    "autoCommit": <autoCommit_value>,
    "autoTest": <autoTest_value>,
    "hookDebug": <hookDebug_value>,
    "dangerousCommands": {
      "blocked": [
        <blockedCommands_list>
      ],
      "askConfirmation": true
    },
    "sensitiveFiles": {
      "blocked": [
        <sensitiveFiles_list>
      ],
      "askConfirmation": true
    },
    "installAndUpdate": {
      "askUser": true
    },
    "thirdPartySkills": {
      "allowed": [
        <allowedThirdPartySkills_list>
      ],
      "denied": [
        <deniedThirdPartySkills_list>
      ]
    }
  }
}
```

## Step 5: Wrap up
After writing the file successfully, inform the user that their settings have been applied. Tell them that the warnings will now disappear, and the framework will follow their defined policies.
