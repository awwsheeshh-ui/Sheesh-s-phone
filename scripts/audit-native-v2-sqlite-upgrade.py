#!/usr/bin/env python3
"""Reproduce the v1 media-index ordering hazard with synthetic SQLite data.

This checks a small SQL sequence extracted from source, not Android's SQLiteOpenHelper.
It does not open or mutate real app data and does not fix the migration.
"""
import re
import sqlite3
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HELPER = 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/SheeshDatabaseHelper.kt'
old = subprocess.check_output(['git', 'show', f'2b446fd:{HELPER}'], cwd=ROOT, text=True)
current = (ROOT / HELPER).read_text(encoding='utf-8')


def media_table(source):
    match = re.search(r'CREATE TABLE IF NOT EXISTS media_items\s*\(.*?\)', source, re.S)
    if not match:
        raise RuntimeError('media_items CREATE TABLE was not found')
    return match.group(0)


old_table, new_table = media_table(old), media_table(current)
assert 'DB_VERSION = 1' in old
assert 'content_hash' not in old_table and 'content_hash' in new_table
index = re.search(r'CREATE INDEX IF NOT EXISTS idx_media_kind_hash ON media_items \(kind, content_hash\)', current)
assert index, 'current content-hash index was not found'
upgrade = current.split('override fun onUpgrade', 1)[1].split('fun loadDocs', 1)[0]
assert upgrade.index('onCreate(db)') < upgrade.index('ALTER TABLE media_items ADD COLUMN content_hash')
assert current.index(index.group(0)) < current.index('override fun onUpgrade')

db = sqlite3.connect(':memory:')
db.execute(old_table)
db.execute("INSERT INTO media_items (kind, file_path, file_name, mime_type, file_size, title, artist, duration, caption, created_at) VALUES ('music', 'synthetic/path', 'song', 'audio/mpeg', 1, 'example', 'artist', 1, '', 1)")
db.commit()
try:
    db.execute('BEGIN')
    db.execute(new_table)
    db.execute(index.group(0))
except sqlite3.OperationalError as exc:
    db.rollback()
    if 'no such column: content_hash' not in str(exc):
        raise
    assert db.execute('SELECT COUNT(*) FROM media_items').fetchone()[0] == 1
    print('Reproduced: v1 media table + current onCreate index fails:', exc)
    print('Synthetic original row remained after transaction rollback.')
else:
    db.rollback()
    raise AssertionError('Expected SQLite to reject the index against the v1 schema')
finally:
    db.close()
print('Limit: SQL-sequence reproduction only; Android upgrade behavior is not device-verified.')
