import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');

let pass = true;
function assert(condition, message) {
    if (!condition) {
        console.error('❌ FAIL:', message);
        pass = false;
    } else {
        console.log('✅ PASS:', message);
    }
}

try {
    const customWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'tais-hook-workspace-'));
    try {
        fs.mkdirSync(path.join(customWorkspace, 'tais'), { recursive: true });
        fs.writeFileSync(
            path.join(customWorkspace, 'tais', 'setting.json'),
            JSON.stringify({ policy: { autoCommit: false, autoTest: true } }),
        );
        const stdout = execSync(`bash "${path.join(PLUGIN_ROOT, 'hooks', 'framework-skills-hook')}"`, {
            cwd: customWorkspace,
        }).toString();

        assert(stdout.includes('@@PRIVACY_PROMPT@@'), 'Contains @@PRIVACY_PROMPT@@ marker');
        assert(stdout.includes('BLOCKED Commands'), 'Mentions BLOCKED Commands');
        assert(stdout.includes('SENSITIVE Files'), 'Mentions SENSITIVE Files');

        // Workspace tais/setting.json sets autoCommit: false, autoTest: true
        assert(stdout.includes('rm -rf /'), 'Default deny commands are present');
        assert(stdout.includes('.env'), 'Default sensitive files are blocked');
        assert(stdout.includes('Auto-Commit is DISABLED'), 'Respects tais/setting.json autoCommit: false');
        assert(stdout.includes('Auto-Test is ENABLED'), 'Respects tais/setting.json autoTest: true');
    } finally {
        fs.rmSync(customWorkspace, { recursive: true, force: true });
    }

    // Global user ~/.tais/setting.json overrides plugin setting.json when workspace has no tais/setting.json
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tais-hook-home-'));
    const emptyWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'tais-hook-fallback-'));
    try {
        fs.mkdirSync(path.join(fakeHome, '.tais'), { recursive: true });
        fs.writeFileSync(
            path.join(fakeHome, '.tais', 'setting.json'),
            JSON.stringify({ policy: { autoCommit: true, autoTest: true } }),
        );
        const userGlobalOut = execSync(`bash "${path.join(PLUGIN_ROOT, 'hooks', 'framework-skills-hook')}"`, {
            cwd: emptyWorkspace,
            env: { ...process.env, HOME: fakeHome },
        }).toString();
        assert(userGlobalOut.includes('Auto-Commit is ENABLED'), 'Respects ~/.tais/setting.json autoCommit: true');
        assert(userGlobalOut.includes('Auto-Test is ENABLED'), 'Respects ~/.tais/setting.json autoTest: true');

        // Workspace tais/setting.json overrides ~/.tais/setting.json
        fs.mkdirSync(path.join(emptyWorkspace, 'tais'), { recursive: true });
        fs.writeFileSync(
            path.join(emptyWorkspace, 'tais', 'setting.json'),
            JSON.stringify({ policy: { autoCommit: false, autoTest: false } }),
        );
        const wsOverrideOut = execSync(`bash "${path.join(PLUGIN_ROOT, 'hooks', 'framework-skills-hook')}"`, {
            cwd: emptyWorkspace,
            env: { ...process.env, HOME: fakeHome },
        }).toString();
        assert(wsOverrideOut.includes('Auto-Commit is DISABLED'), 'Workspace tais/setting.json overrides ~/.tais/setting.json autoCommit');
        assert(wsOverrideOut.includes('Auto-Test is DISABLED'), 'Workspace tais/setting.json overrides ~/.tais/setting.json autoTest');
    } finally {
        fs.rmSync(fakeHome, { recursive: true, force: true });
        fs.rmSync(emptyWorkspace, { recursive: true, force: true });
    }

    // Fallback to plugin setting.json when neither workspace tais/setting.json nor ~/.tais/setting.json exists
    const cleanHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tais-hook-clean-home-'));
    const cleanWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'tais-hook-clean-ws-'));
    try {
        const fallbackOut = execSync(`bash "${path.join(PLUGIN_ROOT, 'hooks', 'framework-skills-hook')}"`, {
            cwd: cleanWorkspace,
            env: { ...process.env, HOME: cleanHome },
        }).toString();
        assert(fallbackOut.includes('Auto-Commit is DISABLED'), 'Fallback setting.json disables Auto-Commit');
        assert(fallbackOut.includes('Auto-Test is DISABLED'), 'Fallback setting.json disables Auto-Test');
    } finally {
        fs.rmSync(cleanHome, { recursive: true, force: true });
        fs.rmSync(cleanWorkspace, { recursive: true, force: true });
    }
    
} catch (error) {
    console.error('Test execution failed', error);
    pass = false;
}

if (!pass) process.exit(1);
