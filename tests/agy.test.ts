import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const ENTRY = fileURLToPath(new URL('../dist/index.js', import.meta.url)).replace(/\\/g, '/');

interface CliResult { code: number; stdout: string; stderr: string }

function runCli(args: string[], home: string): CliResult {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, stdout, stderr: '' };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

function withHome(fn: (home: string, cfgDir: string) => void): void {
  const home = mkdtempSync(join(tmpdir(), 'cc-hud-agy-'));
  const cfgDir = join(home, '.gemini', 'antigravity-cli');
  try {
    fn(home, cfgDir);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

describe('cc-hud agy CLI commands', () => {
  it('lists agy commands in --help', () => {
    withHome(home => {
      const r = runCli(['--help'], home);
      assert.equal(r.code, 0);
      assert.match(r.stdout, /cc-hud setup agy/);
      assert.match(r.stdout, /cc-hud check agy/);
      assert.match(r.stdout, /cc-hud restore agy/);
    });
  });

  it('check returns 1 without creating files when settings.json is absent', () => {
    withHome((home, cfgDir) => {
      const r = runCli(['check', 'agy'], home);
      assert.equal(r.code, 1);
      assert.match(r.stdout, /Not configured/);
      assert.equal(existsSync(cfgDir), false);
    });
  });

  it('setup writes statusLine without padding, preserves other keys, is idempotent, and restore removes it', () => {
    withHome((home, cfgDir) => {
      mkdirSync(cfgDir, { recursive: true });
      const settingsFile = join(cfgDir, 'settings.json');
      const backupFile = join(cfgDir, 'cc-hud-agy.json');
      writeFileSync(settingsFile, JSON.stringify({ model: 'Gemini Helium (High)', usageIndicators: ['context'] }, null, 2) + '\n');

      const s1 = runCli(['setup', 'agy'], home);
      assert.equal(s1.code, 0, s1.stderr);
      const settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
      assert.equal(settings.model, 'Gemini Helium (High)');
      assert.deepEqual(settings.usageIndicators, ['context']);
      assert.deepEqual(settings.statusLine, {
        type: 'command',
        command: `node "${ENTRY}"`,
        enabled: true,
      });
      assert.equal(Object.hasOwn(settings.statusLine, 'padding'), false);

      if (process.platform !== 'win32') {
        assert.equal(statSync(backupFile).mode & 0o777, 0o600);
      }

      const c1 = runCli(['check', 'agy'], home);
      assert.equal(c1.code, 0);
      assert.match(c1.stdout, /Configured/);

      const s2 = runCli(['setup', 'agy'], home);
      assert.equal(s2.code, 0);
      assert.match(s2.stdout, /already configured/);

      const r1 = runCli(['restore', 'agy'], home);
      assert.equal(r1.code, 0);
      const restored = JSON.parse(readFileSync(settingsFile, 'utf8'));
      assert.equal(Object.hasOwn(restored, 'statusLine'), false);
      assert.equal(restored.model, 'Gemini Helium (High)');
      assert.equal(existsSync(backupFile), false);

      const r2 = runCli(['restore', 'agy'], home);
      assert.equal(r2.code, 0);
      assert.match(r2.stdout, /No cc-hud agy statusLine backup/);
    });
  });

  it('backs up and restores an existing custom statusLine verbatim', () => {
    withHome((home, cfgDir) => {
      mkdirSync(cfgDir, { recursive: true });
      const settingsFile = join(cfgDir, 'settings.json');
      const prior = { type: 'command', command: '~/.gemini/antigravity-cli/old.sh', stack_with_default: true };
      writeFileSync(settingsFile, JSON.stringify({ statusLine: prior }, null, 2) + '\n');

      assert.equal(runCli(['setup', 'agy'], home).code, 0);
      assert.equal(runCli(['check', 'agy'], home).code, 0);
      assert.equal(runCli(['restore', 'agy'], home).code, 0);

      const restored = JSON.parse(readFileSync(settingsFile, 'utf8'));
      assert.deepEqual(restored.statusLine, prior);
    });
  });

  it('check fails when statusLine is disabled', () => {
    withHome((home, cfgDir) => {
      mkdirSync(cfgDir, { recursive: true });
      const settingsFile = join(cfgDir, 'settings.json');
      assert.equal(runCli(['setup', 'agy'], home).code, 0);
      const settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
      settings.statusLine.enabled = false;
      writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + '\n');

      const c = runCli(['check', 'agy'], home);
      assert.equal(c.code, 1);
      assert.match(c.stdout, /Not configured/);
    });
  });

  it('refuses to overwrite a user edit made after setup', () => {
    withHome((home, cfgDir) => {
      mkdirSync(cfgDir, { recursive: true });
      const settingsFile = join(cfgDir, 'settings.json');
      assert.equal(runCli(['setup', 'agy'], home).code, 0);

      const custom = { type: 'command', command: '/custom/bar.sh', enabled: true };
      writeFileSync(settingsFile, JSON.stringify({ statusLine: custom }, null, 2) + '\n');

      const s = runCli(['setup', 'agy'], home);
      assert.equal(s.code, 1);
      assert.match(s.stderr, /edited after setup/);
      assert.deepEqual(JSON.parse(readFileSync(settingsFile, 'utf8')).statusLine, custom);

      const r = runCli(['restore', 'agy'], home);
      assert.equal(r.code, 1);
      assert.match(r.stderr, /edited after setup/);
      assert.deepEqual(JSON.parse(readFileSync(settingsFile, 'utf8')).statusLine, custom);
    });
  });

  it('refuses to touch malformed settings.json', () => {
    withHome((home, cfgDir) => {
      mkdirSync(cfgDir, { recursive: true });
      const settingsFile = join(cfgDir, 'settings.json');
      writeFileSync(settingsFile, '{broken');

      const s = runCli(['setup', 'agy'], home);
      assert.equal(s.code, 1);
      assert.match(s.stderr, /Invalid agy settings\.json/);
      assert.equal(readFileSync(settingsFile, 'utf8'), '{broken');
    });
  });

  it('updates an earlier applied cc-hud entry while preserving the original previous value', () => {
    withHome((home, cfgDir) => {
      mkdirSync(cfgDir, { recursive: true });
      const settingsFile = join(cfgDir, 'settings.json');
      const backupFile = join(cfgDir, 'cc-hud-agy.json');
      const oldApplied = { type: 'command', command: 'node "/old/path/dist/index.js"', enabled: true };
      const orig = { type: 'command', command: '~/.gemini/antigravity-cli/orig.sh' };
      writeFileSync(settingsFile, JSON.stringify({ statusLine: oldApplied }, null, 2) + '\n');
      writeFileSync(backupFile, JSON.stringify({ schema: 1, previous: orig, applied: oldApplied }, null, 2) + '\n');

      assert.equal(runCli(['setup', 'agy'], home).code, 0);
      assert.equal(runCli(['check', 'agy'], home).code, 0);
      assert.equal(runCli(['restore', 'agy'], home).code, 0);
      assert.deepEqual(JSON.parse(readFileSync(settingsFile, 'utf8')).statusLine, orig);
    });
  });
});
