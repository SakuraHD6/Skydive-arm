#!/usr/bin/env python3
"""Prepare the Wasm consoles for static hosting, including project subpaths.

Run python tools/make_static_pages.py after importing server files or regenerating
HTML. Re-running it on the published tree is safe. No model files are rewritten.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / 'real2sim_skydive_kit'
PANDA = KIT / 'franka_panda' / 'web_wasm'
PIPER = KIT / 'Piper' / 'web_wasm'
PAGES = (PANDA / 'index.html', PANDA / 'dual/index.html',
         PIPER / 'index.html', PIPER / 'dual.html', PANDA / 'arms/index.html')
SHARED = ('studio.css', 'studio.js', 'wrist-depth.js', 'dual-reference.js', 'locale.js', 'locale.css')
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


def publication_bytes(file: Path) -> bytes:
    """Match Git's LF text blobs even in an older Windows working tree."""
    data = file.read_bytes()
    if file.suffix in ('', '.html', '.css', '.js', '.md', '.txt'):
        return data.replace(b'\r\n', b'\n')
    return data


def version(file: Path) -> str:
    return hashlib.sha256(publication_bytes(file)).hexdigest()[:12]


def startup(path: Path) -> str:
    # All first-party pages resolve the same immutable asset URLs, including
    # the Jetson aliases. Start only the selected model during HTML parsing.
    base = Path(os.path.relpath(PANDA, path.parent)).as_posix() + '/'
    family = 'piper' if path.parent == PIPER else ('arms' if path.parent.name == 'arms' else 'panda')
    def asset(file):
        return base + file + '?v=' + version(PANDA / file)
    models = {key: asset('assets/'+key+'-pack.bin') for key in ('panda','piper','sawyer','so101','xle')}
    return f"""<!-- downloads -->
<script>
  (() => {{
    const models = {json.dumps(models)};
    const requested = new URLSearchParams(location.search).get('robot');
    const robot = requested === 'xle_dual' ? 'xle' :
      (requested === 'so101' || requested === 'so101_dual' ? 'so101' : 'sawyer');
    const name = {'robot' if family == 'arms' else json.dumps(family)};
    const environment = '{asset('assets/panda-light.bin')}';
    // Compile and inflate during parsing, before Three.js and the controls execute.
    const get = (url, engine = false) => {{
      const request = fetch(url, {{cache:'force-cache'}}).then(response => {{
        if (!response.ok) throw Error('无法加载资源 ' + response.url);
        const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
        if (engine && WebAssembly.compileStreaming) {{
          return WebAssembly.compileStreaming(new Response(stream, {{headers:{{'Content-Type':'application/wasm'}}}}));
        }}
        return new Response(stream).arrayBuffer();
      }});
      request.catch(() => {{}}); // The console handles rejections after parsing.
      return request;
    }};
    window.armDownloads = {{name, models, environment, wasm: get('{asset('vendor/mujoco-wasm.bin')}', true),
      model: get(models[name]), light: name === 'panda' ? get(environment) : null}};
    window.WOOD = '{asset('assets/plywood.webp')}';
  }})();
</script>
<link rel="preload" as="image" crossorigin="anonymous" href="{asset('assets/plywood.webp')}">
<!-- /downloads -->"""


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
        url += '?v=' + version(target)
        return f'{attr}="{url}"'

    text = path.read_text(encoding='utf-8')
    text = re.sub(r'<!-- downloads -->.*?<!-- /downloads -->\n', '', text, flags=re.S)
    text = text.replace('</title>', '</title>\n' + startup(path))
    save(path, re.sub(r'(src|href)="([^"?]+\.(?:js|css))(?:\?v=[0-9a-f]+)?"', resource, text))


def main() -> None:
    # The shared studio script provides routes to robots.js on all Wasm pages.
    rewrite_js(PANDA / 'studio.js', [
        ('const routes = ' + SERVER_ROUTES + ';', """const studio = new URL('./', document.currentScript.src);
  const localServer = studio.pathname === '/';
  const routes = localServer ? {
    panda: '/', panda_dual: '/panda-dual/',
    piper: '/piper-wasm/single/', piper_dual: '/piper-wasm/dual/?dual=1',
  } : {
    panda: studio, panda_dual: new URL('dual/', studio),
    piper: new URL('../../Piper/web_wasm/', studio),
    piper_dual: new URL('../../Piper/web_wasm/dual.html', studio),
  };"""),
        ('<div class="brand">', '<a class="brand" aria-label="返回仿真首页">'),
        ('<h1>Skydive</h1></div>', '<h1>Skydive</h1></a>'),
        ('document.body.prepend(bar);', "bar.querySelector('.brand').href = new URL(localServer ? '/gallery/' : '../../../', studio);\n    document.body.prepend(bar);"),
    ])
    css = PANDA / 'studio.css'
    rule = '.topbar a.brand { color: inherit; text-decoration: none; }'
    text = css.read_text(encoding='utf-8')
    if rule not in text:
        save(css, text.rstrip() + '\n' + rule + '\n')
    gallery = ROOT / 'index.html'
    def gallery_resource(match):
        attr, name = match.groups()
        return f'{attr}="{name}?v={version(ROOT / name)}"'
    resources = r'(src|href)="(docs/[^"?]+[.]webp|real2sim_skydive_kit/franka_panda/web_wasm/locale[.](?:css|js))(?:[?]v=[a-z0-9]+)?"'
    save(gallery, re.sub(resources, gallery_resource, gallery.read_text(encoding='utf-8')))
    for page in PAGES:
        prepare_page(page)


if __name__ == '__main__':
    main()
