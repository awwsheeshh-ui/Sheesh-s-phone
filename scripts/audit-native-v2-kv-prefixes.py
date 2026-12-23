#!/usr/bin/env python3
"""Inspect selected synthetic KV keys against the builtin backup prefix filters.

This is a *static audit* of literal listKvEntries filters in BackupModulesBuiltin.kt,
not a backup/restore test or a complete discovery mechanism. It never accesses user
storage. --strict returns 1 when any sampled key does not match the inspected filters.
"""
from pathlib import Path
import argparse
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
path = ROOT / 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt'
source = path.read_text(encoding='utf-8')
scope = 'shytphone:user:1:'  # AndroidBackupGateway.DEFAULT_SCOPE at the audited baseline

# Reject unrecognised gateway matching behavior rather than quietly producing stale output.
gateway = (path.parent / 'AndroidBackupGateway.kt').read_text(encoding='utf-8')
for fragment in ('k.removePrefix(primaryScope)', 'k.startsWith(p) || stripped.startsWith(p)',
                 'const val DEFAULT_SCOPE = "shytphone:user:1:"'):
    if fragment not in gateway:
        sys.exit('Gateway assumptions changed; re-audit this script before using it.')

app_preferences = re.search(r'private val kvPrefixes = listOf\((.*?)\n\s*\)', source, re.S)
if not app_preferences:
    sys.exit('App preferences prefix list not found; re-audit this script.')
inline = re.findall(r'gateway\.listKvEntries\(\s*listOf\(([^)]*)\)', source, re.S)
if len(inline) != 9 or 'gateway.listKvEntries(kvPrefixes)' not in source:
    sys.exit('KV filter declarations changed; re-audit this script before using it.')
prefixes = re.findall(r'"([^"\n]+)"', app_preferences.group(1))
for items in inline:
    prefixes.extend(re.findall(r'"([^"\n]+)"', items))

# Exact sample keys come from the named web sources. Values are never read.
samples = {
    'Manifest It (unscoped)': 'shytphone:manifest-it:data:v1',
    'Notes Pro (native local scope)': scope + 'shytphone-notes-pro.store',
    'Notes Pro media (native local scope)': scope + 'shytphone-notes-pro.media.synthetic',
    'Journal 2 local (native local scope)': scope + 'shytphone-journal2-local-v1',
    'Launcher layout (native local scope)': scope + 'shytphone-launcher-layout-v3',
    'Autonomous Journal real settings (native local scope)': scope + 'shytphone-autojournal-v1:settings',
    'Launcher folders (native local scope)': scope + 'shytphone-launcher-folders-v1',
    'Launcher sizes (native local scope)': scope + 'shytphone-launcher-sizes-v1',
    'Re-Focus Pro (native local scope)': scope + 'shytphone-refocus-pro-v1',
    'Lyf Pro settings (native local scope)': scope + 'sheesh-lyf-pro-v1',
    'Rumi Daily (native local scope)': scope + 'shytphone-rumi-daily-v1',
    'Rumi Home profile (native local scope)': scope + 'shytphone-rumi-home-profile-v1',
    'NEETMARE fallback (native local scope)': scope + 'shytphone-nightmare-v1',
    'Griply local fallback (native local scope)': scope + 'griply:data:v1',
    'Gallery Pro favourites (unscoped)': 'sheesh-gallery-pro-favs',
}
if 'const STORAGE_KEY = \'shytphone:manifest-it:data:v1\'' not in (ROOT / 'web/js/manifest-it.js').read_text():
    sys.exit('Manifest It key changed; re-audit this script before using it.')

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--strict', action='store_true', help='return status 1 if a sampled key has no literal prefix match')
args = parser.parse_args()
missing = 0
for name, key in samples.items():
    stripped = key.removeprefix(scope)
    found = [p for p in prefixes if key.startswith(p) or stripped.startswith(p)]
    if found:
        print(f'MATCH {name}: {", ".join(found)}')
    else:
        missing += 1
        print(f'NO MATCH {name}: {key}')
# The Autonomous Journal importer applies a raw-key prefix check. Unlike the
# exporter gateway, that helper does not strip the local scope before matching.
restore_check = 'if (allowedKeyPrefix != null && !k.startsWith(allowedKeyPrefix)) continue'
module_check = 'restoreKvMap(obj, gateway, context.scope, "shytphone-autojournal-v1:")'
if restore_check not in source or module_check not in source:
    sys.exit('Autonomous Journal restore filter changed; re-audit this script before using it.')
scoped_real = scope + 'shytphone-autojournal-v1:settings'
if not scoped_real.startswith('shytphone-autojournal-v1:'):
    missing += 1
    print('RESTORE FILTER MISMATCH: sampled scoped Autonomous Journal key matches export but not raw restore prefix')
print('Static literal KV filters only: separate snapshots, files, preferences and other backup paths are not checked.')
print('A prefix match does not prove a key was mirrored, exported, retained, or restored.')
if args.strict and missing:
    sys.exit(1)
