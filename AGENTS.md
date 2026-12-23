# cc-hud — agent reference

Compact status bar for Claude Code and Antigravity CLI (`agy`) (one line, plus an agent line only while subagents run), plus a one-command native footer
preset for Codex CLI. This file is the machine-oriented reference: exact commands
with expected output, the runtime contract, every file, process and endpoint the
tool touches, and the invariants to keep when changing it. The human tour is
[README.md](README.md); maintainer notes (Chinese) are in [CLAUDE.md](CLAUDE.md).
Keep the three in sync when behaviour changes.

## What it renders

```
[Fable 5.1 · XHigh] █▊░░░░░░░░ 18% (1M) │ 5h:1% (4.5h) │ 7d:35% (4.1d) │ Fable:51% │ spend:$12/$50 (3d) │ cc-hud · main*
◐ General×3 · Explore×2 [Haiku 5.5·Med] · Plan [Low]
```

The second line exists only while subagents run; otherwise the output is the first line alone.

| Segment | Source | Shown when |
| --- | --- | --- |
| `[Fable 5.1 · XHigh]` | `model.id` (fallback `display_name`), `effort.level` (fallback: transcript) | always; depth only when an effort is known |
| `█▊░░░░░░░░ 18%` | `context_window.used_percentage`, else derived from `current_usage` tokens ÷ `context_window_size` | always; `—%` until Claude Code reports usage (session start, right after `/compact`) |
| `(1M)` | `[1m]` suffix in `model.id`, or `context_window_size ≥ 1_000_000` | extended-context sessions |
| `◐ General×3 · Explore×2 [Haiku 5.5·Med]` (second line) | `<transcript dir>/<session>/subagents/agent-*.meta.json` without `finished: true` (Claude Code writes one per Agent call at launch, async); fallback: a transcript-tail `Agent` tool_use with no `tool_result` (older synchronous builds). Model · effort: the agent's own `agent-*.jsonl` — newest `api-request` (`params.model`, `params.output_config.effort`; `querySource` must start with `agent`) or `assistant` line (`requestedModel` / `message.model`, `effort`; `<synthetic>` skipped) in the last 64 KB, else the first in the first 256 KB; else `meta.model` (the Agent-call alias). `meta.pickedEffortModel` is the parent's model — never used | while a subagent runs, on its own line below the main one; one `◐`, entries joined by ` · `; wordy built-in types get an alias (`general-purpose` → `General`, `claude-code-guide` → `Guide`, `web-fetch` → `Fetch`, `statusline-setup` → `Statusline`), a plugin namespace is dropped, first letter capitalized, 24-char cap; the tag lists only what differs from the session model · effort (same → no tag, same model → effort only; no model / `inherit` = session model); same label + tag merge into `×N`; as many entries as fit in `COLUMNS − 8` (100 columns when `COLUMNS` is unset), the rest fold into `+N`, the first entry always shows; an unfinished meta idle for > 15 min is ignored |
| `5h:1% (4.5h)` / `7d:35% (4.1d)` | `rate_limits.five_hour` / `seven_day` (`used_percentage`, `resets_at`); `agy` `quota` (`remaining_fraction` converted to used %, e.g. `gemini-5h` → `5h`, `gemini-weekly` → `7d`, disabled / amount-only skipped); MiniMax quota on that backend | subscription sessions (absent for API-key sessions); on `agy`, only windows the user's plan provides appear (e.g. Free / AI Plus send weekly only → `7d` without `5h`, Pro / Ultra / Team send both; verify with `/usage`); a cached MiniMax window that has reset since it was fetched is left out |
| `Fable:51%` | OAuth usage endpoint, via the detached refresher's cache | official backend with rate limits; `~` prefix = cache older than 30 min; the segment is dropped once the cached figure's reset time has passed without a newer fetch (it belongs to the previous window) |
| `spend:$12/$50 (3d)` | `rate_limits.spend_limit` | when the org sets a spend cap; bare `%` if dollar figures are absent |
| `one day:7%` | any other `rate_limits.<key>` with `used_percentage` | whenever Claude Code adds a window cc-hud has no slot for |
| `cc-hud · main*` | `workspace.current_dir` (fallback `cwd`), `worktree.branch` or `git symbolic-ref`, `git status --porcelain` | always; `*` = uncommitted tracked changes, `?` = status failed/timed out, no branch outside a repo |
| `¥13.44` | `CC_HUD_EXTRA_FILE` first line, else DeepSeek balance, else GLM balance | when one of those applies; `~` prefix (also on `5h` / `7d` from MiniMax) = cached value not refreshed for > 30 min |

Colors: Catppuccin Mocha, ANSI 256. Percent colour steps at 50 / 70 / 85.

## Install for a user (inside Claude Code)

```
/plugin marketplace add WaterTian/cc-hud
/plugin install cc-hud@cc-hud
/reload-plugins
/cc-hud:setup
```

`/cc-hud:setup` is itself an agent-executed procedure ([commands/setup.md](commands/setup.md)):
it copies `scripts/launcher.cjs` to `<cfg>/bin/cc-hud-launcher.cjs` and sets
`statusLine.command` to `node "<cfg>/bin/cc-hud-launcher.cjs"` in `<cfg>/settings.json`
(`cfg` = `$CLAUDE_CONFIG_DIR` or `~/.claude`). It is idempotent and merges into
existing settings. The launcher resolves the newest marketplace-installed cc-hud on
every tick, so upgrades never need a re-setup.

**Verify** (works in any shell; `<cfg>` expanded, refresh spawning disabled):

```bash
echo '{"model":{"id":"claude-fable-5-1"},"context_window":{"used_percentage":13}}' \
  | CC_HUD_NO_REFRESH=1 node "<cfg>/bin/cc-hud-launcher.cjs" | sed 's/\x1b\[[0-9;]*m//g'
```

| Output | Meaning |
| --- | --- |
| `[Fable 5.1] █▎░░░░░░░░ 13%` | installed and wired |
| `[cc-hud] plugin not found — run /cc-hud:setup` | no marketplace install in `<cfg>/plugins/installed_plugins.json` — do the `/plugin` steps first |
| empty | `node` not on `PATH` for the status-line shell, or the launcher file is missing |

**Upgrade**: `/plugin marketplace update cc-hud` then `/reload-plugins`. There is no
`/plugin update` slash command; from a terminal use `claude plugin update cc-hud@cc-hud`.

**Uninstall**: remove the `statusLine` key from `<cfg>/settings.json`, delete
`<cfg>/bin/cc-hud-launcher.cjs`, run `claude plugin uninstall cc-hud@cc-hud`, and
optionally `rm -rf ~/.cache/cc-hud`.

**Without the marketplace**: `npm i -g cc-hud` (or a source checkout + `npm run build`)
and point `statusLine.command` at `node "<absolute path>/dist/index.js"`; `/cc-hud:setup`
leaves such a command untouched.

**Antigravity CLI (`agy`)** and **Codex CLI** use different install paths and config files —
`cc-hud setup|check|restore agy` manages `~/.gemini/antigravity-cli/settings.json`, and
Codex is documented under [Codex native footer](#codex-native-footer) below.

## Runtime contract

The stdin contract below applies to `dist/index.js` (Claude) and to the npm
entry `dist/cli.js` with no arguments. Explicit CLI commands have ordinary
command output and nonzero exit codes on failure.

- **Input**: Claude Code's statusline JSON on stdin ([schema](https://code.claude.com/docs/en/statusline)).
  Fields read are typed in [src/types.ts](src/types.ts) (`StdinData`); everything else
  is ignored. Empty, malformed or non-object stdin renders the bare `[Claude]` line.
- **Output**: one write to stdout, ANSI-256 coloured, then exit 0 — always, including
  on internal errors (the fallback line) and at the hard timeout (the stdin-only line: model,
  context, limits, no collector segments). It is one line, or two while subagents run (the
  agent line; Claude Code shows each stdout line as a status-bar row). Nothing else may add a line.
- **Width**: with `COLUMNS` set, the main line is fitted to `COLUMNS − 8` (`fitMainLine` in
  `src/render.ts`); on `agy`, when `COLUMNS` is unset and `terminal_width` is present in stdin,
  it fits to `terminal_width − 4`. Shrink steps are applied in order until it fits — countdowns of the top-model /
  spend / unknown windows, 7d countdown, 5h countdown, bar 10 → 5 cells, bar → bare percentage,
  branch name cut in the middle (≥ 12 chars), folder name likewise, `(1M)`, unknown windows,
  top-model gauge, branch, depth, workspace, extra — then every earlier step that is not needed
  after all is taken back, most valuable first, and a name that stays cut grows into the room left.
  Never dropped: model, context percentage, 5h / 7d / spend figures; a terminal too narrow even for
  those gets that minimum and Claude Code truncates it. Widths count CJK / emoji as two columns.
  Without `COLUMNS` nothing is shortened.
- **Timing**: ~30 ms typical. Hard exit at 2 s (`setTimeout(...).unref()` in `src/index.ts`);
  git calls 1500 ms each by default (the two run concurrently; `CC_HUD_GIT_TIMEOUT_MS` changes it,
  100–1900); inline third-party fetches 1.2 s. A slow source only drops its own segment.
- **No persistent state** in the process; one fresh process per tick.

## Files, processes, network

| Kind | What | When |
| --- | --- | --- |
| reads | `<transcript_path>` — last 64 KB only; `<transcript_path minus .jsonl>/subagents/*.meta.json` (a few hundred bytes each) plus, for unfinished ones, a `stat` and the last 64 KB of the matching `.jsonl` (first 256 KB only when the tail holds no model record) | every tick |
| reads | `<cfg>/plugins/installed_plugins.json` | every tick (launcher) |
| reads | `~/.gemini/antigravity-cli/settings.json` | `cc-hud setup\|check\|restore agy` only |
| reads | `<cfg>/.credentials.json`, or macOS Keychain item `Claude Code-credentials` | refresher only; token used for one GET, never stored or refreshed |
| reads | `~/.config/cc-hud/config.json` `{ "proxy": "http://…" }` | refresher, when no proxy env var is set |
| reads | `$CC_HUD_EXTRA_FILE` first line | every tick, when set |
| writes | `~/.cache/cc-hud/claude-plan.json`, `ds-balance.json`, `glm-balance.json`, `mmx-quota.json` (`{ payload, ts, okTs, failTs?, … }`, atomic tmp + rename) | on refresh / cache miss / failed inline fetch (records `failTs`) |
| writes | `<cfg>/bin/cc-hud-launcher.cjs`, `statusLine` in `<cfg>/settings.json` | `/cc-hud:setup` only |
| writes | `~/.gemini/antigravity-cli/settings.json` (`statusLine` only), `cc-hud-agy.json` (backup, mode 600) | `cc-hud setup\|restore agy` only — never during a statusline tick |
| writes | `$CODEX_HOME/config.toml` — only `tui.status_line` (setup / restore) and `tui.theme` + `tui.status_line_use_colors` (theme / restore-theme), through Codex's config API; `$CODEX_HOME/cc-hud-native.json`, `cc-hud-theme.json`, `themes/cc-hud.tmTheme` | `cc-hud <action> codex` only — never during a statusline tick |
| spawns | `git symbolic-ref`, `git --no-optional-locks status --porcelain` | every tick with a `current_dir` |
| spawns | `node dist/refresh.js claude` (detached, 15 s budget; each transport gets 6 s) | official backend, gauge cache > 5 min old, at most once per 30 s |
| spawns | `curl --config -` (token via stdin, never argv); `security find-generic-password` on macOS | refresher only |
| spawns | `codex --version`, then one `codex app-server --stdio` (terminated when the command ends) | `cc-hud <action> codex` only |
| network | `GET https://api.anthropic.com/api/oauth/usage` (Bearer OAuth) | refresher only — **never inside a tick** |
| network | `GET api.deepseek.com/user/balance` · `open.bigmodel.cn` / `api.z.ai` `/api/biz/account/query-customer-account-report` · `api.minimaxi.com` / `api.minimax.io` `/v1/token_plan/remains` (Bearer `ANTHROPIC_AUTH_TOKEN`) | third-party backends, inline on a cache miss (≤ once per 5 min; after a failure ≤ once per 30 s) |

Turn off all network on the official backend with `CC_HUD_NO_REFRESH=1`. Third-party
collectors have no switch; they only run when `ANTHROPIC_BASE_URL` matches their host.

## Environment variables

| Variable | Effect |
| --- | --- |
| `CLAUDE_CONFIG_DIR` | Claude Code's config dir (default `~/.claude`): credentials, `installed_plugins.json`, launcher location |
| `CC_HUD_NO_REFRESH=1` | Never spawn the refresher (no network at all on the official backend) |
| `COLUMNS` | Terminal width, set by Claude Code for the statusline command. Both lines are fitted to `COLUMNS − 8` (4 for Claude Code's side spacing, 4 for the `padding: 2` setup writes): the main line through the shrink order under [Runtime contract](#runtime-contract), the agent line by folding entries into `+N`. Unset / not a positive integer → main line in full, agent line up to 100 columns |
| `CC_HUD_EXTRA_FILE=<path>` | Show the file's first line as the extra segment (beats DeepSeek / GLM) |
| `CC_HUD_GIT_TIMEOUT_MS=<ms>` | Budget for each of the two git calls (default `1500`). A positive integer, clamped to 100–1900 so it ends before the 2 s hard exit; unset / empty / not a plain integer / ≤ 0 → the default. Raise it when the branch goes missing or the marker is `?` on a machine where git is slow (one call measured 0.7–1.3 s on Windows); lower it to give up on git sooner |
| `CC_HUD_CURL=<path>` | curl binary for proxied requests and the WAF fallback (default `curl`) |
| `HTTPS_PROXY` / `https_proxy` / `ALL_PROXY` / `all_proxy` | Refresher goes through curl only (native `fetch` ignores proxies, so it is skipped rather than leak the token) |
| `ANTHROPIC_BASE_URL` | Read-only: selects the backend by substring — `api.anthropic.com` / unset → official; `deepseek`; `bigmodel.cn` / `api.z.ai`; `minimax` (`minimaxi.com` → CN endpoint) |
| `ANTHROPIC_AUTH_TOKEN` | Read-only: bearer for the third-party balance / quota endpoints |
| `CODEX_HOME` | Codex's config dir (default `~/.codex`) for the `cc-hud … codex` commands: `config.toml`, backups, theme file |
| `CC_HUD_CODEX=<path>` | Codex executable for those commands (or npm's `bin/codex.js`) when `codex` isn't on `PATH` |
| `CC_HUD_CODEX_LIVE_TEST=1` | Test-only: `npm test` also runs a real Codex config round-trip in an isolated `CODEX_HOME` |

Boolean switches: `""`, `0`, `false` mean off; anything else means on (`src/env.ts`).

## Repository map

| Path | Role |
| --- | --- |
| `src/index.ts` | Entry: stdin → collectors in parallel → `render()` → single stdout write; fallback line on any error |
| `src/stdin.ts` | stdin JSON → `StdinData` (`{}` unless a plain object) |
| `src/types.ts` | `StdinData` (fields read), `RenderData` (what the renderer needs) |
| `src/render.ts` | Pure renderer: `RenderData` → one coloured line; strips control chars from free text; accepts optional `reserved` side columns (8 for Claude Code, 4 for `agy`) |
| `src/model.ts` | Model id → display name + `(1M)` variant (`claude-opus-4-7[1m]` → `Opus 4.7`, `1M`) |
| `src/transcript.ts` | Transcript tail → latest main-chain effort; running subagents from the `subagents/*.meta.json` sidecar (plus synchronous `Agent` calls still awaiting a result), each with the model · effort from its own `agent-*.jsonl` |
| `src/git.ts` | Folder · branch · dirty marker; two concurrent git calls, 1500 ms each by default (`gitTimeoutMs()` reads `CC_HUD_GIT_TIMEOUT_MS` per call) |
| `src/claude.ts` | Top-model weekly gauge: tick reads cache; `refreshClaudePlan()` does the OAuth GET (refresher); a figure from a window that has since reset (`cache.outlived`) is not shown |
| `src/refresh.ts` | Detached refresher entry: `node refresh.js claude`, 15 s budget (above Keychain 1.5 s + fetch 6 s + curl 6.5 s) |
| `src/cache.ts` | `~/.cache/cc-hud/<name>.json`; `serveCache` (detached discipline) and `cachedInline` (inline discipline: 30 s retry cooldown after a failure, `stale` flag after 30 min); both return `okTs`, the time the payload was actually fetched; `outlived(resetsAt, okTs)` — reset passed and the figure predates it — is how `claude.ts` and `mmx.ts` drop a previous window's figure; atomic writes |
| `src/http.ts` | `fetchJson` (refresher, 6 s per transport — a local proxy can take over 2 s for the TLS handshake alone: proxy → curl only, else fetch then curl on transport failure / 403) and `fetchJsonNative` (collectors, 1.2 s) |
| `src/balance.ts` / `glm.ts` / `mmx.ts` | DeepSeek / GLM / MiniMax: backend detection + response parsing on top of `cachedInline` |
| `src/env.ts` | `envFlag()` boolean switch parsing |
| `src/cli.ts` | npm `cc-hud` bin: no args → renderer (help on a TTY); `<action> agy` → Antigravity CLI commands; `<action> codex` → Codex commands; `--help` / `--version` |
| `src/agy.ts` | `setup` / `check` / `restore` of `statusLine` in `~/.gemini/antigravity-cli/settings.json` (no `padding`, backup `cc-hud-agy.json`, mode 600) |
| `src/codex-rpc.ts` | One temporary `codex app-server --stdio`: version gate, JSON-RPC, `readUserLayer` / `writeUserLayer`, 10 s deadline, kill on exit |
| `src/codex.ts` | `setup` / `check` / `restore` of `tui.status_line`, single-field backup `cc-hud-native.json` |
| `src/codex-theme.ts`, `assets/cc-hud.tmTheme` | Optional theme: `tui.theme` + `tui.status_line_use_colors`, theme file install with hash-tracked refresh, separate backup / restore |
| `scripts/launcher.cjs` | Stable-path launcher copied by setup; resolves the newest installed cc-hud each tick |
| `scripts/test.cjs` | `npm test` runner: enumerates `tests/*.test.{ts,cjs}` explicitly and enables type stripping |
| `commands/setup.md` | The `/cc-hud:setup` procedure (executed by Claude) |
| `.claude-plugin/plugin.json`, `marketplace.json` | Claude Code plugin + marketplace manifests (version bumped together with `package.json` and the root `plugin.json`) |
| `plugin.json`, `skills/codex-setup/` | Codex plugin manifest and onboarding skill (Claude Code also loads the skill; its description defers to `/cc-hud:setup`); the existing marketplace repo serves both |
| `dist/` | Compiled output — **committed**; CI fails if it drifts from `src/` |
| `tests/` | `node:test` unit + end-to-end tests (`tests/index.test.ts` runs the real `dist/index.js`, `tests/agy.test.ts` covers `agy` setup / check / restore) |
| `.github/workflows/ci.yml` | ubuntu / windows / macos × Node 22 / 24 suite, dist-sync check, Node 18 / 20 runtime smoke (both entries + `--help`) |
| `.github/ISSUE_TEMPLATE/` | Issue forms (`bug_report.yml`, `feature_request.yml`) and `config.yml`, which sends security reports to the private advisory form |
| `CONTRIBUTING.md`, `SECURITY.md` | Contributor guide (issue first for a new segment / backend / network call / dependency; links to the invariants below) and security policy (what is sensitive, private vulnerability reporting). Both link to headings in this file — keep `Invariants`, `Files, processes, network`, `Development`, `Codex native footer` and `Install for a user` named as they are, or update the links |
| `preview.html`, `cc-hud-preview.{svg,png}` | README hero image (animated SVG, PNG fallback). The image carries no version number, so a release does not need a re-render; bump the `?v=` cache param in README when it does change. The PNG is a still of the SVG at t = 4.8 s, 1800×700 (headless Chrome at device scale 2 on a 900×350 page with the SVG inlined and its animations paused). `preview.html` is an older design, not the PNG's source |

## Development

```bash
npm install
npm test             # tsc build + node:test via scripts/test.cjs (the .ts tests need Node ≥ 22.6; dist/ itself runs on ≥ 18)
npm run test:stdin   # build + render one sample line
```

Render any payload without touching caches or the network:

```bash
echo '{"model":{"id":"claude-opus-4-7[1m]"},"effort":{"level":"max"},"context_window":{"used_percentage":42}}' \
  | CC_HUD_NO_REFRESH=1 node dist/index.js | sed 's/\x1b\[[0-9;]*m//g'
# [Opus 4.7 · Max] ████▎░░░░░ 42% (1M)
```

Exercise the refresher and inspect its cache: `node dist/refresh.js claude && cat ~/.cache/cc-hud/claude-plan.json`.

Timing-sensitive tests: a fixture script written during a test must be executed once before the timed
run (`tests/index.test.ts` and `tests/git.test.ts` warm their fake `git` with `--warm`). macOS vets a new
executable on its first exec — about 125 ms idle, over 1 s under load (measured 2026-12) — and that time
comes out of the git budget (1500 ms by default): an unwarmed "hanging" script can be killed before it
installs its `trap`, and an unwarmed slow one (`sleep 0.9` in `tests/git.test.ts`) can time out when it
should have answered. Tests that need a cut-off set `CC_HUD_GIT_TIMEOUT_MS` rather than wait out the
default. To check a test for load sensitivity, run four `node scripts/test.cjs` at once; two at once
does not show it.

Release: bump the version in `package.json`, `.claude-plugin/plugin.json`,
`.claude-plugin/marketplace.json`, and root `plugin.json`; `npm test`; commit (title ends with `(vX.Y.Z)`);
tag `vX.Y.Z`; push branch + tag; `gh release create`; `npm publish` (package `cc-hud`). Then check that
`https://registry.npmjs.org/-/package/cc-hud/dist-tags` shows the new `latest` and that `dist.shasum` under
`/cc-hud/<version>` matches the publish log. For a few minutes after publishing, an old `latest` or a 404 on
the version page is registry lag, not a failure — do not publish again.

## Codex native footer

Requires Codex CLI ≥ 0.166.0 (checked with `codex --version`; `CC_HUD_CODEX`
overrides the executable, npm's `bin/codex.js` is accepted). Install:
`codex plugin marketplace add WaterTian/cc-hud` → `codex plugin add cc-hud@cc-hud`
→ new session → run the plugin's setup skill. Update: `codex plugin marketplace
upgrade cc-hud` (installed plugin files refresh too).

Commands — `node dist/cli.js <action> codex` from the plugin dir or a checkout,
or the npm `cc-hud` bin: `setup`, `check` (exit 0 = active), `restore`, `theme`,
`restore-theme`; also `--help` / `--version`. Errors go to stderr with exit 1.
A failed command can leave a backup, an installed asset, or a saved user-layer
value (for example, when another layer overrides it); changes are not rolled
back automatically. With no arguments the bin is the Claude renderer when
stdin is a pipe and prints help on a TTY.

| Command | Reads / writes | Behaviour |
| --- | --- | --- |
| `setup codex` | `tui.status_line` in the user `config.toml`: `config/read` → `config/batchWrite` (`expectedVersion` guard) → re-read | Preset `model-with-reasoning`, `context-used`, `five-hour-limit`, `weekly-limit`, `project-name`, `git-branch`. Idempotent. Writes `$CODEX_HOME/cc-hud-native.json` `{ schema, previous, applied }` (mode 600) only when it first takes the field over; refreshes `applied` when a release changed the preset. A footer edited since, or overridden by another config layer, is reported — never overwritten. On success, explains that limit colors come from the active theme, independent of remaining quota. |
| `check codex` | read only | "Configured" iff both the user layer and the effective config equal the preset; then prints the same color note. No Codex spawn when `$CODEX_HOME` does not exist. |
| `restore codex` | writes `previous` back (JSON null removes a key that was absent), deletes the backup | Treats the current preset or the one previously applied as "ours"; anything else is a user edit and is left alone. |
| `theme codex` | `tui.theme = "cc-hud"`, `tui.status_line_use_colors = true`; installs `assets/cc-hud.tmTheme` → `$CODEX_HOME/themes/cc-hud.tmTheme` | Backup `$CODEX_HOME/cc-hud-theme.json` `{ schema, theme, colors, asset }`, even when the settings already match; `asset` is the sha256 of the file installed, so a newer release replaces a file cc-hud wrote but refuses a user-edited one (the message names the path to delete). The legacy theme name `cc-hud-mocha` counts as ours. Run again after upgrading to refresh an unedited installed theme file. Limits use a fixed neutral teal accent; the theme also changes syntax highlighting. |
| `restore-theme codex` | writes the saved theme / colors back, deletes the backup, keeps the theme file | |

Process model: one temporary `codex app-server --stdio` per command (cwd and
`CODEX_HOME` = the config dir), JSON-RPC over stdio: `initialize` → requests →
SIGTERM, SIGKILL after 500 ms; 10 s overall deadline. Server notifications and
server-initiated requests are ignored; server error bodies are never printed
(they can carry private config values). No thread, model, account or usage
requests. Normal Codex sessions run with no cc-hud process, hook, MCP or `-c`
flag.

Semantics: Codex's limit percentages are *remaining*, the Claude HUD's are
*used*. Codex maps 5h / weekly fields to its `Limit` theme accent
(`constant.language`, fallback `storage.type`), independent of the numeric
value; the user's original theme can make `93% left` red. The bundled theme
splits `constant.numeric` (green) from the limit scopes (neutral teal). It does
not add usage thresholds: `1% left` and `93% left` share the same color.
Codex controls separators and colors, has no progress bar, and during
`/compact` can briefly show 0% used.

Tests: `tests/codex.test.ts` drives the CLI against
`tests/fixtures/fake-codex.cjs`, a stand-in app-server with hang / race /
write-error / version switches. `CC_HUD_CODEX_LIVE_TEST=1 npm test` adds a real
round-trip against an isolated `CODEX_HOME` with an offline provider (no auth
or model requests); it needs a local Codex ≥ 0.166.0.

## Invariants — keep these when changing code

1. **One stdout write per tick** — go through `emit()` in `src/index.ts`; never `console.log` elsewhere. The hard timeout and the catch-all both emit the stdin-only line, never nothing.
2. **No network inside a tick on the official backend** — `src/claude.ts` reads the cache; fetching belongs in `refreshClaudePlan()`. Inline collectors keep `INLINE_TIMEOUT_MS` (1.2 s) so the 2 s hard exit is never reached.
3. **Unknown is not zero** — missing usage renders `—%`, a failed `git status` renders `?`, a stale gauge / balance / quota gets `~`, a gauge or quota figure from a window that has since reset is dropped (not shown with `~`), a finished agent is gone and a dead one times out. Never collapse a failure into a reassuring value.
4. **Every IO in try/catch**, degrading to a shorter line. The process must exit 0 with a line even when everything fails.
5. **Free text is untrusted** — anything from stdin, the transcript, git or an API passes through `clean()` in `src/render.ts`.
6. **Zero dependencies, Node ≥ 18 at runtime** — Node built-ins only; no Node 22-only APIs in `src/`.
7. **The main line is the same with or without agents** — agents only ever add the second line; they never take width from, or reorder, the first.
8. **Shortening is driven by the reported width only** — `COLUMNS`, or on `agy` stdin `terminal_width` when `COLUMNS` is unset; without either the line is drawn in full. New segments need a place in `SHRINK` (`src/render.ts`); the model, the context percentage and the 5h / 7d / spend figures have none on purpose.
9. **`dist/` is committed** — run `npm test` (which builds) and commit `dist/` with the source change.
10. **Secrets stay out of argv and logs** — curl gets its config on stdin; tokens are never written to the cache.
11. **Codex config is written only by the explicit `codex` commands** — three `tui.*` keys through `config/batchWrite` with `expectedVersion`, never by editing TOML text, never from a statusline tick. Every write is re-read and verified; every "ours vs. user-edited" decision errs on the side of leaving the user's value alone.
12. **A fixed quota color is not a health signal** — native Codex colors limits by theme scope, not remaining percentage. Keep the bundled limit accent neutral, describe the limitation in setup/check, and leave theme selection optional because it also changes syntax highlighting.
13. **No lockfile in the repo** — the repo root is the plugin root, and when a plugin ships `package-lock.json`, `npm-shrinkwrap.json` or `bun.lock(b)`, Claude Code runs `npm ci --ignore-scripts` (devDependencies included, no `--omit=dev`; seen in Claude Code 2.1.330) into its plugin cache on every install and update — ~26 MB of TypeScript per user per version. Lockfiles are git-ignored; pin devDependencies to exact versions in `package.json` instead, and CI uses `npm install`. Adding a runtime dependency would break invariant 6 anyway.
14. **agy-only stdin fields stay behind `isAntigravity()`** — `quota`, `subagents`, `terminal_width`, `vcs` and `model.effort` are read only when `product` starts with `antigravity` (`src/index.ts`); never infer agy from the shape of a payload. A Claude Code payload that grows a field of the same name must keep the Claude path (transcript effort and agents, git, `rate_limits`, `COLUMNS`) — `tests/index.test.ts` "ignores agy-only fields on a Claude Code payload" pins this.
