// Workspace segment — folder name + git branch + dirty marker, two concurrent
// git calls with a 1500 ms budget each (CC_HUD_GIT_TIMEOUT_MS overrides it).
// Degrades, never fails: no repo → folder only; status failure → dirty = null
// (rendered "?"), never "clean".
import { execFile } from 'node:child_process';
import type { WorkspaceInfo } from './types.js';

// Per-call budget. The two git invocations run concurrently, so the budget is
// also the worst case for the whole segment, and it has to end before the 2 s
// hard exit in index.ts — past that the tick prints the stdin-only line and
// the answer is thrown away. 800 ms was too tight: one git call measured
// 0.7–1.3 s on Windows, so the branch kept dropping out.
export const GIT_TIMEOUT_DEFAULT_MS = 1500;
export const GIT_TIMEOUT_MIN_MS = 100;
export const GIT_TIMEOUT_MAX_MS = 1900;

// CC_HUD_GIT_TIMEOUT_MS: a positive integer, clamped to 100–1900. Unset,
// empty, not a plain integer, or ≤ 0 → the default. Read per call, not at
// module load.
export function gitTimeoutMs(raw: string | undefined = process.env.CC_HUD_GIT_TIMEOUT_MS): number {
  const text = (raw ?? '').trim();
  if (!/^\d+$/.test(text)) return GIT_TIMEOUT_DEFAULT_MS;
  const n = Number(text);
  if (n <= 0) return GIT_TIMEOUT_DEFAULT_MS;
  return Math.min(GIT_TIMEOUT_MAX_MS, Math.max(GIT_TIMEOUT_MIN_MS, n));
}

function git(cwd: string, args: string[], timeout: number): Promise<string | null> {
  return new Promise(resolve => {
    try {
      execFile(
        'git',
        ['-C', cwd, ...args],
        { encoding: 'utf8', timeout, windowsHide: true },
        (err, stdout) => resolve(err ? null : stdout.trim()),
      );
    } catch {
      resolve(null);
    }
  });
}

// Workspace segment: last path component + git branch, `*` when the tree has
// uncommitted tracked changes. Branch is omitted outside a repo or on a
// detached HEAD (symbolic-ref prints nothing there) — the folder still shows.
// knownBranch: stdin already carries the branch for worktree sessions — skip
// the symbolic-ref call then.
export async function getWorkspace(
  cwd: string | undefined,
  knownBranch?: string | null,
): Promise<WorkspaceInfo | null> {
  if (!cwd) return null;
  const name = cwd.split(/[\\/]/).filter(Boolean).pop() || cwd;

  const timeout = gitTimeoutMs();
  const [branch, status] = await Promise.all([
    knownBranch ? Promise.resolve(knownBranch) : git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'], timeout),
    // --no-optional-locks: a statusline tick must never take index.lock and
    // race the session's own `git add` / `git commit`.
    git(cwd, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=no'], timeout),
  ]);
  if (!branch) return { name, branch: null, dirty: false };
  // A failed / timed-out status is unknown — never report it as a clean tree.
  return { name, branch, dirty: status === null ? null : status.length > 0 };
}
