#!/usr/bin/env python3
"""Prepare the Wasm consoles for static hosting, including project subpaths.

Run python tools/make_static_pages.py after importing server files or regenerating
HTML. Re-running it on the published tree is safe. No model files are rewritten.
"""
from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / 'real2sim_skydive_kit'
PANDA = KIT / 'franka_panda' / 'web_wasm'
PIPER = KIT / 'Piper' / 'web_wasm'
PAGES = (PANDA / 'index.html', PANDA / 'dual/index.html',
         PIPER / 'index.html', PIPER / 'dual.html', PANDA / 'arms/index.html')
SHARED = ('studio.css', 'studio.js', 'dual-reference.js')
SERVER_ROUTES = "{ panda: '/', panda_dual: '/panda-dual/', piper: '/piper-wasm/single/', piper_dual: '/piper-wasm/dual/?dual=1' }"


def save(path: Path, text: str) -> None:
    if text != path.read_text(encoding='utf-8'):
        path.write_bytes(text.encode('utf-8'))
        print('Updated', path.relative_to(ROOT).as_posix())


def rewrite_js(path: Path, edits: list[tuple[str, str]]) -> None:
    text = path.read_text(encoding='utf-8')
    for old, new in edits:
        if new in text:
            continue
        if text.count(old) != 1:
            raise ValueError(f'Unexpected navigation markup in {path.name}: {old}')
        text = text.replace(old, new)
    save(path, text)


def prepare_page(path: Path) -> None:
    def resource(match: re.Match) -> str:
        attr, url = match.groups()
        if url.startswith('/'):
            if url[1:] not in SHARED:
                raise ValueError(f'Unexpected server path in {path.name}: {url}')
            url = Path(os.path.relpath(PANDA / url[1:], path.parent)).as_posix()
        target = (path.parent / url).resolve()
        if KIT not in target.parents or not target.is_file():
            raise FileNotFoundError(target)
        # Revalidate UI and task changes without invalidating the large vendor bundles.
        if not url.startswith(('vendor/', 'assets/', '../vendor/', '../assets/')):
            version = hashlib.sha256(target.read_bytes()).hexdigest()[:10]
            url += '?v=' + version
        return f'{attr}="{url}"'

    text = path.read_text(encoding='utf-8')
    save(path, re.sub(r'(src|href)="([^"?]+\.(?:js|css))(?:\?v=[0-9a-f]+)?"', resource, text))


def main() -> None:
    # robots.js handles Panda single. The other pages share one script, loaded
    # from the Panda directory regardless of which console is currently open.
    rewrite_js(PANDA / 'robots.js', [(SERVER_ROUTES,
        "{ panda: './', panda_dual: 'dual/', piper: '../../Piper/web_wasm/', piper_dual: '../../Piper/web_wasm/dual.html' }")])
    rewrite_js(PANDA / 'studio.js', [
        ('const routes = ' + SERVER_ROUTES + ';', """const studio = new URL('./', document.currentScript.src);
  const routes = {
    panda: studio, panda_dual: new URL('dual/', studio),
    piper: new URL('../../Piper/web_wasm/', studio),
    piper_dual: new URL('../../Piper/web_wasm/dual.html', studio),
  };"""),
        ('<div class="brand">', '<a class="brand" aria-label="返回仿真首页">'),
        ('<h1>Skydive</h1></div>', '<h1>Skydive</h1></a>'),
        ('document.body.prepend(bar);', "bar.querySelector('.brand').href = new URL('../../../', studio);\n    document.body.prepend(bar);"),
    ])
    css = PANDA / 'studio.css'
    rule = '.topbar a.brand { color: inherit; text-decoration: none; }'
    text = css.read_text(encoding='utf-8')
    if rule not in text:
        save(css, text.rstrip() + '\n' + rule + '\n')
    for page in PAGES:
        prepare_page(page)


if __name__ == '__main__':
    main()
