#!/usr/bin/env python3
"""Build the browser distribution from the gallery and its runtime dependencies."""
from __future__ import annotations

import argparse
import hashlib
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from make_static_pages import ROOT, PANDA, PIPER, PAGES, publication_bytes, version

# make_static_pages.py embeds model and Wasm requests in the downloads script.
DOWNLOAD = re.compile(r'''["']([^"'\s]+\.(?:bin|webp)(?:\?[^"'\s]*)?)["']''')
CSS_URL = re.compile(r'''url\(\s*["']?([^"'\s)]+)''')
JS_URL = re.compile(r'''(?:fetch|import)\(\s*["']([^"']+)["']\s*[,)]''')
LICENSE_DIRS = (PANDA / 'licenses', PANDA / 'dual/licenses', PANDA / 'arms/licenses', PIPER / 'licenses')


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        self.urls.extend(v for k, v in attrs if k in ('href', 'src') and v)


def resolve(page: Path, url: str) -> Path | None:
    """Resolve for a project site, where absolute paths would escape /Skydive-arm/."""
    parts = urlsplit(url)
    if parts.scheme in ('http', 'https', 'data') or not parts.path:
        return None
    if parts.scheme or parts.netloc or parts.path.startswith('/'):
        raise ValueError(f'Expected a project-relative URL in {page}: {url}')
    file = (page.parent / parts.path).resolve()
    if parts.path.endswith('/'):
        file = file / 'index.html'
    if file not in PAGES and not (
        (file.parent == ROOT / 'docs' and file.suffix == '.webp') or
        ((PANDA in file.parents or PIPER in file.parents) and 'tests' not in file.parts
         and file.suffix in {'.css', '.js', '.bin', '.webp', '.wasm'})):
        raise ValueError(f'Unexpected publication path in {page}: {url}')
    if not file.is_file():
        raise FileNotFoundError(f'{page}: {url}')
    query = parse_qs(parts.query, keep_blank_values=True)
    if 'v' in query and query['v'] != [version(file)]:
        raise ValueError(f'Stale hash in {page}: {url}. Run python tools/make_static_pages.py')
    return file


def collect() -> dict[str, bytes]:
    files = {ROOT / '.gitattributes', ROOT / 'LICENSE', ROOT / 'NOTICE.md', PIPER.parent / 'LICENSE'}
    for folder in LICENSE_DIRS:
        files.update(p for p in folder.iterdir() if p.suffix in {'.txt', '.md'} or p.name.endswith('-LICENSE'))
    pending = [ROOT / 'index.html']
    while pending:
        page = pending.pop()
        if page in files:
            continue
        files.add(page)
        if page.suffix not in {'.html', '.js', '.css'} or page.parent.name == 'vendor':
            continue
        text = page.read_text(encoding='utf-8')
        if page.suffix == '.html':
            parser = References()
            parser.feed(text)
            urls = parser.urls + DOWNLOAD.findall(text)
            if page in PAGES and 'window.armDownloads' not in text:
                raise ValueError(f'Missing packed asset loader in {page}')
        elif page.suffix == '.css':
            urls = CSS_URL.findall(text)
        else:
            urls = JS_URL.findall(text)
        for url in urls:
            target = resolve(page, url)
            if target:
                pending.append(target)

    required = {*PAGES, PANDA / 'vendor/mujoco-wasm.bin', PANDA / 'assets/panda-light.bin',
                PANDA / 'wrist-depth.js', PANDA / 'locale.css', PANDA / 'locale.js'}
    required.update(PANDA / f'assets/{name}-pack.bin' for name in ('panda', 'piper', 'sawyer', 'so101', 'xle'))
    if required - files:
        raise ValueError(f'Unreachable from the gallery: {sorted(required - files)}')
    result = {p.relative_to(ROOT).as_posix(): publication_bytes(p) for p in sorted(files)}
    result['.nojekyll'] = b''
    return result


def export(files: dict[str, bytes], output: Path) -> None:
    # Never clear a working tree or leave extra files in the publication.
    output = output.resolve()
    if output == ROOT or output in ROOT.parents or (ROOT in output.parents and ROOT / 'build' not in output.parents):
        raise ValueError('Choose an output under build/ or outside the project')
    for path in output.rglob('*'):
        if path.is_symlink() or (not path.is_dir() and path.relative_to(output).as_posix() not in files):
            raise ValueError(f'Unexpected file {path}. Choose a fresh output directory.')
    for name, data in files.items():
        path = output / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'build/pages')
    parser.add_argument('--list', action='store_true', help='Print SHA-256 and path for each file')
    args = parser.parse_args()
    files = collect()
    export(files, args.output)
    if args.list:
        for name, data in sorted(files.items()):
            print(hashlib.sha256(data).hexdigest(), name)
    print(f'{len(files)} files, {sum(map(len, files.values())):,} bytes in {args.output}')


if __name__ == '__main__':
    main()
