// Pure renderer: RenderData → ANSI-256 colored status text. No IO; the only
// clock use is the reset countdowns. The main line, in segment order:
//   [model · depth] context-bar │ 5h │ 7d │ top-model │ spend │ … │ folder · branch │ extra
// plus, only while subagents run, a second line listing them:
//   ◐ General×3 · Explore×2 [Haiku 5.5·Med] · Plan [Low]
// Missing data drops its segment — the bar never shows a fake 0.
import { shortModelName } from './model.js';
import type { RenderData } from './types.js';

// — Catppuccin Mocha palette (ANSI 256) —
const RESET = '\x1b[0m';
const fg = (n: number) => `\x1b[38;5;${n}m`;

const GREEN  = fg(151);  // #a6e3a1 — ok
const YELLOW = fg(223);  // #f9e2af — caution
const PEACH  = fg(216);  // #fab387 — warning
const RED    = fg(211);  // #f38ba8 — critical
const TEAL   = fg(115);  // #94e2d5 — agent accent
const BLUE   = fg(111);  // #89b4fa — info accent
const SAPPHIRE  = fg(117); // #74c7ec — countdown: plenty
const LAVENDER  = fg(147); // #b4befe — countdown: moderate
const FLAMINGO  = fg(224); // #f2cdcd — countdown: attention
const MAROON    = fg(217); // #eba0ac — countdown: urgent
const OVERLAY = fg(243); // #6c7086 — dim/separator
const SURFACE = fg(238); // #313244 — bar track
const TEXT   = fg(189);  // #cdd6f4 — primary text
const SUBTEXT = fg(146); // #a6adc8 — secondary text (agent model · effort)

// — Bar config —
const BAR_WIDTH = 10;
const BLOCKS = [' ', '▏', '▎', '▍', '▌', '▋', '▊', '▉', '█'];
const TRACK_CHAR = '░';

// Free-text fields (model / effort / branch / folder / agent type …) come from
// stdin, the transcript, git and third-party APIs: strip control characters
// so a stray newline or escape sequence can't break the single status line.
const clean = (s: string) => s.replace(/[\x00-\x1f\x7f]/g, '');

function color(percent: number): string {
  if (percent <= 50) return GREEN;
  if (percent <= 70) return YELLOW;
  if (percent <= 85) return PEACH;
  return RED;
}

// Reasoning effort ("思考深度") — capitalize the raw level for display.
const EFFORT_LABELS: Record<string, string> = {
  low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max',
};
// Agent tags use the compact form
const EFFORT_SHORT: Record<string, string> = { ...EFFORT_LABELS, medium: 'Med' };
function effortLabel(raw: string, labels = EFFORT_LABELS): string {
  const level = clean(raw);
  return labels[level] ?? level.charAt(0).toUpperCase() + level.slice(1);
}

// Cut to `max` characters (code points, not UTF-16 units) with an ellipsis
function cap(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : s;
}

function progressBar(percent: number | null): string {
  // null = current_usage not yet populated (start of session or just after /compact)
  // — render an empty track + dim em-dash so it doesn't look like context reset.
  if (percent === null || !Number.isFinite(percent)) {
    return `${SURFACE}${TRACK_CHAR.repeat(BAR_WIDTH)}${RESET} ${OVERLAY}—%${RESET}`;
  }

  const clamped = Math.max(0, Math.min(100, percent));
  const total = (clamped / 100) * BAR_WIDTH;
  const full = Math.floor(total);
  const frac = Math.round((total - full) * 8);
  const empty = BAR_WIDTH - full - (frac > 0 ? 1 : 0);

  const c = color(clamped);
  const bar =
    c + '█'.repeat(full) +
    (frac > 0 ? BLOCKS[frac] : '') +
    RESET + SURFACE +
    TRACK_CHAR.repeat(Math.max(0, empty)) +
    RESET;

  return `${bar} ${c}${clamped}%${RESET}`;
}

function countdownColor(ms: number): string {
  const hours = ms / 3_600_000;
  if (hours >= 24) return SAPPHIRE;
  if (hours >= 3)  return LAVENDER;
  if (hours >= 0.5) return FLAMINGO;
  return MAROON;
}

function formatCountdown(resetsAt: number | null): { text: string; color: string } | null {
  if (resetsAt == null) return null;
  const ms = resetsAt - Date.now();
  if (ms <= 0) return null;
  const minutes = ms / 60_000;
  const c = countdownColor(ms);
  if (minutes < 60) return { text: `${Math.round(minutes)}m`, color: c };
  const hours = ms / 3_600_000;
  const fmtNum = (n: number) => { const r = n.toFixed(1); return r.endsWith('.0') ? r.slice(0, -2) : r; };
  if (hours < 24) return { text: `${fmtNum(hours)}h`, color: c };
  const days = ms / 86_400_000;
  return { text: `${fmtNum(days)}d`, color: c };
}

function countdownSuffix(resetsAt: number | null): string {
  const cd = formatCountdown(resetsAt);
  return cd ? ` ${OVERLAY}(${RESET}${cd.color}${cd.text}${RESET}${OVERLAY})${RESET}` : '';
}

function rateSegment(label: string, percent: number | null, resetsAt: number | null): string | null {
  if (percent == null || !Number.isFinite(percent)) return null;
  const clamped = Math.round(Math.max(0, Math.min(100, percent)));
  const c = color(clamped);
  return `${OVERLAY}${clean(label)}:${RESET}${c}${clamped}%${RESET}${countdownSuffix(resetsAt)}`;
}

// Gateway spend cap: `$12/$50` when the dollar figures are present, else the
// bare percentage. Colored by percent, which may exceed 100 (overage).
function spendSegment(s: RenderData['spendLimit']): string | null {
  if (!s) return null;
  const pct = Math.round(Math.max(0, s.percent));
  const c = color(Math.min(100, pct));
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  const body = s.usedUsd != null && s.limitUsd != null
    ? `$${fmt(s.usedUsd)}${OVERLAY}/${RESET}${c}$${fmt(s.limitUsd)}`
    : `${pct}%`;
  return `${OVERLAY}spend:${RESET}${c}${body}${RESET}${countdownSuffix(s.resetsAt)}`;
}

// Agent type → label: the built-ins with a wordy id get a one-word alias, a
// plugin namespace ("feature-dev:code-reviewer") is dropped, the first letter
// is capitalized so every entry reads like Explore / Plan.
const AGENT_TYPE_ALIAS: Record<string, string> = {
  'general-purpose': 'General',
  'claude-code-guide': 'Guide',
  'statusline-setup': 'Statusline',
  'web-fetch': 'Fetch',
};
function agentTypeLabel(raw: string): string {
  const t = clean(raw).replace(/^.*:/, '').trim();
  if (!t) return 'Agent';
  return cap(AGENT_TYPE_ALIAS[t.toLowerCase()] ?? t.charAt(0).toUpperCase() + t.slice(1), AGENT_TEXT_MAX);
}

// Agent model: "claude-haiku-5-5" → "Haiku 5.5"; the bare Agent-call alias
// ("haiku", known before the agent's first request) is just capitalized; a
// gateway vendor prefix ("moonshotai/…") is dropped.
function agentModelLabel(raw: string): string {
  const m = clean(raw).replace(/^.*\//, '');
  if (/^(opus|sonnet|haiku|fable)$/i.test(m)) return m.charAt(0).toUpperCase() + m.slice(1).toLowerCase();
  return m ? shortModelName(m, m).name : '';
}

const AGENT_WIDTH = 100;    // columns the agent line may use when the terminal width is unknown
const AGENT_WIDTH_MIN = 24; // … and the least it is ever squeezed to
const AGENT_TEXT_MAX = 24;  // longest type / model label before an ellipsis

// Running subagents, on a line of their own, one glyph for the whole line:
//   ◐ General×3 · Explore×2 [Haiku 5.5·Med] · Plan [Low] +2
// The tag only says how an agent differs from the session shown at the head
// of the line: nothing when it runs the same model and effort, the effort
// alone when just that differs, model·effort otherwise ("inherit" is the
// session model by definition). Agents with the same label and tag share one
// entry (×N). The first entry always shows; later ones only while the line
// stays within `maxWidth` columns — the rest fold into +N.
function agentLine(agents: RenderData['agents'], sessionModel: string, sessionEffort: string | null, maxWidth: number): string | null {
  if (agents.length === 0) return null;

  const ownModel = clean(sessionModel).toLowerCase();
  const ownEffort = sessionEffort ? effortLabel(sessionEffort, EFFORT_SHORT) : '';

  const groups = new Map<string, { type: string; tag: string[]; count: number }>();
  for (const a of agents) {
    const type = agentTypeLabel(a.type);
    const inherits = !a.model || /^inherit$/i.test(clean(a.model));
    const model = inherits ? '' : agentModelLabel(a.model!);
    const sameModel = inherits || model.toLowerCase() === ownModel;
    const effort = a.effort ? effortLabel(a.effort, EFFORT_SHORT) : '';
    const tag = [
      sameModel ? '' : cap(model, AGENT_TEXT_MAX),
      sameModel && effort === ownEffort ? '' : effort,
    ].filter(Boolean);
    const key = [type, ...tag].join('\0'); // clean() already removed any \0
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { type, tag, count: 1 });
  }

  const sep = `${OVERLAY} · ${RESET}`;
  const parts: string[] = [];
  let width = 2;  // "◐ "
  let hidden = 0; // once one entry is folded, every later one is too (order stays stable)
  for (const g of groups.values()) {
    const count = g.count > 1 ? `×${g.count}` : '';
    const tag = g.tag.length > 0 ? ` [${g.tag.join('·')}]` : '';
    const cols = Array.from(`${g.type}${count}${tag}`).length + (parts.length > 0 ? 3 : 0);
    // Leave room for the " +N" that folding the rest would add
    const room = maxWidth - (parts.length + 1 < groups.size ? 2 + String(agents.length).length : 0);
    if (hidden > 0 || (parts.length > 0 && width + cols > room)) {
      hidden += g.count;
      continue;
    }
    width += cols;
    const inner = g.tag.map(t => `${SUBTEXT}${t}${RESET}`).join(`${OVERLAY}·${RESET}`);
    parts.push(
      `${TEXT}${g.type}${RESET}` +
      (count ? `${TEAL}${count}${RESET}` : '') +
      (inner ? ` ${OVERLAY}[${RESET}${inner}${OVERLAY}]${RESET}` : ''),
    );
  }
  return `${TEAL}◐${RESET} ${parts.join(sep)}` + (hidden > 0 ? ` ${OVERLAY}+${hidden}${RESET}` : '');
}

// The top-model gauge usually resets together with the 7d window —
// suppress its countdown then, so the same time isn't printed twice.
function sameReset(a: number | null, b: number | null): boolean {
  return a != null && b != null && Math.abs(a - b) < 60_000;
}

// `columns` is the terminal width when Claude Code reports it (COLUMNS). It
// only sizes the agent line; 8 columns are held back for Claude Code's own
// side spacing (4) and the `padding: 2` that /cc-hud:setup configures.
export function render(data: RenderData, columns?: number | null): string {
  const segments: string[] = [];

  // Model + context bar (variant suffix lives here — it describes context capacity)
  const variant = data.modelVariant ? ` ${OVERLAY}(${data.modelVariant})${RESET}` : '';
  const depth = data.thinkingDepth ? ` ${OVERLAY}· ${effortLabel(data.thinkingDepth)}${RESET}` : '';
  segments.push(`${OVERLAY}[${RESET}${BLUE}${clean(data.model)}${RESET}${depth}${OVERLAY}]${RESET} ${progressBar(data.contextPercent)}${variant}`);

  // Rate limits: 5h │ 7d │ top-model weekly gauge
  // A stale gauge (no successful refresh for 30 min) is prefixed with ~ so
  // "couldn't fetch" never reads as "fresh".
  const rTop = data.topModel
    ? rateSegment(
        `${data.topModelStale ? '~' : ''}${clean(data.topModel.name)}`,
        data.topModel.percent,
        sameReset(data.topModel.resetsAt, data.sevenDayResetsAt) ? null : data.topModel.resetsAt,
      )
    : null;
  const q = data.quotaStale ? '~' : '';
  const rates = [
    rateSegment(`${q}5h`, data.fiveHourPercent, data.fiveHourResetsAt),
    rateSegment(`${q}7d`, data.sevenDayPercent, data.sevenDayResetsAt),
    rTop,
    spendSegment(data.spendLimit),
    ...data.extraLimits.map(l => rateSegment(l.label, l.percent, l.resetsAt)),
  ].filter((s): s is string => s !== null);
  if (rates.length > 0) {
    segments.push(rates.join(` ${OVERLAY}│${RESET} `));
  }

  // Workspace: folder · branch (dirty tree marked with *, unknown status with ?)
  if (data.workspace) {
    const w = data.workspace;
    const mark = w.dirty ? '*' : w.dirty === null ? `${OVERLAY}?` : '';
    const branch = w.branch ? `${OVERLAY} · ${RESET}${GREEN}${clean(w.branch)}${mark}${RESET}` : '';
    segments.push(`${SAPPHIRE}${clean(w.name)}${RESET}${branch}`);
  }

  // Extra (generic pluggable segment, e.g. balance for non-Anthropic backends)
  if (data.extra) {
    segments.push(`${TEAL}${clean(data.extra)}${RESET}`);
  }

  const line = segments.join(` ${OVERLAY}│${RESET} `);

  // Agents get a second line, present only while some run: the main line
  // keeps its width and nothing on it shifts when agents start or stop.
  const width = columns != null && Number.isFinite(columns) && columns > 0
    ? Math.max(AGENT_WIDTH_MIN, Math.floor(columns) - 8)
    : AGENT_WIDTH;
  const agents = agentLine(data.agents, data.model, data.thinkingDepth, width);
  return agents ? `${line}\n${agents}` : line;
}
