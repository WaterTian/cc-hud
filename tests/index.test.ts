import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// End-to-end: a statusline-shaped stdin through the real entry point.
// Sandboxed HOME (no real caches / credentials), refresh spawning disabled,
// no ANTHROPIC_BASE_URL so the Claude path is taken and the third-party
// collectors stay inert.

const ENTRY = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');

interface RunResult { out: string; code: number | null; ms: number }

function run(stdin: string, home: string, extraEnv: Record<string, string> = {}): Promise<RunResult> {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, CC_HUD_NO_REFRESH: '1' };
  delete env.ANTHROPIC_BASE_URL;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.CC_HUD_EXTRA_FILE;
  delete env.CLAUDE_CONFIG_DIR;
  delete env.COLUMNS;
  delete env.CC_HUD_GIT_TIMEOUT_MS;
  Object.assign(env, extraEnv);
  const t0 = Date.now();
  return new Promise(resolve => {
    const child = execFile(process.execPath, [ENTRY], { env, encoding: 'utf8', timeout: 10_000 }, (err, stdout) => {
      resolve({ out: strip(stdout).trimEnd(), code: err ? (err as { code?: number }).code ?? 1 : 0, ms: Date.now() - t0 });
    });
    child.stdin?.end(stdin);
  });
}

const FULL = {
  model: { id: 'claude-fable-5-1', display_name: 'Fable 5.1' },
  effort: { level: 'xhigh' },
  context_window: { used_percentage: 37, context_window_size: 1_000_000, current_usage: { input_tokens: 1 } },
  rate_limits: {
    five_hour: { used_percentage: 11 },
    seven_day: { used_percentage: 15 },
    spend_limit: { used_percentage: 24, used_usd: 12, limit_usd: 50, period: 'weekly' },
    one_day: { used_percentage: 7 },
  },
};

describe('dist/index.js end-to-end', () => {
  let home: string;
  let plainDir: string;

  before(() => {
    home = mkdtempSync(join(tmpdir(), 'cc-hud-e2e-'));
    plainDir = join(home, 'notes');
    mkdirSync(plainDir);
  });
  after(() => rmSync(home, { recursive: true, force: true }));

  it('renders the full Claude line from stdin alone', async () => {
    const r = await run(JSON.stringify({ ...FULL, workspace: { current_dir: plainDir } }), home);
    assert.equal(r.code, 0);
    assert.equal(
      r.out,
      '[Fable 5.1 · XHigh] ███▊░░░░░░ 37% (1M) │ 5h:11% │ 7d:15% │ spend:$12/$50 │ one day:7% │ notes',
    );
  });

  it('empty stdin degrades to a bare model line, exit 0', async () => {
    const r = await run('', home);
    assert.equal(r.code, 0);
    assert.equal(r.out, '[Claude] ░░░░░░░░░░ —%');
  });

  it('malformed stdin degrades the same way', async () => {
    const r = await run('{not json', home);
    assert.equal(r.code, 0);
    assert.equal(r.out, '[Claude] ░░░░░░░░░░ —%');
  });

  it('JSON that is not an object (null / array / scalar) still prints exactly one line', async () => {
    for (const stdin of ['null', '[]', '42', '"str"']) {
      const r = await run(stdin, home);
      assert.equal(r.code, 0, stdin);
      assert.equal(r.out, '[Claude] ░░░░░░░░░░ —%', stdin);
    }
  });

  it('derives the context percentage from token counts when used_percentage is absent', async () => {
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: {
        used_percentage: null,
        context_window_size: 200_000,
        current_usage: { input_tokens: 50_000, cache_creation_input_tokens: 10_000, cache_read_input_tokens: 40_000, output_tokens: 999 },
      },
    }), home);
    assert.equal(r.out, '[Fable 5.1] █████░░░░░ 50%');
  });

  it('prefers used_percentage over the token counts when both are present', async () => {
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 12, context_window_size: 200_000, current_usage: { input_tokens: 100_000 } },
    }), home);
    assert.equal(r.out, '[Fable 5.1] █▎░░░░░░░░ 12%');
  });

  it('ignores non-numeric rate-limit percentages instead of rendering NaN', async () => {
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      rate_limits: { five_hour: { used_percentage: '18' }, seven_day: { used_percentage: 2 } },
    }), home);
    assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10% │ 7d:2%');
  });

  it('an empty rate_limits {} neither writes the gauge placeholder nor shows any window', async () => {
    const h = mkdtempSync(join(tmpdir(), 'cc-hud-e2e-rl-'));
    try {
      const r = await run(JSON.stringify({
        model: { id: 'claude-fable-5-1' },
        context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
        rate_limits: {},
      }), h);
      assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10%');
      assert.ok(!existsSync(join(h, '.cache', 'cc-hud', 'claude-plan.json')), 'placeholder must not be written');
    } finally {
      rmSync(h, { recursive: true, force: true });
    }
  });

  it('CC_HUD_EXTRA_FILE shows only the first line, control characters stripped', async () => {
    const extra = join(home, 'extra.txt');
    writeFileSync(extra, '¥9.\x1b[31m50\nsecond line\n');
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
    }), home, { CC_HUD_EXTRA_FILE: extra });
    assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10% │ ¥9.[31m50');
  });

  it('current_usage null (after /compact) shows —% not 0%', async () => {
    const r = await run(JSON.stringify({
      model: { id: 'claude-opus-4-7[1m]' },
      context_window: { used_percentage: 0, current_usage: null },
    }), home);
    assert.equal(r.out, '[Opus 4.7] ░░░░░░░░░░ —% (1M)');
  });

  it('falls back to the transcript effort when stdin has none', async () => {
    const transcript = join(home, 'session.jsonl');
    writeFileSync(transcript, [
      JSON.stringify({ type: 'assistant', effort: 'low', message: { content: [] } }),
      JSON.stringify({ type: 'assistant', effort: 'max', message: { content: [] } }),
    ].join('\n') + '\n');
    const r = await run(JSON.stringify({
      model: { id: 'claude-sonnet-4-20250514' },
      context_window: { used_percentage: 5, current_usage: { input_tokens: 1 } },
      transcript_path: transcript,
    }), home);
    assert.equal(r.out, '[Sonnet 4 · Max] ▌░░░░░░░░░ 5%');
  });

  it('shows a running subagent from the transcript', async () => {
    const transcript = join(home, 'agents.jsonl');
    writeFileSync(transcript, JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { subagent_type: 'Explore', model: 'haiku' } }] },
    }) + '\n');
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      transcript_path: transcript,
    }), home);
    assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10%\n◐ Explore [Haiku]');
  });

  it('serves a cached top-model gauge and flags it stale without okTs', async () => {
    mkdirSync(join(home, '.cache', 'cc-hud'), { recursive: true });
    writeFileSync(join(home, '.cache', 'cc-hud', 'claude-plan.json'), JSON.stringify({
      payload: { topModel: { name: 'Fable', percent: 46, resetsAt: null } },
      ts: Date.now(),
    }));
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      rate_limits: { five_hour: { used_percentage: 1 } },
    }), home);
    assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10% │ 5h:1% │ ~Fable:46%');
  });

  it('ignores stdin cost — there is no session-cost segment', async () => {
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      cost: { total_cost_usd: 3 },
    }), home);
    assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10%');
  });

  it('finishes well inside the 2s hard timeout', async () => {
    const r = await run(JSON.stringify(FULL), home);
    assert.ok(r.ms < 1500, `took ${r.ms}ms`);
  });

  it('shows a running async agent from the sidecar meta, after the transcript has its launch receipt', async () => {
    const transcript = join(home, 'async.jsonl');
    writeFileSync(transcript, [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_9', name: 'Agent', input: { subagent_type: 'explore' } }] } }),
      JSON.stringify({ type: 'user', toolUseResult: { status: 'async_launched' }, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_9', content: 'Async agent launched successfully.' }] } }),
    ].join('\n') + '\n');
    const sub = join(home, 'async', 'subagents');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'agent-abc.meta.json'), JSON.stringify({ agentType: 'explore', model: 'haiku', toolUseId: 'toolu_9' }));
    // The agent's own transcript carries the resolved model + effort
    writeFileSync(join(sub, 'agent-abc.jsonl'), JSON.stringify({
      type: 'api-request', querySource: 'agent:builtin:Explore',
      params: { model: 'claude-haiku-5-5', output_config: { effort: 'medium' } },
    }) + '\n');
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      transcript_path: transcript,
    }), home);
    assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10%\n◐ Explore [Haiku 5.5·Med]');
  });

  it('prints the stdin-only line at the hard timeout when a collector hangs', { skip: process.platform === 'win32' }, async () => {
    // A git that ignores SIGTERM outlives execFile's kill at the end of the git
    // budget (1500 ms by default), so the collector is still pending at 2 s
    const bin = join(home, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'git'), '#!/bin/sh\n[ "$1" = "--warm" ] && exit 0\ntrap "" TERM\nsleep 6\n', { mode: 0o755 });
    // macOS vets a freshly written executable on its first exec (~125 ms idle,
    // over 1 s under load). Unwarmed, the SIGTERM at the end of the git budget
    // can land before the trap is installed and the "hung" git simply dies.
    execFileSync(join(bin, 'git'), ['--warm']);
    const r = await run(JSON.stringify({ ...FULL, workspace: { current_dir: plainDir } }), home, { PATH: `${bin}:${process.env.PATH}` });
    assert.equal(r.code, 0);
    assert.equal(r.out, '[Fable 5.1 · XHigh] ███▊░░░░░░ 37% (1M) │ 5h:11% │ 7d:15% │ spend:$12/$50 │ one day:7%');
    assert.ok(r.ms >= 1900 && r.ms < 4000, `took ${r.ms}ms`);
  });

  it('a slow git cut off by CC_HUD_GIT_TIMEOUT_MS costs the branch, not the line', { skip: process.platform === 'win32' }, async () => {
    // Unlike the one above this git dies on SIGTERM, so the tick ends at the
    // git budget with the folder still shown instead of running into the 2 s exit
    const bin = join(home, 'bin-slow');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'git'), '#!/bin/sh\n[ "$1" = "--warm" ] && exit 0\nexec sleep 6\n', { mode: 0o755 });
    execFileSync(join(bin, 'git'), ['--warm']);
    // No rate_limits: the gauge cache an earlier test left in `home` stays out of it
    const r = await run(JSON.stringify({
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      workspace: { current_dir: plainDir },
    }), home, {
      PATH: `${bin}:${process.env.PATH}`,
      CC_HUD_GIT_TIMEOUT_MS: '300',
    });
    assert.equal(r.code, 0);
    assert.equal(r.out, '[Fable 5.1] █░░░░░░░░░ 10% │ notes');
    assert.ok(r.ms < 1900, `took ${r.ms}ms`);
  });

  it('renders an Antigravity CLI payload with model.effort, quota, subagents and terminal_width', async () => {
    const r = await run(JSON.stringify({
      product: 'antigravity',
      model: { id: 'gemini-helium-high', display_name: 'Gemini Helium (High)', effort: 'high' },
      context_window: {
        used_percentage: 14.24,
        context_window_size: 1_048_576,
        current_usage: { input_tokens: 63382, cache_read_input_tokens: 20857 },
      },
      quota: {
        'gemini-5h': { remaining_fraction: 0.98 },
        'gemini-weekly': { remaining_fraction: 0.8 },
        'claude-weekly': { remaining_fraction: 0.5 },
        'off-bucket': { remaining_fraction: 0.1, disabled: true },
        'amount-only': { remaining_amount: 42 },
      },
      subagents: [
        { name: 'research-1', role: 'Codebase Researcher', status: 'running' },
        { name: 'research-2', role: 'Codebase Researcher', status: 'running' },
        { name: 'done-1', role: 'Planner', status: 'completed' },
      ],
      workspace: { current_dir: plainDir },
    }), home);
    assert.equal(r.code, 0);
    assert.equal(
      r.out,
      '[Gemini Helium · High] █▍░░░░░░░░ 14% (1M) │ 5h:2% │ 7d:20% │ claude weekly:50% │ notes\n◐ Codebase Researcher×2',
    );
  });

  it('falls back to Antigravity when model is null and shows —% before first response', async () => {
    const r = await run(JSON.stringify({
      product: 'antigravity',
      model: null,
      context_window: { used_percentage: 0, context_window_size: 0, current_usage: null },
    }), home);
    assert.equal(r.code, 0);
    assert.equal(r.out, '[Antigravity] ░░░░░░░░░░ —%');
  });

  it('isolates agy payloads from ANTHROPIC_* collectors and Claude transcript parsing', async () => {
    const transcript = join(home, 'agy-ignored.jsonl');
    writeFileSync(transcript, JSON.stringify({
      type: 'assistant',
      effort: 'max',
      message: { content: [{ type: 'tool_use', id: 'toolu_agy', name: 'Agent', input: { subagent_type: 'Explore' } }] },
    }) + '\n');
    const r = await run(JSON.stringify({
      product: 'antigravity',
      model: { id: 'Gemini 4 Hydrogen (Low)', display_name: 'Gemini 4 Hydrogen (Low)', effort: 'low' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      transcript_path: transcript,
      subagents: [],
      vcs: { type: 'jj', branch: 'main', dirty: true },
      workspace: { current_dir: plainDir },
    }), home, {
      ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic',
      ANTHROPIC_AUTH_TOKEN: 'sk-should-not-be-used',
    });
    assert.equal(r.code, 0);
    assert.equal(r.out, '[Gemini 4 Hydrogen · Low] █░░░░░░░░░ 10% │ notes · main*');
  });

  it('fits agy lines using terminal_width when COLUMNS is unset', async () => {
    const r = await run(JSON.stringify({
      product: 'antigravity',
      model: { id: 'Gemini Helium (High)', display_name: 'Gemini Helium (High)', effort: 'high' },
      context_window: { used_percentage: 18, context_window_size: 1_048_576, current_usage: { input_tokens: 1 } },
      quota: {
        'gemini-5h': { remaining_fraction: 0.9, reset_in_seconds: 3600 },
        'gemini-weekly': { remaining_fraction: 0.65, reset_in_seconds: 86400 * 3 },
      },
      workspace: { current_dir: plainDir },
      terminal_width: 60,
    }), home);
    assert.equal(r.code, 0);
    assert.ok(!r.out.includes('\n'));
    assert.ok(r.out.length <= 56, `expected <= 56 chars, got ${r.out.length}: ${r.out}`);
    assert.ok(r.out.includes('Gemini Helium'));
    assert.ok(r.out.includes('18%'));
    assert.ok(r.out.includes('5h:10%'));
    assert.ok(r.out.includes('7d:35%'));
  });

  it('ignores agy-only fields on a Claude Code payload (no product)', async () => {
    const transcript = join(home, 'claude-with-agy-fields.jsonl');
    writeFileSync(transcript, JSON.stringify({
      type: 'assistant',
      effort: 'max',
      message: { content: [{ type: 'tool_use', id: 'toolu_c', name: 'Agent', input: { subagent_type: 'Explore', model: 'haiku' } }] },
    }) + '\n');
    const claude = {
      model: { id: 'claude-fable-5-1' },
      context_window: { used_percentage: 10, current_usage: { input_tokens: 1 } },
      transcript_path: transcript,
      workspace: { current_dir: plainDir },
    };
    // Same names as agy's fields: each would change the line if read here
    // (effort, 5h / 7d, the agent line, width fitting, a branch on a non-git dir).
    const withAgyFields = {
      ...claude,
      model: { ...claude.model, effort: 'low' },
      quota: { 'gemini-5h': { remaining_fraction: 0.2 }, 'gemini-weekly': { remaining_fraction: 0.4 } },
      subagents: [{ name: 'p-1', role: 'Planner', status: 'running' }],
      terminal_width: 30,
      vcs: { type: 'git', branch: 'not-from-git', dirty: true },
    };
    const [plain, mixed] = await Promise.all([
      run(JSON.stringify(claude), home),
      run(JSON.stringify(withAgyFields), home),
    ]);
    assert.equal(plain.out, '[Fable 5.1 · Max] █░░░░░░░░░ 10% │ notes\n◐ Explore [Haiku]');
    assert.equal(mixed.code, 0);
    assert.equal(mixed.out, plain.out);
  });
});
