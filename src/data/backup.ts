import { z } from 'zod';
import { getData, replaceAll, settings, commit } from './store';
import { COLLECTIONS, DEFAULT_SETTINGS, type Data, type Settings } from '../domain/types';

const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const toB64 = (b: ArrayBuffer) => { let s = ''; new Uint8Array(b).forEach(x => (s += String.fromCharCode(x))); return btoa(s); };
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;

const Record_ = z.object({ id: z.string().min(1), rev: z.number(), createdAt: z.string(), updatedAt: z.string() }).passthrough();
const File_ = z.object({ app: z.literal('tracker'), version: z.literal(1), checksum: z.string(), data: z.record(z.string(), z.array(Record_)) });

export async function makeBackup(): Promise<string> {
  const d = getData();
  const payload = { ...d, attachments: d.attachments.map(a => ({ ...a, data: toB64(a.data) })) };
  return JSON.stringify({ app: 'tracker', version: 1, exportedAt: new Date().toISOString(), checksum: await hex(JSON.stringify(payload)), data: payload });
}

/** Verifies the whole file before touching the database. */
export async function readBackup(text: string): Promise<Data> {
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error('This file is not a Tracker backup.'); }
  const parsed = File_.safeParse(json);
  if (!parsed.success) throw new Error('This file is not a Tracker backup.');
  if (await hex(JSON.stringify((json as { data: unknown }).data)) !== parsed.data.checksum) throw new Error('Backup failed its integrity check. Nothing was changed.');
  const raw = (json as { data: Record<string, Record<string, unknown>[]> }).data;
  const out = Object.fromEntries(COLLECTIONS.map(c => [c, raw[c] ?? []])) as unknown as Data;
  out.attachments = (raw.attachments ?? []).map(a => ({ ...a, data: fromB64(a.data as string) })) as never;
  if (out.settings[0]) out.settings = [{ ...DEFAULT_SETTINGS, ...out.settings[0], aiMode: 'off' }];
  return out;
}

export async function restoreBackup(text: string) { await replaceAll(await readBackup(text)); }

export function download(name: string, content: string, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export async function exportBackup() {
  download(`tracker-backup-${new Date().toISOString().slice(0, 10)}.json`, await makeBackup());
  await commit('Exported a backup', [{ c: 'settings', put: { ...settings(), lastBackupAt: new Date().toISOString() } as Settings }], { undoable: false });
}
