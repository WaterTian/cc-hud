import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { getWorkspace, gitTimeoutMs, GIT_TIMEOUT_DEFAULT_MS } from '../dist/git.js';

// The developer's own override must not shorten the budget of the real-git tests
delete process.env.CC_HUD_GIT_TIMEOUT_MS;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });

describe('getWorkspace', () => {
  let root: string;
  let repo: string;
  let plain: string;

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'cc-hud-git-'));
    repo = join(root, 'my-repo');
    plain = join(root, 'plain');
    git(root, 'init', '-q', '-b', 'main', repo);
    git(repo, 'config', 'user.email', 't@t');
    git(repo, 'config', 'user.name', 't');
    writeFileSync(join(repo, 'a.txt'), 'a');
    git(repo, 'add', 'a.txt');
    git(repo, 'commit', '-q', '-m', 'init');
    mkdirSync(plain, { recursive: true });
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  it('returns null without a cwd', async () => {
    assert.equal(await getWorkspace(undefined), null);
  });

  it('reports folder, branch and a clean tree', async () => {
    assert.deepEqual(await getWorkspace(repo), { name: 'my-repo', branch: 'main', dirty: false });
  });

  it('flags tracked modifications as dirty, ignores untracked files', async () => {
    writeFileSync(join(repo, 'new.txt'), 'x');
    assert.equal((await getWorkspace(repo))!.dirty, false);
    writeFileSync(join(repo, 'a.txt'), 'changed');
    assert.equal((await getWorkspace(repo))!.dirty, true);
    git(repo, 'checkout', '-q', '--', 'a.txt');
  });

  it('gives folder only outside a repo', async () => {
    assert.deepEqual(await getWorkspace(plain), { name: 'plain', branch: null, dirty: false });
  });

  it('survives a missing directory', async () => {
    const r = await getWorkspace(join(root, 'nope'));
    assert.deepEqual(r, { name: 'nope', branch: null, dirty: false });
  });

  it('uses a known branch from stdin instead of asking git', async () => {
    const r = await getWorkspace(repo, 'feature/x');
    assert.equal(r!.branch, 'feature/x');
    assert.equal(r!.name, 'my-repo');
  });

  it('reports dirty as unknown (null), not clean, when git status fails', async () => {
    // Branch known from stdin, but the directory is not a repo → status fails
    assert.deepEqual(await getWorkspace(plain, 'main'), { name: 'plain', branch: 'main', dirty: null });
  });

  it('an existing index.lock neither blocks the tick nor dirties the tree', async () => {
    const lock = join(repo, '.git', 'index.lock');
    writeFileSync(lock, '');
    try {
      assert.deepEqual(await getWorkspace(repo), { name: 'my-repo', branch: 'main', dirty: false });
    } finally {
      rmSync(lock, { force: true });
    }
  });
});

describe('gitTimeoutMs (CC_HUD_GIT_TIMEOUT_MS)', () => {
  afterEach(() => { delete process.env.CC_HUD_GIT_TIMEOUT_MS; });

  it('defaults to 1500 ms', () => {
    assert.equal(GIT_TIMEOUT_DEFAULT_MS, 1500);
    assert.equal(gitTimeoutMs(undefined), 1500);
  });

  it('takes a positive integer as is inside 100–1900', () => {
    assert.equal(gitTimeoutMs('100'), 100);
    assert.equal(gitTimeoutMs('800'), 800);
    assert.equal(gitTimeoutMs('1900'), 1900);
    assert.equal(gitTimeoutMs(' 1200 '), 1200);
    assert.equal(gitTimeoutMs('0500'), 500);
  });

  it('clamps to 100–1900', () => {
    assert.equal(gitTimeoutMs('1'), 100);
    assert.equal(gitTimeoutMs('99'), 100);
    assert.equal(gitTimeoutMs('1901'), 1900);
    assert.equal(gitTimeoutMs('60000'), 1900);
    assert.equal(gitTimeoutMs('99999999999999999999999'), 1900);
  });

  it('falls back to the default for empty, non-numeric and non-positive values', () => {
    for (const raw of ['', '   ', '0', '000', '-1', '-500', 'abc', 'fast', '1500ms', '1.5', '1e3', '0x200', '+500', 'NaN', 'Infinity']) {
      assert.equal(gitTimeoutMs(raw), 1500, JSON.stringify(raw));
    }
  });

  it('reads the environment at call time, not at module load', () => {
    assert.equal(gitTimeoutMs(), 1500);
    process.env.CC_HUD_GIT_TIMEOUT_MS = '250';
    assert.equal(gitTimeoutMs(), 250);
    process.env.CC_HUD_GIT_TIMEOUT_MS = '5000';
    assert.equal(gitTimeoutMs(), 1900);
    process.env.CC_HUD_GIT_TIMEOUT_MS = 'nope';
    assert.equal(gitTimeoutMs(), 1500);
    delete process.env.CC_HUD_GIT_TIMEOUT_MS;
    assert.equal(gitTimeoutMs(), 1500);
  });
});

// A fake `git` first on PATH that answers after 0.9 s — past the old 800 ms
// budget, the range one git call takes on a slow Windows machine. sh fixture,
// so not on win32.
describe('getWorkspace with a slow git', { skip: process.platform === 'win32' }, () => {
  let root: string;
  let dir: string;
  let savedPath: string | undefined;

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'cc-hud-slowgit-'));
    dir = join(root, 'slow-repo');
    mkdirSync(dir);
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const fake = join(bin, 'git');
    writeFileSync(fake, [
      '#!/bin/sh',
      '[ "$1" = "--warm" ] && exit 0',
      'sleep 0.9',
      'case "$*" in',
      '  *symbolic-ref*) echo slow-branch ;;',
      "  *status*) echo ' M a.txt' ;;",
      'esac',
      '',
    ].join('\n'), { mode: 0o755 });
    // macOS vets a freshly written executable on its first exec (~125 ms idle,
    // over 1 s under load) — run it once so that cost is not billed to the
    // git budget of the timed calls below.
    execFileSync(fake, ['--warm']);
    savedPath = process.env.PATH;
    process.env.PATH = `${bin}${delimiter}${savedPath ?? ''}`;
  });

  after(() => {
    if (savedPath === undefined) delete process.env.PATH; else process.env.PATH = savedPath;
    rmSync(root, { recursive: true, force: true });
  });

  afterEach(() => { delete process.env.CC_HUD_GIT_TIMEOUT_MS; });

  it('waits for it under the default budget', async () => {
    assert.deepEqual(await getWorkspace(dir), { name: 'slow-repo', branch: 'slow-branch', dirty: true });
  });

  it('cuts it off at a shorter CC_HUD_GIT_TIMEOUT_MS: no branch', async () => {
    process.env.CC_HUD_GIT_TIMEOUT_MS = '200';
    const t0 = Date.now();
    assert.deepEqual(await getWorkspace(dir), { name: 'slow-repo', branch: null, dirty: false });
    // Returned at the budget, not when the fake git would have answered
    const ms = Date.now() - t0;
    assert.ok(ms < 800, `took ${ms}ms`);
  });

  it('a status cut off by the override is unknown (null), not clean', async () => {
    process.env.CC_HUD_GIT_TIMEOUT_MS = '200';
    assert.deepEqual(await getWorkspace(dir, 'main'), { name: 'slow-repo', branch: 'main', dirty: null });
  });

  it('an override that is not a positive integer keeps the default budget', async () => {
    process.env.CC_HUD_GIT_TIMEOUT_MS = '0';
    assert.deepEqual(await getWorkspace(dir, 'main'), { name: 'slow-repo', branch: 'main', dirty: true });
  });
});
