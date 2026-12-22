// Pure renderer: RenderData → ANSI-256 colored status text. No IO; the only
// clock use is the reset countdowns. The main line, in segment order:
//   [model · depth] context-bar │ 5h │ 7d │ top-model │ spend │ … │ folder · branch │ extra
// plus, only while subagents run, a second line listing them:
//   ◐ General×3 · Explore×2 [Haiku 5.5·Med] · Plan [Low]
// Missing data drops its segment — the bar never shows a fake 0. When the
// terminal width is known, both lines are made to fit it (see fitMainLine).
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

// Same, but keeping both ends: "feature/agent-layout" → "featur…ayout".
// A branch or folder name is told apart by its tail as often as by its head.
function capMiddle(s: string, max: number): string {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  const head = Math.ceil((max - 1) / 2);
  const tail = max - 1 - head;
  return chars.slice(0, head).join('') + '…' + (tail > 0 ? chars.slice(-tail).join('') : '');
}

// Terminal columns a string occupies: ANSI colors take none, East Asian wide
// characters and emoji take two (a CJK folder or branch name, a ¥ balance).
function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s.replace(/\x1b\[[0-9;]*m/g, '')) {
    const c = ch.codePointAt(0)!;
    const wide =
      (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd);
    w += wide ? 2 : 1;
  }
  return w;
}

// `text` in a color — and nothing at all for an empty string, so a part of
// the bar that has no cells (nothing filled at 0 %, nothing left at 100 %, no
// bar at all on a narrow terminal) does not leave bare color codes behind.
const paint = (c: string, text: string) => (text ? `${c}${text}${RESET}` : '');

// `cells` wide; 0 leaves just the percentage (narrow terminals).
function progressBar(percent: number | null, cells = BAR_WIDTH): string {
  const gap = cells > 0 ? ' ' : '';
  // null = current_usage not yet populated (start of session or just after /compact)
  // — render an empty track + dim em-dash so it doesn't look like context reset.
  if (percent === null || !Number.isFinite(percent)) {
    return `${paint(SURFACE, TRACK_CHAR.repeat(cells))}${gap}${OVERLAY}—%${RESET}`;
  }

  const clamped = Math.max(0, Math.min(100, percent));
  const total = (clamped / 100) * cells;
  const full = Math.floor(total);
  const frac = Math.round((total - full) * 8);
  const empty = cells - full - (frac > 0 ? 1 : 0);

  const c = color(clamped);
  const bar =
    paint(c, '█'.repeat(full) + (frac > 0 ? BLOCKS[frac] : '')) +
    paint(SURFACE, TRACK_CHAR.repeat(Math.max(0, empty)));

  return `${bar}${gap}${c}${clamped}%${RESET}`;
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
    const cols = displayWidth(`${g.type}${count}${tag}`) + (parts.length > 0 ? 3 : 0);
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

// How much of the main line is drawn. Everything starts at full; SHRINK
// gives it up step by step on a terminal too narrow for the whole line.
interface Fit {
  countdowns: 0 | 1 | 2 | 3; // reset countdowns: 3 all · 2 only 5h + 7d · 1 only 5h · 0 none
  bar: number;               // context bar cells; 0 = percentage only
  branchMax: number;         // longest branch / folder name before a middle ellipsis
  folderMax: number;
  extraLimits: boolean;      // rate windows without a dedicated slot
  topModel: boolean;
  branch: boolean;
  variant: boolean;          // (1M)
  depth: boolean;
  workspace: boolean;
  extra: boolean;
}

const FULL: Fit = {
  countdowns: 3, bar: BAR_WIDTH, branchMax: Infinity, folderMax: Infinity,
  extraLimits: true, topModel: true, branch: true, variant: true, depth: true, workspace: true, extra: true,
};

const BAR_NARROW = 5; // context bar cells once the full bar no longer fits
const NAME_MIN = 12;  // a branch / folder name is never cut shorter than this

// Shrink steps, least missed first: reset countdowns, the bar's decoration,
// the middle of a long branch or folder name; then whole secondary segments.
// The model, the context percentage and the 5h / 7d / spend percentages are
// never dropped — if even those do not fit, Claude Code truncates the line.
const CUT_BRANCH = 5;
const CUT_FOLDER = 6;
const SHRINK: Array<(f: Fit) => void> = [
  f => { f.countdowns = 2; },
  f => { f.countdowns = 1; },
  f => { f.countdowns = 0; },
  f => { f.bar = BAR_NARROW; },
  f => { f.bar = 0; },
  f => { f.branchMax = NAME_MIN; }, // CUT_BRANCH
  f => { f.folderMax = NAME_MIN; }, // CUT_FOLDER
  f => { f.variant = false; },
  f => { f.extraLimits = false; },
  f => { f.topModel = false; },
  f => { f.branch = false; },
  f => { f.depth = false; },
  f => { f.workspace = false; },
  f => { f.extra = false; },
];

// The main line fitted to `budget` columns:
//   1. apply SHRINK steps in order until it fits;
//   2. walk back from the last step and take back every earlier one that
//      turns out not to be needed, most valuable first — dropping a whole
//      segment usually frees more room than the small cuts before it were
//      after. A name that has to stay cut grows into the room there is.
function fitMainLine(data: RenderData, budget: number): string {
  const on = SHRINK.map(() => false);
  const grown: Partial<Pick<Fit, 'branchMax' | 'folderMax'>> = {};
  const draw = (): string => {
    const f: Fit = { ...FULL };
    SHRINK.forEach((step, i) => { if (on[i]) step(f); });
    return mainLine(data, Object.assign(f, grown));
  };
  const fits = (line: string) => displayWidth(line) <= budget;

  let line = draw();
  let last = -1;
  while (!fits(line) && last + 1 < SHRINK.length) {
    on[++last] = true;
    line = draw();
  }
  if (!fits(line)) return line; // narrower than the bare minimum

  for (let i = last; i >= 0; i--) {
    if (i < last) { // the last step is what made it fit
      on[i] = false;
      const candidate = draw();
      if (fits(candidate)) { line = candidate; continue; }
      on[i] = true;
    }
    const key = i === CUT_BRANCH ? 'branchMax' : i === CUT_FOLDER ? 'folderMax' : null;
    const room = budget - displayWidth(line);
    if (key && room > 0) {
      grown[key] = NAME_MIN + room;
      const candidate = draw();
      if (fits(candidate)) line = candidate;
      else delete grown[key]; // wide characters: a column of room is not a character
    }
  }
  return line;
}

function mainLine(data: RenderData, fit: Fit): string {
  const segments: string[] = [];
  const cd = (level: Fit['countdowns'], resetsAt: number | null) => (fit.countdowns >= level ? resetsAt : null);

  // Model + context bar (variant suffix lives here — it describes context capacity)
  const variant = fit.variant && data.modelVariant ? ` ${OVERLAY}(${data.modelVariant})${RESET}` : '';
  const depth = fit.depth && data.thinkingDepth ? ` ${OVERLAY}· ${effortLabel(data.thinkingDepth)}${RESET}` : '';
  segments.push(`${OVERLAY}[${RESET}${BLUE}${clean(data.model)}${RESET}${depth}${OVERLAY}]${RESET} ${progressBar(data.contextPercent, fit.bar)}${variant}`);

  // Rate limits: 5h │ 7d │ top-model weekly gauge
  // A stale gauge (no successful refresh for 30 min) is prefixed with ~ so
  // "couldn't fetch" never reads as "fresh".
  const rTop = fit.topModel && data.topModel
    ? rateSegment(
        `${data.topModelStale ? '~' : ''}${clean(data.topModel.name)}`,
        data.topModel.percent,
        sameReset(data.topModel.resetsAt, data.sevenDayResetsAt) ? null : cd(3, data.topModel.resetsAt),
      )
    : null;
  const q = data.quotaStale ? '~' : '';
  const rates = [
    rateSegment(`${q}5h`, data.fiveHourPercent, cd(1, data.fiveHourResetsAt)),
    rateSegment(`${q}7d`, data.sevenDayPercent, cd(2, data.sevenDayResetsAt)),
    rTop,
    spendSegment(data.spendLimit && { ...data.spendLimit, resetsAt: cd(3, data.spendLimit.resetsAt) }),
    ...(fit.extraLimits ? data.extraLimits.map(l => rateSegment(l.label, l.percent, cd(3, l.resetsAt))) : []),
  ].filter((s): s is string => s !== null);
  if (rates.length > 0) {
    segments.push(rates.join(` ${OVERLAY}│${RESET} `));
  }

  // Workspace: folder · branch (dirty tree marked with *, unknown status with ?)
  if (fit.workspace && data.workspace) {
    const w = data.workspace;
    const mark = w.dirty ? '*' : w.dirty === null ? `${OVERLAY}?` : '';
    const branch = fit.branch && w.branch
      ? `${OVERLAY} · ${RESET}${GREEN}${capMiddle(clean(w.branch), fit.branchMax)}${mark}${RESET}`
      : '';
    segments.push(`${SAPPHIRE}${capMiddle(clean(w.name), fit.folderMax)}${RESET}${branch}`);
  }

  // Extra (generic pluggable segment, e.g. balance for non-Anthropic backends)
  if (fit.extra && data.extra) {
    segments.push(`${TEAL}${clean(data.extra)}${RESET}`);
  }

  return segments.join(` ${OVERLAY}│${RESET} `);
}

const RESERVED_COLUMNS = 8; // Claude Code's own side spacing (4) + the `padding: 2` /cc-hud:setup writes

// `columns` is the terminal width when reported (COLUMNS or agy's terminal_width).
// Known → both lines are fitted to it minus `reserved` side columns; unknown →
// the main line is drawn in full and the agent line gets AGENT_WIDTH.
export function render(data: RenderData, columns?: number | null, reserved = RESERVED_COLUMNS): string {
  const budget = columns != null && Number.isFinite(columns) && columns > 0
    ? Math.floor(columns) - reserved
    : null;

  const line = budget != null ? fitMainLine(data, budget) : mainLine(data, FULL);

  // Agents get a second line, present only while some run: the main line is
  // the same with or without them, and nothing on it shifts when they start
  // or stop.
  const agents = agentLine(
    data.agents, data.model, data.thinkingDepth,
    budget != null ? Math.max(AGENT_WIDTH_MIN, budget) : AGENT_WIDTH,
  );
  return agents ? `${line}\n${agents}` : line;
}
