import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  getAllTargets,
  getTargetById,
  supportedTargetIds,
} from '../../installer/target-map.js';
import {
  copyPackage,
  copySettingTemplate,
  ensureInsideExpectedParent,
  getPackageRoot,
  listPlannedEntries,
  pluginFileMode,
  registerPluginFilesForTarget,
  removeManagedPackageEntries,
  removeExistingInstall,
  validateInstall,
  validateSource,
} from '../../installer/package-copy.js';
import { runCli, warnMissingGitBash, writeOpenCodeConfig } from '../../installer/cli.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tungnt-ai-skills-installer-'));
}

function capture() {
  let stdout = '';
  let stderr = '';
  return {
    io: {
      out: (message) => { stdout += message; },
      err: (message) => { stderr += message; },
    },
    stdout: () => stdout,
    stderr: () => stderr,
  };
}

function assertNoTmpLeftover(destination) {
  assert.equal(fs.existsSync(path.join(destination, '.tmp')), false);
}

function fakeEnv(home) {
  return { ...process.env, HOME: home, USERPROFILE: home };
}

function emptyPathEnv(home) {
  return { ...fakeEnv(home), PATH: '' };
}

function makeFakeExecutable(directory, name) {
  const executableName = process.platform === 'win32' ? `${name}.cmd` : name;
  const filePath = path.join(directory, executableName);
  const content = process.platform === 'win32'
    ? '@echo off\r\nexit /b 0\r\n'
    : '#!/bin/sh\nexit 0\n';
  fs.writeFileSync(filePath, content);
  if (process.platform !== 'win32') {
    fs.chmodSync(filePath, 0o755);
  }
  return filePath;
}

function makeFakeLoggingExecutable(directory, name) {
  const executableName = process.platform === 'win32' ? `${name}.cmd` : name;
  const filePath = path.join(directory, executableName);
  const content = process.platform === 'win32'
    ? '@echo off\r\necho %*>>"%TEST_COMMAND_LOG%"\r\nexit /b 0\r\n'
    : '#!/bin/sh\necho "$*" >> "$TEST_COMMAND_LOG"\nexit 0\n';
  fs.writeFileSync(filePath, content);
  if (process.platform !== 'win32') {
    fs.chmodSync(filePath, 0o755);
  }
  return filePath;
}

function makeFakeMarketplaceAlreadyRegisteredExecutable(directory, name) {
  const executableName = process.platform === 'win32' ? `${name}.cmd` : name;
  const filePath = path.join(directory, executableName);
  const content = process.platform === 'win32'
    ? [
      '@echo off',
      'echo %*>>"%TEST_COMMAND_LOG%"',
      'if "%1 %2 %3"=="plugin marketplace add" (',
      '  echo Marketplace "tungnt-ai-skills-marketplace" already registered 1>&2',
      '  exit /b 1',
      ')',
      'exit /b 0',
      '',
    ].join('\r\n')
    : [
      '#!/bin/sh',
      'echo "$*" >> "$TEST_COMMAND_LOG"',
      'if [ "$1 $2 $3" = "plugin marketplace add" ]; then',
      '  echo \'Marketplace "tungnt-ai-skills-marketplace" already registered\' >&2',
      '  exit 1',
      'fi',
      'exit 0',
      '',
    ].join('\n');
  fs.writeFileSync(filePath, content);
  if (process.platform !== 'win32') {
    fs.chmodSync(filePath, 0o755);
  }
  return filePath;
}

function makeFakeClaudeAlreadyEnabledExecutable(directory) {
  const executableName = process.platform === 'win32' ? 'claude.cmd' : 'claude';
  const filePath = path.join(directory, executableName);
  const content = process.platform === 'win32'
    ? [
      '@echo off',
      'echo %*>>"%TEST_COMMAND_LOG%"',
      'if "%1 %2"=="plugin enable" (',
      '  echo Failed to enable plugin "tungnt-ai-skills@tungnt-ai-skills-marketplace": Plugin "tungnt-ai-skills@tungnt-ai-skills-marketplace" is already enabled 1>&2',
      '  exit /b 1',
      ')',
      'exit /b 0',
      '',
    ].join('\r\n')
    : [
      '#!/bin/sh',
      'echo "$*" >> "$TEST_COMMAND_LOG"',
      'if [ "$1 $2" = "plugin enable" ]; then',
      '  echo \'Failed to enable plugin "tungnt-ai-skills@tungnt-ai-skills-marketplace": Plugin "tungnt-ai-skills@tungnt-ai-skills-marketplace" is already enabled\' >&2',
      '  exit 1',
      'fi',
      'exit 0',
      '',
    ].join('\n');
  fs.writeFileSync(filePath, content);
  if (process.platform !== 'win32') {
    fs.chmodSync(filePath, 0o755);
  }
  return filePath;
}

test('target map includes exactly the supported agents', () => {
  assert.deepEqual(supportedTargetIds(), [
    'claude',
    'codex',
    'copilot',
    'gemini',
    'opencode',
    'agy',
    'antigravity',
    'antigravity-ide',
    'antigravity-all',
  ]);
  assert.equal(getAllTargets().length, 9);
});

test('target map resolves targets under fake HOME', () => {
  const home = tempDir();
  for (const target of getAllTargets()) {
    assert.equal(target.defaultTarget(fakeEnv(home)).startsWith(home), true, target.id);
    assert.equal(target.expectedParent(fakeEnv(home)).startsWith(home), true, target.id);
  }
  assert.equal(
    getTargetById('agy').defaultTarget(fakeEnv(home)),
    path.join(home, '.gemini', 'antigravity-cli', 'plugins', 'tungnt-ai-skills'),
  );
  assert.equal(
    getTargetById('antigravity-ide').defaultTarget(fakeEnv(home)),
    path.join(home, '.gemini', 'config', 'plugins', 'tungnt-ai-skills'),
  );
  assert.equal(
    getTargetById('antigravity').defaultTarget(fakeEnv(home)),
    path.join(home, '.gemini', 'config', 'plugins', 'tungnt-ai-skills'),
  );
  assert.equal(
    getTargetById('copilot').defaultTarget(fakeEnv(home)),
    path.join(home, '.copilot'),
  );
  assert.equal(getTargetById('copilot').expectedParent(fakeEnv(home)), home);
  assert.equal(getTargetById('codex').defaultTarget(fakeEnv(home)), path.join(home, '.codex'));
  assert.equal(getTargetById('codex').expectedParent(fakeEnv(home)), home);
  assert.equal(getTargetById('antigravity-all').defaultTarget(fakeEnv(home)), path.join(home, '.gemini'));
});

test('unknown target returns undefined', () => {
  assert.equal(getTargetById('unknown'), undefined);
});

test('planned package entries include core files', () => {
  const entries = listPlannedEntries(PACKAGE_ROOT);
  assert.deepEqual(entries, [
    'skills',
    'hooks',
    'setting.json',
    'gemini-extension.json',
    'GEMINI.md',
    'CLAUDE.md',
    'AGENTS.md',
  ]);
  assert.equal(entries.includes('package.json'), false);
  assert.equal(entries.includes('README.md'), false);
  assert.equal(entries.includes('assets'), false);
});

test('copyPackage copies shared required files', () => {
  const destination = path.join(tempDir(), 'plugin');
  const target = getTargetById('gemini');
  validateSource(PACKAGE_ROOT, target);
  copyPackage(PACKAGE_ROOT, destination);
  validateInstall(destination, target);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('copyPackage excludes Python bytecode cache files', () => {
  const fixture = tempDir();
  const destination = path.join(tempDir(), 'plugin');
  const skillDir = path.join(fixture, 'skills', 'example');
  fs.mkdirSync(path.join(skillDir, 'scripts', '__pycache__'), { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: example\ndescription: example\n---\n');
  fs.writeFileSync(path.join(skillDir, 'scripts', 'tool.py'), 'print("ok")\n');
  fs.writeFileSync(path.join(skillDir, 'scripts', '__pycache__', 'tool.cpython-312.pyc'), 'bytecode');

  copyPackage(fixture, destination);

  assert.equal(fs.existsSync(path.join(destination, 'skills', 'example', 'scripts', 'tool.py')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'example', 'scripts', '__pycache__')), false);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'example', 'scripts', '__pycache__', 'tool.cpython-312.pyc')), false);
});

test('copySettingTemplate copies setting.template.json when setting.json does not exist', () => {
  const fixture = tempDir();
  const destination = path.join(tempDir(), 'plugin');
  fs.writeFileSync(path.join(fixture, 'setting.template.json'), '{"test": true}');

  copySettingTemplate(fixture, destination);

  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), '{"test": true}');
});

test('copySettingTemplate does not overwrite existing setting.json', () => {
  const fixture = tempDir();
  const destination = path.join(tempDir(), 'plugin');
  fs.writeFileSync(path.join(fixture, 'setting.template.json'), '{"test": true}');

  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'setting.json'), '{"existing": true}');

  copySettingTemplate(fixture, destination);

  assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), '{"existing": true}');
});

test('removeExistingInstall refuses paths outside expected parent', () => {
  const root = tempDir();
  const outside = path.join(root, 'outside', 'plugin');
  const parent = path.join(root, 'inside');
  fs.mkdirSync(outside, { recursive: true });
  assert.throws(() => removeExistingInstall(outside, parent), /outside expected parent/);
});

test('ensureInsideExpectedParent accepts child destination', () => {
  const root = tempDir();
  const parent = path.join(root, 'plugins');
  const destination = path.join(parent, 'tungnt-ai-skills');
  assert.doesNotThrow(() => ensureInsideExpectedParent(destination, parent));
});

test('validateSource reports missing required files', () => {
  const fixture = tempDir();
  fs.mkdirSync(path.join(fixture, 'skills', 'using-tungnt-ai-skills'), { recursive: true });
  fs.writeFileSync(path.join(fixture, 'skills', 'using-tungnt-ai-skills', 'SKILL.md'), '');
  const target = getTargetById('gemini');
  assert.throws(() => validateSource(fixture, target), /missing required file/);
});

test('targets command prints all supported ids', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['targets'], fakeEnv(home), out.io);
  assert.equal(code, 0);
  for (const id of supportedTargetIds()) {
    assert.equal(out.stdout().includes(id), true, id);
  }
});

test('install --dry-run defaults to all agents and does not write', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  for (const id of supportedTargetIds().filter((targetId) => !['antigravity', 'antigravity-all'].includes(targetId))) {
    assert.equal(out.stdout().includes(`[${id}]`), true, id);
  }
  assert.equal(out.stdout().includes('[antigravity]'), false);
  assert.equal(out.stdout().includes('[antigravity-all]'), false);
  assert.equal(fs.existsSync(path.join(home, '.codex')), false);
});

test('install --agent codex --dry-run selects only Codex', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'codex', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('[codex]'), true);
  assert.equal(out.stdout().includes('[claude]'), false);
  assert.equal(out.stdout().includes('Mode: manual marketplace setup'), true);
  assert.equal(out.stdout().includes('Command: codex plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), false);
  assert.equal(out.stdout().includes('Command: codex plugin add tungnt-ai-skills@tungnt-ai-skills-marketplace'), false);
  assert.equal(out.stdout().includes(`Manual target: ${path.join(home, '.codex', 'plugins', 'tungnt-ai-skills-marketplace')}`), true);
  assert.equal(out.stdout().includes('Manual entries: .codex-plugin, assets, skills, setting.json'), true);
  assert.equal(out.stdout().includes(`Manual marketplace file: ${path.join(home, '.agents', 'plugins', 'marketplace.json')}`), true);
  assert.equal(out.stdout().includes('Next steps:'), true);
  assert.equal(out.stdout().includes('Codex CLI: Open a terminal and run codex.'), true);
  assert.equal(out.stdout().includes('Codex CLI: Run /plugins tungnt-ai-skills.'), true);
  assert.equal(out.stdout().includes('Codex CLI: Add the plugin from the plugins screen.'), true);
  assert.equal(out.stdout().includes('Codex app: Open the Plugins tab.'), true);
  assert.equal(out.stdout().includes('Planned entries:'), false);
  assert.equal(out.stdout().includes('Marketplace file:'), false);
  assert.equal(out.stdout().includes('Config file:'), false);
  assert.equal(fs.existsSync(path.join(home, '.codex')), false);
});

test('install --agent codex --native --dry-run selects Codex native commands', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'codex', '--native', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Native: enabled'), true);
  assert.equal(out.stdout().includes('Mode: native marketplace commands'), true);
  assert.equal(out.stdout().includes('Command: codex plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: codex plugin add tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Manual setup available when --native is omitted:'), true);
  assert.equal(fs.existsSync(path.join(home, '.codex')), false);
});

test('install --agent copilot --dry-run selects Copilot manual marketplace settings', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('[copilot]'), true);
  assert.equal(out.stdout().includes('[codex]'), false);
  assert.equal(out.stdout().includes('Mode: manual marketplace setup'), true);
  assert.equal(out.stdout().includes('Command: copilot plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), false);
  assert.equal(out.stdout().includes(`Manual settings file: ${path.join(home, '.copilot', 'settings.json')}`), true);
  assert.equal(out.stdout().includes('Manual marketplace: tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Copilot app: Open GitHub Copilot Chat (Visual Studio Code - VSCode).'), true);
  assert.equal(out.stdout().includes('Copilot app: Open the Extensions vscode.'), true);
  assert.equal(out.stdout().includes('Copilot app: Find `@agentPlugins:tungnt1405/tungnt-ai-skills-marketplace` to install.'), true);
  assert.equal(out.stdout().includes('Copilot app: Open the Plugins tab.'), true);
  assert.equal(out.stdout().includes('Copilot app: Check installed plugin.'), true);
  assert.equal(out.stdout().includes('copilot plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Config file:'), false);
  assert.equal(fs.existsSync(path.join(home, '.copilot')), false);
});

test('install --agent copilot imports marketplace settings by default', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot'], emptyPathEnv(home), out.io);
  const settingsFile = path.join(home, '.copilot', 'settings.json');
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Native command not found'), false);
  assert.equal(out.stdout().includes('Status: marketplace configured'), true);
  assert.equal(out.stdout().includes('Copilot app: Open GitHub Copilot Chat (Visual Studio Code - VSCode).'), true);
  assert.equal(out.stdout().includes('Copilot app: Open the Extensions vscode.'), true);
  assert.equal(out.stdout().includes('Copilot app: Find `@agentPlugins:tungnt1405/tungnt-ai-skills-marketplace` to install.'), true);
  assert.equal(out.stdout().includes('Copilot app: Open the Plugins tab.'), true);
  assert.equal(out.stdout().includes('Copilot app: Check installed plugin.'), true);
  assert.equal(out.stdout().includes('copilot plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), {
    extraKnownMarketplaces: {
      'tungnt-ai-skills-marketplace': {
        source: {
          source: 'github',
          repo: 'tungnt1405/tungnt-ai-skills-marketplace',
        },
      },
    },
  });
});

test('update --agent copilot --native falls back when the native command exits 127', () => {
  const home = tempDir();
  const bin = tempDir();
  const out = capture();
  const executable = path.join(bin, process.platform === 'win32' ? 'copilot.cmd' : 'copilot');
  fs.writeFileSync(
    executable,
    process.platform === 'win32' ? '@echo off\r\nexit /b 127\r\n' : '#!/bin/sh\nexit 127\n',
  );
  if (process.platform !== 'win32') {
    fs.chmodSync(executable, 0o755);
  }

  const code = runCli(['update', '--agent', 'copilot', '--native'], { ...fakeEnv(home), PATH: bin }, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stderr().includes('native commands unavailable'), true);
  assert.equal(out.stdout().includes('Status: updated'), true);
  assert.equal(
    fs.existsSync(path.join(home, '.copilot', 'installed-plugins', 'tungnt-ai-skills-marketplace', 'tungnt-ai-skills', 'plugin.json')),
    true,
  );
});

test('native commands skip an unusable PATH candidate and use the next one', () => {
  const home = tempDir();
  const unusable = tempDir();
  const working = tempDir();
  const logFile = path.join(home, 'commands.log');
  const out = capture();
  const isWindows = process.platform === 'win32';
  const name = isWindows ? 'copilot.cmd' : 'copilot';

  fs.writeFileSync(path.join(unusable, name), isWindows ? '@echo off\r\nexit /b 127\r\n' : '#!/bin/sh\nexit 127\n');
  fs.writeFileSync(
    path.join(working, name),
    isWindows
      ? '@echo off\r\necho %*>>"%TEST_COMMAND_LOG%"\r\nexit /b 0\r\n'
      : '#!/bin/sh\necho "$*" >> "$TEST_COMMAND_LOG"\nexit 0\n',
  );
  if (!isWindows) {
    fs.chmodSync(path.join(unusable, name), 0o755);
    fs.chmodSync(path.join(working, name), 0o755);
  }

  const env = {
    ...fakeEnv(home),
    PATH: `${unusable}${path.delimiter}${working}`,
    TEST_COMMAND_LOG: logFile,
  };
  const code = runCli(['update', '--agent', 'copilot', '--native'], env, out.io);

  assert.equal(code, 0, out.stderr());
  assert.equal(out.stderr().includes('native commands unavailable'), false);
  assert.equal(fs.readFileSync(logFile, 'utf8').includes('plugin marketplace update'), true);
});

test('plugin manifests select hooks for their harness', () => {
  const copilotManifest = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, '.github', 'plugin', 'plugin.json'), 'utf8'));
  const claudeManifest = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  const antigravityManifest = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'plugin.json'), 'utf8'));

  assert.equal(copilotManifest.skills, 'skills/');
  assert.equal(copilotManifest.hooks, 'hooks/hooks-copilot.json');
  assert.equal(Object.hasOwn(claudeManifest, 'hooks'), false);
  assert.equal(Object.hasOwn(antigravityManifest, 'skills'), false);
  assert.equal(Object.hasOwn(antigravityManifest, 'hooks'), false);
  assert.equal(Object.hasOwn(antigravityManifest, 'source'), false);
  assert.equal(Object.hasOwn(antigravityManifest, 'category'), false);
  assert.equal(Object.hasOwn(antigravityManifest, 'settings'), false);
});

test('copilot hook manifest uses documented sessionStart command shape', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'hooks', 'hooks-copilot.json'), 'utf8'));
  const entry = hooks.hooks.sessionStart[0];

  assert.equal(hooks.version, 1);
  assert.equal(Array.isArray(hooks.hooks.sessionStart), true);
  assert.equal(hooks.hooks.sessionStart.length, 1);
  assert.equal(entry.type, 'command');
  assert.equal(entry.timeoutSec, 30);
  assert.equal(Object.hasOwn(entry, 'cwd'), false);
  assert.match(entry.bash, /bash "\$root\/hooks\/run-hook\.cmd" session-start/);
  assert.match(entry.bash, /TUNGNT_AI_SKILLS_PLUGIN_ROOT/);
  assert.match(entry.bash, /\.copilot\/installed-plugins\/tungnt-ai-skills-marketplace\/tungnt-ai-skills/);
  assert.match(entry.powershell, /& "\$root\\hooks\\run-hook\.cmd" session-start/);
  assert.match(entry.powershell, /TUNGNT_AI_SKILLS_PLUGIN_ROOT/);
  assert.match(entry.powershell, /installed-plugins\\tungnt-ai-skills-marketplace\\tungnt-ai-skills/);
});

test('copilot default hook discovery file is native sessionStart shape', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'hooks', 'hooks-copilot.json'), 'utf8'));
  const entry = hooks.hooks.sessionStart[0];

  assert.equal(hooks.version, 1);
  assert.equal(Array.isArray(hooks.hooks.sessionStart), true);
  assert.equal(hooks.hooks.sessionStart.length, 1);
  assert.equal(entry.type, 'command');
  assert.equal(entry.timeoutSec, 30);
  assert.equal(Object.hasOwn(entry, 'cwd'), false);
  assert.match(entry.bash, /bash "\$root\/hooks\/run-hook\.cmd" session-start/);
  assert.match(entry.bash, /TUNGNT_AI_SKILLS_PLUGIN_ROOT/);
  assert.match(entry.bash, /\.copilot\/installed-plugins\/tungnt-ai-skills-marketplace\/tungnt-ai-skills/);
  assert.match(entry.powershell, /& "\$root\\hooks\\run-hook\.cmd" session-start/);
  assert.match(entry.powershell, /TUNGNT_AI_SKILLS_PLUGIN_ROOT/);
  assert.match(entry.powershell, /installed-plugins\\tungnt-ai-skills-marketplace\\tungnt-ai-skills/);
});

test('copilot source validation requires bootstrap hook files', () => {
  const target = getTargetById('copilot');

  validateSource(PACKAGE_ROOT, target);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'plugin.json')), true);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'session-start')), true);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'run-hook.cmd')), true);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'session-start.cmd')), false);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'session-start.ps1')), false);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'hooks-copilot.json')), true);
});

test('warnMissingGitBash warns on Windows when no bash exists', () => {
  const out = capture();
  const warned = warnMissingGitBash(
    { PATH: '', ProgramFiles: '', 'ProgramFiles(x86)': '', LOCALAPPDATA: '' },
    out.io,
    'win32',
  );

  assert.equal(warned, true);
  assert.match(out.stderr(), /winget install Git\.Git/);
  assert.match(out.stderr(), /\/tungnt-ai-skills:using-tungnt-ai-skills/);
  assert.equal(out.stdout(), '');
});

test('warnMissingGitBash stays silent off Windows', () => {
  const out = capture();
  const warned = warnMissingGitBash({ PATH: '' }, out.io, 'linux');

  assert.equal(warned, false);
  assert.equal(out.stderr(), '');
});

test('antigravity hook manifest uses documented PreInvocation injectSteps shape', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'hooks', 'hooks.antigravity.json'), 'utf8'));
  const hook = hooks['tungnt-ai-skills-bootstrap'];
  const entry = hook.PreInvocation[0];

  assert.equal(Array.isArray(hook.PreInvocation), true);
  assert.equal(hook.PreInvocation.length, 1);
  assert.equal(entry.type, 'command');
  assert.equal(
    entry.command,
    '%USERPROFILE%\\.gemini\\config\\plugins\\tungnt-ai-skills\\hooks\\run-hook.cmd antigravity-pre-invocation',
  );
  assert.equal(entry.timeout, 10);
});

test('antigravity source validation requires PreInvocation bootstrap hook files', () => {
  for (const id of ['agy', 'antigravity', 'antigravity-ide']) {
    const target = getTargetById(id);

    validateSource(PACKAGE_ROOT, target);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'setting.json')), true);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'run-hook.cmd')), true);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'antigravity-pre-invocation')), true);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'antigravity-pre-invocation.cmd')), false);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'antigravity-pre-invocation.ps1')), false);
    assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'hooks.antigravity.json')), true);
  }
});

test('install --agent codex imports local marketplace by default', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'codex'], emptyPathEnv(home), out.io);
  const destination = path.join(home, '.codex', 'plugins', 'tungnt-ai-skills-marketplace');
  const marketplaceFile = path.join(home, '.agents', 'plugins', 'marketplace.json');
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Native command not found'), false);
  assert.equal(out.stdout().includes('Status: marketplace configured'), true);
  assert.equal(out.stdout().includes('Codex CLI: Open a terminal and run codex.'), true);
  assert.equal(out.stdout().includes('Codex CLI: Run /plugins tungnt-ai-skills.'), true);
  assert.equal(out.stdout().includes('Codex CLI: Add the plugin from the plugins screen.'), true);
  assert.equal(out.stdout().includes('Codex app: Add the plugin.'), true);
  assert.equal(fs.existsSync(path.join(destination, '.codex-plugin', 'plugin.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(marketplaceFile, 'utf8')), {
    name: 'tungnt-ai-skills-marketplace',
    interface: {
      displayName: 'Tungnt AI Skills',
    },
    plugins: [
      {
        name: 'tungnt-ai-skills',
        source: {
          source: 'local',
          path: './.codex/plugins/tungnt-ai-skills-marketplace',
        },
        policy: {
          installation: 'AVAILABLE',
          authentication: 'ON_INSTALL',
        },
        category: 'Coding',
      },
    ],
  });
});

test('native command preflight accepts commands from PATH with --native', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeExecutable(bin, 'codex');
  const out = capture();
  const code = runCli(['install', '--agent', 'codex', '--native'], { ...fakeEnv(home), PATH: bin }, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Status: installed'), true);
  assert.equal(out.stdout().includes('Note: Codex plugin installed through Codex CLI.'), true);
  assert.equal(out.stdout().includes('Next steps:'), false);
  assert.equal(out.stdout().includes('Codex CLI:'), false);
});

test('install --agent codex --native fails clearly when codex command is missing', () => {
  const out = capture();
  const code = runCli(['install', '--agent', 'codex', '--native'], emptyPathEnv(tempDir()), out.io);
  assert.equal(code, 1);
  assert.equal(out.stderr().includes('Native command not found: codex'), true);
});

test('native command path is used only with --native when copilot exists', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeExecutable(bin, 'copilot');
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot', '--native'], { ...fakeEnv(home), PATH: bin }, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Status: installed'), true);
  assert.equal(out.stdout().includes('Status: marketplace configured'), false);
  assert.equal(out.stdout().includes('Next steps:'), false);
  assert.equal(out.stdout().includes('Copilot app:'), false);
  assert.equal(fs.existsSync(path.join(home, '.copilot', 'settings.json')), false);
});

test('install --agent copilot --native continues when marketplace already exists', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  const commandLog = path.join(home, 'commands.log');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeMarketplaceAlreadyRegisteredExecutable(bin, 'copilot');
  const out = capture();
  const code = runCli(
    ['install', '--agent', 'copilot', '--native'],
    { ...fakeEnv(home), PATH: bin, TEST_COMMAND_LOG: commandLog },
    out.io,
  );
  const log = fs.readFileSync(commandLog, 'utf8');
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Marketplace already registered; continuing with plugin install.'), true);
  assert.equal(log.includes('plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), true);
  assert.equal(log.includes('plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
});

test('install --agent claude --native continues when marketplace already exists', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  const commandLog = path.join(home, 'commands.log');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeMarketplaceAlreadyRegisteredExecutable(bin, 'claude');
  const out = capture();
  const code = runCli(
    ['install', '--agent', 'claude', '--native'],
    { ...fakeEnv(home), PATH: bin, TEST_COMMAND_LOG: commandLog },
    out.io,
  );
  const log = fs.readFileSync(commandLog, 'utf8');
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Marketplace already registered; continuing with plugin install.'), true);
  assert.equal(log.includes('plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), true);
  assert.equal(log.includes('plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(log.includes('plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
});

test('install --agent claude --native continues when plugin is already enabled', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  const commandLog = path.join(home, 'commands.log');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeClaudeAlreadyEnabledExecutable(bin);
  const out = capture();
  const code = runCli(
    ['install', '--agent', 'claude', '--native'],
    { ...fakeEnv(home), PATH: bin, TEST_COMMAND_LOG: commandLog },
    out.io,
  );
  const log = fs.readFileSync(commandLog, 'utf8');
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Plugin already enabled; continuing.'), true);
  assert.equal(log.includes('plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), true);
  assert.equal(log.includes('plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(log.includes('plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
});

test('update --agent claude --native runs update commands without enable', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  const commandLog = path.join(home, 'commands.log');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeLoggingExecutable(bin, 'claude');
  const out = capture();
  const code = runCli(
    ['update', '--agent', 'claude', '--native'],
    { ...fakeEnv(home), PATH: bin, TEST_COMMAND_LOG: commandLog },
    out.io,
  );
  const log = fs.readFileSync(commandLog, 'utf8');
  assert.equal(code, 0, out.stderr());
  assert.equal(log.includes('plugin marketplace update tungnt-ai-skills-marketplace'), true);
  assert.equal(log.includes('plugin update tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(log.includes('plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace'), false);
});

test('update --agent copilot --native --dry-run prints Copilot update commands', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['update', '--agent', 'copilot', '--native', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Mode: native update commands'), true);
  assert.equal(out.stdout().includes('Command: copilot plugin marketplace update tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: copilot plugin update tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
});

test('install --agent copilot --native --force --dry-run uses update commands for compatibility', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot', '--native', '--force', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Mode: native update commands'), true);
  assert.equal(out.stdout().includes('Command: copilot plugin marketplace update tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: copilot plugin update tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: copilot plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), false);
});

test('update --agent claude --native --dry-run prints Claude update commands', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['update', '--agent', 'claude', '--native', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Mode: native update commands'), true);
  assert.equal(out.stdout().includes('Command: claude plugin marketplace update tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: claude plugin update tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: claude plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace'), false);
});

test('update --agent codex --native --dry-run prints Codex reinstall commands', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['update', '--agent', 'codex', '--native', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Mode: native update commands'), true);
  assert.equal(out.stdout().includes('Command: codex plugin marketplace upgrade tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: codex plugin remove tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: codex plugin add tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
});

test('install --agent claude --native does not print next steps when commands succeed', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeExecutable(bin, 'claude');
  const out = capture();
  const code = runCli(['install', '--agent', 'claude', '--native'], { ...fakeEnv(home), PATH: bin }, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Status: installed'), true);
  assert.equal(out.stdout().includes('Next steps:'), false);
  assert.equal(out.stdout().includes('Claude Code app:'), false);
});

test('install --agent copilot merges manual marketplace settings by default', () => {
  const home = tempDir();
  const settingsFile = path.join(home, '.copilot', 'settings.json');
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, `${JSON.stringify({
    theme: 'dark',
    extraKnownMarketplaces: {
      existing: {
        source: {
          source: 'github',
          repo: 'example/existing',
        },
      },
    },
    enabledPlugins: ['left alone'],
  }, null, 2)}\n`);
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot'], emptyPathEnv(home), out.io);
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  assert.equal(code, 0, out.stderr());
  assert.equal(settings.theme, 'dark');
  assert.deepEqual(settings.extraKnownMarketplaces.existing, {
    source: {
      source: 'github',
      repo: 'example/existing',
    },
  });
  assert.deepEqual(settings.extraKnownMarketplaces['tungnt-ai-skills-marketplace'], {
    source: {
      source: 'github',
      repo: 'tungnt1405/tungnt-ai-skills-marketplace',
    },
  });
  assert.deepEqual(settings.enabledPlugins, ['left alone']);
});

test('install --agent copilot fails without overwriting invalid fallback settings JSON', () => {
  const home = tempDir();
  const settingsFile = path.join(home, '.copilot', 'settings.json');
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, '{ invalid json');
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot'], emptyPathEnv(home), out.io);
  assert.equal(code, 1);
  assert.equal(out.stderr().includes('Invalid JSON'), true);
  assert.equal(fs.readFileSync(settingsFile, 'utf8'), '{ invalid json');
});

test('install --agent copilot fails when fallback settings keys are non-objects', () => {
  const home = tempDir();
  const settingsFile = path.join(home, '.copilot', 'settings.json');
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, `${JSON.stringify({
    extraKnownMarketplaces: [],
  }, null, 2)}\n`);
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot'], emptyPathEnv(home), out.io);
  assert.equal(code, 1);
  assert.equal(out.stderr().includes('extraKnownMarketplaces must be an object'), true);
});

test('install --agent claude --dry-run selects Claude manual marketplace setup', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'claude', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('[claude]'), true);
  assert.equal(out.stdout().includes('[codex]'), false);
  assert.equal(out.stdout().includes('Mode: manual marketplace setup'), true);
  assert.equal(out.stdout().includes(`Manual target: ${path.join(home, '.claude', 'plugins', 'cache', 'tungnt-ai-skills-marketplace')}`), true);
  assert.equal(out.stdout().includes('Manual entries: .claude-plugin, hooks, skills, setting.json'), true);
  assert.equal(out.stdout().includes('Claude Code app: Open Claude Code.'), true);
  assert.equal(out.stdout().includes('Claude Code app: Open the Plugins tab.'), true);
  assert.equal(out.stdout().includes('Claude Code app: Search for tungnt-ai-skills.'), true);
  assert.equal(out.stdout().includes('Claude Code app: Add the plugin.'), true);
  assert.equal(out.stdout().includes('claude plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('claude plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: claude plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), false);
});

test('install --agent claude --native --dry-run selects Claude marketplace commands', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'claude', '--native', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Mode: native marketplace commands'), true);
  assert.equal(out.stdout().includes('Command: claude plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: claude plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
  assert.equal(out.stdout().includes('Command: claude plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace'), true);
});

test('install --agent claude imports local marketplace by default', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'claude'], emptyPathEnv(home), out.io);
  const destination = path.join(home, '.claude', 'plugins', 'cache', 'tungnt-ai-skills-marketplace');
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('Native command not found'), false);
  assert.equal(out.stdout().includes('Status: marketplace configured'), true);
  assert.equal(fs.existsSync(path.join(destination, '.claude-plugin', 'marketplace.json')), true);
  assert.equal(fs.existsSync(path.join(destination, '.claude-plugin', 'plugin.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('install --agent claude includes the shared hooks manifest', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'claude'], emptyPathEnv(home), out.io);
  const hooksFile = path.join(home, '.claude', 'plugins', 'cache', 'tungnt-ai-skills-marketplace', 'hooks', 'hooks.json');
  const hooks = JSON.parse(fs.readFileSync(hooksFile, 'utf8'));
  const sessionStart = hooks.hooks.SessionStart[0];
  const entry = hooks.hooks.SessionStart[0].hooks[0];

  assert.equal(code, 0, out.stderr());
  assert.equal(sessionStart.matcher, 'startup|resume|clear|compact');
  assert.equal(entry.command, '"${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd" session-start');
  assert.equal(entry.shell, 'bash');
});

test('claude fallback source includes bootstrap hook entrypoints', () => {
  const target = getTargetById('claude').fallbackInstall;
  validateSource(PACKAGE_ROOT, target);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'session-start')), true);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'run-hook.cmd')), true);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'session-start.cmd')), false);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'session-start.ps1')), false);
  assert.equal(fs.existsSync(path.join(PACKAGE_ROOT, 'hooks', 'hooks.json')), true);
});

test('install --agent agy --dry-run uses Antigravity CLI plugin layout', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'agy', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(path.join(home, '.gemini', 'antigravity-cli', 'plugins', 'tungnt-ai-skills')), true);
  assert.equal(out.stdout().includes('Planned entries: plugin.json, hooks, skills, setting.json'), true);
  assert.equal(out.stdout().includes(`Additional target: ${path.join(home, '.gemini')}`), true);
  assert.equal(out.stdout().includes('Additional entries: AGENTS.md, CLAUDE.md, GEMINI.md, gemini-extension.json'), true);
});

test('install --agent antigravity-ide --dry-run uses Antigravity IDE plugin layout', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'antigravity-ide', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(path.join(home, '.gemini', 'config', 'plugins', 'tungnt-ai-skills')), true);
  assert.equal(out.stdout().includes('Planned entries: plugin.json, hooks, skills, setting.json'), true);
  assert.equal(out.stdout().includes(`Additional target: ${path.join(home, '.gemini')}`), true);
  assert.equal(out.stdout().includes('Additional entries: AGENTS.md, CLAUDE.md, GEMINI.md, gemini-extension.json'), true);
});

test('install --agent antigravity --dry-run uses shared Antigravity IDE plugin layout', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'antigravity', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(path.join(home, '.gemini', 'config', 'plugins', 'tungnt-ai-skills')), true);
  assert.equal(out.stdout().includes('Planned entries: plugin.json, hooks, skills, setting.json'), true);
  assert.equal(out.stdout().includes(`Additional target: ${path.join(home, '.gemini')}`), true);
  assert.equal(out.stdout().includes('Additional entries: AGENTS.md, CLAUDE.md, GEMINI.md, gemini-extension.json'), true);
});

test('install --agent antigravity-all --dry-run plans all Antigravity plugin layouts', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['install', '--agent', 'antigravity-all', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes('[agy]'), true);
  assert.equal(out.stdout().includes('[antigravity-ide]'), true);
  assert.equal(out.stdout().includes('[antigravity]'), false);
  assert.equal(out.stdout().includes(path.join(home, '.gemini', 'antigravity-cli', 'plugins', 'tungnt-ai-skills')), true);
  assert.equal(out.stdout().includes(path.join(home, '.gemini', 'config', 'plugins', 'tungnt-ai-skills')), true);
});

test('antigravity-all install/update produce POSIX hooks and no duplicate handlers on Linux', () => {
  if (process.platform !== 'linux') return;
  const home = path.join(tempDir(), 'agg home');
  const env = fakeEnv(home);
  const out = capture();
  assert.equal(runCli(['install', '--agent', 'antigravity-all'], env, out.io), 0, out.stderr());

  for (const manifest of [
    path.join(home, '.gemini', 'antigravity-cli', 'plugins', 'tungnt-ai-skills', 'hooks.json'),
    path.join(home, '.gemini', 'config', 'plugins', 'tungnt-ai-skills', 'hooks.json'),
  ]) {
    const manifestParsed = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    const command = manifestParsed['tungnt-ai-skills-bootstrap'].PreInvocation[0].command;
    assert.ok(command.startsWith('bash '), command);
    assert.ok(!command.includes('%USERPROFILE%'), command);
  }

  const globalHooksFile = path.join(home, '.gemini', 'config', 'hooks.json');
  const expectedCommand = `bash "${path.join(getTargetById('antigravity-ide').defaultTarget(env), 'hooks', 'run-hook.cmd')}" antigravity-pre-invocation`;
  let globalHooks = JSON.parse(fs.readFileSync(globalHooksFile, 'utf8'));
  assert.equal(globalHooks['tungnt-ai-skills-bootstrap'].PreInvocation[0].command, expectedCommand);

  assert.equal(runCli(['update', '--agent', 'antigravity-all'], env, out.io), 0, out.stderr());
  globalHooks = JSON.parse(fs.readFileSync(globalHooksFile, 'utf8'));
  assert.equal(globalHooks['tungnt-ai-skills-bootstrap'].PreInvocation.length, 1);
  assert.equal(globalHooks['tungnt-ai-skills-bootstrap'].PreInvocation[0].command, expectedCommand);
});

test('unknown agent exits non-zero', () => {
  const out = capture();
  const code = runCli(['install', '--agent', 'nope'], fakeEnv(tempDir()), out.io);
  assert.equal(code, 1);
  assert.equal(out.stderr().includes('Unknown agent'), true);
});

test('missing --agent value exits non-zero', () => {
  const out = capture();
  const code = runCli(['install', '--agent'], fakeEnv(tempDir()), out.io);
  assert.equal(code, 1);
  assert.equal(out.stderr().includes('Missing value for --agent'), true);
});

test('install fails on existing package destination without --force', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('gemini');
  fs.mkdirSync(target.defaultTarget(env), { recursive: true });
  const out = capture();
  const code = runCli(['install', '--agent', 'gemini'], env, out.io);
  assert.equal(code, 1);
  assert.equal(out.stderr().includes('Destination already exists'), true);
});

test('install --force replaces existing package destination', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('gemini');
  const destination = target.defaultTarget(env);
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'stale.txt'), 'stale');
  const out = capture();
  const code = runCli(['install', '--agent', 'gemini', '--force'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(fs.existsSync(path.join(destination, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('agy installs plugin folder with marker file and skills', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('agy');
  const destination = target.defaultTarget(env);
  const out = capture();
  const code = runCli(['install', '--agent', 'agy'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(fs.existsSync(path.join(destination, 'plugin.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'hooks.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'hooks', 'antigravity-pre-invocation')), true);
  assert.equal(fs.existsSync(path.join(destination, 'hooks', 'antigravity-pre-invocation.cmd')), false);
  assert.equal(fs.existsSync(path.join(destination, 'hooks', 'antigravity-pre-invocation.ps1')), false);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'AGENTS.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'CLAUDE.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'GEMINI.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'gemini-extension.json')), true);
});

test('agy install writes the shared Antigravity root hooks manifest', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('agy');
  const destination = target.defaultTarget(env);
  const out = capture();
  const code = runCli(['install', '--agent', 'agy'], env, out.io);
  const hooks = JSON.parse(fs.readFileSync(path.join(destination, 'hooks.json'), 'utf8'));
  const command = hooks['tungnt-ai-skills-bootstrap'].PreInvocation[0].command;

  assert.equal(code, 0, out.stderr());
  assert.equal(command, process.platform === 'win32'
    ? '%USERPROFILE%\\.gemini\\config\\plugins\\tungnt-ai-skills\\hooks\\run-hook.cmd antigravity-pre-invocation'
    : `bash "${path.join(destination, 'hooks', 'run-hook.cmd')}" antigravity-pre-invocation`);
});

test('agy install registers absolute PreInvocation in global config hooks.json', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const out = capture();
  const code = runCli(['install', '--agent', 'agy'], env, out.io);
  assert.equal(code, 0, out.stderr());

  const globalHooksFile = path.join(home, '.gemini', 'config', 'hooks.json');
  const hooks = JSON.parse(fs.readFileSync(globalHooksFile, 'utf8'));
  const command = hooks['tungnt-ai-skills-bootstrap'].PreInvocation[0].command;
  const expectedScript = path.join(
    getTargetById('agy').defaultTarget(env),
    'hooks',
    'run-hook.cmd'
  );

  assert.equal(command, process.platform === 'win32'
    ? '%USERPROFILE%\\.gemini\\antigravity-cli\\plugins\\tungnt-ai-skills\\hooks\\run-hook.cmd antigravity-pre-invocation'
    : `bash "${expectedScript}" antigravity-pre-invocation`);
  assert.equal(out.stdout().includes('Registered global Antigravity hooks'), true, out.stdout());
});

test('agy install without --debug keeps policy.hookDebug disabled', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const destination = getTargetById('agy').defaultTarget(env);
  const out = capture();
  const code = runCli(['install', '--agent', 'agy'], env, out.io);
  assert.equal(code, 0, out.stderr());

  const setting = JSON.parse(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'));
  assert.equal(setting.policy.hookDebug, false);
  assert.equal(out.stdout().includes('Hook debug: enabled'), false, out.stdout());
});

test('install --debug enables policy.hookDebug in installed setting.json', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const destination = getTargetById('agy').defaultTarget(env);
  const out = capture();
  const code = runCli(['install', '--agent', 'agy', '--debug'], env, out.io);
  assert.equal(code, 0, out.stderr());

  const setting = JSON.parse(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'));
  assert.equal(setting.policy.hookDebug, true);
  assert.equal(setting.policy.autoCommit, false);
  assert.equal(out.stdout().includes('Hook debug: enabled (policy.hookDebug=true)'), true, out.stdout());
});

test('update --debug enables policy.hookDebug and preserves custom policy values', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const destination = getTargetById('agy').defaultTarget(env);

  let out = capture();
  let code = runCli(['install', '--agent', 'agy', '--force'], env, out.io);
  assert.equal(code, 0, out.stderr());

  const settingPath = path.join(destination, 'setting.json');
  fs.writeFileSync(settingPath, JSON.stringify({
    policy: {
      autoCommit: true,
      autoTest: false,
      hookDebug: false,
      dangerousCommands: { blocked: ['rm -rf /'], askConfirmation: false },
      sensitiveFiles: { blocked: [], askConfirmation: true },
      installAndUpdate: { askUser: false },
    },
  }, null, 2));

  out = capture();
  code = runCli(['update', '--agent', 'agy', '--debug'], env, out.io);
  assert.equal(code, 0, out.stderr());

  const setting = JSON.parse(fs.readFileSync(settingPath, 'utf8'));
  assert.equal(setting.policy.hookDebug, true);
  assert.equal(setting.policy.autoCommit, true, 'custom autoCommit must be preserved');
  assert.deepEqual(setting.policy.dangerousCommands.blocked, ['rm -rf /']);
});

test('global config hooks.json merge preserves foreign hook groups on install and update', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const globalHooksFile = path.join(home, '.gemini', 'config', 'hooks.json');
  fs.mkdirSync(path.dirname(globalHooksFile), { recursive: true });
  fs.writeFileSync(globalHooksFile, JSON.stringify({
    'someone-elses-hooks': {
      Stop: [{ type: 'command', command: '/bin/true' }],
    },
  }, null, 2));

  let out = capture();
  let code = runCli(['install', '--agent', 'agy'], env, out.io);
  assert.equal(code, 0, out.stderr());

  let hooks = JSON.parse(fs.readFileSync(globalHooksFile, 'utf8'));
  assert.deepEqual(hooks['someone-elses-hooks'].Stop[0].command, '/bin/true');
  assert.notEqual(hooks['tungnt-ai-skills-bootstrap'], undefined);

  code = runCli(['update', '--agent', 'agy'], env, out.io);
  assert.equal(code, 0, out.stderr());

  hooks = JSON.parse(fs.readFileSync(globalHooksFile, 'utf8'));
  assert.deepEqual(hooks['someone-elses-hooks'].Stop[0].command, '/bin/true');
  assert.equal(hooks['tungnt-ai-skills-bootstrap'].PreInvocation.length, 1);
});

test('posix install/update rewrites Antigravity hook commands to bash with spaces in HOME', () => {
  if (process.platform === 'win32') return;
  for (const id of ['agy', 'antigravity', 'antigravity-ide']) {
    const home = path.join(tempDir(), 'home with spaces');
    const env = fakeEnv(home);
    const out = capture();
    const target = getTargetById(id);
    const plugin = target.defaultTarget(env);
    const globalFile = path.join(home, '.gemini', 'config', 'hooks.json');
    const localFile = path.join(plugin, 'hooks.json');
    const old = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'hooks/hooks.antigravity.json'), 'utf8'));
    const foreign = { Stop: [] };
    assert.equal(runCli(['install', '--agent', id], env, out.io), 0, out.stderr());
    for (const args of [null, ['install', '--agent', id, '--force'], ['update', '--agent', id]]) {
      if (args) {
        fs.writeFileSync(localFile, JSON.stringify(old));
        fs.writeFileSync(globalFile, JSON.stringify({ foreign, ...old }));
        assert.equal(runCli(args, env, out.io), 0, out.stderr());
      }
      for (const file of [localFile, globalFile]) {
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
        const group = manifest['tungnt-ai-skills-bootstrap'];
        for (const [command, payload, expected] of [
          [group.PreInvocation[0].command, { invocationNum: 1 }, {}],
          [group.PreToolUse[0].hooks[0].command, { toolCall: {} }, { decision: 'allow' }],
        ]) {
          assert.ok(command.startsWith('bash '), command);
          assert.ok(command.includes(plugin), command);
          assert.ok(!command.includes('%USERPROFILE%'), command);
          const result = spawnSync('sh', ['-c', command], {
            env, input: JSON.stringify(payload), encoding: 'utf8', timeout: 10000,
          });
          assert.equal(result.status, 0, result.stderr);
          assert.deepEqual(JSON.parse(result.stdout), expected);
        }
        if (args && file === globalFile) assert.deepEqual(manifest.foreign, foreign);
      }
    }
  }
});

test('darwin install rewrites Antigravity hook commands instead of copying Windows paths', () => {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...original, value: 'darwin' });
  try {
    for (const id of ['agy', 'antigravity', 'antigravity-ide']) {
      const home = tempDir();
      const env = fakeEnv(home);
      const out = capture();
      const plugin = getTargetById(id).defaultTarget(env);
      assert.equal(runCli(['install', '--agent', id], env, out.io), 0, out.stderr());
      for (const file of [path.join(plugin, 'hooks.json'), path.join(home, '.gemini', 'config', 'hooks.json')]) {
        const group = JSON.parse(fs.readFileSync(file, 'utf8'))['tungnt-ai-skills-bootstrap'];
        for (const command of [group.PreInvocation[0].command, group.PreToolUse[0].hooks[0].command]) {
          assert.ok(command.startsWith('bash "'), `${id} ${file}: ${command}`);
          assert.ok(command.includes(plugin), `${id} ${file}: ${command}`);
          assert.ok(!command.includes('%USERPROFILE%'), `${id} ${file}: ${command}`);
        }
      }
    }
  } finally {
    Object.defineProperty(process, 'platform', original);
  }
});

test('antigravity pre-invocation bootstraps once per conversation then reminds', function () {
  if (process.platform === 'win32') {
    this.skip();
  }
  const hookPath = path.join(PACKAGE_ROOT, 'hooks', 'antigravity-pre-invocation');
  const stateDir = tempDir();
  const runHook = (payload) => spawnSync('bash', [hookPath], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, TAIS_HOOK_STATE_DIR: stateDir },
  });

  const bootstrapRun = runHook({ invocationNum: 0, conversationId: 'conv-a' });
  assert.equal(bootstrapRun.status, 0, bootstrapRun.stderr);
  assert.equal(bootstrapRun.stdout.includes('EXTREMELY_IMPORTANT'), true, bootstrapRun.stdout);
  assert.equal(bootstrapRun.stdout.includes('"injectSteps"'), true, bootstrapRun.stdout);
  assert.doesNotThrow(() => JSON.parse(bootstrapRun.stdout));

  const reminderRun = runHook({ invocationNum: 0, conversationId: 'conv-a' });
  assert.equal(reminderRun.status, 0, reminderRun.stderr);
  assert.equal(reminderRun.stdout.includes('EXTREMELY_IMPORTANT'), false, reminderRun.stdout);
  assert.equal(reminderRun.stdout.includes('MUST call the Skill tool'), true, reminderRun.stdout);
  assert.doesNotThrow(() => JSON.parse(reminderRun.stdout));
  const reminderJson = JSON.parse(reminderRun.stdout);
  assert.equal(Array.isArray(reminderJson.injectSteps), true);
  assert.equal(reminderJson.injectSteps[0].ephemeralMessage.includes('MUST call the Skill tool'), true);

  const midTurnRun = runHook({ invocationNum: 1, conversationId: 'conv-a' });
  assert.equal(midTurnRun.status, 0, midTurnRun.stderr);
  assert.deepEqual(JSON.parse(midTurnRun.stdout), {});

  const newConversationRun = runHook({ invocationNum: 0, conversationId: 'conv-b' });
  assert.equal(newConversationRun.status, 0, newConversationRun.stderr);
  assert.equal(newConversationRun.stdout.includes('EXTREMELY_IMPORTANT'), true, newConversationRun.stdout);

  const stateFile = path.join(stateDir, 'bootstrap-state.txt');
  const state = fs.readFileSync(stateFile, 'utf8');
  assert.equal(state.includes('conv-a='), true, state);
  assert.equal(state.includes('conv-b='), true, state);
});

test('antigravity pre-invocation enables debug logging via policy.hookDebug', function () {
  if (process.platform === 'win32') {
    this.skip();
  }
  const hookPath = path.join(PACKAGE_ROOT, 'hooks', 'antigravity-pre-invocation');
  const stateDir = tempDir();
  const workspace = tempDir();
  const logFile = path.join(workspace, 'hook-debug.log');
  fs.mkdirSync(path.join(workspace, 'tais'), { recursive: true });

  const runHook = () => spawnSync('bash', [hookPath], {
    input: JSON.stringify({ invocationNum: 0, conversationId: 'conv-dbg', workspacePaths: [workspace] }),
    encoding: 'utf8',
    env: { ...process.env, TAIS_HOOK_STATE_DIR: stateDir, TAIS_HOOK_DEBUG_LOG: logFile },
  });

  runHook();
  assert.equal(fs.existsSync(logFile), false, 'debug must stay off without policy or env');

  fs.writeFileSync(
    path.join(workspace, 'tais', 'setting.json'),
    JSON.stringify({ policy: { hookDebug: true } })
  );
  runHook();
  const logged = fs.readFileSync(logFile, 'utf8');
  assert.equal(logged.includes('"conversationId":"conv-dbg"'), true, logged);
});

test('antigravity pre-invocation resolves workspace tais/setting.json regardless of cwd', function () {
  if (process.platform === 'win32') {
    this.skip();
  }
  const hookPath = path.join(PACKAGE_ROOT, 'hooks', 'antigravity-pre-invocation');
  const stateDir = tempDir();
  const workspace = tempDir();
  const otherCwd = tempDir();
  fs.mkdirSync(path.join(workspace, 'tais'), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, 'tais', 'setting.json'),
    JSON.stringify({ policy: { autoCommit: false, autoTest: true } })
  );

  const run = spawnSync('bash', [hookPath], {
    cwd: otherCwd,
    input: JSON.stringify({ invocationNum: 0, conversationId: 'conv-ws-policy', workspacePaths: [workspace] }),
    encoding: 'utf8',
    env: { ...process.env, TAIS_HOOK_STATE_DIR: stateDir },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.includes('Auto-Test is ENABLED'), true, run.stdout);
  assert.equal(run.stdout.includes('Auto-Commit is DISABLED'), true, run.stdout);
});

test('antigravity pre-invocation resolves ~/.tais/setting.json for policy and hookDebug', function () {
  if (process.platform === 'win32') {
    this.skip();
  }
  const hookPath = path.join(PACKAGE_ROOT, 'hooks', 'antigravity-pre-invocation');
  const fakeHome = tempDir();
  const stateDir = tempDir();
  const workspace = tempDir();
  const logFile = path.join(workspace, 'global-hook-debug.log');
  fs.mkdirSync(path.join(fakeHome, '.tais'), { recursive: true });
  fs.writeFileSync(
    path.join(fakeHome, '.tais', 'setting.json'),
    JSON.stringify({ policy: { autoCommit: true, autoTest: false, hookDebug: true } })
  );

  const run = spawnSync('bash', [hookPath], {
    cwd: workspace,
    input: JSON.stringify({ invocationNum: 0, conversationId: 'conv-global-policy', workspacePaths: [workspace] }),
    encoding: 'utf8',
    env: { ...process.env, HOME: fakeHome, TAIS_HOOK_STATE_DIR: stateDir, TAIS_HOOK_DEBUG_LOG: logFile },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.includes('Auto-Commit is ENABLED'), true, run.stdout);
  assert.equal(run.stdout.includes('Auto-Test is DISABLED'), true, run.stdout);
  assert.equal(fs.existsSync(logFile), true, 'hookDebug from ~/.tais/setting.json should write debug log');
});

test('update --agent codex clears installed plugin cache before refreshing fallback', () => {
  const home = tempDir();
  const env = emptyPathEnv(home);
  const cacheDir = path.join(home, '.codex', 'plugins', 'cache', 'tungnt-ai-skills-marketplace');
  const fallbackDir = path.join(home, '.codex', 'plugins', 'tungnt-ai-skills-marketplace');
  fs.mkdirSync(path.join(cacheDir, 'tungnt-ai-skills', '0.0.0', 'skills', 'old-skill'), { recursive: true });
  fs.writeFileSync(path.join(cacheDir, 'tungnt-ai-skills', '0.0.0', 'skills', 'old-skill', 'SKILL.md'), 'stale');
  fs.mkdirSync(fallbackDir, { recursive: true });
  fs.writeFileSync(path.join(fallbackDir, 'stale.txt'), 'stale');

  const out = capture();
  const code = runCli(['update', '--agent', 'codex'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(`Cleaned cache/plugin folder: ${cacheDir}`), true);
  assert.equal(fs.existsSync(cacheDir), false);
  assert.equal(fs.existsSync(path.join(fallbackDir, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(fallbackDir, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(fallbackDir, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('update --agent copilot clears plugin cache before refreshing settings fallback', () => {
  const home = tempDir();
  const env = emptyPathEnv(home);
  const cacheDir = path.join(home, '.copilot', 'plugins', 'cache', 'tungnt-ai-skills-marketplace');
  fs.mkdirSync(path.join(cacheDir, 'tungnt-ai-skills', '0.0.0', 'skills', 'old-skill'), { recursive: true });
  fs.writeFileSync(path.join(cacheDir, 'tungnt-ai-skills', '0.0.0', 'skills', 'old-skill', 'SKILL.md'), 'stale');

  const out = capture();
  const code = runCli(['update', '--agent', 'copilot'], env, out.io);
  const settingsFile = path.join(home, '.copilot', 'settings.json');
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(`Cleaned cache/plugin folder: ${cacheDir}`), true);
  assert.equal(fs.existsSync(cacheDir), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).extraKnownMarketplaces['tungnt-ai-skills-marketplace'], {
    source: {
      source: 'github',
      repo: 'tungnt1405/tungnt-ai-skills-marketplace',
    },
  });
});

test('update --agent claude clears local marketplace cache before copying fresh skills', () => {
  const home = tempDir();
  const env = emptyPathEnv(home);
  const cacheDir = path.join(home, '.claude', 'plugins', 'cache', 'tungnt-ai-skills-marketplace');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(path.join(cacheDir, 'stale.txt'), 'stale');

  const out = capture();
  const code = runCli(['update', '--agent', 'claude'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(`Skipped active folder: ${cacheDir}`), true);
  assert.equal(fs.existsSync(path.join(cacheDir, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(cacheDir, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(cacheDir, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('update --agent agy clears stale plugin folder before copying fresh skills', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('agy');
  const destination = target.defaultTarget(env);
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'stale.txt'), 'stale');

  const out = capture();
  const code = runCli(['update', '--agent', 'agy'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(`Skipped active folder: ${destination}`), true);
  assert.equal(fs.existsSync(path.join(destination, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('update --agent antigravity clears stale plugin folder before copying fresh skills', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('antigravity');
  const destination = target.defaultTarget(env);
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'stale.txt'), 'stale');

  const out = capture();
  const code = runCli(['update', '--agent', 'antigravity'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(`Skipped active folder: ${destination}`), true);
  assert.equal(fs.existsSync(path.join(destination, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('update --agent antigravity-ide clears stale plugin folder before copying fresh skills', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('antigravity-ide');
  const destination = target.defaultTarget(env);
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'stale.txt'), 'stale');

  const out = capture();
  const code = runCli(['update', '--agent', 'antigravity-ide'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(`Skipped active folder: ${destination}`), true);
  assert.equal(fs.existsSync(path.join(destination, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')), true);
});

test('update --agent codex --dry-run prints cache cleanup path', () => {
  const home = tempDir();
  const out = capture();
  const code = runCli(['update', '--agent', 'codex', '--dry-run'], fakeEnv(home), out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(out.stdout().includes(`Clean cache/plugin folder: ${path.join(home, '.codex', 'plugins', 'cache', 'tungnt-ai-skills-marketplace')}`), true);
  assert.equal(fs.existsSync(path.join(home, '.codex')), false);
});

test('install creates setting.json from template on fresh install', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('agy');
  const destination = target.defaultTarget(env);

  const out = capture();
  const code = runCli(['install', '--agent', 'agy'], env, out.io);

  assert.equal(code, 0, out.stderr());
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);

  const templatePath = path.join(PACKAGE_ROOT, 'setting.template.json');
  const templateContent = fs.readFileSync(templatePath, 'utf8');
  assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), templateContent);
  assertNoTmpLeftover(destination);
});

test('install without --force on pre-existing destination preserves existing setting.json', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('agy');
  const destination = target.defaultTarget(env);

  fs.mkdirSync(destination, { recursive: true });
  const customSetting = '{"custom": "setting"}';
  fs.writeFileSync(path.join(destination, 'setting.json'), customSetting);

  const out = capture();
  const code = runCli(['install', '--agent', 'agy'], env, out.io);

  assert.equal(code, 1);
  assert.equal(out.stderr().includes('Destination already exists'), true);
  assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), customSetting);
  assertNoTmpLeftover(destination);
});

test('install --force update preserves existing setting.json', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('agy');
  const destination = target.defaultTarget(env);

  fs.mkdirSync(destination, { recursive: true });
  const customSetting = '{"custom": "setting"}';
  fs.writeFileSync(path.join(destination, 'setting.json'), customSetting);

  const out = capture();
  const code = runCli(['install', '--agent', 'agy', '--force'], env, out.io);

  assert.equal(code, 0, out.stderr());
  assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), customSetting);
  assertNoTmpLeftover(destination);
});

test('install --force creates setting.json if missing during update', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('agy');
  const destination = target.defaultTarget(env);

  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'stale.txt'), 'stale');

  const out = capture();
  const code = runCli(['install', '--agent', 'agy', '--force'], env, out.io);

  assert.equal(code, 0, out.stderr());
  assert.equal(fs.existsSync(path.join(destination, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(destination, 'setting.json')), true);

  const templatePath = path.join(PACKAGE_ROOT, 'setting.template.json');
  const templateContent = fs.readFileSync(templatePath, 'utf8');
  assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), templateContent);
  assertNoTmpLeftover(destination);
});

test('update merge-mode preserves existing setting.json', () => {
  const target = getTargetById('agy');
  const originalMode = target.installMode;
  target.installMode = 'merge';

  const home = tempDir();
  const env = fakeEnv(home);
  const destination = target.defaultTarget(env);

  try {
    fs.mkdirSync(destination, { recursive: true });
    const customSetting = '{"custom": "merge"}';
    fs.writeFileSync(path.join(destination, 'setting.json'), customSetting);

    const out = capture();
    const code = runCli(['update', '--agent', 'agy'], env, out.io);

    assert.equal(code, 0, out.stderr());
    assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), customSetting);
    assertNoTmpLeftover(destination);
  } finally {
    target.installMode = originalMode;
  }
});

test('pluginFileMode: posix+symlinkOnPosix=symlink, win32 or opt-out=copy', () => {
  const entry = { symlinkOnPosix: true };
  const originalDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    assert.equal(pluginFileMode(entry), 'symlink');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    assert.equal(pluginFileMode(entry), 'copy');
  } finally {
    if (originalDescriptor) Object.defineProperty(process, 'platform', originalDescriptor);
  }
  assert.equal(pluginFileMode({}), 'copy');
});

test('registerPluginFilesForTarget: copies when symlinkOnPosix is false', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const packageRoot = PACKAGE_ROOT;
  const pkgDir = path.join(home, '.config', 'opencode', 'tungnt-ai-skills');
  fs.mkdirSync(path.dirname(path.join(pkgDir, '.opencode/plugins/tungnt-ai-skills.js')), { recursive: true });
  fs.copyFileSync(
    path.join(PACKAGE_ROOT, '.opencode/plugins/tungnt-ai-skills.js'),
    path.join(pkgDir, '.opencode/plugins/tungnt-ai-skills.js')
  );
  const target = {
    displayName: 'OpenCode',
    defaultTarget: (e) => path.join(e.HOME, '.config', 'opencode', 'tungnt-ai-skills'),
    registerPluginFiles: [
      {
        source: '.opencode/plugins/tungnt-ai-skills.js',
        destination: (e) => path.join(e.HOME, '.config', 'opencode', 'plugins', 'tungnt-ai-skills.js'),
        symlinkOnPosix: false,
      },
    ],
  };
  const results = registerPluginFilesForTarget(packageRoot, target, env);
  const dest = path.join(home, '.config', 'opencode', 'plugins', 'tungnt-ai-skills.js');
  assert.equal(results.length, 1);
  assert.equal(results[0].mode, 'copy');
  assert.equal(fs.lstatSync(dest).isSymbolicLink(), false);
  assert.ok(fs.readFileSync(dest, 'utf8').includes("id: 'tungnt-ai-skills'"));
});

test('registerPluginFilesForTarget: symlinks into the package and replaces planted entries', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const pluginsDir = path.join(home, '.config', 'opencode', 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });
  // Plant a regular file AND a dangling symlink; both must be replaced safely.
  fs.writeFileSync(path.join(pluginsDir, 'tungnt-ai-skills.js'), 'planted');
  // Replace a pre-existing DANGLING symlink safely (rmSync must unlink, not follow).
  const danglingDest = path.join(pluginsDir, 'tungnt-ai-skills-dangling.js');
  fs.symlinkSync(path.join(home, 'does-not-exist-target'), danglingDest);
  const target = {
    displayName: 'OpenCode',
    defaultTarget: (e) => path.join(e.HOME, '.config', 'opencode', 'tungnt-ai-skills'),
    registerPluginFiles: [
      {
        source: '.opencode/plugins/tungnt-ai-skills.js',
        destination: (e) => path.join(e.HOME, '.config', 'opencode', 'plugins', 'tungnt-ai-skills.js'),
        symlinkOnPosix: true,
      },
    ],
  };
  // Prepare the fake installed package so the containment check can resolve realpaths.
  const pkgDir = target.defaultTarget(env);
  fs.mkdirSync(path.dirname(path.join(pkgDir, '.opencode/plugins/tungnt-ai-skills.js')), { recursive: true });
  fs.copyFileSync(
    path.join(PACKAGE_ROOT, '.opencode/plugins/tungnt-ai-skills.js'),
    path.join(pkgDir, '.opencode/plugins/tungnt-ai-skills.js')
  );
  const results = registerPluginFilesForTarget(PACKAGE_ROOT, target, env);
  const dest = path.join(pluginsDir, 'tungnt-ai-skills.js');
  assert.equal(results[0].mode, 'symlink');
  const realDest = fs.realpathSync(dest);
  assert.ok(
    realDest.startsWith(fs.realpathSync(pkgDir)),
    'link target must resolve inside the installed package'
  );
  const t2 = {
    displayName: 'OpenCode',
    defaultTarget: target.defaultTarget,
    registerPluginFiles: [
      { ...target.registerPluginFiles[0], destination: () => danglingDest },
    ],
  };
  const results2 = registerPluginFilesForTarget(PACKAGE_ROOT, t2, env);
  assert.equal(results2[0].mode, 'symlink');
  assert.ok(fs.existsSync(danglingDest), 'dangling symlink replaced by working registration');
});

test('dry-run install --agent opencode prints planned entries and register step', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const out = capture();
  const code = runCli(['install', '--agent', 'opencode', '--dry-run'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.ok(out.stdout().includes('Planned entries: skills, setting.json'), out.stdout());
  assert.ok(out.stdout().includes('Register plugin (symlink)'), out.stdout());
  assert.ok(out.stdout().includes(path.join('.config', 'opencode', 'plugins', 'tungnt-ai-skills.js')), out.stdout());
});

test('opencode target: id registered, planned entries, required files exist in repo', () => {
  const target = getTargetById('opencode');
  assert.ok(target, 'opencode target must be declared');
  assert.equal(supportedTargetIds().includes('opencode'), true);

  const home = tempDir();
  const env = fakeEnv(home);
  assert.deepEqual(listPlannedEntries(PACKAGE_ROOT, target).sort(), ['setting.json', 'skills']);
  validateSource(PACKAGE_ROOT, target); // throws if .opencode/plugins/tungnt-ai-skills.js is missing
  assert.equal(target.defaultTarget(env), path.join(home, '.config', 'opencode', 'tungnt-ai-skills'));
});

test('install/update --agent opencode produces the registered layout end-to-end', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const out = capture();
  let code = runCli(['install', '--agent', 'opencode'], env, out.io);
  assert.equal(code, 0, out.stderr());

  const packageDir = path.join(home, '.config', 'opencode', 'tungnt-ai-skills');
  assert.ok(fs.existsSync(path.join(packageDir, 'skills', 'using-tungnt-ai-skills', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(packageDir, 'setting.json')));

  const registered = path.join(home, '.config', 'opencode', 'plugins', 'tungnt-ai-skills.js');
  if (process.platform === 'win32') {
    assert.equal(fs.lstatSync(registered).isSymbolicLink(), false);
  } else {
    assert.equal(fs.lstatSync(registered).isSymbolicLink(), true);
    assert.ok(fs.realpathSync(registered).startsWith(fs.realpathSync(packageDir)));
  }

  // Update refreshes idempotently behind the same path.
  code = runCli(['update', '--agent', 'opencode'], env, capture().io);
  assert.equal(code, 0);
  assert.ok(fs.existsSync(registered));
});

test('update --agent opencode preserves custom setting.json', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  assert.equal(runCli(['install', '--agent', 'opencode'], env, capture().io), 0);
  const destination = path.join(home, '.config', 'opencode', 'tungnt-ai-skills');
  const custom = '{"custom": "opencode"}';
  fs.writeFileSync(path.join(destination, 'setting.json'), custom);
  const code = runCli(['update', '--agent', 'opencode'], env, capture().io);
  assert.equal(code, 0);
  assert.equal(fs.readFileSync(path.join(destination, 'setting.json'), 'utf8'), custom);
});

test('opencode nativeConfigWrite schema: config path, pinned entry, guarded cleanup paths', () => {
  const target = getTargetById('opencode');
  assert.ok(target.nativeConfigWrite, 'nativeConfigWrite must be declared');
  const home = tempDir();
  const env = fakeEnv(home);
  assert.equal(
    target.nativeConfigWrite.configFile(env),
    path.join(home, '.config', 'opencode', 'opencode.json')
  );
  assert.equal(
    target.nativeConfigWrite.pluginEntry,
    'tungnt-ai-skills@git+https://github.com/tungnt1405/tungnt-ai-skills-marketplace#main'
  );
  assert.deepEqual(
    target.nativeConfigWrite.cleanupPaths.map((p) => p.path(env)),
    [
      path.join(home, '.config', 'opencode', 'plugins', 'tungnt-ai-skills.js'),
      path.join(home, '.config', 'opencode', 'tungnt-ai-skills'),
      path.join(home, '.config', 'opencode', 'plugins', 'superpowers.js'),
    ]
  );
  assert.deepEqual(
    target.nativeConfigWrite.cleanupPaths.map((p) => p.expectedParent(env)),
    [
      path.join(home, '.config', 'opencode', 'plugins'),
      path.join(home, '.config', 'opencode'),
      path.join(home, '.config', 'opencode', 'plugins'),
    ]
  );
  assert.equal(target.nativeConfigWrite.cleanupPaths[0].path(env), target.registerPluginFiles[0].destination(env));
  assert.equal(target.nativeConfigWrite.cleanupPaths[1].path(env), target.defaultTarget(env));
  const cleanEnv = { HOME: home, USERPROFILE: home };
  assert.equal(
    target.nativeConfigWrite.cachePackageDir(cleanEnv),
    path.join(home, '.cache', 'opencode', 'node_modules', 'tungnt-ai-skills')
  );
  assert.equal(
    target.nativeConfigWrite.cachePackageDir({ ...cleanEnv, XDG_CACHE_HOME: path.join(home, 'xdg-cache') }),
    path.join(home, 'xdg-cache', 'opencode', 'node_modules', 'tungnt-ai-skills')
  );
});

test('writeOpenCodeConfig creates, merges, and refuses invalid json', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('opencode');
  const configFile = target.nativeConfigWrite.configFile(env);

  // Creates missing file with minimal shape (defaults to v2 "plugins").
  writeOpenCodeConfig(target, env);
  let parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(parsed.plugins, [target.nativeConfigWrite.pluginEntry]);

  // Preserves unrelated keys; no duplicate entry on re-run.
  fs.writeFileSync(
    configFile,
    JSON.stringify({ $schema: 'https://opencode.ai/config.json', model: 'x/y', plugins: ['other-plugin'] })
  );
  writeOpenCodeConfig(target, env);
  parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(parsed.plugins, ['other-plugin', target.nativeConfigWrite.pluginEntry]);
  assert.equal(parsed.model, 'x/y');

  // Invalid existing JSON fails without clobbering.
  fs.writeFileSync(configFile, '{not json');
  assert.throws(() => writeOpenCodeConfig(target, env));
  assert.equal(fs.readFileSync(configFile, 'utf8'), '{not json');
});

test('writeOpenCodeConfig selects plugins for v2.x, plugin for v1.x, and migrates stale key', () => {
  const home = tempDir();
  const binV2 = path.join(home, 'bin-v2');
  const binV1 = path.join(home, 'bin-v1');
  fs.mkdirSync(binV2, { recursive: true });
  fs.mkdirSync(binV1, { recursive: true });

  const makeOpenCodeStub = (dir, versionText) => {
    const exeName = process.platform === 'win32' ? 'opencode.cmd' : 'opencode';
    const filePath = path.join(dir, exeName);
    const body =
      process.platform === 'win32'
        ? `@echo off\r\necho ${versionText}\r\n`
        : `#!/bin/sh\necho "${versionText}"\n`;
    fs.writeFileSync(filePath, body);
    if (process.platform !== 'win32') {
      fs.chmodSync(filePath, 0o755);
    }
  };
  makeOpenCodeStub(binV2, 'opencode v2.5.0');
  makeOpenCodeStub(binV1, '1.18.30');

  const target = getTargetById('opencode');
  const entry = target.nativeConfigWrite.pluginEntry;
  const configFile = target.nativeConfigWrite.configFile(fakeEnv(home));

  // v2.5.0 writes "plugins" and migrates stale entry from "plugin".
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify({ plugin: [entry] }));
  writeOpenCodeConfig(target, { ...fakeEnv(home), PATH: binV2 });
  let parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(parsed.plugins, [entry]);
  assert.equal(parsed.plugin, undefined, 'empty legacy plugin key removed after migration');

  // v1.18.30 writes "plugin" and migrates stale entry from "plugins".
  writeOpenCodeConfig(target, { ...fakeEnv(home), PATH: binV1 });
  parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(parsed.plugin, [entry]);
  assert.equal(parsed.plugins, undefined, 'empty plugins key removed when targeting v1');
});

test('install --agent opencode --native runs opencode plugin add on v2.x', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  const logFile = path.join(home, 'opencode.log');
  fs.mkdirSync(bin, { recursive: true });
  const exeName = process.platform === 'win32' ? 'opencode.cmd' : 'opencode';
  const exePath = path.join(bin, exeName);
  const script =
    process.platform === 'win32'
      ? `@echo off\r\nif "%1"=="--version" (echo opencode v2.5.0 & exit /b 0)\r\necho %*>>"${logFile}"\r\nexit /b 0\r\n`
      : `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "opencode v2.5.0"; exit 0; fi\necho "$@" >> "${logFile}"\nexit 0\n`;
  fs.writeFileSync(exePath, script);
  if (process.platform !== 'win32') {
    fs.chmodSync(exePath, 0o755);
  }

  const env = { ...fakeEnv(home), PATH: bin };
  const target = getTargetById('opencode');
  const configFile = target.nativeConfigWrite.configFile(env);
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify({ plugins: [target.nativeConfigWrite.pluginEntry] }));

  const out = capture();
  const code = runCli(['install', '--agent', 'opencode', '--native'], env, out.io);
  assert.equal(code, 0, out.stderr());
  const logged = fs.readFileSync(logFile, 'utf8');
  assert.ok(logged.includes(`plugin add ${target.nativeConfigWrite.pluginEntry}`), logged);
  const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(parsed.plugins, [target.nativeConfigWrite.pluginEntry]);
});

test('install --agent opencode --native cleans copy artifacts then writes config', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  // Pre-seed copy-mode artifacts.
  const pkgDir = path.join(home, '.config', 'opencode', 'tungnt-ai-skills');
  fs.mkdirSync(path.join(pkgDir, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'marker.txt'), 'x');
  const pluginsDir = path.join(home, '.config', 'opencode', 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });
  fs.symlinkSync(path.join(pkgDir, 'marker.txt'), path.join(pluginsDir, 'tungnt-ai-skills.js'));
  fs.writeFileSync(path.join(pluginsDir, 'superpowers.js'), '// legacy alias leftover\n');

  const out = capture();
  const code = runCli(['install', '--agent', 'opencode', '--native'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.equal(fs.existsSync(pkgDir), false, 'package dir removed');
  assert.throws(() => fs.lstatSync(path.join(pluginsDir, 'tungnt-ai-skills.js')));
  assert.equal(fs.existsSync(path.join(pluginsDir, 'superpowers.js')), false, 'legacy alias removed');
  const parsed = JSON.parse(fs.readFileSync(path.join(home, '.config', 'opencode', 'opencode.json'), 'utf8'));
  assert.deepEqual(parsed.plugins, [getTargetById('opencode').nativeConfigWrite.pluginEntry]);
});

test('opencode native config guards: bad roots, non-array plugins, dangling symlink cleanup', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const target = getTargetById('opencode');
  const configFile = target.nativeConfigWrite.configFile(env);
  fs.mkdirSync(path.dirname(configFile), { recursive: true });

  for (const root of ['[1,2]', '"hello"', '42', 'null']) {
    fs.writeFileSync(configFile, root);
    assert.throws(() => writeOpenCodeConfig(target, env), /root must be a JSON object/);
    assert.equal(fs.readFileSync(configFile, 'utf8'), root);
  }

  for (const content of [JSON.stringify({ plugins: 'string' }), JSON.stringify({ plugins: null })]) {
    fs.writeFileSync(configFile, content);
    assert.throws(() => writeOpenCodeConfig(target, env), /"plugins" is not an array/);
    assert.equal(fs.readFileSync(configFile, 'utf8'), content);
  }

  fs.rmSync(configFile);
  const pluginsDir = path.join(home, '.config', 'opencode', 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });
  fs.symlinkSync(path.join(home, 'deleted-target.txt'), path.join(pluginsDir, 'tungnt-ai-skills.js'));
  const danglingLink = path.join(pluginsDir, 'tungnt-ai-skills.js');
  assert.equal(fs.existsSync(danglingLink), false);
  const code = runCli(['install', '--agent', 'opencode', '--native'], env, capture().io);
  assert.equal(code, 0);
  assert.throws(() => fs.lstatSync(danglingLink));
  const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(parsed.plugins, [target.nativeConfigWrite.pluginEntry]);
});

test('update --agent opencode --native refreshes entry once and clears only managed cache dir', () => {
  const home = tempDir();
  // cleanEnv instead of fakeEnv so ambient XDG_CACHE_HOME cannot redirect the cache root.
  const cleanEnv = { HOME: home, USERPROFILE: home };
  const installOut = capture();
  assert.equal(
    runCli(['install', '--agent', 'opencode', '--native'], cleanEnv, installOut.io),
    0,
    installOut.stderr(),
  );
  const nodeModules = path.join(home, '.cache', 'opencode', 'node_modules');
  fs.mkdirSync(path.join(nodeModules, 'other-plugin'), { recursive: true });
  fs.mkdirSync(path.join(nodeModules, 'tungnt-ai-skills'), { recursive: true });

  const out = capture();
  assert.equal(runCli(['update', '--agent', 'opencode', '--native'], cleanEnv, out.io), 0, out.stderr());
  assert.ok(
    out.stdout().includes(`Cleared plugin cache: ${path.join(nodeModules, 'tungnt-ai-skills')}`),
    out.stdout(),
  );
  assert.equal(fs.existsSync(path.join(nodeModules, 'tungnt-ai-skills')), false);
  assert.ok(fs.existsSync(path.join(nodeModules, 'other-plugin')), 'sibling cache untouched');

  const parsed = JSON.parse(fs.readFileSync(path.join(home, '.config', 'opencode', 'opencode.json'), 'utf8'));
  assert.equal(parsed.plugins.filter((p) => p.startsWith('tungnt-ai-skills')).length, 1);
  assert.ok(parsed.plugins.includes(getTargetById('opencode').nativeConfigWrite.pluginEntry));
});

test('copy-mode warns when config entry already present but never mutates opencode.json', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  assert.equal(runCli(['install', '--agent', 'opencode', '--native'], env, capture().io), 0);
  const configFile = path.join(home, '.config', 'opencode', 'opencode.json');
  const before = fs.readFileSync(configFile, 'utf8');

  const out = capture();
  const code = runCli(['install', '--agent', 'opencode', '--force'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.ok(out.stderr().includes('already registers this plugin'), out.stderr());
  assert.ok(
    fs.existsSync(path.join(home, '.config', 'opencode', 'tungnt-ai-skills')),
    'copy-mode artifacts created',
  );
  assert.equal(fs.readFileSync(configFile, 'utf8'), before, 'config untouched by copy-mode');
});

test('dry-run --native prints mode, config file, entry, cleanup paths without writing', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const configDir = path.join(home, '.config', 'opencode');
  const configFile = path.join(configDir, 'opencode.json');

  const out = capture();
  const code = runCli(['install', '--agent', 'opencode', '--native', '--dry-run'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.ok(out.stdout().includes('Mode: native config write'), out.stdout());
  assert.ok(out.stdout().includes('Config file:'), out.stdout());
  assert.ok(out.stdout().includes('Plugin entry: tungnt-ai-skills@git+'), out.stdout());
  assert.ok(out.stdout().includes('Cleanup:'), out.stdout());
  assert.equal(fs.existsSync(configDir), false, 'dry-run must not create the opencode config dir');

  fs.mkdirSync(configDir, { recursive: true });
  const seeded = JSON.stringify({ plugin: [] });
  fs.writeFileSync(configFile, seeded);

  const updateOut = capture();
  const updateCode = runCli(['update', '--agent', 'opencode', '--native', '--dry-run'], env, updateOut.io);
  assert.equal(updateCode, 0, updateOut.stderr());
  assert.ok(updateOut.stdout().includes('Mode: native config write'), updateOut.stdout());
  assert.ok(updateOut.stdout().includes('Config file:'), updateOut.stdout());
  assert.ok(updateOut.stdout().includes('Plugin entry: tungnt-ai-skills@git+'), updateOut.stdout());
  assert.ok(updateOut.stdout().includes('Cleanup:'), updateOut.stdout());
  assert.ok(updateOut.stdout().includes('Cleanup (cache):'), updateOut.stdout());
  assert.equal(fs.readFileSync(configFile, 'utf8'), seeded, 'update dry-run must not write');
});

test('agy --native --dry-run prints nativeCleanupPaths without removing stale copy', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const staleDir = getTargetById('agy').defaultTarget(env);
  fs.mkdirSync(staleDir, { recursive: true });
  fs.writeFileSync(path.join(staleDir, 'plugin.json'), JSON.stringify({ version: '2.1.4' }));

  const installOut = capture();
  const installCode = runCli(['install', '--agent', 'agy', '--native', '--dry-run'], env, installOut.io);
  assert.equal(installCode, 0, installOut.stderr());
  assert.ok(installOut.stdout().includes(`Cleanup: ${staleDir}`), installOut.stdout());
  assert.equal(fs.existsSync(staleDir), true, 'install dry-run must not remove stale folder');

  const updateOut = capture();
  const updateCode = runCli(['update', '--agent', 'agy', '--native', '--dry-run'], env, updateOut.io);
  assert.equal(updateCode, 0, updateOut.stderr());
  assert.ok(updateOut.stdout().includes(`Cleanup: ${staleDir}`), updateOut.stdout());
  assert.equal(fs.existsSync(staleDir), true, 'update dry-run must not remove stale folder');
});

test('update --agent agy --native removes stale copy-mode plugin folder after native update succeeds', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeExecutable(bin, 'agy');
  const env = { ...fakeEnv(home), PATH: bin };
  const staleDir = getTargetById('agy').defaultTarget(env);
  fs.mkdirSync(staleDir, { recursive: true });
  fs.writeFileSync(path.join(staleDir, 'plugin.json'), JSON.stringify({ version: '2.1.4' }));

  const out = capture();
  const code = runCli(['update', '--agent', 'agy', '--native'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.ok(out.stdout().includes(`Removed: ${staleDir}`), out.stdout());
  assert.ok(out.stdout().includes('Status: updated'), out.stdout());
  assert.equal(fs.existsSync(staleDir), false, 'stale copy-mode folder should be removed');
});

test('install --agent agy --native removes stale copy-mode plugin folder after native install succeeds', () => {
  const home = tempDir();
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  makeFakeExecutable(bin, 'agy');
  const env = { ...fakeEnv(home), PATH: bin };
  const staleDir = getTargetById('agy').defaultTarget(env);
  fs.mkdirSync(staleDir, { recursive: true });
  fs.writeFileSync(path.join(staleDir, 'plugin.json'), JSON.stringify({ version: '2.1.4' }));

  const out = capture();
  const code = runCli(['install', '--agent', 'agy', '--native'], env, out.io);
  assert.equal(code, 0, out.stderr());
  assert.ok(out.stdout().includes(`Removed: ${staleDir}`), out.stdout());
  assert.ok(out.stdout().includes('Status: installed'), out.stdout());
  assert.equal(fs.existsSync(staleDir), false, 'stale copy-mode folder should be removed');
});

test('update --agent agy --native preserves stale copy-mode plugin folder when agy command is missing', () => {
  const home = tempDir();
  const env = emptyPathEnv(home);
  const staleDir = getTargetById('agy').defaultTarget(env);
  fs.mkdirSync(staleDir, { recursive: true });
  fs.writeFileSync(path.join(staleDir, 'plugin.json'), JSON.stringify({ version: '2.1.4' }));

  const out = capture();
  const code = runCli(['update', '--agent', 'agy', '--native'], env, out.io);
  assert.equal(code, 1);
  assert.equal(fs.existsSync(staleDir), true, 'stale folder must remain when native command fails');
});

test('install and update --agent opencode --native --ref develop switches plugin entry without duplicates', () => {
  const home = tempDir();
  const binDir = path.join(home, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const logFile = path.join(home, 'opencode.log');
  const opencodeStub = path.join(binDir, 'opencode');
  fs.writeFileSync(
    opencodeStub,
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log('opencode 2.3.2');
  process.exit(0);
}
fs.appendFileSync(${JSON.stringify(logFile)}, args.join(' ') + '\\n');
`,
  );
  fs.chmodSync(opencodeStub, 0o755);
  const env = { ...fakeEnv(home), PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}` };
  const configFile = path.join(home, '.config', 'opencode', 'opencode.json');

  assert.equal(runCli(['install', '--agent', 'opencode', '--native'], env, capture().io), 0);
  const out = capture();
  assert.equal(runCli(['install', '--agent', 'opencode', '--native', '--ref', 'develop'], env, out.io), 0, out.stderr());
  const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(parsed.plugins, [
    'tungnt-ai-skills@git+https://github.com/tungnt1405/tungnt-ai-skills-marketplace#develop',
  ]);
  const logged = fs.readFileSync(logFile, 'utf8');
  assert.ok(logged.includes('plugin add tungnt-ai-skills@git+https://github.com/tungnt1405/tungnt-ai-skills-marketplace#develop'), logged);

  assert.equal(runCli(['update', '--agent', 'opencode', '--native', '--ref', 'main'], env, capture().io), 0);
  const reverted = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(reverted.plugins, [
    'tungnt-ai-skills@git+https://github.com/tungnt1405/tungnt-ai-skills-marketplace#main',
  ]);
});

test('install --agent copilot --native --ref develop --dry-run plans local ref checkout source', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot', '--native', '--ref', 'develop', '--dry-run'], env, out.io);
  assert.equal(code, 0, out.stderr());
  const expectedCheckout = path.join(home, '.tungnt-ai-skills', 'refs', 'develop');
  assert.ok(out.stdout().includes('Ref: develop'), out.stdout());
  assert.ok(out.stdout().includes(`Ref source: ${expectedCheckout}`), out.stdout());
  assert.ok(out.stdout().includes(`Command: copilot plugin marketplace add ${expectedCheckout}`), out.stdout());
});

test('install --agent copilot --native --ref develop clones ref and passes checkout path to copilot', () => {
  const home = tempDir();
  const repoDir = tempDir();
  const binDir = path.join(home, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const logFile = path.join(home, 'copilot.log');

  // Create a minimal local git repository with a develop branch.
  const gitInit = spawnSync('git', ['init', '-b', 'develop', repoDir], { encoding: 'utf8' });
  assert.equal(gitInit.status, 0, gitInit.stderr);
  fs.writeFileSync(path.join(repoDir, 'README.md'), '# test\n');
  assert.equal(spawnSync('git', ['-C', repoDir, 'config', 'user.email', 'test@example.com']).status, 0);
  assert.equal(spawnSync('git', ['-C', repoDir, 'config', 'user.name', 'Test']).status, 0);
  assert.equal(spawnSync('git', ['-C', repoDir, 'add', 'README.md']).status, 0);
  assert.equal(spawnSync('git', ['-C', repoDir, 'commit', '-m', 'init']).status, 0);

  const copilotStub = path.join(binDir, 'copilot');
  fs.writeFileSync(
    copilotStub,
    `#!/usr/bin/env node\nconst fs = require('node:fs');\nfs.appendFileSync(${JSON.stringify(logFile)}, process.argv.slice(2).join(' ') + '\\n');\n`,
  );
  fs.chmodSync(copilotStub, 0o755);

  const env = {
    ...fakeEnv(home),
    PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`,
    TUNGNTSKILLS_MARKETPLACE_GIT_URL: repoDir,
  };
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot', '--native', '--ref', 'develop'], env, out.io);
  assert.equal(code, 0, out.stderr());

  const expectedCheckout = path.join(home, '.tungnt-ai-skills', 'refs', 'develop');
  assert.equal(fs.existsSync(path.join(expectedCheckout, 'README.md')), true);
  const logged = fs.readFileSync(logFile, 'utf8');
  assert.ok(logged.includes(`plugin marketplace add ${expectedCheckout}`), logged);
  assert.ok(logged.includes('plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace'), logged);
});

test('install rejects invalid --ref values', () => {
  const home = tempDir();
  const env = fakeEnv(home);
  const out = capture();
  const code = runCli(['install', '--agent', 'copilot', '--native', '--ref', '../bad'], env, out.io);
  assert.equal(code, 1);
  assert.ok(out.stderr().includes('Invalid --ref value'), out.stderr());
});

test('opencode nextSteps hides 1.18.30 warning when version is satisfied and warns otherwise', () => {
  const makeStub = (dir, versionText) => {
    fs.mkdirSync(dir, { recursive: true });
    const exeName = process.platform === 'win32' ? 'opencode.cmd' : 'opencode';
    const exePath = path.join(dir, exeName);
    const body =
      process.platform === 'win32'
        ? `@echo off\r\nif "%1"=="--version" (echo ${versionText} & exit /b 0)\r\nexit /b 0\r\n`
        : `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${versionText}"; exit 0; fi\nexit 0\n`;
    fs.writeFileSync(exePath, body);
    if (process.platform !== 'win32') {
      fs.chmodSync(exePath, 0o755);
    }
  };

  // v2.5.0: satisfied -> no 1.18.30 warning
  const homeV2 = tempDir();
  const binV2 = path.join(homeV2, 'bin');
  makeStub(binV2, 'opencode v2.5.0');
  const outV2 = capture();
  assert.equal(runCli(['install', '--agent', 'opencode', '--native'], { ...fakeEnv(homeV2), PATH: binV2 }, outV2.io), 0, outV2.stderr());
  assert.equal(outV2.stdout().includes('1.18.30'), false, outV2.stdout());
  assert.ok(outV2.stdout().includes('Restart OpenCode after installation.'), outV2.stdout());

  // v1.18.30: satisfied -> no 1.18.30 warning
  const homeV1Ok = tempDir();
  const binV1Ok = path.join(homeV1Ok, 'bin');
  makeStub(binV1Ok, '1.18.30');
  const outV1Ok = capture();
  assert.equal(runCli(['install', '--agent', 'opencode', '--native'], { ...fakeEnv(homeV1Ok), PATH: binV1Ok }, outV1Ok.io), 0, outV1Ok.stderr());
  assert.equal(outV1Ok.stdout().includes('1.18.30'), false, outV1Ok.stdout());

  // v1.18.29: outdated -> shows upgrade warning with detected version
  const homeOld = tempDir();
  const binOld = path.join(homeOld, 'bin');
  makeStub(binOld, 'opencode v1.18.29');
  const outOld = capture();
  assert.equal(runCli(['install', '--agent', 'opencode', '--native'], { ...fakeEnv(homeOld), PATH: binOld }, outOld.io), 0, outOld.stderr());
  assert.ok(outOld.stdout().includes('Upgrade OpenCode to 1.18.30 or later (detected 1.18.29)'), outOld.stdout());

  // opencode missing from PATH -> shows fallback confirm step
  const homeMissing = tempDir();
  const outMissing = capture();
  assert.equal(runCli(['install', '--agent', 'opencode', '--native'], { ...fakeEnv(homeMissing), PATH: '' }, outMissing.io), 0, outMissing.stderr());
  assert.ok(outMissing.stdout().includes('Confirm `opencode --version` reports 1.18.30 or later'), outMissing.stdout());
});

test('update --agent claude --native --ref develop and --ref main switch marketplace source', () => {
  const home = tempDir();
  const repoDir = tempDir();
  const binDir = path.join(home, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const logFile = path.join(home, 'claude.log');

  const gitInit = spawnSync('git', ['init', '-b', 'develop', repoDir], { encoding: 'utf8' });
  assert.equal(gitInit.status, 0, gitInit.stderr);
  fs.writeFileSync(path.join(repoDir, 'README.md'), '# test\n');
  assert.equal(spawnSync('git', ['-C', repoDir, 'config', 'user.email', 'test@example.com']).status, 0);
  assert.equal(spawnSync('git', ['-C', repoDir, 'config', 'user.name', 'Test']).status, 0);
  assert.equal(spawnSync('git', ['-C', repoDir, 'add', 'README.md']).status, 0);
  assert.equal(spawnSync('git', ['-C', repoDir, 'commit', '-m', 'init']).status, 0);

  const claudeStub = path.join(binDir, 'claude');
  fs.writeFileSync(
    claudeStub,
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, args.join(' ') + '\\n');
if (args[2] === 'remove' && !fs.existsSync(${JSON.stringify(logFile + '.registered')})) {
  console.error('Marketplace not found');
  process.exit(1);
}
if (args[2] === 'add') {
  fs.writeFileSync(${JSON.stringify(logFile + '.registered')}, '1');
}
`,
  );
  fs.chmodSync(claudeStub, 0o755);

  const env = {
    ...fakeEnv(home),
    PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`,
    TUNGNTSKILLS_MARKETPLACE_GIT_URL: repoDir,
  };

  // Switch to develop even when marketplace wasn't registered yet
  const outDev = capture();
  assert.equal(runCli(['update', '--agent', 'claude', '--native', '--ref', 'develop'], env, outDev.io), 0, outDev.stderr());
  const expectedCheckout = path.join(home, '.tungnt-ai-skills', 'refs', 'develop');
  let lines = fs.readFileSync(logFile, 'utf8').trim().split('\n');
  assert.deepEqual(lines, [
    'plugin marketplace remove tungnt-ai-skills-marketplace',
    `plugin marketplace add ${expectedCheckout}`,
    'plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace',
    'plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace',
  ]);

  // Switch back to main
  fs.writeFileSync(logFile, '');
  const outMain = capture();
  assert.equal(runCli(['update', '--agent', 'claude', '--native', '--ref', 'main'], env, outMain.io), 0, outMain.stderr());
  lines = fs.readFileSync(logFile, 'utf8').trim().split('\n');
  assert.deepEqual(lines, [
    'plugin marketplace remove tungnt-ai-skills-marketplace',
    'plugin marketplace add tungnt1405/tungnt-ai-skills-marketplace',
    'plugin install tungnt-ai-skills@tungnt-ai-skills-marketplace',
    'plugin enable tungnt-ai-skills@tungnt-ai-skills-marketplace',
  ]);
});

async function run() {
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${name}`);
      console.log(error.stack || error.message);
    }
  }
  if (failed > 0) {
    process.exit(1);
  }
  console.log(`\n${tests.length} tests passed`);
}

run();
