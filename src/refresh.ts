// Detached cache refresher — spawned by cache.ts on a stale/missing cache:
//   node refresh.js <kind>
// Runs outside the statusline tick, so it can afford a relaxed budget:
// Keychain read + native fetch + curl fallback, then write ~/.cache/cc-hud/.
import { refreshClaudePlan } from './claude.js';
import type { RefreshKind } from './cache.js';

// Above the worst case — Keychain 1.5 s + native fetch 6 s + curl 6.5 s — so a
// slow failure is still recorded in the cache instead of being cut off here.
setTimeout(() => process.exit(0), 15_000).unref();

const jobs: Record<RefreshKind, () => Promise<void>> = {
  claude: refreshClaudePlan,
};

const job = jobs[process.argv[2] as RefreshKind];
(job ? job() : Promise.resolve()).then(
  () => process.exit(0),
  () => process.exit(0),
);
