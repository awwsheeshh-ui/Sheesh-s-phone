#!/usr/bin/env python3
"""Record NextLib AAR hashes and compare their native files with an APK inventory.

This is audit evidence, not proof of license compliance or corresponding source.
"""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile


def sha256(stream):
    h = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b''):
        h.update(chunk)
    return h.hexdigest()


def aar_report(path, apk_libraries, apk_notices):
    with path.open('rb') as f:
        archive_hash = sha256(f)
    with ZipFile(path) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)):
            raise ValueError('AAR contains duplicate ZIP entries')
        native = []
        notices = []
        for name in sorted(names):
            parts = name.split('/')
            is_native = len(parts) == 3 and parts[0] == 'jni' and parts[2].endswith('.so')
            is_notice = not name.endswith('/') and (
                name.startswith('assets/native-dependencies/') or any(
                    marker in parts[-1].lower() for marker in ('license', 'licence', 'notice', 'copying')
                )
            )
            if not is_native and not is_notice:
                continue
            with archive.open(name) as f:
                digest = sha256(f)
            if is_native:
                apk_path = f'lib/{parts[1]}/{parts[2]}'
                native.append({'path': name, 'sha256': digest, 'apkPath': apk_path,
                               'apkSha256': apk_libraries.get(apk_path),
                               'matchesApk': apk_libraries.get(apk_path) == digest})
            if is_notice:
                notices.append({'path': name, 'sha256': digest,
                                'apkSha256': apk_notices.get(name),
                                'matchesApk': apk_notices.get(name) == digest})
    if not native:
        raise ValueError(f'No native libraries in {path.name}')
    return {'aar': path.name, 'sha256': archive_hash, 'nativeLibraries': native, 'noticeFiles': notices}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--apk-inventory', required=True, type=Path)
    p.add_argument('--output', required=True, type=Path)
    p.add_argument('aar', nargs='+', type=Path)
    args = p.parse_args()
    apk = json.loads(args.apk_inventory.read_text(encoding='utf-8'))
    libs = {entry['path']: entry['sha256'] for entry in apk['nativeLibraries']}
    notices = {entry['path']: entry['sha256'] for entry in apk.get('noticeFiles', [])}
    result = {'apkSha256': apk['apkSha256'], 'artifacts': [aar_report(x, libs, notices) for x in args.aar]}
    args.output.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
