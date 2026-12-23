<!--
  cc-hud — Claude Code statusline plugin + Codex CLI native footer preset
  Shows: model name, thinking depth (reasoning effort), context window usage (progress bar), active subagents, rate limits (5h/7d/spend cap) with reset countdown, top-model weekly gauge (Opus/Fable), workspace folder · branch, third-party balance/quota
  Pure Node.js, zero dependencies, crash-free on Windows (no Bun)

  ## Auto-install (for Claude Code AI agents)
  Step 1: /plugin marketplace add WaterTian/cc-hud
  Step 2: /plugin install cc-hud@cc-hud
  Step 3: /reload-plugins
  Step 4: /cc-hud:setup  (idempotent; v0.5.0+ installs a launcher so future upgrades only need /plugin marketplace update cc-hud + /reload-plugins, no re-setup)
  Agent reference: AGENTS.md — verification command, runtime contract, every file / process / endpoint touched, env vars, debug recipes
  Codex CLI: codex plugin marketplace add WaterTian/cc-hud → codex plugin add cc-hud@cc-hud → new session → run the cc-hud setup skill  (or: npm i -g cc-hud && cc-hud setup codex)

  Keywords: claude-code codex codex-cli codex-plugin plugin statusline status-bar hud monitoring context-window rate-limit reset-countdown agents windows crash-free zero-dependency catppuccin deepseek minimax glm thinking-depth reasoning-effort effort-level fable opus-limit top-model weekly-gauge
-->

<p align="center">
  <picture>
    <source srcset="https://raw.githubusercontent.com/WaterTian/cc-hud/main/cc-hud-preview.svg?v=0.15.1" type="image/svg+xml" />
    <img src="https://raw.githubusercontent.com/WaterTian/cc-hud/main/cc-hud-preview.png?v=0.15.1" alt="cc-hud preview — model, thinking depth, context bar, rate limits, top-model gauge, workspace, balance, and the agent line shown while subagents run" width="900" />
  </picture>
</p>

<h1 align="center">CC-HUD</h1>

<p align="center">
  <strong>A compact statusline plugin for <a href="https://claude.ai/claude-code">Claude Code</a> — and a one-command native footer preset for <a href="https://github.com/openai/codex">Codex CLI</a></strong><br/>
  <sub>Crash-free, zero-dependency status bar — model · thinking depth · context · agents · rate limits · top-model gauge · folder · branch</sub>
</p>

<p align="center">
  <code>Model · Depth</code> &nbsp;&rarr;&nbsp; <code>Context</code> &nbsp;&rarr;&nbsp; <code>Rate Limits</code> &nbsp;&rarr;&nbsp; <code>Top Model</code> &nbsp;&rarr;&nbsp; <code>Workspace</code> &nbsp;&rarr;&nbsp; <code>Agents (own line)</code>
  <br/>
  <sub>everything you need, nothing you don't.</sub>
</p>

<p align="center">
  <a href="https://github.com/WaterTian/cc-hud/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/WaterTian/cc-hud/ci.yml?branch=main&style=flat-square&label=CI" alt="CI" /></a>
  &nbsp;
  <a href="https://www.npmjs.com/package/cc-hud"><img src="https://img.shields.io/npm/v/cc-hud?style=flat-square&color=cb3837&label=npm" alt="npm" /></a>
  &nbsp;
  <a href="#install"><img src="https://img.shields.io/badge/install-4_commands-blueviolet?style=flat-square" alt="install" /></a>
  &nbsp;
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen?style=flat-square" alt="zero deps" />
  &nbsp;
  <img src="https://img.shields.io/badge/node-%3E%3D18-blue?style=flat-square" alt="node >= 18" />
  &nbsp;
  <img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT" />
</p>

<br/>

## Why CC-HUD?

**What you get.** A status bar that asks as little of Claude Code as it can — pure Node.js, zero deps, stateless per call, ~30ms render, 2s hard timeout, one compact line (a second one only while subagents run).

**Where it came from.** CC-HUD began as a workaround. On **Windows**, Claude Code's native installer — which embeds [Bun](https://bun.sh) — kept crashing with `pas panic: deallocation did fail`, and the report tied it to statusline plugins that run **on every tick** ([anthropics/claude-code#42998](https://github.com/anthropics/claude-code/issues/42998)). One cause of that panic was later traced to a garbage-collector bug in Bun and fixed in Bun 1.4.0 ([oven-sh/bun#31409](https://github.com/oven-sh/bun/issues/31409)); whether it was the only cause is not established. As of December 2026 we found no newer report of the `pas panic` itself, but other Bun crashes in Claude Code on Windows are still being reported ([#21875](https://github.com/anthropics/claude-code/issues/21875), [#103732](https://github.com/anthropics/claude-code/issues/103732)). A statusline cannot fix those; it can only stay small, which CC-HUD still does.

> [!TIP]
> **Windows users:** this README used to recommend switching to the npm install, because the npm build ran on your system Node.js instead of Bun. That stopped being true in Claude Code 2.1.113 — the npm package now launches the same native binary, so `npm i -g @anthropic-ai/claude-code` no longer changes the runtime. If Claude Code itself crashes, check what you are running and update; fixes to the embedded Bun arrive with Claude Code updates:
>
> ```powershell
> claude doctor   # check which version and install you're on
> claude update   # get the latest build
> ```
>
> **Windows 用户：** 本文档以前建议改用 npm 安装，因为当时 npm 版跑在系统 Node.js 上、不经过 Bun。从 Claude Code 2.1.113 起这已不成立：npm 包启动的也是同一个原生二进制，`npm i -g @anthropic-ai/claude-code` 不再改变运行时。Claude Code 本身崩溃时，用上面两条命令确认版本和安装类型并更新——内嵌 Bun 的修复随 Claude Code 更新发布。

> [!NOTE]
> **Also by WaterTian: [SintBot](https://github.com/sintlab/sintbot).** A self-hosted daemon that runs Claude Code (or Codex) headless on your own machine, so your team can hand it work from a Slack, Feishu or WeCom group. Each group gets its own project, model and permissions, and progress streams back to the chat. PolyForm Shield · `npm i -g sintbot` · [sintbot.com](https://sintbot.com/?utm_source=cc-hud-readme)
>
> **同作者项目：[SintBot](https://github.com/sintlab/sintbot/blob/main/README.zh-CN.md)。** 自托管的守护进程，在你自己的电脑上无头运行 Claude Code 或 Codex，团队在 Slack、飞书或企业微信群里给它派活；每个群各有项目、模型和权限，进度实时回到群里。PolyForm Shield · `npm i -g sintbot` · [sintbot.com](https://sintbot.com/zh/?utm_source=cc-hud-readme)

<br/>

## Features

<table>
<tr>
  <td align="center" width="14%"><h3>█▌</h3><b>Context Bar</b><br/><sub>1/8-precision blocks<br/>80-level granularity</sub></td>
  <td align="center" width="17%"><h3>★</h3><b>Depth & Top Model</b><br/><sub>Thinking-depth badge<br/>Opus/Fable weekly gauge</sub></td>
  <td align="center" width="17%"><h3>◐</h3><b>Agents</b><br/><sub>Own line while they run<br/>type · model · depth</sub></td>
  <td align="center" width="17%"><h3>%</h3><b>Rate Limits</b><br/><sub>5h / 7d / spend cap<br/>+ reset countdown</sub></td>
  <td align="center" width="17%"><h3>⎇</h3><b>Workspace</b><br/><sub>folder · branch*<br/>+ dirty marker</sub></td>
  <td align="center" width="17%"><h3>◧</h3><b>Color</b><br/><sub><a href="https://github.com/catppuccin/catppuccin">Catppuccin Mocha</a><br/>dual-tone gradient</sub></td>
  <td align="center" width="14%"><h3>0</h3><b>Dependencies</b><br/><sub>Zero. Node.js<br/>built-ins only</sub></td>
</tr>
</table>

<br/>

## Install

Inside Claude Code:

```
/plugin marketplace add WaterTian/cc-hud
/plugin install cc-hud@cc-hud
/reload-plugins
/cc-hud:setup        # idempotent; safe to re-run
```

**Done** — no restart needed; `/reload-plugins` hot-loads the HUD.

Installing on someone's behalf as an AI agent, or wiring cc-hud into another tool? [AGENTS.md](AGENTS.md) has the exact steps, a one-line verification command, and the full runtime contract (stdin fields read, files and endpoints touched, timing budgets).

> [!NOTE]
> `/cc-hud:setup` installs a tiny launcher at `~/.claude/bin/cc-hud-launcher.cjs` (under `$CLAUDE_CONFIG_DIR/bin/` when that variable is set) and points `statusLine.command` at it — quoted, forward slashes, so a Windows path or a home directory with a space survives the shell. It is **idempotent** — re-running migrates old version-pinned paths and skips when already current. If `statusLine` is managed by [`cc-bot`](https://github.com/WaterTian/cc-bot)'s shim, setup detects this and leaves it alone (the shim already wraps cc-hud transparently).

### Upgrade

```
/plugin marketplace update cc-hud      # opens the plugin panel and refreshes the marketplace — plugins installed from it are updated too
/reload-plugins                        # load the new version into the running session
```

> [!NOTE]
> There is **no** `/plugin update …` slash command (an unknown word after `/plugin` just opens the panel). If the **Installed** tab still shows the old version, select cc-hud there and choose **Update now**, or run `claude plugin update cc-hud@cc-hud` in a terminal and restart Claude Code. Third-party marketplaces do **not** auto-update by default; turn it on in `/plugin` → **Marketplaces** → *Enable auto-update* (or `extraKnownMarketplaces.cc-hud.autoUpdate: true` in `~/.claude/settings.json`) and Claude Code fetches new versions shortly after the first message of a session, then prompts `Run /reload-plugins to apply`.

> [!NOTE]
> The launcher resolves the currently installed cc-hud version on each tick, so upgrades need **no re-setup**. Upgrading from **≤0.4.x**? Re-run `/cc-hud:setup` **once** — it auto-detects the old version-pinned path and migrates it to the launcher.

<details>
<summary><b>Via npm</b></summary>
<br/>

The package is published as **`cc-hud`** (`@watertian/cc-hud` is deprecated; if you installed it, `npm rm -g @watertian/cc-hud` and update the path below):

```bash
npm i -g cc-hud
npm root -g          # prints npm's global node_modules, e.g. /usr/local/lib/node_modules
```

Point `statusLine.command` at the installed entry by **absolute path** (the status-line shell may not have npm's global `bin` on `PATH`, so `cc-hud` / `npx` are not reliable there):

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"/usr/local/lib/node_modules/cc-hud/dist/index.js\"",
    "padding": 2
  }
}
```

Upgrade with `npm i -g cc-hud@latest`; the path stays valid.

</details>

<details>
<summary><b>From source</b></summary>
<br/>

```bash
git clone https://github.com/WaterTian/cc-hud.git
cd cc-hud && npm install && npm run build
```

Add to `~/.claude/settings.json`:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"/absolute/path/to/cc-hud/dist/index.js\"",
    "padding": 2
  }
}
```

`/cc-hud:setup` leaves a from-source command like this untouched (it only migrates version-pinned paths under `~/.claude/plugins/cache/`) — the launcher resolves marketplace installs, not checkouts.

</details>

<br/>

## Antigravity CLI (`agy`)

cc-hud reads Antigravity CLI's `statusLine` JSON directly — `model.effort`, `quota` buckets (`remaining_fraction` converted to used percentage, e.g. `gemini-5h` → `5h`, `gemini-weekly` → `7d`, disabled or amount-only buckets skipped), running `subagents`, and `terminal_width` (reserving 4 side columns instead of Claude Code's 8). These fields are read only when `product` is `antigravity`, which also skips Claude transcript scanning and `ANTHROPIC_*` collectors; a Claude Code payload is never treated as `agy`, even if it carries a field of the same name.

Via npm (`npm i -g cc-hud`) or a checkout (`node dist/cli.js …`):

```bash
cc-hud setup agy            # set statusLine in ~/.gemini/antigravity-cli/settings.json
cc-hud check agy            # exit 0 when active
cc-hud restore agy          # put your previous statusLine back
```

- Only `statusLine` is modified (with no `padding`, because `agy` treats `padding` as blank lines above the status bar); all other keys in `settings.json` are preserved.
- The previous value is saved in `~/.gemini/antigravity-cli/cc-hud-agy.json` (mode 600). Both `setup` and `restore` refuse to overwrite a later manual edit.
- Or wire it directly with `/statusline node "/abs/path/to/dist/index.js"` inside `agy`. After running `setup agy`, an already-open `agy` session can pick it up immediately with `/statusline on` (or restart `agy`); `/statusline off` disables it and `/statusline delete` removes it.
- Quota windows follow your Antigravity plan: cc-hud renders every active `quota` bucket `agy` sends with `remaining_fraction` (and never drops `5h` / `7d` for width). For example, Free / Google AI Plus plans only have a weekly bucket (so only `7d` appears), while paid Pro / Ultra and Team plans include both `5h` and `7d`; check `/usage` inside `agy` to confirm.

<br/>

## Codex CLI — native footer

cc-hud can also configure **Codex CLI's own footer** once, so it shows the same
kind of information: model + reasoning effort, context used, 5h / weekly limits,
project and branch. Codex keeps rendering and refreshing it natively — no
background service, hook, MCP server or extra quota request. Requires Codex CLI
≥ 0.166.0 and Node ≥ 18.

Via Codex's plugin marketplace:

```bash
codex plugin marketplace add WaterTian/cc-hud
codex plugin add cc-hud@cc-hud
```

Start a new Codex session, open `/plugins` and run CC-HUD's setup — or just ask
Codex to "use cc-hud to configure my native footer". The bundled skill runs the
packaged CLI; no global npm install is needed. Update with
`codex plugin marketplace upgrade cc-hud` (installed plugin files refresh too).

Via npm (`npm i -g cc-hud`) or a checkout (`node dist/cli.js …`):

```bash
cc-hud setup codex          # save the preset
cc-hud check codex          # exit 0 when it is active
cc-hud restore codex        # put your previous footer back
```

What setup touches — and what it doesn't:

- **Only `tui.status_line`** in your user `config.toml`, through Codex's own config API (atomic and version-guarded: a concurrent edit is rejected, never overwritten). Theme, auth, hooks, MCP servers and everything else stay as they are.
- The previous value is saved to `$CODEX_HOME/cc-hud-native.json` (default `~/.codex`, mode 600); `restore` puts exactly that back. If you edited the footer yourself after setup, both setup and restore report the conflict instead of overwriting. The saved footer survives plugin upgrades; should a release change the preset, run setup again — restore still returns your original.
- One temporary `codex app-server --stdio` handles the configuration requests and is terminated when the command ends. Normal Codex launches need no cc-hud command and no `-c` override.
- `CC_HUD_CODEX` points at the executable (or npm's `bin/codex.js`) when `codex` isn't on `PATH`.

The native footer **approximates** the Claude HUD: Codex controls separators and
colors, has no progress bar, and shows quota **remaining** where the Claude HUD
shows quota used. Codex takes each field's color from the active syntax theme,
not from its percentage: `weekly 93% left` can appear red, while a nearly
exhausted limit can appear green. `setup` and `check` point out this limitation.
Missing windows are omitted; during `/compact` Codex may
briefly show 0% context used. Run `restore` before uninstalling the plugin if
you want your old footer back — removing the plugin alone leaves the preset.

**Optional theme.** `cc-hud theme codex` installs the bundled
`cc-hud.tmTheme` into `$CODEX_HOME/themes/` and sets `tui.theme` +
`tui.status_line_use_colors` (previous values saved to
`$CODEX_HOME/cc-hud-theme.json`, including the installed file's hash even if
the settings already match). Models are blue, the project cyan,
branch / context green, and limits neutral teal. These are fixed field accents,
not quota warnings; `1% left` and `93% left` have the same color. The theme also
changes syntax highlighting, so it is a separate opt-in. In a running TUI:
`/theme` → search `cc-hud` → Enter. Run `cc-hud theme codex` again after an upgrade to
refresh the theme asset if you have not edited it.
`cc-hud restore-theme codex` restores your earlier preferences and keeps the
theme file around. A theme file you edited is never overwritten; a newer
release only replaces the file cc-hud installed itself.

## How It Works

```
Claude Code ──stdin JSON──→  ~/.claude/bin/cc-hud-launcher.cjs   ← stable path (v0.5+)
                              │ resolves the currently installed cc-hud
                              ▼
                             cc-hud dist/index.js  ──stdout──→ status bar
                              ↘ transcript JSONL (tail 64KB → effort fallback) + <session>/subagents/*.meta.json (running agents) + agent-*.jsonl (their model · effort)
                              ↘ git symbolic-ref / status (folder · branch*, 1500ms budget)
                              ↘ refresh.js claude (detached → top-model weekly gauge, 5 min cache)
```

<table>
<tr>
  <td align="center" width="25%"><b>Stateless</b><br/><sub>Fresh process per tick<br/>zero memory leaks</sub></td>
  <td align="center" width="25%"><b>Fast</b><br/><sub>~30ms render<br/>within 300ms debounce</sub></td>
  <td align="center" width="25%"><b>Safe</b><br/><sub>2s hard timeout, still one line<br/>all IO try-catch</sub></td>
  <td align="center" width="25%"><b>Upgrade-safe</b><br/><sub>Stable launcher (v0.5+)<br/>no re-setup on upgrade</sub></td>
</tr>
</table>

<br/>

## Thinking Depth & Top-Model Gauge

cc-hud shows your current **thinking depth** (the model's reasoning effort — `Low` / `Medium` / `High` / `XHigh` / `Max`) next to the model name, plus the **top-tier-model weekly gauge** — the "Current week (Opus / Fable)" meter from `/usage` that the statusline JSON doesn't expose:

```
[Fable 5.1 · XHigh] █▊░░░░░░░░ 18% (1M) │ 5h:1% (4.5h) │ 7d:35% (4.1d) │ Fable:51% │ cc-hud · main*
```

- **Thinking depth** comes from the statusline stdin (`effort.level`), falling back to the session transcript on older Claude Code builds — **zero network**, works on every backend. The badge hides itself when neither carries an effort.
- **Top-model gauge** comes from the same OAuth usage endpoint the `/usage` panel reads. The OAuth token is read locally (`~/.claude/.credentials.json`, or the macOS Keychain), used only for this read-only call, and never stored, logged, or refreshed.
- Fetches run in a **detached background refresher** — a statusline tick never waits on the network. Results are cached for 5 minutes. If no refresh has **succeeded** for 30 minutes the gauge is shown as `~Fable:51%` — "couldn't fetch" never looks like "fresh". Once the weekly window that figure belongs to has reset, the gauge disappears until a refresh succeeds, rather than showing last week's percentage. Each request gets 6 seconds, enough for a slow local proxy.
- The gauge only activates on the official Anthropic backend with a subscription; API-key and third-party sessions skip it entirely.
- Opt out anytime: set `CC_HUD_NO_REFRESH=1` to disable the background usage fetch (thinking depth is unaffected — it never touches the network).
- **Behind a proxy?** Native `fetch` **ignores** `HTTPS_PROXY`, so once a proxy is configured (`HTTPS_PROXY` / `https_proxy` / `ALL_PROXY`, or the config file below) the request goes **only through `curl`** — native `fetch` is never tried, since it would leave the machine directly with your token. If curl fails, the refresh fails; it does not fall back to a direct connection. Without a proxy, native `fetch` is tried first and retried through `curl` on a transport failure or a WAF 403. Statusline processes often don't inherit your shell's proxy, so you can also put it in `~/.config/cc-hud/config.json` (handed to curl as `https_proxy`):

  ```json
  { "proxy": "http://127.0.0.1:7890" }
  ```

  A 401/404/500 is taken as the server's answer and not retried. `CC_HUD_CURL=/path/to/curl` picks a different curl binary (default: `curl` on `PATH`).

### Workspace & spend cap

- **`cc-hud · main*`** — current folder and git branch; `*` marks uncommitted tracked changes. Outside a repo (or on a detached HEAD) only the folder shows. Worktree sessions reuse the branch Claude Code already reports.
- **`spend:$12/$50 (3d)`** — the gateway spend limit (`rate_limits.spend_limit`), when your org sets one. Falls back to a bare percentage if the dollar figures aren't exposed.
- **`—%`** in the context bar — Claude Code has not reported usage yet (start of session, or right after `/compact` until the next API call); it is not an empty context.
- **Branch markers** — `*` = uncommitted changes; `?` = `git status` failed or exceeded its budget — 1500 ms by default, see `CC_HUD_GIT_TIMEOUT_MS` under [Environment variables](#environment-variables) (unknown, never shown as clean).
- Any other `rate_limits` window Claude Code adds later is listed as-is (`one day:7%`) rather than dropped.
- **Subagents** — while any run, a second line appears under the status line: `◐ General×3 · Explore×2 [Haiku 5.5·Med] · Plan [Low]`. The main line is untouched (nothing on it moves or gets pushed off-screen when agents start or stop) and the extra line goes away with the last agent. One glyph, then each type with how many run the same setup. Wordy built-in types get a one-word alias (`general-purpose` → `General`, `claude-code-guide` → `Guide`, `web-fetch` → `Fetch`, `statusline-setup` → `Statusline`), a plugin namespace like `feature-dev:` is dropped, the first letter is capitalized, and anything over 24 characters is cut. The tag shows only how an agent differs from the session on the line above: nothing when it runs the same model and effort, the effort alone when just that differs, `model·effort` otherwise — always what the agent actually runs with, not what the parent does. The line fits the terminal: Claude Code passes its width in `COLUMNS`, cc-hud lists as many entries as fit and folds the rest into `+N` (100 columns when the width is unknown). They come from Claude Code's per-agent meta files next to the transcript (`<session>/subagents/agent-*.meta.json`, written at launch and marked `finished` at the end), so they stay visible for the whole run regardless of transcript size; an unfinished meta whose agent transcript has not grown for 15 minutes (a killed session) is ignored. Model and effort are read from the agent's own transcript (`agent-*.jsonl`: last 64 KB, first 256 KB as fallback); until its first API request only the alias passed to the Agent call (`[Haiku]`) is known (no alias, or `inherit`, counts as the session model), and backends without effort show just the model. Older builds that ran agents synchronously are still detected from the last 64 KB of the transcript. If you want per-subagent rows, Claude Code's own `subagentStatusLine` setting complements cc-hud.
- **Fits the terminal** — Claude Code passes the terminal width in `COLUMNS`; when the whole line would not fit, cc-hud gives things up in this order instead of letting the end be cut off: reset countdowns (secondary ones, then 7d, then 5h) → context bar narrowed to 5 cells, then just the percentage → the middle of a long branch or folder name (`feature/…t-layout`) → `(1M)` → unknown rate windows → top-model gauge → branch → thinking depth → folder → extra segment. Whatever turns out not to be needed is taken back, so the line stays as full as the width allows. The model, the context percentage and the 5h / 7d / spend figures are never dropped. 8 columns are held back (Claude Code's own spacing plus the `padding: 2` that setup writes). Without `COLUMNS` (older Claude Code, running by hand) the line is drawn in full, as before.

### Environment variables

| Variable | Effect |
| --- | --- |
| `CLAUDE_CONFIG_DIR` | Claude Code's config directory (default `~/.claude`). cc-hud reads `.credentials.json` and `plugins/installed_plugins.json` from it, and `/cc-hud:setup` puts the launcher in `<dir>/bin/`. |
| `CC_HUD_NO_REFRESH=1` | Never spawn the background usage refresher (no network at all on the official backend). |
| `COLUMNS` | Read-only: the terminal width Claude Code sets for the statusline command. cc-hud fits both lines to it (minus 8 reserved columns); unset → nothing is shortened. |
| `CC_HUD_EXTRA_FILE=<path>` | Show the file's first line as an extra segment (see [Other backends](#other-backends)). |
| `CC_HUD_GIT_TIMEOUT_MS=<ms>` | Per-call budget in milliseconds for the two git calls behind the folder · branch segment (default `1500`, clamped to 100–1900). Raise it if the branch goes missing or shows `?` on a machine where git is slow (Windows, huge repos). |
| `CC_HUD_CURL=<path>` | curl binary for proxied requests and the WAF fallback (default `curl`). |
| `CC_HUD_CODEX=<path>` | Codex executable (or npm's `bin/codex.js`) for the `cc-hud … codex` commands when `codex` isn't on `PATH`. |
| `CODEX_HOME` | Codex's config dir (default `~/.codex`): where `cc-hud … codex` reads `config.toml` and keeps its backups and theme file. |
| `HTTPS_PROXY` / `https_proxy` / `ALL_PROXY` / `all_proxy` | When set, usage requests go through curl only (native `fetch` ignores proxies and is skipped). |
| `ANTHROPIC_BASE_URL` | Read-only: decides the backend (official gauge vs DeepSeek / GLM / MiniMax detection by substring, see below). |
| `ANTHROPIC_AUTH_TOKEN` | Read-only: the API key used to query a third-party backend's balance / quota endpoint. |

Boolean switches treat `0`, `false` and an empty value as off.

<br/>

## Auto-detected Backends

cc-hud detects your `ANTHROPIC_BASE_URL` and pulls **balance / quota** automatically — **zero configuration**, cached locally for 5 minutes. Model names are beautified along the way (`claude-fable-5` → `Fable 5`, `glm-5.2[1m]` → `GLM 5.2` with `(1M)` shown after the context bar, `MiniMax-M3` → `MiniMax M3`, etc.).

<table>
<tr>
  <th>Backend</th>
  <th><code>ANTHROPIC_BASE_URL</code></th>
  <th>Extra segment</th>
</tr>
<tr>
  <td><b>DeepSeek</b></td>
  <td><code>https://api.deepseek.com/anthropic</code></td>
  <td>account balance — <code>¥13.44</code></td>
</tr>
<tr>
  <td><b>MiniMax</b></td>
  <td><code>https://api.minimaxi.com/anthropic</code><br/><code>https://api.minimax.io/anthropic</code></td>
  <td>Token Plan — <code>5h:17% (1.1h) │ 7d:2% (6.4d)</code></td>
</tr>
<tr>
  <td><b>GLM</b></td>
  <td><code>https://open.bigmodel.cn/api/anthropic</code><br/><code>https://api.z.ai/api/anthropic</code></td>
  <td>account balance — <code>¥88.50</code></td>
</tr>
</table>

Example output:

```
[DeepSeek V4 Pro] ██░░░░░░░░ 20% │ ¥13.44
[MiniMax M3]      █▎░░░░░░░░ 13% │ 5h:17% (1.1h) │ 7d:2% (6.4d)
[GLM 5.2]         ████▏░░░░░ 41% (1M) │ ¥88.50
```

Works with `dscode` / `mmcode` / `glmcode` / `ZCode` or any launcher that exports `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`.

**Details.** Detection is by substring of `ANTHROPIC_BASE_URL` (`deepseek`, `bigmodel.cn` / `api.z.ai`, `minimax` — `minimaxi.com` selects the CN endpoint, anything else the global one). Results are cached in `~/.cache/cc-hud/` (`ds-balance.json`, `glm-balance.json`, `mmx-quota.json`; the official gauge uses `claude-plan.json`). On a cache miss these three collectors fetch **inline** with a 1.2 s budget, so a tick can take up to ~1.2 s once every 5 minutes; a hung endpoint only drops its own segment, and a failed fetch is retried at most every 30 s (the last good value stays on screen, prefixed with `~` once it is older than 30 minutes, like the official gauge; a MiniMax 5h / 7d figure whose window has reset in the meantime is left out instead). When several extras apply, `CC_HUD_EXTRA_FILE` wins over DeepSeek, which wins over GLM.

### Other backends

Set the `CC_HUD_EXTRA_FILE` env var to any file whose first line is the text to display. See `scripts/ds-balance-cache.sh` for a reference cache implementation.

One place to set it is the `env` block of `~/.claude/settings.json`:

```json
{
  "env": {
    "CC_HUD_EXTRA_FILE": "C:/Users/you/.claude/hud-extra.txt"
  }
}
```

**Windows:** write the path with forward slashes as above, or with doubled backslashes (`C:\\Users\\you\\.claude\\hud-extra.txt`) — in JSON a single backslash starts an escape, so `\t` or `\n` inside a path silently becomes a tab or a newline, and `\U` makes the whole file invalid JSON.

<br/>

## Development

```bash
npm install
npm run build      # compile TypeScript → dist/
npm test           # build + node:test suite (running the .ts tests needs Node ≥ 22.6 for type stripping — the shipped dist/ runs on ≥ 18)
# Optional real Codex config round-trip (isolated config, no model requests):
CC_HUD_CODEX_LIVE_TEST=1 npm test
```

Project layout:

| Path | Purpose |
| --- | --- |
| `src/` | TypeScript source — entry, render, model normalize, transcript (agents + effort fallback), git workspace, shared cache (detached + inline disciplines) + HTTP (native, curl / proxy), Claude gauge / DeepSeek / MiniMax / GLM collectors, detached refresher |
| `src/cli.ts`, `src/agy.ts`, `src/codex*.ts`, `assets/cc-hud.tmTheme` | npm `cc-hud` bin (the renderer with no args), Antigravity CLI `statusLine` setup/check/restore, and the one-time Codex footer / theme configuration |
| `plugin.json`, `skills/codex-setup/` | Portable Codex plugin and setup skill; shares the existing marketplace repo |
| `scripts/launcher.cjs` | Stable-path launcher (`/cc-hud:setup` copies it to `~/.claude/bin/`) |
| `commands/setup.md` | `/cc-hud:setup` slash command |
| `tests/`, `scripts/test.cjs` | `node:test` unit + end-to-end tests and the runner behind `npm test`; `CC_HUD_CODEX_LIVE_TEST=1` adds a real Codex round-trip |
| `dist/` | Compiled output, committed |
| `AGENTS.md` | Agent-oriented reference — runtime contract, files / processes / endpoints touched, env vars, verify & debug recipes |

<br/>

## Star History

<a href="https://star-history.com/#WaterTian/cc-hud&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=WaterTian/cc-hud&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=WaterTian/cc-hud&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=WaterTian/cc-hud&type=Date" width="700" />
  </picture>
</a>

<br/>

---

<p align="center">
  <sub>MIT License &copy; <a href="https://github.com/WaterTian">Water</a></sub>
</p>
