import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envFlag } from './env.js';

// One cache directory for every collector: ~/.cache/cc-hud/<name>.json,
// written atomically. Two disciplines share it:
//   • detached (serveCache + storeRefresh) — the tick only READS; refresh.ts
//     does the network and WRITES. Used by the Claude top-model gauge.
//   • inline (cachedInline) — a miss fetches inside the tick under a short
//     budget. Used by the third-party balance / quota collectors.

export const TTL = 5 * 60 * 1000;              // payload considered current
export const REFRESH_COOLDOWN = 30 * 1000;      // min gap between refresher spawns
export const STALE_MS = 30 * 60 * 1000;         // no successful fetch for this long → stale

export type RefreshKind = 'claude';

export interface CacheEntry<T> {
  payload: T | null;
  ts: number;         // TTL gate — detached: last refresh attempt; inline: last successful fetch
  okTs?: number;      // last refresh that actually got data (stale gate)
  refreshTs?: number; // last detached-refresh spawn (cooldown gate)
  failTs?: number;    // last failed inline fetch (retry cooldown gate)
}

export interface Served<T> {
  payload: T;
  // "couldn't fetch" must never look like "fresh": true when the last
  // successful fetch is older than STALE_MS (or there has never been one).
  stale: boolean;
  // When the payload was actually fetched; null = unknown (never, or an entry
  // written before okTs existed). Lets a collector tell a figure that has
  // outlived the window it describes from one that is merely old.
  okTs: number | null;
}

// A figure fetched before its window ended says nothing about the window
// running now: once `resetsAt` has passed it is the previous window's
// percentage, and a ~ would only call it "a bit old". Collectors drop such a
// figure until a fetch brings the new one. A reset time that was already past
// when the figure was fetched is the server's own current statement — kept.
export function outlived(resetsAt: number | null, okTs: number | null, now = Date.now()): boolean {
  return resetsAt != null && resetsAt <= now && (okTs == null || okTs < resetsAt);
}

export const cacheDir = () => join(homedir(), '.cache', 'cc-hud');
const file = (name: string) => join(cacheDir(), `${name}.json`);

export function readCache<T>(name: string): CacheEntry<T> | null {
  try {
    return JSON.parse(readFileSync(file(name), 'utf8')) as CacheEntry<T>;
  } catch { return null; }
}

// Write via a per-process temp file + rename so a reader (another tick, the
// refresher) never sees a half-written JSON file. Shared by every cache writer.
export function writeFileAtomic(path: string, data: string): void {
  const tmp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, data);
    renameSync(tmp, path);
  } catch {
    try { unlinkSync(tmp); } catch { /* already gone */ }
  }
}

export function writeCache<T>(name: string, entry: CacheEntry<T>): void {
  try {
    mkdirSync(cacheDir(), { recursive: true });
    writeFileAtomic(file(name), JSON.stringify(entry));
  } catch { /* best effort */ }
}

// Refresher side: record a fetch outcome. A failure (null) keeps the previous
// payload but does not advance okTs, so the gauge ages into the stale state.
export function storeRefresh<T>(name: string, fresh: T | null): void {
  const old = readCache<T>(name);
  const now = Date.now();
  writeCache<T>(name, {
    payload: fresh ?? old?.payload ?? null,
    ts: now,
    okTs: fresh ? now : old?.okTs,
  });
}

function spawnRefresh(kind: RefreshKind): void {
  if (envFlag('CC_HUD_NO_REFRESH')) return;
  try {
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL('./refresh.js', import.meta.url)), kind],
      { detached: true, stdio: 'ignore', windowsHide: true },
    );
    child.unref();
  } catch { /* refresh is best effort */ }
}

function serve<T>(entry: CacheEntry<T> | null, now: number): Served<T> | null {
  if (!entry?.payload) return null;
  return { payload: entry.payload, stale: entry.okTs == null || now - entry.okTs > STALE_MS, okTs: entry.okTs ?? null };
}

// Tick side — NO network, ever. Serves the cache (stale is fine: better a
// 5-min-old figure than a blocked statusline) and, once the TTL has passed,
// delegates refreshing to a detached child throttled by REFRESH_COOLDOWN.
export function serveCache<T>(name: string, kind: RefreshKind): Served<T> | null {
  const cached = readCache<T>(name);
  const now = Date.now();
  if (cached && now - cached.ts < TTL) return serve(cached, now);

  if (cached?.refreshTs == null || now - cached.refreshTs >= REFRESH_COOLDOWN) {
    const placeholder: CacheEntry<T> = cached
      ? { ...cached, refreshTs: now }
      : { payload: null, ts: 0, refreshTs: now };
    writeCache(name, placeholder);
    spawnRefresh(kind);
    return serve(placeholder, now);
  }
  return serve(cached, now);
}

// Inline discipline (third-party balance / quota collectors): a fresh entry
// is served as is; a miss runs `fetcher` INSIDE the tick — it must keep its
// own budget (http.INLINE_TIMEOUT_MS) — and writes the cache. A failed fetch
// serves whatever was cached before (flagged stale once it is older than
// STALE_MS) and records failTs, so a dead endpoint is retried at most once
// per REFRESH_COOLDOWN instead of on every 300 ms tick.
export async function cachedInline<T>(name: string, fetcher: () => Promise<T | null>): Promise<Served<T> | null> {
  const cached = readCache<T>(name);
  const now = Date.now();
  const okTs = cached?.okTs ?? cached?.ts; // entries written before okTs existed
  const old = (): Served<T> | null =>
    cached?.payload != null
      ? { payload: cached.payload, stale: okTs == null || now - okTs > STALE_MS, okTs: okTs ?? null }
      : null;

  if (cached?.payload != null && now - cached.ts < TTL) return old();
  if (cached?.failTs != null && now - cached.failTs < REFRESH_COOLDOWN) return old();

  let fresh: T | null = null;
  try { fresh = await fetcher(); } catch { /* collector failure → stale */ }
  if (fresh == null) {
    writeCache<T>(name, { payload: cached?.payload ?? null, ts: cached?.ts ?? 0, okTs, failTs: now });
    return old();
  }
  // Stamped on arrival, not at the start of the tick: okTs is compared with
  // reset times the fetcher derives from its own clock (see outlived).
  const fetched = Date.now();
  writeCache<T>(name, { payload: fresh, ts: fetched, okTs: fetched });
  return { payload: fresh, stale: false, okTs: fetched };
}
