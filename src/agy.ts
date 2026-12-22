// Configure Antigravity CLI (`agy`) to use cc-hud as its statusLine command.
// Only `statusLine` in ~/.gemini/antigravity-cli/settings.json is touched; all
// other keys are preserved. The previous value and the config applied are saved
// in ~/.gemini/antigravity-cli/cc-hud-agy.json (mode 0600) so `restore` can
// put the exact field back, while refusing to overwrite a later user edit.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type AgyAction = 'setup' | 'check' | 'restore';

export interface AgyStatusLineConfig {
  type: 'command';
  command: string;
  enabled: true;
}

interface Backup {
  schema: 1;
  previous: unknown; // null when the statusLine key was absent
  applied: AgyStatusLineConfig;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isPlainObject(v)) {
    return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

const sameValue = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
const say = (line: string): void => { process.stdout.write(line + '\n'); };

export const agyHome = (): string => resolve(join(homedir(), '.gemini', 'antigravity-cli'));

export function agyStatusLineTarget(): AgyStatusLineConfig {
  const entry = fileURLToPath(new URL('./index.js', import.meta.url)).replace(/\\/g, '/');
  return {
    type: 'command',
    command: `node "${entry}"`,
    enabled: true,
  };
}

function readSettings(file: string): Record<string, unknown> {
  let raw: string;
  try { raw = readFileSync(file, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('Could not read agy settings.json.');
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new Error('Invalid agy settings.json; configuration was left untouched.');
  }
}

function readBackup(file: string): Backup | null {
  let raw: string;
  try { raw = readFileSync(file, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error('Could not read the saved agy statusLine backup.');
  }
  try {
    const b = JSON.parse(raw) as Backup;
    if (b.schema !== 1 || !isPlainObject(b.applied) || typeof b.applied.command !== 'string') throw new Error();
    return b;
  } catch {
    throw new Error('Invalid agy statusLine backup; configuration was left untouched.');
  }
}

function writeJsonAtomic(file: string, value: unknown, mode?: number): void {
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', mode != null ? { mode } : undefined);
    renameSync(tmp, file);
  } catch (error) {
    try { unlinkSync(tmp); } catch { /* already gone */ }
    throw error;
  }
}

function isTargetActive(local: unknown, target: AgyStatusLineConfig): boolean {
  if (!isPlainObject(local)) return false;
  return (
    local.command === target.command &&
    (local.type === undefined || local.type === 'command') &&
    local.enabled !== false
  );
}

export function agyCommand(action: AgyAction): void {
  const home = agyHome();
  const settingsFile = join(home, 'settings.json');
  const backupFile = join(home, 'cc-hud-agy.json');
  const target = agyStatusLineTarget();
  const backup = readBackup(backupFile);

  if (action === 'restore' && !backup) return say('No cc-hud agy statusLine backup; nothing changed.');
  if (action === 'check' && !existsSync(settingsFile)) {
    say('Not configured: agy statusLine');
    process.exitCode = 1;
    return;
  }

  const settings = readSettings(settingsFile);
  const hasKey = Object.hasOwn(settings, 'statusLine');
  const local = hasKey ? settings.statusLine : null;
  const ours = (v: unknown) => sameValue(v, target) || (backup !== null && sameValue(v, backup.applied));

  if (action === 'check') {
    const active = isTargetActive(local, target);
    say(`${active ? 'Configured' : 'Not configured'}: agy statusLine`);
    if (!active) process.exitCode = 1;
    return;
  }

  if (action === 'restore') {
    if (!sameValue(local, backup!.previous)) {
      if (!ours(local)) throw new Error('statusLine was edited after setup; restore left it untouched.');
      const next = { ...settings };
      if (backup!.previous === null) delete next.statusLine;
      else next.statusLine = backup!.previous;
      writeJsonAtomic(settingsFile, next);
    }
    unlinkSync(backupFile);
    return say('Previous agy statusLine restored.');
  }

  // setup — omit `padding` because agy treats it as blank lines above the bar
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (sameValue(local, target)) {
    if (backup && !sameValue(backup.applied, target)) {
      writeJsonAtomic(backupFile, { ...backup, applied: target }, 0o600);
    }
    return say('agy statusLine already configured; nothing changed.');
  }
  if (backup && !ours(local) && !sameValue(local, backup.previous)) {
    throw new Error('statusLine was edited after setup; setup left it untouched.');
  }
  if (!backup) {
    writeJsonAtomic(backupFile, { schema: 1, previous: hasKey ? settings.statusLine : null, applied: target }, 0o600);
  }
  writeJsonAtomic(settingsFile, { ...settings, statusLine: target });
  if (backup && !sameValue(backup.applied, target)) {
    writeJsonAtomic(backupFile, { ...backup, applied: target }, 0o600);
  }
  say(`agy statusLine configured → ${settingsFile}`);
  say(`Command: ${target.command}`);
}
