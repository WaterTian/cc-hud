# Security

## Supported versions

Only the latest release is supported. Fixes go into a new release; older versions are not patched.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting:
<https://github.com/WaterTian/cc-hud/security/advisories/new>

Please do not open a public issue or pull request for a security problem.

## What is sensitive here

cc-hud runs on every status-line tick with the user's own permissions. Three things it does
involve credentials or another tool's configuration. The full list of files, processes and
endpoints is in [AGENTS.md](AGENTS.md#files-processes-network).

**The Claude Code OAuth token.** On the official backend, a detached refresher process
(`dist/refresh.js`) reads the token from `<cfg>/.credentials.json` (`<cfg>` is `$CLAUDE_CONFIG_DIR`
or `~/.claude`) or from the macOS Keychain item `Claude Code-credentials`. It uses the token for
one read-only request, `GET https://api.anthropic.com/api/oauth/usage`, and never stores or
refreshes it. The token is never written to the cache in `~/.cache/cc-hud/`, and when curl is used
it receives the token on stdin, never in its arguments. With a proxy configured the request goes
through curl only. `CC_HUD_NO_REFRESH=1` stops the refresher from being spawned at all.

**`ANTHROPIC_AUTH_TOKEN` on third-party backends.** When `ANTHROPIC_BASE_URL` matches DeepSeek, GLM
or MiniMax, cc-hud sends `ANTHROPIC_AUTH_TOKEN` as a bearer token to that same vendor's balance or
quota endpoint (`api.deepseek.com`, `open.bigmodel.cn` / `api.z.ai`, `api.minimaxi.com` /
`api.minimax.io`). These collectors have no off switch; they run only when the base URL matches
their host.

**Codex configuration.** The `cc-hud <action> codex` commands write three keys in
`$CODEX_HOME/config.toml` — `tui.status_line`, `tui.theme` and `tui.status_line_use_colors` —
through Codex's own config API, and keep their backups and theme file under `$CODEX_HOME`. They
run only when invoked explicitly, never during a status-line tick.

## What counts as a vulnerability

Anything that breaks the statements above, for example:

- a token reaching process arguments, a log, a cache file, or a host other than the ones listed
- text from stdin, the transcript, git or an API reaching the terminal with control characters intact
- a `codex` command writing a key other than those three, or printing private configuration values

The related rules are in AGENTS.md under
[Invariants](AGENTS.md#invariants--keep-these-when-changing-code).
