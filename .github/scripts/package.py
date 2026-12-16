"""Build one reproducible, unmodified archive per registered skill."""
import json
import re
import sys
import unicodedata
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('Duplicate distribution ID')
    return result


def build(root, output):
    registry = json.loads((root / 'distribution.json').read_bytes(), object_pairs_hook=unique)
    if not isinstance(registry, dict) or not registry:
        raise ValueError('Empty or invalid distribution.json')
    projects = {p.name for p in root.iterdir() if (p / 'SKILL.md').is_file()}
    if set(registry.values()) != projects or len(projects) != len(registry):
        raise ValueError(f'Expected one mapping per project: {sorted(projects)}; got {registry}')
    output.mkdir(parents=True, exist_ok=False)
    for slug, directory in sorted(registry.items()):
        if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug):
            raise ValueError(f'Invalid ID: {slug}')
        project = root / directory
        if project.is_symlink() or directory.startswith('.'):
            raise ValueError(directory)
        files = {}
        seen = set()
        for path in sorted(project.rglob('*')):
            name = path.relative_to(project).as_posix()
            key = unicodedata.normalize('NFC', name).casefold()
            if path.is_symlink() or key in seen or '\\' in name:
                raise ValueError(f'Unsafe or conflicting path: {path}')
            seen.add(key)
            if path.is_dir():
                continue
            data = path.read_bytes()
            if data.startswith(b'version https://git-lfs.github.com/spec/v1\n'):
                raise ValueError(f'Unresolved LFS pointer: {path}')
            files[name] = data
        if not files['SKILL.md'].strip():
            raise ValueError(f'{directory}: empty SKILL.md')
        archive = output / f'{slug}.zip'
        with ZipFile(archive, 'x') as z:
            for name, data in files.items():
                info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                z.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
        with ZipFile(archive) as z:
            if z.namelist() != list(files) or any(z.read(k) != v for k, v in files.items()):
                raise ValueError(f'Archive verification failed: {archive}')
        print(sha256(archive.read_bytes()).hexdigest(), archive.name)


MARKER = '<!-- ScriptingApp/skills:release.yml:v1 -->'


def expired(releases, current):
    managed = [r for r in releases if not r['draft'] and not r['prerelease']
               and re.fullmatch(r'skills-[0-9]+-[0-9]+', r['tag_name'])
               and r['author']['login'] == 'github-actions[bot]'
               and MARKER in (r.get('body') or '')]
    managed.sort(key=lambda r: (r['published_at'], r['id']), reverse=True)
    if not managed or managed[0]['id'] != current:
        raise ValueError('Current release is not the newest managed release; refusing cleanup')
    return managed[3:]


if __name__ == '__main__':
    if sys.argv[1] == 'expired':
        for release in expired(json.load(sys.stdin), int(sys.argv[2])):
            print(release['id'], release['tag_name'])
    elif sys.argv[1] == 'marker':
        print(MARKER)
    else:
        build(Path.cwd(), Path(sys.argv[1]))
