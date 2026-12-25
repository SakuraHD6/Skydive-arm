"""Serve the eight browser simulations and the optional native Piper consoles.

Only loopback native backends are used. Panda's self-contained Wasm files remain unchanged.
This is a local-network simulation entry point, not an internet-facing proxy.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web_wasm"
SITE = ROOT.parent.parent
NATIVE_ROOTS = (ROOT.parent / "real2sim_skydive_kit", ROOT.parent, ROOT.parent.parent)
PIPER_PORTS = {"piper": 8766, "piper_dual": 8767}
NATIVE_WEB = {"piper": "Piper/web", "piper_dual": "Piper/web_dual"}
for candidate in NATIVE_ROOTS:
    if (candidate / "real2sim_skydive_kit/Piper/web_wasm/index.html").is_file():
        NATIVE_ROOT = candidate / "real2sim_skydive_kit"
        break
    if (candidate / "Piper/web_wasm/index.html").is_file():
        NATIVE_ROOT = candidate
        break
else:
    NATIVE_ROOT = ROOT.parent
    NATIVE_WEB = {"piper": "piper-backend/web", "piper_dual": "piper-backend/web_dual"}
PIPER_WASM_ROOT = ROOT.parent / "Piper/web_wasm"
if not PIPER_WASM_ROOT.is_dir():
    PIPER_WASM_ROOT = ROOT.parent / "piper-backend/web_wasm"
HOP_BY_HOP = frozenset(("connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"))
COMPRESSIBLE = {".js", ".css", ".json", ".svg", ".html"}
STATIC_CACHE = {}


def static_content(file: Path) -> tuple[bytes, bytes, str, bool]:
    """Read immutable geometry once; gzip large text once, not on every browser load."""
    stat = file.stat()
    key = (str(file), stat.st_mtime_ns, stat.st_size)
    if key not in STATIC_CACHE:
        raw = file.read_bytes()
        compressed = gzip.compress(raw, compresslevel=6) if file.suffix in COMPRESSIBLE and len(raw) > 1024 else raw
        STATIC_CACHE[key] = (raw, compressed, hashlib.sha256(raw).hexdigest()[:20])
    raw, compressed, etag = STATIC_CACHE[key]
    return raw, compressed, etag, len(compressed) < len(raw)


def clear_cache() -> None:
    STATIC_CACHE.clear()


def gallery_html(page: str) -> str:
    """Map the static site's links and shared assets to the Jetson routes."""
    kit = 'real2sim_skydive_kit/'
    # Match the more specific routes before their parent directories.
    for source, route in (("franka_panda/web_wasm/dual/", "/panda-dual/"),
                          ("franka_panda/web_wasm/", "/"),
                          ("Piper/web_wasm/dual.html", "/piper-wasm/dual/?dual=1"),
                          ("Piper/web_wasm/", "/piper-wasm/single/")):
        page = page.replace('"' + kit + source, '"' + route)
    return page


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".wasm": "application/wasm"}

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def send_static(self, file: Path) -> None:
        raw, compressed, etag, use_gzip = static_content(file)
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            return
        gzip_ok = use_gzip and "gzip" in self.headers.get("Accept-Encoding", "")
        # Revalidate every load: deployments must take effect immediately; 304 keeps it cheap.
        cache = "public, max-age=86400" if file.suffix in {".bin", ".wasm"} else "no-cache"
        self.send_bytes(compressed if gzip_ok else raw, self.guess_type(str(file)), 200,
                        etag=etag, gzip=gzip_ok, cache=cache)

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/gallery":
            self.send_response(301)
            self.send_header("Location", "/gallery/")
            self.end_headers()
        elif path.startswith("/gallery/"):
            self.serve_gallery(path)
        elif path == "/robots.js" or path.endswith("/robots.js"):
            self.send_static(WEB / "robots.js")
        elif path == "/shared-selectors.css" or path.endswith("/shared-selectors.css"):
            self.send_static(WEB / "shared-selectors.css")
        elif path.startswith("/panda-dual/"):
            self.serve_panda_dual()
        elif path.startswith("/piper-wasm/"):
            self.serve_wasm()
        elif path.startswith("/piper/") and not path.startswith("/piper-wasm/"):
            self.serve_piper()
        elif path.startswith("/native/"):
            self.proxy_native()
        else:
            super().do_GET()

    def do_POST(self) -> None:
        if self.path.split("?", 1)[0].startswith("/native/"):
            self.proxy_native()
        else:
            self.send_error(404)

    def target(self) -> tuple[str, str, Path] | None:
        path = self.path.split("?", 1)[0]
        for prefix, folder in (("/piper/dual", "piper_dual"), ("/piper/single", "piper"), ("/native/dual", "piper_dual"), ("/native/single", "piper")):
            if path == prefix or path.startswith(prefix + "/"):
                return prefix, folder, NATIVE_ROOT / NATIVE_WEB[folder]
        return None

    def serve_gallery(self, path: str) -> None:
        # Older Jetson installations keep the gallery under web_wasm.
        site = SITE if (SITE / "index.html").is_file() else WEB / "gallery"
        if path in ("/gallery/", "/gallery/index.html"):
            if not (site / "index.html").is_file():
                self.send_error(404)
                return
            page = gallery_html((site / "index.html").read_text(encoding="utf-8"))
            self.send_bytes(page.encode(), "text/html; charset=utf-8")
            return
        docs = (site / "docs").resolve()
        file = (site / path[len("/gallery/"):]).resolve()
        if file.parent == docs and file.suffix in {".png", ".webp"} and file.is_file():
            self.send_static(file)
        else:
            self.send_error(404)

    def serve_panda_dual(self) -> None:
        directory = WEB / "dual"
        relative = self.path.split("?", 1)[0][len("/panda-dual/"):] or "index.html"
        file = (directory / relative).resolve()
        if directory.resolve() not in file.parents or not file.is_file():
            self.send_error(404)
            return
        self.send_static(file)

    def serve_wasm(self) -> None:
        path = self.path.split("?", 1)[0]
        dual = path.startswith("/piper-wasm/dual")
        prefix = "/piper-wasm/dual" if dual else "/piper-wasm/single"
        if path != prefix and path != prefix + "/" and not path.startswith(prefix + "/"):
            self.send_error(404)
            return
        directory = PIPER_WASM_ROOT
        relative = path[len(prefix):].lstrip("/") or ("dual.html" if dual else "index.html")
        file = (directory / relative).resolve()
        if directory.resolve() not in file.parents:
            self.send_error(404)
            return
        if relative in ("index.html", "dual.html"):
            page = file.read_text(encoding="utf-8").replace("<head>", f'<head><base href="{prefix}/">', 1)
            page = page.replace("../../franka_panda/web_wasm/", "/")
            if dual and "dual=1" not in self.path:
                page = page.replace('const dual=new URLSearchParams(location.search).get(\'dual\')===\'1\'', 'const dual=true')
            self.send_bytes(page.encode("utf-8"), "text/html; charset=utf-8", cache="no-cache")
        elif file.is_file():
            self.send_static(file)
        else:
            self.send_error(404)

    def serve_piper(self) -> None:
        target = self.target()
        if target is None:
            self.send_error(404)
            return
        prefix, robot, directory = target
        base = prefix[len("/piper"):]
        relative = self.path[len(prefix):].split("?", 1)[0].lstrip("/") or "index.html"
        file = (directory / relative).resolve()
        if file != directory.resolve() and directory.resolve() not in file.parents:
            self.send_error(404)
            return
        if relative == "index.html":
            base = prefix[len("/piper"):]
            selector_class = "" if robot == "piper_dual" else " native-single"
            selectors = f'''<div class="workspace-selectors{selector_class}" aria-label="机械臂与场景选择">
<label><select id="robotSelect" aria-label="选择机械臂" disabled><option value="panda">Franka Panda · 单臂</option><option value="piper">Piper · 单臂</option><option value="piper_dual">Piper · 双臂</option></select></label>
<label><span>场景</span><select id="sceneSelect" aria-label="选择当前机械臂的场景" disabled><option>正在读取场景…</option></select></label>
</div>'''
            page = file.read_text(encoding="utf-8")
            page = page.replace("<head>", f'<head><base href="/piper{base}/">', 1)
            page = page.replace('<div class="top-controls">', selectors + '<div class="top-controls">', 1)
            page = page.replace(' href="/', f' href="/piper{base}/').replace(' src="/', f' src="/piper{base}/')
            page = page.replace("</head>", f'<link rel="stylesheet" href="/piper{base}/shared-selectors.css" /></head>', 1)
            page = page.replace("</body>", f'<script src="/piper{base}/robots.js"></script></body>')
            self.send_bytes(page.encode("utf-8"), "text/html; charset=utf-8")
        elif relative == "app.js":
            script = file.read_text(encoding="utf-8")
            script = script.replace('fetch("/', f'fetch("/native{base}/').replace('post("/', f'post("/native{base}/')
            hook = f'''    SkydiveRobots.initNative({{
      robotId: currentRobotId,
      scenes: robot.scenes,
      currentScene: currentSceneId,
      onSceneChange: switchScene,
    }});
'''
            script = script.replace("    const robot = byId(currentRobotId);\n", "    const robot = byId(currentRobotId);\n\n" + hook, 1)
            script = script.replace("      currentSceneId = sceneId;\n", '      currentSceneId = sceneId;\n      document.getElementById("sceneSelect").value = currentSceneId;\n')
            self.send_bytes(script.encode("utf-8"), "text/javascript; charset=utf-8")
        elif file.is_file():
            self.send_static(file)
        else:
            self.send_error(404)

    def proxy_native(self) -> None:
        target = self.target()
        if target is None:
            self.send_error(404)
            return
        prefix, robot, _ = target
        path = self.path[len(prefix):]
        if path not in ("/api/robots", "/api/state", "/api/status", "/api/frames", "/api/action", "/api/reset", "/api/robot"):
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length > 65536:
            self.send_error(413)
            return
        body = self.rfile.read(length) if length else None
        request = Request(f"http://127.0.0.1:{PIPER_PORTS[robot]}{path}", data=body, method=self.command)
        if body:
            request.add_header("Content-Type", "application/json")
        try:
            with urlopen(request, timeout=300) as response:
                self.send_response(response.status)
                for key, value in response.headers.items():
                    if key.lower() not in HOP_BY_HOP:
                        self.send_header(key, value)
                self.end_headers()
                while data := response.read(65536):
                    self.wfile.write(data)
        except HTTPError as error:
            self.send_bytes(error.read(), error.headers.get("Content-Type", "application/json"), error.code)
        except (OSError, TimeoutError) as error:
            self.send_error(502, f"Piper simulation unavailable: {type(error).__name__}")

    def send_bytes(self, data: bytes, content_type: str, status: int = 200, etag: str | None = None,
                   gzip: bool = False, cache: str = "no-cache") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        if etag:
            self.send_header("ETag", etag)
        if gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)


class Server(ThreadingHTTPServer):
    daemon_threads = True


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8770)
    parser.add_argument("--open-browser", action="store_true")
    args = parser.parse_args()
    for robot, directory in NATIVE_WEB.items():
        if not (NATIVE_ROOT / directory / "index.html").is_file():
            parser.error(f"Missing existing Piper console: {NATIVE_ROOT / directory}")
    handler = partial(Handler, directory=str(WEB))
    with Server((args.host, args.port), handler) as server:
        host = "127.0.0.1" if args.host in ("0.0.0.0", "::") else server.server_address[0]
        url = f"http://{host}:{server.server_address[1]}/gallery/"
        print(f"Robot simulation console: {url}", flush=True)
        if args.open_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
