# Contributing to cc-hud

Thanks for helping. cc-hud is small on purpose: a status line that runs as a fresh
process on every tick, with no runtime dependencies. Most of what follows exists to keep it that way.

## Before you write code

**Open an issue first** if the change adds any of these, so the idea is discussed before code is written:

- a new segment on the status line
- a new backend / collector
- a network call
- a dependency

Bug fixes, small corrections and documentation can go straight to a pull request.

Security problems do not belong in an issue or a PR — see [SECURITY.md](SECURITY.md).

## What a change must keep

[AGENTS.md](AGENTS.md) is the reference for how the tool behaves: the runtime contract, every
file, process and endpoint it touches, and the
[invariants](AGENTS.md#invariants--keep-these-when-changing-code). Read that list before changing
`src/`. The three that outside contributions trip over most:

- **Zero runtime dependencies.** Node built-ins only, and nothing in `src/` that needs a Node newer
  than 18 — the shipped `dist/` runs on Node ≥ 18.
- **Exactly one stdout write per tick.** Claude Code shows every stdout line as a status-bar row.
  Output goes through `emit()` in `src/index.ts`; no `console.log` anywhere else.
- **`dist/` is committed and must match `src/`.** CI rebuilds and fails when `dist/` differs.

## Working on it

```bash
npm install
npm test             # tsc build, then the node:test suite
```

Running the `.ts` tests needs Node ≥ 22.6. `npm test` builds first, so `dist/` is up to date once it passes.

To try a payload by hand, without touching caches or the network:

```bash
echo '{"model":{"id":"claude-opus-4-7[1m]"},"effort":{"level":"max"},"context_window":{"used_percentage":42}}' \
  | CC_HUD_NO_REFRESH=1 node dist/index.js | sed 's/\x1b\[[0-9;]*m//g'
# [Opus 4.7 · Max] ████▎░░░░░ 42% (1M)
```

More recipes — the refresher, timing-sensitive tests, the Codex commands — are under
[Development](AGENTS.md#development) and [Codex native footer](AGENTS.md#codex-native-footer).

## What a pull request should contain

- the source change in `src/`
- the rebuilt `dist/`, in the same PR
- tests in `tests/` that cover the change
- when behaviour or an interface changes, the docs updated together: `README.md` and `AGENTS.md`.
  `CLAUDE.md` holds the maintainer's notes in Chinese and is kept in sync with those two; you may
  leave it to the maintainer.
