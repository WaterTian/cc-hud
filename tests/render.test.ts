import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../dist/render.js';
import type { RenderData } from '../dist/types.js';

// Strip ANSI escape codes for content assertions
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');

function makeData(overrides: Partial<RenderData> = {}): RenderData {
  return {
    model: 'Opus',
    modelVariant: null,
    contextPercent: 0,
    agents: [],
    fiveHourPercent: null,
    sevenDayPercent: null,
    fiveHourResetsAt: null,
    sevenDayResetsAt: null,
    thinkingDepth: null,
    spendLimit: null,
    extraLimits: [],
    topModel: null,
    quotaStale: false,
    topModelStale: false,
    workspace: null,
    extra: null,
    ...overrides,
  };
}

describe('render', () => {
  it('shows model name and 0% bar with no data', () => {
    const out = strip(render(makeData()));
    assert.match(out, /\[Opus\]/);
    assert.match(out, /0%/);
  });

  it('shows correct percentage', () => {
    const out = strip(render(makeData({ contextPercent: 45 })));
    assert.match(out, /45%/);
  });

  it('clamps percentage to 0-100', () => {
    const outLow = strip(render(makeData({ contextPercent: -5 })));
    assert.match(outLow, /0%/);
    const outHigh = strip(render(makeData({ contextPercent: 150 })));
    assert.match(outHigh, /100%/);
  });

  it('shows model variant after context percentage', () => {
    const out = strip(render(makeData({ contextPercent: 5, modelVariant: '1M' })));
    assert.match(out, /\[Opus\].*5%\s+\(1M\)/);
  });

  it('omits variant parens when modelVariant is null', () => {
    const out = strip(render(makeData({ contextPercent: 5 })));
    assert.ok(!out.includes('(1M)'));
  });

  it('shows rate limits when provided', () => {
    const out = strip(render(makeData({ fiveHourPercent: 25, sevenDayPercent: 10 })));
    assert.match(out, /5h:.*25%.*│.*7d:.*10%/);
  });

  it('omits rate limits when null', () => {
    const out = strip(render(makeData()));
    assert.ok(!out.includes('5h:'));
    assert.ok(!out.includes('7d:'));
  });

  it('shows only 5h when 7d is null', () => {
    const out = strip(render(makeData({ fiveHourPercent: 50 })));
    assert.match(out, /5h:.*50%/);
    assert.ok(!out.includes('7d:'));
  });

  it('puts running agents on a second line', () => {
    const out = strip(render(makeData({
      fiveHourPercent: 20,
      workspace: { name: 'cc-hud', branch: 'main', dirty: false },
      agents: [{ id: '1', type: 'explore', model: 'haiku', status: 'running' }],
    })));
    // The main line is exactly what it is without agents
    assert.deepEqual(out.split('\n'), [
      strip(render(makeData({ fiveHourPercent: 20, workspace: { name: 'cc-hud', branch: 'main', dirty: false } }))),
      '◐ Explore [Haiku]', // type and bare alias, capitalized
    ]);
  });

  it('stays a single line without agents', () => {
    assert.ok(!render(makeData({ fiveHourPercent: 20 })).includes('\n'));
  });

  it('tags an agent with its compact model and effort', () => {
    const out = strip(render(makeData({
      agents: [{ id: '1', type: 'Explore', model: 'claude-haiku-5-5', effort: 'medium', status: 'running' }],
    })));
    assert.ok(out.endsWith('\n◐ Explore [Haiku 5.5·Med]'), out);
  });

  it('shortens wordy built-in agent types and drops a plugin namespace', () => {
    const label = (type: string) => strip(render(makeData({ agents: [{ id: '1', type, status: 'running' }] }))).split('◐ ')[1];
    assert.equal(label('general-purpose'), 'General');
    assert.equal(label('claude-code-guide'), 'Guide');
    assert.equal(label('statusline-setup'), 'Statusline');
    assert.equal(label('web-fetch'), 'Fetch');
    assert.equal(label('Explore'), 'Explore');
    assert.equal(label('fork'), 'Fork');
    assert.equal(label('Plan'), 'Plan');
    assert.equal(label('feature-dev:code-reviewer'), 'Code-reviewer');
    assert.equal(label('plugin:'), 'Agent');
    assert.equal(label(''), 'Agent');
  });

  it('shrinks or drops the tag when model / effort are missing', () => {
    const out = strip(render(makeData({
      agents: [
        { id: '1', type: 'a', model: 'deepseek-v4-pro', status: 'running' },
        { id: '2', type: 'b', effort: 'xhigh', status: 'running' },
        { id: '3', type: 'c', status: 'running' },
      ],
    })));
    assert.ok(out.endsWith('\n◐ A [DeepSeek V4 Pro] · B [XHigh] · C'), out);
  });

  it('tags only what differs from the session model and effort', () => {
    const run = (id: string, type: string, model?: string, effort?: string) => ({ id, type, model, effort, status: 'running' as const });
    const session = { model: 'Fable 5.2', thinkingDepth: 'high' };
    // Same model + effort → no tag; same model → effort only; other model → both
    assert.ok(strip(render(makeData({
      ...session,
      agents: [
        run('1', 'general-purpose', 'claude-fable-5-2', 'high'),
        run('2', 'Plan', 'claude-fable-5-2[1m]', 'low'),
        run('3', 'Explore', 'claude-haiku-5-5', 'high'),
      ],
    }))).endsWith('\n◐ General · Plan [Low] · Explore [Haiku 5.5·High]'));
    // "inherit" is the session model; an agent that has not sent a request
    // yet merges with its resolved siblings
    assert.ok(strip(render(makeData({
      ...session,
      agents: [
        run('1', 'fork', 'inherit'),
        run('2', 'fork', 'claude-fable-5-2', 'high'),
        run('3', 'fork'),
      ],
    }))).endsWith('\n◐ Fork×3'));
    // A bare alias has no version yet — it stays visible until resolved
    assert.ok(strip(render(makeData({
      ...session, agents: [run('1', 'Plan', 'fable')],
    }))).endsWith('\n◐ Plan [Fable]'));
    // No session effort known → the agent's effort still shows
    assert.ok(strip(render(makeData({
      model: 'Fable 5.2', agents: [run('1', 'Plan', 'claude-fable-5-2', 'high')],
    }))).endsWith('\n◐ Plan [High]'));
  });

  it('merges agents with the same type, model and effort into one ×N entry', () => {
    const same = { type: 'Explore', model: 'claude-opus-5-5', effort: 'xhigh', status: 'running' as const };
    const out = strip(render(makeData({
      agents: [
        { id: '1', ...same }, { id: '2', ...same }, { id: '3', ...same },
        { id: '4', ...same, effort: 'low' },
      ],
    })));
    assert.ok(out.endsWith('\n◐ Explore×3 [Opus 5.5·XHigh] · Explore [Opus 5.5·Low]'), out);
  });

  describe('agent line width', () => {
    const run = (id: string, type: string, model: string, effort: string) => ({ id, type, model, effort, status: 'running' as const });
    const agents = [
      run('1', 'general-purpose', 'claude-fable-5-1', 'high'),
      run('2', 'Plan', 'claude-opus-5-5', 'max'),
      run('3', 'claude-code-guide', 'claude-sonnet-5-5', 'medium'),
      run('4', 'x', 'haiku', 'low'),
    ];
    const line = (columns?: number | null) => strip(render(makeData({ agents }), columns)).split('\n')[1];
    const full = '◐ General [Fable 5.1·High] · Plan [Opus 5.5·Max] · Guide [Sonnet 5.5·Med] · X [Haiku·Low]'; // 89 columns

    it('lists every entry when the terminal is wide enough or its width is unknown', () => {
      assert.equal(line(), full);
      assert.equal(line(null), full);
      assert.equal(line(NaN), full);
      assert.equal(line(0), full);
      assert.equal(line(97), full); // 97 − 8 reserved = 89
    });

    it('folds what does not fit into +N, keeping order stable', () => {
      // 96 − 8 = 88: one column short for the last entry
      assert.equal(line(96), '◐ General [Fable 5.1·High] · Plan [Opus 5.5·Max] · Guide [Sonnet 5.5·Med] +1');
      // The third entry would overflow; the fourth would fit but stays folded
      assert.equal(line(70), '◐ General [Fable 5.1·High] · Plan [Opus 5.5·Max] +2');
      for (const columns of [60, 70, 80, 96, 97, 120]) {
        assert.ok(Array.from(line(columns)).length <= columns - 8, `fits in ${columns} columns`);
      }
    });

    it('always shows the first entry, however narrow the terminal', () => {
      assert.equal(line(10), '◐ General [Fable 5.1·High] +3');
    });

    it('lists more than three entries when they fit', () => {
      const many = Array.from({ length: 5 }, (_, i) => ({ id: String(i), type: `agent${i}`, status: 'running' as const }));
      assert.ok(strip(render(makeData({ agents: many }))).endsWith('\n◐ Agent0 · Agent1 · Agent2 · Agent3 · Agent4'));
    });
  });

  it('caps long agent types and model ids, dropping a vendor prefix', () => {
    const out = strip(render(makeData({
      agents: [{ id: '1', type: 'frontend-accessibility-reviewer', model: 'moonshotai/kimi-k2-instruct-0905-preview-x', effort: 'high', status: 'running' }],
    })));
    assert.ok(out.endsWith('\n◐ Frontend-accessibility-… [kimi-k2-instruct-0905-p…·High]'), out);
  });

  it('uses separator between segments', () => {
    const out = strip(render(makeData({ fiveHourPercent: 20 })));
    assert.ok(out.includes('│'));
  });

  it('contains ANSI color codes in raw output', () => {
    const raw = render(makeData({ contextPercent: 90 }));
    assert.match(raw, /\x1b\[38;5;211m/); // RED for 90%
  });

  it('uses green for low usage', () => {
    const raw = render(makeData({ contextPercent: 30 }));
    assert.match(raw, /\x1b\[38;5;151m/); // GREEN
  });

  it('uses yellow for medium usage', () => {
    const raw = render(makeData({ contextPercent: 60 }));
    assert.match(raw, /\x1b\[38;5;223m/); // YELLOW
  });

  it('uses peach for high usage', () => {
    const raw = render(makeData({ contextPercent: 80 }));
    assert.match(raw, /\x1b\[38;5;216m/); // PEACH
  });

  it('shows countdown in hours when resets_at is provided', () => {
    const resetsAt = Date.now() + 1.9 * 3_600_000; // 1.9h from now
    const out = strip(render(makeData({
      fiveHourPercent: 3,
      fiveHourResetsAt: resetsAt,
    })));
    assert.match(out, /5h:3% \(1\.9h\)/);
  });

  it('shows countdown in days for 7d window', () => {
    const resetsAt = Date.now() + 2.3 * 86_400_000; // 2.3d from now
    const out = strip(render(makeData({
      sevenDayPercent: 90,
      sevenDayResetsAt: resetsAt,
    })));
    assert.match(out, /7d:90% \(2\.3d\)/);
  });

  it('shows countdown in minutes when less than 1 hour', () => {
    const resetsAt = Date.now() + 47 * 60_000; // 47m from now
    const out = strip(render(makeData({
      fiveHourPercent: 80,
      fiveHourResetsAt: resetsAt,
    })));
    assert.match(out, /5h:80% \(47m\)/);
  });

  it('omits countdown when resets_at is null', () => {
    const out = strip(render(makeData({ fiveHourPercent: 25 })));
    assert.match(out, /5h:\s*25%/);
    assert.ok(!out.includes('('));
  });

  it('omits countdown when resets_at is in the past', () => {
    const resetsAt = Date.now() - 60_000; // 1m ago
    const out = strip(render(makeData({
      fiveHourPercent: 25,
      fiveHourResetsAt: resetsAt,
    })));
    assert.ok(!out.includes('('));
  });

  it('shows extra segment when provided', () => {
    const out = strip(render(makeData({ extra: '¥3.77' })));
    assert.match(out, /¥3\.77/);
  });

  it('omits extra segment when null', () => {
    const out = strip(render(makeData({ extra: null })));
    assert.ok(!out.includes('¥'));
  });

  it('shows extra segment alongside rate limits', () => {
    const out = strip(render(makeData({
      fiveHourPercent: 50,
      extra: '¥3.77',
    })));
    assert.match(out, /5h:.*50%/);
    assert.match(out, /¥3\.77/);
  });

  it('renders DeepSeek model name', () => {
    const out = strip(render(makeData({ model: 'DeepSeek V4 Pro' })));
    assert.match(out, /\[DeepSeek V4 Pro\]/);
  });

  it('shows thinking depth inside model brackets', () => {
    const out = strip(render(makeData({ thinkingDepth: 'high' })));
    assert.match(out, /\[Opus · High\]/);
  });

  it('capitalizes xhigh as XHigh', () => {
    const out = strip(render(makeData({ thinkingDepth: 'xhigh' })));
    assert.match(out, /\[Opus · XHigh\]/);
  });

  it('omits depth dot when thinkingDepth is null', () => {
    const out = strip(render(makeData()));
    assert.match(out, /\[Opus\]/);
    assert.ok(!out.includes('·'));
  });

  it('shows top-model gauge after 7d', () => {
    const out = strip(render(makeData({
      fiveHourPercent: 1,
      sevenDayPercent: 35,
      topModel: { name: 'Fable', percent: 46, resetsAt: null },
    })));
    assert.match(out, /5h:1%.*│.*7d:35%.*│.*Fable:46%/);
  });

  it('shows top-model gauge alone when 5h/7d are null', () => {
    const out = strip(render(makeData({
      topModel: { name: 'Opus', percent: 80, resetsAt: null },
    })));
    assert.match(out, /Opus:80%/);
  });

  it('suppresses top-model countdown when it matches the 7d reset', () => {
    const resetsAt = Date.now() + 2.5 * 86_400_000;
    const out = strip(render(makeData({
      sevenDayPercent: 35,
      sevenDayResetsAt: resetsAt,
      topModel: { name: 'Fable', percent: 46, resetsAt: resetsAt + 500 },
    })));
    assert.match(out, /7d:35% \(2\.5d\)/);
    assert.match(out, /Fable:46%(?! \()/);
  });

  it('shows top-model countdown when it differs from the 7d reset', () => {
    const now = Date.now();
    const out = strip(render(makeData({
      sevenDayPercent: 35,
      sevenDayResetsAt: now + 2 * 86_400_000,
      topModel: { name: 'Fable', percent: 46, resetsAt: now + 4 * 86_400_000 },
    })));
    assert.match(out, /Fable:46% \(4d\)/);
  });

  it('colors top-model gauge by usage threshold', () => {
    const raw = render(makeData({ topModel: { name: 'Fable', percent: 90, resetsAt: null } }));
    assert.match(raw, /\x1b\[38;5;211m/); // RED for 90%
  });

  it('shows em-dash when contextPercent is null (no current_usage yet)', () => {
    const out = strip(render(makeData({ contextPercent: null })));
    assert.match(out, /—%/);
    assert.ok(!out.includes('0%'));
  });

  it('null contextPercent renders an empty track, not a filled bar', () => {
    const raw = render(makeData({ contextPercent: null }));
    assert.ok(!raw.includes('█'));
  });

  it('shows workspace folder · branch', () => {
    const out = strip(render(makeData({ workspace: { name: 'cc-hud', branch: 'main', dirty: false } })));
    assert.match(out, /cc-hud · main/);
    assert.ok(!out.includes('main*'));
  });

  it('marks a dirty tree with *', () => {
    const out = strip(render(makeData({ workspace: { name: 'cc-hud', branch: 'main', dirty: true } })));
    assert.match(out, /cc-hud · main\*/);
  });

  it('shows folder alone outside a git repo', () => {
    const out = strip(render(makeData({ workspace: { name: 'notes', branch: null, dirty: false } })));
    assert.match(out, /│ notes$/);
    assert.ok(!out.includes(' · '));
  });

  it('omits workspace segment when null', () => {
    const out = strip(render(makeData({ workspace: null })));
    assert.ok(!out.includes(' · '));
  });

  // ─── v0.8.0: stale gauge / spend cap / extra windows ───

  it('prefixes a stale top-model gauge with ~', () => {
    const out = strip(render(makeData({ topModel: { name: 'Fable', percent: 46, resetsAt: null }, topModelStale: true })));
    assert.match(out, /~Fable:46%/);
  });

  it('no ~ prefix when the gauge is fresh', () => {
    const out = strip(render(makeData({ topModel: { name: 'Fable', percent: 46, resetsAt: null }, topModelStale: false })));
    assert.match(out, /│ Fable:46%/);
  });

  it('renders spend limit as $used/$limit with countdown', () => {
    const out = strip(render(makeData({
      spendLimit: { percent: 24, usedUsd: 12, limitUsd: 50, resetsAt: Date.now() + 3 * 86_400_000 },
    })));
    assert.match(out, /spend:\$12\/\$50 \(3d\)/);
  });

  it('renders spend limit as bare percent without dollar figures', () => {
    const out = strip(render(makeData({ spendLimit: { percent: 130, usedUsd: null, limitUsd: null, resetsAt: null } })));
    assert.match(out, /spend:130%/);
  });

  it('lists unknown rate windows generically', () => {
    const out = strip(render(makeData({ extraLimits: [{ label: 'one day', percent: 7, resetsAt: null }] })));
    assert.match(out, /one day:7%/);
  });

  // ─── fitting the main line to the terminal width ───

  describe('main line width', () => {
    const H = 3_600_000, D = 86_400_000;
    const rich = (): RenderData => makeData({
      model: 'Fable 5.2', modelVariant: '1M', contextPercent: 17, thinkingDepth: 'xhigh',
      fiveHourPercent: 62, fiveHourResetsAt: Date.now() + 3.1 * H,
      sevenDayPercent: 35, sevenDayResetsAt: Date.now() + 4.1 * D,
      topModel: { name: 'Fable', percent: 51, resetsAt: Date.now() + 4.1 * D },
      workspace: { name: 'cc-hud', branch: 'feature/agent-layout', dirty: true },
    });
    const main = (columns?: number | null, data = rich()) => strip(render(data, columns)).split('\n')[0];
    const FULL = '[Fable 5.2 · XHigh] █▊░░░░░░░░ 17% (1M) │ 5h:62% (3.1h) │ 7d:35% (4.1d) │ Fable:51% │ cc-hud · feature/agent-layout*'; // 116 columns

    it('draws everything when the width is unknown or sufficient', () => {
      for (const columns of [undefined, null, NaN, 0, -5, 124, 300]) assert.equal(main(columns), FULL, String(columns));
    });

    it('gives up countdowns first: 7d, then 5h', () => {
      // 8 columns are reserved, so 123 leaves 115 — one short of the full line
      assert.equal(main(123), '[Fable 5.2 · XHigh] █▊░░░░░░░░ 17% (1M) │ 5h:62% (3.1h) │ 7d:35% │ Fable:51% │ cc-hud · feature/agent-layout*');
      assert.equal(main(110), '[Fable 5.2 · XHigh] █▊░░░░░░░░ 17% (1M) │ 5h:62% │ 7d:35% │ Fable:51% │ cc-hud · feature/agent-layout*');
    });

    it('then narrows the bar, and finally leaves the bare percentage', () => {
      assert.equal(main(105), '[Fable 5.2 · XHigh] ▉░░░░ 17% (1M) │ 5h:62% │ 7d:35% │ Fable:51% │ cc-hud · feature/agent-layout*');
      assert.equal(main(104), '[Fable 5.2 · XHigh] 17% (1M) │ 5h:62% │ 7d:35% │ Fable:51% │ cc-hud · feature/agent-layout*');
      // Unknown usage keeps its em-dash, with or without the track
      const unknown = { ...rich(), contextPercent: null };
      assert.ok(main(104, unknown).startsWith('[Fable 5.2 · XHigh] ░░░░░ —% (1M) │'));
      assert.ok(main(103, unknown).startsWith('[Fable 5.2 · XHigh] —% (1M) │'));
    });

    // A color code followed straight by the reset colors nothing. The bar used
    // to leave such spans where it had no cells to draw: no bar at all on a
    // narrow terminal, nothing filled at 0 %, nothing left at 100 %.
    it('never emits a color code around nothing, at any width or percentage', () => {
      const emptySpan = /\x1b\[38;5;\d+m\x1b\[0m/;
      for (const contextPercent of [null, 0, 17, 100]) {
        const data = { ...rich(), contextPercent };
        for (const columns of [undefined, ...Array.from({ length: 124 - 40 + 1 }, (_, i) => 40 + i)]) {
          const raw = render(data, columns).split('\n')[0];
          assert.doesNotMatch(raw, emptySpan, `${contextPercent}% at ${columns} columns`);
        }
      }
      // … and the bare percentage is all that is left of a 0-cell bar
      assert.ok(render(rich(), 104).includes(']\x1b[0m \x1b[38;5;151m17%\x1b[0m'));
    });

    it('then cuts the middle of a long branch name, only as far as needed', () => {
      assert.equal(main(96), '[Fable 5.2 · XHigh] 17% (1M) │ 5h:62% │ 7d:35% │ Fable:51% │ cc-hud · feature/…t-layout*');
      assert.equal(main(91), '[Fable 5.2 · XHigh] 17% (1M) │ 5h:62% │ 7d:35% │ Fable:51% │ cc-hud · featur…ayout*');
    });

    it('then drops the (1M) variant, then the top-model gauge, then the branch', () => {
      assert.equal(main(90), '[Fable 5.2 · XHigh] 17% │ 5h:62% │ 7d:35% │ Fable:51% │ cc-hud · feature/…-layout*');
      assert.equal(main(76), '[Fable 5.2 · XHigh] 17% │ 5h:62% │ 7d:35% │ cc-hud · feature…layout*');
      assert.equal(main(60), '[Fable 5.2 · XHigh] 17% │ 5h:62% │ 7d:35% │ cc-hud');
    });

    it('takes back earlier cuts once dropping a segment has made room', () => {
      // The gauge has to go; with it gone the variant returns and the branch grows
      assert.equal(main(85), '[Fable 5.2 · XHigh] 17% (1M) │ 5h:62% │ 7d:35% │ cc-hud · feature/a…t-layout*');
      // The branch cannot fit even cut, so it goes and the gauge returns
      assert.equal(main(70), '[Fable 5.2 · XHigh] 17% │ 5h:62% │ 7d:35% │ Fable:51% │ cc-hud');
    });

    it('drops the depth and the workspace last', () => {
      assert.equal(main(50), '[Fable 5.2] 17% │ 5h:62% │ 7d:35% │ cc-hud');
      assert.equal(main(41), '[Fable 5.2] 17% │ 5h:62% │ 7d:35%');
    });

    it('never drops the model, the context percentage or the 5h / 7d / spend figures', () => {
      const data = { ...rich(), spendLimit: { percent: 24, resetsAt: Date.now() + 3 * D, usedUsd: 12, limitUsd: 50 } };
      assert.equal(main(12, data), '[Fable 5.2] 17% │ 5h:62% │ 7d:35% │ spend:$12/$50');
    });

    it('always fits when the terminal can hold the minimum', () => {
      const data = {
        ...rich(),
        spendLimit: { percent: 24, resetsAt: Date.now() + 3 * D, usedUsd: 12, limitUsd: 50 },
        extraLimits: [{ label: 'one day', percent: 7, resetsAt: Date.now() + 5 * H }],
        workspace: { name: 'a-rather-long-project-folder', branch: 'feature/agent-layout-rework', dirty: null },
        extra: '¥13.44',
      };
      const width = (line: string) => Array.from(line).length;
      const full = main(null, data);
      const minimum = width(main(1, data));
      for (let columns = minimum + 8; columns <= width(full) + 12; columns++) {
        const w = width(main(columns, data));
        assert.ok(w <= columns - 8, `${w} columns drawn in a ${columns}-column terminal`);
        // No step gives up more than the widest segment, so the line never
        // collapses far below what the terminal could show
        assert.ok(w >= Math.min(width(full), columns - 8) - 16, `only ${w} columns drawn in a ${columns}-column terminal`);
      }
      assert.equal(main(width(full) + 8, data), full);
      assert.notEqual(main(width(full) + 7, data), full);
    });

    it('drops unknown windows before the top-model gauge, and the extra segment last', () => {
      const data = { ...rich(), workspace: null, extraLimits: [{ label: 'one day', percent: 7, resetsAt: null }], extra: '¥13.44' };
      assert.equal(main(90, data), '[Fable 5.2 · XHigh] 17% (1M) │ 5h:62% │ 7d:35% │ Fable:51% │ one day:7% │ ¥13.44');
      assert.equal(main(75, data), '[Fable 5.2 · XHigh] 17% (1M) │ 5h:62% │ 7d:35% │ Fable:51% │ ¥13.44');
      assert.equal(main(62, data), '[Fable 5.2 · XHigh] 17% │ 5h:62% │ 7d:35% │ ¥13.44');
      assert.equal(main(50, data), '[Fable 5.2] 17% │ 5h:62% │ 7d:35% │ ¥13.44');
      assert.equal(main(40, data), '[Fable 5.2] 17% │ 5h:62% │ 7d:35%');
    });

    it('counts CJK characters as two columns', () => {
      const data = { ...rich(), topModel: null, workspace: { name: '状态栏插件项目', branch: 'main', dirty: false } };
      // 58 characters, but the seven wide ones make it 65 columns
      const line = '[Fable 5.2 · XHigh] 17% │ 5h:62% │ 7d:35% │ 状态栏插件项目 · main';
      assert.equal(main(73, data), line);
      assert.notEqual(main(72, data), line);
    });

    it('fits the same way with or without agents', () => {
      const agents = [{ id: '1', type: 'Explore', model: 'haiku', status: 'running' as const }];
      for (const columns of [null, 123, 96, 70, 41]) {
        assert.equal(main(columns, { ...rich(), agents }), main(columns));
      }
    });
  });

  // ─── hardening: control characters / NaN / unknown git status ───

  it('strips control characters from free-text fields so they cannot add lines', () => {
    const raw = render(makeData({
      model: 'Op\x1b[31mus',
      thinkingDepth: 'hi\ngh',
      workspace: { name: 'cc\x07-hud', branch: 'ma\rin', dirty: false },
      agents: [{ id: '1', type: 'exp\nlore', model: 'ha\x00iku', status: 'running' }],
      extra: '¥3\n.77',
      topModel: { name: 'Fa\x7fble', percent: 46, resetsAt: null },
      extraLimits: [{ label: 'one\nday', percent: 7, resetsAt: null }],
    }));
    // The only newline is the one render() puts before the agent line
    assert.equal(raw.split('\n').length, 2);
    const out = strip(raw);
    assert.ok(!/[\x00-\x1f\x7f]/.test(out.replace('\n', '')), 'no control characters survive');
    assert.match(out, /\[Op\[31mus · High\]/);
    assert.match(out, /\n◐ Explore \[Haiku\]$/);
    assert.match(out, /Fable:46%/);
    assert.match(out, /oneday:7%/);
    assert.match(out, /cc-hud · main/);
    assert.match(out, /¥3\.77/);
  });

  it('omits a rate segment whose percent is NaN', () => {
    const out = strip(render(makeData({ fiveHourPercent: NaN, sevenDayPercent: 10 })));
    assert.ok(!out.includes('5h:'));
    assert.match(out, /7d:10%/);
  });

  it('renders a NaN context percentage as —%', () => {
    const out = strip(render(makeData({ contextPercent: NaN })));
    assert.match(out, /—%/);
    assert.ok(!out.includes('NaN'));
  });

  it('marks an unknown git status with ? rather than showing a clean branch', () => {
    const out = strip(render(makeData({ workspace: { name: 'cc-hud', branch: 'main', dirty: null } })));
    assert.match(out, /cc-hud · main\?/);
  });

  it('prefixes third-party 5h / 7d labels with ~ when their cache is stale', () => {
    const out = strip(render(makeData({ fiveHourPercent: 17, sevenDayPercent: 2, quotaStale: true })));
    assert.ok(out.includes('~5h:17%') && out.includes('~7d:2%'), out);
  });
});
