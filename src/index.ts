#!/usr/bin/env node
// Entry point — one statusline tick: stdin JSON → collectors (transcript,
// git, caches) → render() → exactly ONE stdout write, exit 0: the status line,
// plus an agent line only while subagents run. Never blocks Claude Code: 2 s
// hard exit, and every failure degrades to a shorter line.
import { readStdin } from './stdin.js';
import { parseTranscript } from './transcript.js';
import { render } from './render.js';
import { shortModelName } from './model.js';
import { getExtra } from './balance.js';
import { getMmxQuota } from './mmx.js';
import { getGlmBalance } from './glm.js';
import { getClaudePlan } from './claude.js';
import { getWorkspace } from './git.js';
import { readFileSync, writeSync } from 'node:fs';
import type { AgentEntry, ExtraLimit, RenderData, SpendLimit, SpendLimitWindow, StdinData } from './types.js';

// Whatever went wrong, the bar still gets a line (the bare-model fallback)
// rather than going blank — and never a second write.
const FALLBACK: RenderData = {
  model: 'Claude', modelVariant: null, contextPercent: null, agents: [],
  fiveHourPercent: null, sevenDayPercent: null, fiveHourResetsAt: null, sevenDayResetsAt: null,
  quotaStale: false, spendLimit: null, extraLimits: [], thinkingDepth: null, topModel: null, topModelStale: false,
  workspace: null, extra: null,
};

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

// Antigravity CLI identifies itself with `product`. Every agy-only stdin field
// (quota, subagents, terminal_width, vcs, model.effort) is read only behind
// this check, so a Claude Code payload that ever grows a field of the same name
// keeps the Claude path (transcript effort / agents, git, COLUMNS).
const isAntigravity = (data: StdinData): boolean =>
  typeof data.product === 'string' && data.product.startsWith('antigravity');

// Terminal width: Claude Code sets COLUMNS; Antigravity CLI sends terminal_width
// in stdin JSON (used only on agy, when COLUMNS is unset). Absent / junk → unknown.
function terminalColumns(data?: StdinData): number | null {
  const n = Number.parseInt(process.env.COLUMNS ?? '', 10);
  if (Number.isFinite(n) && n > 0) return n;
  if (!data || !isAntigravity(data)) return null;
  const w = num(data.terminal_width);
  return w != null && w > 0 ? Math.floor(w) : null;
}

// Antigravity CLI reports live terminal_width without Claude Code's padding: 2
const AGY_RESERVED_COLUMNS = 4;

// What the line would be from stdin alone — replaced as soon as stdin is
// parsed, so the hard timeout still prints the model / context / limits when
// a collector hangs.
let partial: RenderData = FALLBACK;
let lastColumns: number | null = terminalColumns();
let lastReserved: number | undefined;

// Hard timeout — never block Claude Code, never leave the bar blank
const TIMEOUT_MS = 2000;
setTimeout(() => { emit(render(partial, lastColumns, lastReserved)); process.exit(0); }, TIMEOUT_MS).unref();

// Exactly one stdout write per tick — every extra row shows up in the status
// bar, so the only second line ever written is render()'s agent line.
// Written synchronously: a pipe is async on macOS / Windows and the timeout
// path exits right after.
let printed = false;
function emit(text: string): void {
  if (printed) return;
  printed = true;
  try { writeSync(1, text + '\n'); } catch { console.log(text); }
}

const folderName = (dir: string): string =>
  dir.split(/[\\/]/).filter(Boolean).pop() || dir;

function readExtraFile(): string | null {
  const file = process.env.CC_HUD_EXTRA_FILE;
  if (!file) return null;
  try {
    // Documented contract: the first line is the text to display
    const text = (readFileSync(file, 'utf8').split('\n')[0] ?? '').trim();
    return text || null;
  } catch {
    return null;
  }
}

// resets_at: stdin gives epoch seconds, MiniMax gives ms — normalize to ms
const toMs = (ts: unknown): number | null => {
  const n = num(ts);
  if (n == null) return null;
  return n < 1e12 ? n * 1000 : n;
};

const KNOWN_WINDOWS = new Set(['five_hour', 'seven_day', 'spend_limit']);

interface ParsedLimits {
  fiveHourPercent: number | null;
  sevenDayPercent: number | null;
  fiveHourResetsAt: number | null;
  sevenDayResetsAt: number | null;
  spend: SpendLimit | null;
  extras: ExtraLimit[];
}

// Rate windows beyond 5h / 7d: the gateway spend cap gets its own slot, any
// other key Claude Code adds later is listed generically so it isn't dropped.
function splitLimits(rl: StdinData['rate_limits']): { spend: SpendLimit | null; extras: ExtraLimit[] } {
  if (!rl || typeof rl !== 'object') return { spend: null, extras: [] };

  let spend: SpendLimit | null = null;
  const s = rl.spend_limit as SpendLimitWindow | null | undefined;
  const sp = num(s?.used_percentage);
  if (sp != null) {
    spend = { percent: sp, resetsAt: toMs(s?.resets_at), usedUsd: num(s?.used_usd), limitUsd: num(s?.limit_usd) };
  }

  const extras: ExtraLimit[] = [];
  for (const [key, v] of Object.entries(rl)) {
    if (KNOWN_WINDOWS.has(key) || !v || typeof v !== 'object') continue;
    const p = num(v.used_percentage);
    if (p == null) continue;
    extras.push({ label: key.replace(/_/g, ' '), percent: p, resetsAt: toMs(v.resets_at) });
  }
  return { spend, extras };
}

// Antigravity CLI reports quota buckets as remaining_fraction (0..1) rather
// than used_percentage. Disabled buckets and buckets without a fraction are
// skipped instead of fabricating a percentage.
function parseAgyQuota(quota: StdinData['quota']): ParsedLimits {
  const out: ParsedLimits = {
    fiveHourPercent: null, sevenDayPercent: null,
    fiveHourResetsAt: null, sevenDayResetsAt: null,
    spend: null, extras: [],
  };
  if (!quota || typeof quota !== 'object') return out;

  const now = Date.now();
  for (const [key, bucket] of Object.entries(quota)) {
    if (!bucket || typeof bucket !== 'object' || bucket.disabled === true) continue;
    const frac = num(bucket.remaining_fraction);
    if (frac == null) continue;
    const used = (1 - Math.max(0, Math.min(1, frac))) * 100;
    const parsedReset = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN;
    const resetSec = num(bucket.reset_in_seconds);
    const resetsAt = Number.isFinite(parsedReset)
      ? parsedReset
      : resetSec != null && resetSec > 0 ? now + resetSec * 1000 : null;

    if ((key === 'gemini-5h' || key === '5h' || key === 'five_hour') && out.fiveHourPercent == null) {
      out.fiveHourPercent = used;
      out.fiveHourResetsAt = resetsAt;
    } else if ((key === 'gemini-weekly' || key === 'weekly' || key === 'seven_day') && out.sevenDayPercent == null) {
      out.sevenDayPercent = used;
      out.sevenDayResetsAt = resetsAt;
    } else {
      out.extras.push({ label: key.replace(/[-_]+/g, ' '), percent: used, resetsAt });
    }
  }
  return out;
}

function parseAgySubagents(subagents: StdinData['subagents']): AgentEntry[] {
  if (!Array.isArray(subagents)) return [];
  const running: AgentEntry[] = [];
  for (let i = 0; i < subagents.length; i++) {
    const s = subagents[i];
    if (!s || typeof s !== 'object' || s.status !== 'running') continue;
    const name = typeof s.name === 'string' ? s.name.trim() : '';
    const role = typeof s.role === 'string' ? s.role.trim() : '';
    running.push({ id: `${name || role || 'agent'}-${i}`, type: role || name || 'Agent', status: 'running' });
  }
  return running;
}

// current_usage is null before the first API call, and again after /compact
// until the next API call repopulates it. In those windows show "—" instead
// of collapsing to 0%, which would look like the context just emptied.
// When used_percentage is missing but the token counts and window size are
// there, derive the percentage from them rather than showing —%.
function contextPercent(cw: StdinData['context_window']): number | null {
  const cu = cw?.current_usage;
  if (cu === null) return null;
  const used = num(cw?.used_percentage);
  if (used != null) return Math.round(used);
  const size = num(cw?.context_window_size);
  if (!cu || size == null || size <= 0) return null;
  const tokens = [cu.input_tokens, cu.cache_creation_input_tokens, cu.cache_read_input_tokens]
    .map(num)
    .filter((n): n is number => n != null);
  return tokens.length > 0 ? Math.round((tokens.reduce((a, b) => a + b, 0) / size) * 100) : null;
}

// Everything the line can show from stdin alone — no IO.
function fromStdin(data: StdinData): RenderData {
  const agy = isAntigravity(data);
  const size = num(data.context_window?.context_window_size);
  const hasModel = !!(data.model?.display_name || data.model?.id);
  const modelName = shortModelName(data.model?.display_name, data.model?.id);
  const rl = data.rate_limits;
  // agy without a rate_limits object → its quota buckets; everything else
  // (Claude Code always) → rate_limits only.
  const limits: ParsedLimits = agy && !(rl && typeof rl === 'object')
    ? parseAgyQuota(data.quota)
    : {
        fiveHourPercent: num(rl?.five_hour?.used_percentage),
        sevenDayPercent: num(rl?.seven_day?.used_percentage),
        fiveHourResetsAt: toMs(rl?.five_hour?.resets_at),
        sevenDayResetsAt: toMs(rl?.seven_day?.resets_at),
        ...splitLimits(rl),
      };
  const effort =
    (typeof data.effort?.level === 'string' && data.effort.level) ||
    (agy && typeof data.model?.effort === 'string' && data.model.effort) ||
    null;
  return {
    ...FALLBACK,
    model: hasModel ? modelName.name : (agy ? 'Antigravity' : modelName.name),
    // `[1m]` id suffix is the explicit signal; context_window_size covers ids
    // that don't carry it (Fable 5.1 on a 1M window reports 1000000 here).
    modelVariant: modelName.variant ?? (size != null && size >= 1_000_000 ? `${Math.round(size / 1_000_000)}M` : null),
    contextPercent: contextPercent(data.context_window),
    agents: agy ? parseAgySubagents(data.subagents) : [],
    fiveHourPercent: limits.fiveHourPercent,
    sevenDayPercent: limits.sevenDayPercent,
    fiveHourResetsAt: limits.fiveHourResetsAt,
    sevenDayResetsAt: limits.sevenDayResetsAt,
    spendLimit: limits.spend,
    extraLimits: limits.extras,
    // stdin `effort.level` (Claude) / `model.effort` (agy) is authoritative;
    // the transcript fallback below covers older Claude Code builds.
    thinkingDepth: effort,
  };
}

async function main(): Promise<void> {
  const data = await readStdin();
  const agy = isAntigravity(data);
  const base = fromStdin(data);
  partial = base;
  lastColumns = terminalColumns(data);
  lastReserved = agy ? AGY_RESERVED_COLUMNS : undefined;

  // Top-model weekly gauge — no-op for third-party backends and agy. The
  // subscription signal is a rate_limits object with at least one real window:
  // an empty {} must not write the cache placeholder or spawn the refresher.
  const rl = data.rate_limits;
  const hasRateLimits = !agy && !!rl && typeof rl === 'object' && !!(rl.five_hour || rl.seven_day || rl.spend_limit);

  const dir = data.workspace?.current_dir ?? data.cwd;
  const knownBranch =
    data.worktree?.branch ??
    (agy && typeof data.vcs?.branch === 'string' && data.vcs.branch ? data.vcs.branch : null);
  const workspaceTask = agy && (!data.vcs || (data.vcs.type && data.vcs.type !== 'git'))
    ? Promise.resolve(dir ? {
        name: folderName(dir),
        branch: knownBranch,
        dirty: typeof data.vcs?.dirty === 'boolean' ? data.vcs.dirty : (knownBranch ? null : false),
      } : null)
    : getWorkspace(dir, knownBranch);

  // All collectors are independent — run them concurrently. The third-party
  // ones still fetch inline on a cache miss (each ≤ 1.2 s, concurrent — well
  // inside the 2 s hard exit, so a hung endpoint only drops its segment).
  // On Antigravity CLI, skip Claude transcript scanning and Anthropic/3P
  // collectors so unrelated ANTHROPIC_* env vars never leak into agy's bar.
  const [
    { agents, effort: transcriptEffort },
    plan,
    workspace,
    extra,
    mmQuota,
  ] = await Promise.all([
    agy
      ? Promise.resolve({ agents: base.agents, effort: null })
      : parseTranscript(data.transcript_path),
    getClaudePlan(hasRateLimits),
    workspaceTask,
    // Extra segment: explicit CC_HUD_EXTRA_FILE > DeepSeek balance > GLM balance
    (async () => {
      const file = readExtraFile();
      if (file) return { payload: file, stale: false };
      if (agy) return null;
      return (await getExtra()) ?? (await getGlmBalance());
    })(),
    // MiniMax Token Plan quota — no-op for Claude/DeepSeek/agy (returns null)
    agy ? Promise.resolve(null) : getMmxQuota(),
  ]);

  const q = mmQuota?.payload;
  emit(render({
    ...base,
    agents,
    thinkingDepth: base.thinkingDepth ?? transcriptEffort,
    fiveHourPercent: base.fiveHourPercent ?? q?.fiveHourUsedPct ?? null,
    sevenDayPercent: base.sevenDayPercent ?? q?.sevenDayUsedPct ?? null,
    fiveHourResetsAt: base.fiveHourResetsAt ?? q?.fiveHourResetsAt ?? null,
    sevenDayResetsAt: base.sevenDayResetsAt ?? q?.sevenDayResetsAt ?? null,
    quotaStale: mmQuota?.stale ?? false,
    topModel: plan?.topModel ?? null,
    topModelStale: plan?.stale ?? false,
    workspace,
    // A stale (unrefreshable) balance is marked like the stale gauge
    extra: extra ? `${extra.stale ? '~' : ''}${extra.payload}` : null,
  }, lastColumns, lastReserved));
}

main().catch(() => {
  try { emit(render(partial, lastColumns, lastReserved)); } catch { /* nothing left to do */ }
});
