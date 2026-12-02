// Backs up the booking database, safely even while the server is running.
//   npm run backup                 → backups/saltleaf-2026-12-02-0830.db, keeps the newest 30
// Copying saltleaf.db by hand while the server runs can miss the latest bookings (they sit in the
// -wal file until SQLite merges them), so this takes a consistent snapshot with VACUUM INTO.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const NAME = /^saltleaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.db$/;

export function backup(dbPath: string, dir: string, now = new Date(), keep = 30): string {
  mkdirSync(dir, { recursive: true });
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
  const taken = new Set(readdirSync(dir));
  let file = `saltleaf-${stamp}.db`;
  for (let i = 2; taken.has(file); i++) file = `saltleaf-${stamp}-${i}.db`;
  const out = join(dir, file);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.prepare('VACUUM INTO ?').run(out);
  } finally {
    db.close();
  }
  // Only files this script made are ever removed.
  const order = (f: string) => f.replace(/\.db$/, '-1');  // "…0300.db" before "…0300-2.db"
  const old = readdirSync(dir).filter((f) => NAME.test(f)).sort((a, b) => order(b).localeCompare(order(a))).slice(keep);
  for (const f of old) rmSync(join(dir, f));
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const root = resolve(import.meta.dirname, '..');
  const out = backup(process.env.DB_PATH ?? join(root, 'saltleaf.db'), process.env.BACKUP_DIR ?? join(root, 'backups'));
  console.log(`Backed up to ${out}`);
}
