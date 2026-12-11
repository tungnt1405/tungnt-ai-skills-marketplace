import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  getAllTargets,
  getTargetById,
  supportedTargetIds,
} from './target-map.js';
import {
  backupSettingJson,
  copyExtraPackages,
  copyPackage,
  copySettingTemplate,
  ensureInsideExpectedParent,
  getPackageRoot,
  listPlannedExtraCopies,
  listPlannedEntries,
  pluginFileMode,
  registerPluginFilesForTarget,
  removeExistingInstall,
  removeManagedPackageEntries,
  restoreSettingJson,
  validateInstall,
  validateSource,
  writeGlobalHookManifest,
} from './package-copy.js';

const USAGE = `Usage:
  tungnt-ai-skills install [--all] [--agent <id>] [--dry-run] [--force] [--native] [--ref <branch>] [--debug]
  tungnt-ai-skills update [--all] [--agent <id>] [--dry-run] [--native] [--ref <branch>] [--debug]
  tungnt-ai-skills targets

Supported agents: ${supportedTargetIds().join(', ')}
--ref <branch> selects a GitHub branch/tag (e.g. develop) for --native installs and updates.
--debug enables hook debug logging (policy.hookDebug=true) in the installed setting.json; without it hooks stay silent.`;

export function runCli(argv = process.argv.slice(2), env = process.env, io = defaultIo()) {
  const command = argv[0] || 'help';
  if (command === 'targets') {
    printTargets(env, io);
    return 0;
  }
  if (command === 'install') {
    return install(argv.slice(1), env, io);
  }
  if (command === 'update') {
    return update(argv.slice(1), env, io);
  }
  io.err(`${USAGE}\n`);
  return 1;
}

function defaultIo() {
  return {
    out: (message) => process.stdout.write(message),
    err: (message) => process.stderr.write(message),
  };
}

function validateRefOption(ref) {
  if (!ref || ref.startsWith('--')) {
    throw new Error('Missing value for --ref');
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(ref) || ref.includes('..') || ref.startsWith('-') || ref.startsWith('/') || ref.endsWith('/')) {
    throw new Error(`Invalid --ref value: ${ref}`);
  }
  return ref;
}

function parseUpdateArgs(args) {
  const options = {
    all: false,
    agent: undefined,
    debug: false,
    dryRun: false,
    native: false,
    ref: undefined,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--all') {
      options.all = true;
    } else if (arg === '--agent') {
      if (!args[index + 1] || args[index + 1].startsWith('--')) {
        throw new Error('Missing value for --agent');
      }
      options.agent = args[index + 1];
      index += 1;
    } else if (arg === '--debug') {
      options.debug = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--native') {
      options.native = true;
    } else if (arg === '--ref') {
      options.ref = validateRefOption(args[index + 1]);
      index += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.agent === undefined && !options.all) {
    options.all = true;
  }
  return options;
}

function parseInstallArgs(args) {
  const options = {
    all: false,
    agent: undefined,
    debug: false,
    dryRun: false,
    force: false,
    native: false,
    ref: undefined,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--all') {
      options.all = true;
    } else if (arg === '--agent') {
      if (!args[index + 1] || args[index + 1].startsWith('--')) {
        throw new Error('Missing value for --agent');
      }
      options.agent = args[index + 1];
      index += 1;
    } else if (arg === '--debug') {
      options.debug = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--native') {
      options.native = true;
    } else if (arg === '--ref') {
      options.ref = validateRefOption(args[index + 1]);
      index += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.agent === undefined && !options.all) {
    options.all = true;
  }
  return options;
}

function selectedTargets(options) {
  if (options.agent) {
    const target = getTargetById(options.agent);
    if (!target) {
      throw new Error(`Unknown agent: ${options.agent}. Supported agents: ${supportedTargetIds().join(', ')}`);
    }
    if (target.aggregateTargetIds) {
      return target.aggregateTargetIds.map((id) => getTargetById(id));
    }
    return [target];
  }
  return getAllTargets().filter((target) => !target.aggregateTargetIds && target.includeInAll !== false);
}

function install(args, env, io) {
  let options;
  let targets;
  try {
    options = parseInstallArgs(args);
    targets = selectedTargets(options);
  } catch (error) {
    io.err(`${error.message}\n\n${USAGE}\n`);
    return 1;
  }

  const packageRoot = getPackageRoot(import.meta.url);
  io.out(`Source: ${packageRoot}\n`);
  if (options.dryRun) {
    io.out('Mode: dry-run\n');
    if (options.native) {
      io.out('Native: enabled\n');
    }
    if (options.ref) {
      io.out(`Ref: ${options.ref}\n`);
    }
  }

  const failures = [];
  for (const target of targets) {
    const resolvedTarget = withResolvedNativeRef(target, options.ref);
    const destination = resolvedTarget.defaultTarget(env);
    const expectedParent = resolvedTarget.expectedParent(env);
    io.out(`\n[${resolvedTarget.id}] ${resolvedTarget.displayName}\n`);
    io.out(`Target: ${destination}\n`);
    if (options.dryRun) {
      if (options.native && resolvedTarget.nativeConfigWrite) {
        io.out('Mode: native config write\n');
        io.out(`Config file: ${resolvedTarget.nativeConfigWrite.configFile(env)}\n`);
        io.out(`Plugin entry: ${resolvedTarget.nativeConfigWrite.pluginEntry}\n`);
        printNativeCleanupPlan(resolvedTarget.nativeConfigWrite.cleanupPaths, env, io);
      } else if (resolvedTarget.nativeCommands && options.native) {
        const { commands, refSource } = resolveNativeRefCommands(
          nativeCommandsForInstall(resolvedTarget, options),
          options.ref,
          env,
          io,
          { dryRun: true },
        );
        if (refSource) {
          io.out(`Ref source: ${refSource}\n`);
        }
        io.out(options.force && resolvedTarget.updateCommands ? 'Mode: native update commands\n' : 'Mode: native marketplace commands\n');
        for (const command of commands) {
          io.out(`Command: ${command.join(' ')}\n`);
        }
        printNativeCleanupPlan(target.nativeCleanupPaths, env, io);
        if (target.fallbackInstall) {
          io.out('Manual setup available when --native is omitted:\n');
          printFallbackPlan(packageRoot, target.fallbackInstall, env, io);
        }
      } else if (target.nativeCommands && target.fallbackInstall) {
        printFallbackPlan(packageRoot, target.fallbackInstall, env, io);
        if (target.packageFallback) {
          printFallbackPlan(packageRoot, target.packageFallback, env, io);
        }
        printNextSteps(target, io, env);
      } else if (target.nativeCommands && !target.nativeOptional) {
        io.out('Mode: native marketplace commands\n');
        io.out('Native commands are available only with --native\n');
        printNextSteps(target, io, env);
      } else if (target.installMode === 'config') {
        io.out('Mode: config files\n');
      } else {
        io.out(`Planned entries: ${listPlannedEntries(packageRoot, target).join(', ')}\n`);
        for (const entry of target.registerPluginFiles || []) {
          const stagedPath = path.join(target.defaultTarget(env), entry.source);
          io.out(`Stage: ${entry.source} -> ${stagedPath}\n`);
        }
        try {
          printRegisterPlan(target, env, io);
        } catch (error) {
          io.err(`[${target.id}] ${error.message}\n`);
        }
      }
      if (target.marketplaceFile) {
        io.out(`Marketplace file: ${target.marketplaceFile(env)}\n`);
        io.out(`Marketplace plugin: ${target.marketplaceEntry.name}\n`);
      }
      for (const extraCopy of listPlannedExtraCopies(packageRoot, target, env)) {
        io.out(`Additional target: ${extraCopy.destination}\n`);
        io.out(`Additional entries: ${extraCopy.entries.join(', ')}\n`);
      }
    }

    try {
      validateSource(packageRoot, target);
      if (options.dryRun) {
        if (options.debug) {
          io.out('Debug: --debug would enable policy.hookDebug in the installed setting.json\n');
        }
        io.out('Status: planned\n');
        continue;
      }
      if (resolvedTarget.nativeConfigWrite && options.native) {
        validateSource(packageRoot, resolvedTarget);
        runNativeConfigInstall(resolvedTarget, env, io);
        io.out('Mode: native config write\n');
        io.out('Status: installed\n');
        printNextSteps(resolvedTarget, io, env);
        continue;
      }
      if (target.nativeCommands && (options.native || !target.nativeOptional)) {
        if (options.native) {
          const { commands } = resolveNativeRefCommands(
            nativeCommandsForInstall(target, options),
            options.ref,
            env,
            io,
          );
          const commandTarget = { ...target, nativeCommands: commands };
          const missingCommand = missingNativeCommand(commandTarget, env);
          if (missingCommand) {
            throw new Error(`Native command not found: ${missingCommand}`);
          }
          let unavailable;
          try {
            runNativeCommands(commandTarget, env, io);
            if (target.nativeCleanupPaths) {
              removeNativeCleanupPaths({ cleanupPaths: target.nativeCleanupPaths }, env, io);
            }
            io.out(options.force && target.updateCommands ? 'Status: updated\n' : 'Status: installed\n');
            if (target.postInstallNotes) {
              io.out(`Note: ${target.postInstallNotes}\n`);
            }
            if (target.printNextStepsAfterNative) {
              printNextSteps(target, io, env);
            }
            continue;
          } catch (error) {
            if (!nativeUnavailable(error)) {
              throw error;
            }
            unavailable = error;
          }
          if (!target.fallbackInstall) {
            throw unavailable;
          }
          io.err(`Note: ${target.displayName} native commands unavailable (${unavailable.message}); using installer fallback.\n`);
        }
        if (!target.fallbackInstall) {
          throw new Error(`${target.displayName} requires --native; no manual marketplace setup is declared.`);
        }
        runFallbackInstall(packageRoot, target.fallbackInstall, env, options);
        if (target.packageFallback) {
          installPackageFallback(packageRoot, target.packageFallback, env, options);
        }
        io.out('Status: marketplace configured\n');
        printNextSteps(target, io, env);
        continue;
      }
      const expectedParent = target.expectedParent(env);
      warnOpenCodeCoexistence(target, env, io);
      backupSettingJson(destination);
      try {
        if (target.installMode === 'merge') {
          if (options.force) {
            removeManagedPackageEntries(packageRoot, destination, expectedParent, target);
          }
        } else if (fs.existsSync(destination)) {
          if (!options.force) {
            throw new Error(`Destination already exists: ${destination}. Re-run with --force to replace it.`);
          }
          removeExistingInstall(destination, expectedParent);
        }
        copyPackage(packageRoot, destination, target);
        copyExtraPackages(packageRoot, target, env);
      } finally {
        restoreSettingJson(destination);
      }
      copySettingTemplate(packageRoot, destination);
      applyHookDebugFlag(destination, options, io);
      applyPluginRegistrations(target.id, packageRoot, target, env, io);
      reportGlobalHookManifest(writeGlobalHookManifest(packageRoot, target, env), io);
      if (target.marketplaceFile) {
        writeMarketplaceEntry(target.marketplaceFile(env), target.marketplaceEntry, target.marketplaceRoot);
      }
      validateInstall(destination, target);
      io.out('Status: installed\n');
      if (target.postInstallNotes) {
        io.out(`Note: ${target.postInstallNotes}\n`);
      }
      printNextSteps(target, io, env);
    } catch (error) {
      failures.push({ target, error });
      io.err(`[${target.id}] ${error.message}\n`);
    }
  }

  warnMissingGitBash(env, io);

  if (failures.length > 0) {
    io.err(`\nFailed agents: ${failures.map((failure) => failure.target.id).join(', ')}\n`);
    return 1;
  }

  return 0;
}

function nativeCommandsForInstall(target, options) {
  if (options.force && target.updateCommands) {
    return options.ref && target.refUpdateCommands ? target.refUpdateCommands : target.updateCommands;
  }
  if (options.ref && target.refInstallCommands) {
    return target.refInstallCommands;
  }
  return target.nativeCommands;
}

function nativeCommandsForUpdate(target, options) {
  if (options.ref && target.refUpdateCommands) {
    return target.refUpdateCommands;
  }
  return target.updateCommands;
}

function resolveNativeRefCommands(commands, ref, env, io, { dryRun = false } = {}) {
  if (!ref || ref === 'main') {
    return { commands, refSource: undefined };
  }
  const checkoutDir = dryRun ? getRefCheckoutDir(ref, env) : ensureNativeRefCheckout(ref, env, io);
  return {
    commands: rewriteCommandsForRef(commands, checkoutDir),
    refSource: checkoutDir,
  };
}

function reportGlobalHookManifest(info, io) {
  if (!info) {
    return;
  }
  const suffix = info.merged ? ' (merged)' : '';
  io.out(`Registered global Antigravity hooks: ${info.destination}${suffix}\n`);
}

function applyHookDebugFlag(destination, options, io) {
  if (!options.debug) {
    return;
  }
  const settingPath = path.join(destination, 'setting.json');
  let parsed = {};
  try {
    parsed = JSON.parse(fs.readFileSync(settingPath, 'utf8'));
  } catch {
    parsed = {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    parsed = {};
  }
  parsed.policy = { ...(parsed.policy || {}), hookDebug: true };
  fs.writeFileSync(settingPath, `${JSON.stringify(parsed, null, 2)}\n`);
  io.out('Hook debug: enabled (policy.hookDebug=true)\n');
}

function update(args, env, io) {
  let options;
  let targets;
  try {
    options = parseUpdateArgs(args);
    targets = selectedTargets(options);
  } catch (error) {
    io.err(`${error.message}\n\n${USAGE}\n`);
    return 1;
  }

  const packageRoot = getPackageRoot(import.meta.url);
  io.out(`Source: ${packageRoot}\n`);
  if (options.dryRun) {
    io.out('Mode: dry-run\n');
    if (options.native) {
      io.out('Native: enabled\n');
    }
  }

  const failures = [];
  for (const target of targets) {
    const resolvedTarget = withResolvedNativeRef(target, options.ref);
    const destination = resolvedTarget.defaultTarget(env);
    io.out(`\n[${resolvedTarget.id}] ${resolvedTarget.displayName}\n`);
    io.out(`Target: ${destination}\n`);
    try {
      validateSource(packageRoot, resolvedTarget);
      if (resolvedTarget.updateCommands && options.native) {
        if (options.dryRun) {
          const { commands, refSource } = resolveNativeRefCommands(
            nativeCommandsForUpdate(resolvedTarget, options),
            options.ref,
            env,
            io,
            { dryRun: true },
          );
          if (refSource) {
            io.out(`Ref source: ${refSource}\n`);
          }
          io.out('Mode: native update commands\n');
          for (const command of commands) {
            io.out(`Command: ${command.join(' ')}\n`);
          }
          printNativeCleanupPlan(resolvedTarget.nativeCleanupPaths, env, io);
          io.out('Status: planned\n');
          continue;
        }
        const { commands } = resolveNativeRefCommands(
          nativeCommandsForUpdate(resolvedTarget, options),
          options.ref,
          env,
          io,
        );
        const missingCommand = missingNativeCommand({ nativeCommands: commands }, env);
        if (missingCommand) {
          throw new Error(`Native command not found: ${missingCommand}`);
        }
        let unavailable;
        try {
          runNativeCommands({ ...resolvedTarget, nativeCommands: commands }, env, io);
          if (resolvedTarget.nativeCleanupPaths) {
            removeNativeCleanupPaths({ cleanupPaths: resolvedTarget.nativeCleanupPaths }, env, io);
          }
          io.out('Status: updated\n');
          continue;
        } catch (error) {
          if (!nativeUnavailable(error)) {
            throw error;
          }
          unavailable = error;
        }
        if (!resolvedTarget.fallbackInstall) {
          throw unavailable;
        }
        io.err(`Note: ${resolvedTarget.displayName} native commands unavailable (${unavailable.message}); using installer fallback.\n`);
      }

      if (options.dryRun) {
        if (options.native && resolvedTarget.nativeConfigWrite) {
          io.out('Mode: native config write\n');
          io.out(`Config file: ${resolvedTarget.nativeConfigWrite.configFile(env)}\n`);
          io.out(`Plugin entry: ${resolvedTarget.nativeConfigWrite.pluginEntry}\n`);
          for (const cleanup of resolvedTarget.nativeConfigWrite.cleanupPaths || []) {
            io.out(`Cleanup: ${cleanup.path(env)}\n`);
          }
          io.out(`Cleanup (cache): ${resolvedTarget.nativeConfigWrite.cachePackageDir(env)}\n`);
        } else {
          io.out('Mode: installer refresh\n');
          io.out('Command: tungnt-ai-skills install');
          if (target.id) {
            io.out(` --agent ${target.id}`);
          }
          io.out(' --force\n');
          printUpdateCachePlan(target, env, io);
          printRegisterPlan(target, env, io);
        }
        if (target.updateCommands) {
          io.out('Native update available with --native\n');
        }
        io.out('Status: planned\n');
        continue;
      }

      const installOptions = {
        all: false,
        agent: target.id,
        dryRun: false,
        force: true,
        native: false,
      };
      if (target.nativeCommands && !target.fallbackInstall && !target.nativeOptional) {
        throw new Error(`${target.displayName} does not declare an installer refresh fallback. Use update --agent ${target.id} --native.`);
      }
      if (resolvedTarget.nativeConfigWrite && options.native) {
        validateSource(packageRoot, resolvedTarget);
        writeOpenCodeConfig(resolvedTarget, env);
        removeNativeCleanupPaths(resolvedTarget.nativeConfigWrite, env, io);
        const cacheDir = resolvedTarget.nativeConfigWrite.cachePackageDir(env);
        if (pathExistsStrict(cacheDir)) {
          ensureInsideExpectedParent(cacheDir, path.dirname(cacheDir));
          fs.rmSync(cacheDir, { recursive: true, force: true });
          io.out(`Cleared plugin cache: ${cacheDir}\n`);
        }
        io.out('Status: updated\n');
        continue;
      }
      cleanUpdateCaches(target, env, io);
      if (target.nativeCommands && target.fallbackInstall) {
        runFallbackInstall(packageRoot, target.fallbackInstall, env, installOptions);
        if (target.packageFallback) {
          installPackageFallback(packageRoot, target.packageFallback, env, installOptions);
        }
        io.out('Status: updated\n');
        printNextSteps(target, io, env);
        continue;
      }

      const expectedParent = target.expectedParent(env);
      backupSettingJson(destination);
      try {
        if (target.installMode === 'merge') {
          removeManagedPackageEntries(packageRoot, destination, expectedParent, target);
        } else if (fs.existsSync(destination)) {
          removeExistingInstall(destination, expectedParent);
        }
        copyPackage(packageRoot, destination, target);
        copyExtraPackages(packageRoot, target, env);
      } finally {
        restoreSettingJson(destination);
      }
      copySettingTemplate(packageRoot, destination);
      applyHookDebugFlag(destination, options, io);
      applyPluginRegistrations(target.id, packageRoot, target, env, io);
      reportGlobalHookManifest(writeGlobalHookManifest(packageRoot, target, env), io);
      if (target.marketplaceFile) {
        writeMarketplaceEntry(target.marketplaceFile(env), target.marketplaceEntry, target.marketplaceRoot);
      }
      validateInstall(destination, target);
      io.out('Status: updated\n');
    } catch (error) {
      failures.push({ target, error });
      io.err(`[${target.id}] ${error.message}\n`);
    }
  }

  warnMissingGitBash(env, io);

  if (failures.length > 0) {
    io.err(`\nFailed agents: ${failures.map((failure) => failure.target.id).join(', ')}\n`);
    return 1;
  }

  return 0;
}

function runNativeCommands(target, env, io = defaultIo()) {
  for (const [command, ...args] of target.nativeCommands) {
    const candidates = findExecutableCandidates(command, env);
    if (candidates.length === 0) {
      candidates.push(command);
    }

    let result;
    for (const executable of candidates) {
      const spawn = nativeSpawnCommand(executable, args, env);
      result = spawnSync(spawn.command, spawn.args, {
        env,
        encoding: 'utf8',
        stdio: ['inherit', 'pipe', 'pipe'],
      });
      // Skip a candidate that cannot run (missing binary or a shim that
      // refuses, e.g. the VS Code Copilot wrapper outside a server) so a later
      // PATH entry can serve the command.
      if (!result.error && result.status !== 127) {
        break;
      }
    }

    const flushOutput = () => {
      if (result.stdout) {
        io.out(result.stdout);
      }
      if (result.stderr) {
        io.err(result.stderr);
      }
    };

    if (result.error) {
      flushOutput();
      throw result.error;
    }
    if (result.status !== 0) {
      const failure = ignorableNativeFailure(target, [command, ...args], result);
      if (failure) {
        io.out(`Note: ${failure.note}\n`);
        continue;
      }
      flushOutput();
      throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
    }
    flushOutput();
  }
}

function findExecutableCandidates(command, env) {
  if (command.includes(path.sep)) {
    return isExecutable(command) ? [command] : [];
  }

  const pathValue = env.PATH || '';
  const extensions = process.platform === 'win32' && !path.extname(command)
    ? (env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')
    : [''];

  const candidates = [];
  for (const directory of pathValue.split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension}`);
      if (isExecutable(candidate)) {
        candidates.push(candidate);
      }
    }
  }
  return candidates;
}

// Exit 127 means the shell could not run the command (missing binary or a
// shim that refuses to run, e.g. the VS Code Copilot wrapper outside a server).
// Treat it as "native unavailable" so the installer can fall back instead of
// reporting the agent as failed.
function nativeUnavailable(error) {
  if (!error) {
    return false;
  }
  if (error.code === 'ENOENT') {
    return true;
  }
  return /exited with 127$/.test(error.message || '');
}

function ignorableNativeFailure(target, command, result) {
  for (const failure of target.ignorableNativeFailures || []) {
    if (!commandStartsWith(command, failure.commandPrefix)) {
      continue;
    }
    const output = `${result.stdout || ''}\n${result.stderr || ''}`.toLowerCase();
    if (output.includes(failure.messageIncludes.toLowerCase())) {
      return failure;
    }
  }
  return undefined;
}

function commandStartsWith(command, prefix) {
  if (command.length < prefix.length) {
    return false;
  }
  return prefix.every((part, index) => command[index] === part);
}

function nativeSpawnCommand(executable, args, env) {
  const extension = path.extname(executable).toLowerCase();
  if (process.platform === 'win32' && (extension === '.cmd' || extension === '.bat')) {
    return {
      command: env.ComSpec || env.COMSPEC || 'cmd.exe',
      args: ['/d', '/s', '/c', 'call', executable, ...args],
    };
  }
  return {
    command: executable,
    args,
  };
}

function missingNativeCommand(target, env) {
  const commands = [...new Set(target.nativeCommands.map(([command]) => command))];
  for (const command of commands) {
    if (!findExecutable(command, env)) {
      return command;
    }
  }
  return undefined;
}

function findExecutable(command, env) {
  if (command.includes(path.sep)) {
    return isExecutable(command);
  }

  const pathValue = env.PATH || '';
  const extensions = process.platform === 'win32' && !path.extname(command)
    ? (env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')
    : [''];

  for (const directory of pathValue.split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension}`);
      if (isExecutable(candidate)) {
        return candidate;
      }
    }
  }

  return undefined;
}

function isExecutable(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

const GIT_BASH_HELP = [
  'Windows hooks are skipped: Git Bash was not found.',
  'Install Git for Windows: winget install Git.Git (or https://git-scm.com/download/win), then restart your agent.',
  'Until then, start each session manually with /tungnt-ai-skills:using-tungnt-ai-skills',
].join('\n');

export function warnMissingGitBash(env = process.env, io = defaultIo(), platform = process.platform) {
  if (platform !== 'win32') {
    return false;
  }

  const candidates = [];
  if (env.ProgramFiles) {
    candidates.push(path.join(env.ProgramFiles, 'Git', 'bin', 'bash.exe'));
  }
  if (env['ProgramFiles(x86)']) {
    candidates.push(path.join(env['ProgramFiles(x86)'], 'Git', 'bin', 'bash.exe'));
  }
  if (env.LOCALAPPDATA) {
    candidates.push(path.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'));
  }

  if (candidates.some(isExecutable) || findExecutable('bash', env)) {
    return false;
  }

  io.err(`${GIT_BASH_HELP}\n`);
  return true;
}

function printFallbackPlan(packageRoot, fallback, env, io) {
  io.out('Mode: manual marketplace setup\n');
  if (fallback.mode === 'package') {
    io.out(`Manual target: ${fallback.defaultTarget(env)}\n`);
    io.out(`Manual entries: ${listPlannedEntries(packageRoot, fallback).join(', ')}\n`);
    if (fallback.marketplaceFile) {
      io.out(`Manual marketplace file: ${fallback.marketplaceFile(env)}\n`);
      io.out(`Manual marketplace plugin: ${fallback.marketplaceEntry.name}\n`);
    }
    return;
  }
  if (fallback.mode === 'copilotSettings') {
    io.out(`Manual settings file: ${fallback.settingsFile(env)}\n`);
    io.out(`Manual marketplace: ${fallback.marketplaceId}\n`);
    if (fallback.packageFallback) {
      io.out(`Plugin target: ${fallback.packageFallback.defaultTarget(env)}\n`);
      io.out(`Plugin entries: ${listPlannedEntries(packageRoot, fallback.packageFallback).join(', ')}\n`);
    }
  }
}

function resolveNextSteps(target, env = process.env) {
  const steps = [...(target.nextSteps || [])];
  if (target.minVersion) {
    const version = detectOpenCodeVersion(env);
    if (!version) {
      steps.unshift(target.minVersion.fallbackStep);
    } else if (!isVersionAtLeast(version, target.minVersion)) {
      steps.unshift(target.minVersion.outdatedStep(version.raw));
    }
  }
  return steps;
}

function printNextSteps(target, io, env = process.env) {
  const steps = resolveNextSteps(target, env);
  if (steps.length === 0) {
    return;
  }
  io.out('Next steps:\n');
  for (const step of steps) {
    io.out(`  ${step}\n`);
  }
}

function printUpdateCachePlan(target, env, io) {
  for (const cacheDir of resolveUpdateCacheDirs(target, env)) {
    io.out(`Clean cache/plugin folder: ${cacheDir.destination}\n`);
  }
}

function printRegisterPlan(target, env, io) {
  for (const entry of target.registerPluginFiles || []) {
    const mode = pluginFileMode(entry);
    io.out(`Register plugin (${mode}): ${entry.source} -> ${entry.destination(env)}\n`);
  }
}

function applyPluginRegistrations(targetId, packageRoot, target, env, io) {
  for (const registration of registerPluginFilesForTarget(packageRoot, target, env)) {
    if (registration.warning) {
      io.err(`[${targetId}] ${registration.warning}\n`);
    }
  }
}

function cleanUpdateCaches(target, env, io) {
  const activeDestinations = new Set();
  activeDestinations.add(target.defaultTarget(env));
  if (target.fallbackInstall && target.fallbackInstall.mode === 'package') {
    activeDestinations.add(target.fallbackInstall.defaultTarget(env));
  }

  for (const cacheDir of resolveUpdateCacheDirs(target, env)) {
    if (activeDestinations.has(cacheDir.destination)) {
      io.out(`Skipped active folder: ${cacheDir.destination}\n`);
      continue;
    }
    removeExistingInstall(cacheDir.destination, cacheDir.expectedParent);
    io.out(`Cleaned cache/plugin folder: ${cacheDir.destination}\n`);
  }
}

function resolveUpdateCacheDirs(target, env) {
  return (target.updateCacheDirs || []).map((cacheDir) => ({
    destination: cacheDir.destination(env),
    expectedParent: cacheDir.expectedParent(env),
  }));
}

function runFallbackInstall(packageRoot, fallback, env, options) {
  if (fallback.mode === 'package') {
    installPackageFallback(packageRoot, fallback, env, options);
    return;
  }
  if (fallback.mode === 'copilotSettings') {
    writeCopilotSettings(fallback.settingsFile(env), fallback);
    return;
  }
  throw new Error(`Unknown fallback install mode: ${fallback.mode}`);
}

function installPackageFallback(packageRoot, fallback, env, options) {
  const destination = fallback.defaultTarget(env);
  const expectedParent = fallback.expectedParent(env);
  validateSource(packageRoot, fallback);
  backupSettingJson(destination);
  try {
    if (fs.existsSync(destination)) {
      if (!options.force) {
        throw new Error(`Destination already exists: ${destination}. Re-run with --force to replace it.`);
      }
      removeExistingInstall(destination, expectedParent);
    }
    copyPackage(packageRoot, destination, fallback);
  } finally {
    restoreSettingJson(destination);
  }
  copySettingTemplate(packageRoot, destination);
  if (fallback.marketplaceFile) {
    writeMarketplaceEntry(fallback.marketplaceFile(env), fallback.marketplaceEntry, fallback.marketplaceRoot);
  }
  validateInstall(destination, fallback);
}

function pathExistsStrict(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function printNativeCleanupPlan(cleanupPaths, env, io) {
  for (const cleanup of cleanupPaths || []) {
    io.out(`Cleanup: ${cleanup.path(env)}\n`);
  }
}

function removeNativeCleanupPaths(nativeConfigWrite, env, io) {
  for (const cleanup of nativeConfigWrite.cleanupPaths || []) {
    const targetPath = cleanup.path(env);
    ensureInsideExpectedParent(targetPath, cleanup.expectedParent(env));
    if (!pathExistsStrict(targetPath)) {
      continue;
    }
    fs.rmSync(targetPath, { recursive: true, force: true });
    io.out(`Removed: ${targetPath}\n`);
  }
}

function detectOpenCodeVersion(env = process.env) {
  try {
    const result = spawnSync('opencode', ['--version'], {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (result.error || result.status !== 0) {
      return null;
    }
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    const match = output.match(/(\d+)\.(\d+)\.(\d+)/);
    if (!match) {
      return null;
    }
    return {
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      raw: match[0],
    };
  } catch {
    return null;
  }
}

function isVersionAtLeast(version, min) {
  if (version.major !== min.major) {
    return version.major > min.major;
  }
  if (version.minor !== min.minor) {
    return version.minor > min.minor;
  }
  return version.patch >= min.patch;
}

function detectOpenCodePluginKey(env = process.env) {
  const version = detectOpenCodeVersion(env);
  if (!version) {
    return null;
  }
  return version.major < 2 ? 'plugin' : 'plugins';
}

function readAndMergeOpenCodeConfig(configFile, pluginEntry, env = process.env) {
  let config = {};
  if (pathExistsStrict(configFile)) {
    let raw;
    try {
      raw = fs.readFileSync(configFile, 'utf8');
    } catch (error) {
      throw new Error(`Cannot read ${configFile}: ${error.message}`);
    }
    try {
      config = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Refusing to modify ${configFile}; it is not valid JSON (${error.message})`);
    }
    if (!isPlainObject(config)) {
      throw new Error(`Refusing to modify ${configFile}; root must be a JSON object`);
    }
  }
  const detectedKey = detectOpenCodePluginKey(env);
  const pluginKey =
    detectedKey ||
    (Array.isArray(config.plugins) ? 'plugins' : Array.isArray(config.plugin) ? 'plugin' : 'plugins');
  const legacyKey = pluginKey === 'plugins' ? 'plugin' : 'plugins';

  if (!Array.isArray(config[pluginKey])) {
    if (config[pluginKey] !== undefined) {
      throw new Error(`Refusing to modify ${configFile}; "${pluginKey}" is not an array`);
    }
    config[pluginKey] = [];
  }
  const gitEntryPrefix = 'tungnt-ai-skills@git+https://github.com/tungnt1405/tungnt-ai-skills-marketplace#';
  if (pluginEntry.startsWith(gitEntryPrefix)) {
    config[pluginKey] = config[pluginKey].filter(
      (entry) => entry === pluginEntry || typeof entry !== 'string' || !entry.startsWith(gitEntryPrefix)
    );
  }
  if (!config[pluginKey].includes(pluginEntry)) {
    config[pluginKey].push(pluginEntry);
  }
  if (Array.isArray(config[legacyKey])) {
    config[legacyKey] = config[legacyKey].filter((entry) => {
      if (entry === pluginEntry) {
        return false;
      }
      if (pluginEntry.startsWith(gitEntryPrefix) && typeof entry === 'string' && entry.startsWith(gitEntryPrefix)) {
        return false;
      }
      return true;
    });
    if (config[legacyKey].length === 0) {
      delete config[legacyKey];
    }
  }
  return config;
}

function writeMergedOpenCodeConfig(configFile, config) {
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(`${configFile}.tmp`, `${JSON.stringify(config, null, 2)}\n`);
  fs.renameSync(`${configFile}.tmp`, configFile);
}

export function writeOpenCodeConfig(target, env = process.env) {
  const configFile = target.nativeConfigWrite.configFile(env);
  const config = readAndMergeOpenCodeConfig(configFile, target.nativeConfigWrite.pluginEntry, env);
  writeMergedOpenCodeConfig(configFile, config);
}

function runOpenCodePluginAdd(pluginEntry, env, io) {
  const result = spawnSync('opencode', ['plugin', 'add', pluginEntry], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const details = (result.stderr || result.stdout || '').trim();
    throw new Error(
      details
        ? `opencode plugin add exited with ${result.status}: ${details}`
        : `opencode plugin add exited with ${result.status}`
    );
  }
  if (result.stdout) {
    io.out(result.stdout);
  }
}

function runNativeConfigInstall(target, env, io) {
  const configFile = target.nativeConfigWrite.configFile(env);
  const pluginEntry = target.nativeConfigWrite.pluginEntry;
  const detectedKey = detectOpenCodePluginKey(env);
  const config = readAndMergeOpenCodeConfig(configFile, pluginEntry, env);
  removeNativeCleanupPaths(target.nativeConfigWrite, env, io);
  if (detectedKey === 'plugins') {
    if (pathExistsStrict(configFile)) {
      const pre = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (Array.isArray(pre.plugins) && pre.plugins.includes(pluginEntry)) {
        pre.plugins = pre.plugins.filter((entry) => entry !== pluginEntry);
        writeMergedOpenCodeConfig(configFile, pre);
      }
    }
    runOpenCodePluginAdd(pluginEntry, env, io);
    const merged = readAndMergeOpenCodeConfig(configFile, pluginEntry, env);
    writeMergedOpenCodeConfig(configFile, merged);
    return;
  }
  writeMergedOpenCodeConfig(configFile, config);
}

function warnOpenCodeCoexistence(target, env, io) {
  const entry = target.nativeConfigWrite?.pluginEntry;
  if (!entry) {
    return;
  }
  const configFile = target.nativeConfigWrite.configFile(env);
  if (!pathExistsStrict(configFile)) {
    return;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    const hasEntry =
      (Array.isArray(parsed.plugins) && parsed.plugins.includes(entry)) ||
      (Array.isArray(parsed.plugin) && parsed.plugin.includes(entry));
    if (hasEntry) {
      io.err(`[${target.id}] Warning: ${configFile} already registers this plugin; two mechanisms are active.\n`);
    }
  } catch {}
}

function writeCopilotSettings(filePath, fallback) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const settings = readCopilotSettings(filePath);
  if (!isPlainObject(settings.extraKnownMarketplaces)) {
    throw new Error(`Cannot update ${filePath}: extraKnownMarketplaces must be an object`);
  }

  settings.extraKnownMarketplaces = {
    ...settings.extraKnownMarketplaces,
    [fallback.marketplaceId]: fallback.marketplaceSource,
  };

  fs.writeFileSync(`${filePath}.tmp`, `${JSON.stringify(settings, null, 2)}\n`);
  fs.renameSync(`${filePath}.tmp`, filePath);
}

function readCopilotSettings(filePath) {
  if (!fs.existsSync(filePath)) {
    return {
      extraKnownMarketplaces: {},
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error.message}`);
  }
  if (!isPlainObject(parsed)) {
    throw new Error(`Cannot update ${filePath}: settings root must be an object`);
  }
  return {
    ...parsed,
    extraKnownMarketplaces: Object.hasOwn(parsed, 'extraKnownMarketplaces') ? parsed.extraKnownMarketplaces : {},
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function writeMarketplaceEntry(filePath, entry, root = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const marketplace = readMarketplace(filePath);
  if (!marketplace.name && root.name) {
    marketplace.name = root.name;
  }
  if (!marketplace.interface && root.interface) {
    marketplace.interface = root.interface;
  }
  const plugins = Array.isArray(marketplace.plugins) ? marketplace.plugins : [];
  marketplace.plugins = [
    ...plugins.filter((plugin) => plugin.name !== entry.name),
    entry,
  ];
  fs.writeFileSync(`${filePath}.tmp`, `${JSON.stringify(marketplace, null, 2)}\n`);
  fs.renameSync(`${filePath}.tmp`, filePath);
}

function readMarketplace(filePath) {
  if (!fs.existsSync(filePath)) {
    return { plugins: [] };
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function printTargets(env, io) {
  for (const target of getAllTargets()) {
    io.out(`${target.id}\t${target.displayName}\t${target.defaultTarget(env)}\n`);
  }
}

const MARKETPLACE_REPO_SLUG = 'tungnt1405/tungnt-ai-skills-marketplace';
const MARKETPLACE_REPO_URL = 'https://github.com/tungnt1405/tungnt-ai-skills-marketplace';

function withResolvedNativeRef(target, ref) {
  if (!ref || !target.nativeConfigWrite?.pluginEntry) {
    return target;
  }
  const base = target.nativeConfigWrite.pluginEntry.replace(/#[^#]+$/, '');
  return {
    ...target,
    nativeConfigWrite: {
      ...target.nativeConfigWrite,
      pluginEntry: `${base}#${ref}`,
    },
  };
}

function getRefCheckoutDir(ref, env = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const safeRef = ref.replace(/\//g, '__');
  return path.join(home, '.tungnt-ai-skills', 'refs', safeRef);
}

function runGit(args, env) {
  const result = spawnSync('git', args, {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const details = (result.stderr || result.stdout || '').trim();
    throw new Error(details ? `git ${args[0]} failed: ${details}` : `git ${args[0]} exited with ${result.status}`);
  }
  return result;
}

function rewriteCheckoutCodexMarketplace(checkoutDir) {
  const marketplacePath = path.join(checkoutDir, '.agents', 'plugins', 'marketplace.json');
  if (!pathExistsStrict(marketplacePath)) {
    return;
  }
  const parsed = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
  if (!Array.isArray(parsed.plugins)) {
    return;
  }
  parsed.plugins = parsed.plugins.map((plugin) =>
    plugin && typeof plugin === 'object'
      ? { ...plugin, source: { source: 'local', path: './' } }
      : plugin
  );
  fs.writeFileSync(marketplacePath, `${JSON.stringify(parsed, null, 2)}\n`);
}

function ensureNativeRefCheckout(ref, env, io) {
  const checkoutDir = getRefCheckoutDir(ref, env);
  const repoUrl = env.TUNGNTSKILLS_MARKETPLACE_GIT_URL || `${MARKETPLACE_REPO_URL}.git`;
  if (pathExistsStrict(path.join(checkoutDir, '.git'))) {
    runGit(['-C', checkoutDir, 'fetch', '--depth', '1', 'origin', ref], env);
    runGit(['-C', checkoutDir, 'checkout', '-f', '-B', ref, 'FETCH_HEAD'], env);
    rewriteCheckoutCodexMarketplace(checkoutDir);
    io.out(`Updated ref checkout (${ref}): ${checkoutDir}\n`);
    return checkoutDir;
  }
  fs.mkdirSync(path.dirname(checkoutDir), { recursive: true });
  runGit(['clone', '--depth', '1', '--branch', ref, '--single-branch', repoUrl, checkoutDir], env);
  rewriteCheckoutCodexMarketplace(checkoutDir);
  io.out(`Checked out ref (${ref}): ${checkoutDir}\n`);
  return checkoutDir;
}

function rewriteCommandsForRef(commands, sourcePath) {
  return commands.map((command) =>
    command.map((part) =>
      part === MARKETPLACE_REPO_SLUG || part === MARKETPLACE_REPO_URL ? sourcePath : part
    )
  );
}
