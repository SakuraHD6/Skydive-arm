#!/usr/bin/env python3
"""Make the four simulation pages loadable from any sub-path (GitHub Pages), without server_wasm.py.

Run from the repository root on the gh-pages branch:

    python tools/make_static_pages.py

server_wasm.py serves the pages under /, /panda-dual/, /piper-wasm/single/ and /piper-wasm/dual/ and rewrites
a few URLs on the fly. A static host cannot do that, so this script applies equivalent rewrites to the files
themselves:

  * root-absolute URLs to the shared dual-arm CSS/JS become relative to each page;
  * the three robot switchers (robots.js, dual-reference.js, Piper app.js) get relative destinations;
  * the Piper single page links two shared files that the server used to remap.

The Piper single and dual consoles are two different pages (index.html and dual.html), as on the server.
Only text substitution is performed; engine code is not touched.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / "real2sim_skydive_kit"
PANDA = KIT / "franka_panda" / "web_wasm"
PIPER = KIT / "Piper" / "web_wasm"

# Relative prefix from a page's directory to franka_panda/web_wasm, where the shared dual-arm files live.
SHARED_FROM_PANDA_DUAL = "../"
SHARED_FROM_PIPER = "../../franka_panda/web_wasm/"
SHARED_FILES = ("dual-reference.css", "dual-extras.css", "dual-layout.css", "dual-reference.js", "dual-shell.js")

# Destinations of the robot switcher. They are resolved against the page URL, so each page needs its own set.
# Page locations on the static site:
#   Panda single      <root>/real2sim_skydive_kit/franka_panda/web_wasm/
#   Panda dual        <root>/real2sim_skydive_kit/franka_panda/web_wasm/dual/
#   Piper single      <root>/real2sim_skydive_kit/Piper/web_wasm/
#   Piper dual        <root>/real2sim_skydive_kit/Piper/web_wasm/dual.html
PIPER_FROM_PANDA = "../../Piper/web_wasm/"
PIPER_FROM_PANDA_DUAL = "../../../Piper/web_wasm/"

def write_lf(path: Path, text: str) -> None:
    """Write UTF-8 text with LF line endings (Path.write_text gained `newline` only in Python 3.10)."""
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


changed: list[Path] = []


def rewrite(path: Path, replacements: list[tuple[str, str]], optional: bool = False) -> None:
    """Apply substitutions. Without `optional`, a missing pattern is an error (the page changed);
    with it, the pattern is simply skipped (a page does not use every shared file)."""
    text = original = path.read_text(encoding="utf-8")
    for old, new in replacements:
        if old not in text:
            if optional:
                continue
            sys.exit(f"{path.relative_to(ROOT)}: expected {old!r} not found; the page changed, update this script")
        text = text.replace(old, new)
    if text != original:
        write_lf(path, text)
        changed.append(path)


def shared(prefix: str) -> list[tuple[str, str]]:
    return [(f'"/{name}"', f'"{prefix}{name}"') for name in SHARED_FILES]


# 1. Shared dual-arm files: root-absolute -> relative.
rewrite(PANDA / "dual" / "index.html", shared(SHARED_FROM_PANDA_DUAL), optional=True)
# The Piper dual page (dual.html) loads the shared dual-arm files from the Panda folder.
rewrite(PIPER / "dual.html", shared(SHARED_FROM_PIPER), optional=True)

# 2. Robot switcher destinations, relative to each page.
#    Panda single (robots.js) and Piper (app.js) both hard-code the server routes.
rewrite(PANDA / "robots.js", [(
    "const paths = { panda: '/', panda_dual: '/panda-dual/', piper: '/piper-wasm/single/', piper_dual: '/piper-wasm/dual/?dual=1' };",
    "const paths = {"
    " panda: './', panda_dual: 'dual/',"
    f" piper: '{PIPER_FROM_PANDA}', piper_dual: '{PIPER_FROM_PANDA}dual.html' "
    "};",
)])
rewrite(PIPER / "app.js", [(
    "location.assign(r === 'panda' ? '/' : r === 'panda_dual' ? '/panda-dual/' : r === 'piper' ? '/piper-wasm/single/' : '/piper-wasm/dual/?dual=1');",
    "location.assign(r === 'panda' ? '../../franka_panda/web_wasm/' : r === 'panda_dual' ? '../../franka_panda/web_wasm/dual/'"
    " : r === 'piper' ? './' : './dual.html');",
)])

# Both dual-arm pages load dual-reference.js. Give the shared script a table keyed by the page's own location,
# instead of one hard-coded route table.
routes_old = (
    "  const routes = { panda: '/', panda_dual: '/panda-dual/',"
    " piper: '/piper-wasm/single/', piper_dual: '/piper-wasm/dual/?dual=1' };"
)
routes_new = (
    "  // Static hosting: destinations are relative to the current page. The two dual pages sit in different\n"
    "  // folders (franka_panda/web_wasm/dual/ and Piper/web_wasm/), so each resolves its own paths.\n"
    "  const isPiper = /\\/Piper\\/web_wasm\\/dual\\.html$/.test(location.pathname);\n"
    "  const base = isPiper ? '../../franka_panda/web_wasm/' : '../../../franka_panda/web_wasm/';\n"
    "  const piper = isPiper ? './' : '../../../Piper/web_wasm/';\n"
    "  const routes = {\n"
    "    panda: base,\n"
    "    panda_dual: base + 'dual/',\n"
    "    piper,\n"
    "    piper_dual: piper + 'dual.html',\n"
    "  };"
)
rewrite(PANDA / "dual-reference.js", [(routes_old, routes_new)])

# 3. The Piper single page. The server answered /dual-layout.css and /dual-shell.js from the Panda folder;
#    a static host has no such mapping, so the page links to that folder directly.
rewrite(PIPER / "index.html", [(f'"/{name}"', f'"{SHARED_FROM_PIPER}{name}"') for name in ("dual-layout.css", "dual-shell.js")])

print("rewritten:")
for path in changed:
    print(" ", path.relative_to(ROOT).as_posix())
