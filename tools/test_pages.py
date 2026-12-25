"""Run from the project root with python -m unittest discover -s tools."""
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from build_pages import ROOT, PANDA, PAGES, References, collect, export, resolve
from make_static_pages import publication_bytes, version

sys.path.insert(0, str(ROOT))
from real2sim_skydive_kit.franka_panda.server_wasm import gallery_html


class DistributionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files = collect()

    def test_browser_files_only(self):
        for name in self.files:
            self.assertNotIn('/tests/', name)
            self.assertNotIn('/models/', name)
            self.assertNotIn(Path(name).suffix, ('.py', '.cjs', '.stl', '.obj', '.xml', '.npz', '.png'))
        self.assertIn('.nojekyll', self.files)
        self.assertIn('NOTICE.md', self.files)
        self.assertIn('real2sim_skydive_kit/Piper/LICENSE', self.files)
        for page in PAGES:
            self.assertIn(page.relative_to(ROOT).as_posix(), self.files)
        self.assertEqual(sum(p.endswith('-pack.bin') for p in self.files), 5)
        self.assertEqual(sum(p.startswith('docs/') for p in self.files), 8)

    def test_gallery_routes_and_styles(self):
        html = gallery_html(self.files['index.html'].decode())
        self.assertEqual(gallery_html(html), html)  # Already mapped on older boards.
        self.assertNotIn('real2sim_skydive_kit/', html)
        parser = References()
        parser.feed(html)
        routes = [url.split('?v=')[0] for url in parser.urls]
        for path in ('/locale.css', '/locale.js', '/', '/panda-dual/', '/piper-wasm/single/',
                     '/piper-wasm/dual/?dual=1', '/arms/?robot=sawyer', '/arms/?robot=so101',
                     '/arms/?robot=so101_dual', '/arms/?robot=xle_dual'):
            self.assertIn(path, routes)

    def test_invalid_references(self):
        for url in ('/locale.js', '../server_wasm.py', 'locale.js?v=bad', 'tests/not-for-pages.js'):
            with self.subTest(url=url), self.assertRaises(ValueError):
                resolve(PANDA / 'index.html', url)
        with self.assertRaises(FileNotFoundError):
            resolve(PANDA / 'index.html', 'missing-file.js')

    def test_windows_checkout(self):
        with TemporaryDirectory() as tmp:
            text, binary = Path(tmp) / 'script.js', Path(tmp) / 'pack.bin'
            text.write_bytes(b'a\nb\n')
            expected = version(text)
            for file in (text, binary):
                file.write_bytes(b'a\r\nb\r\n')
            self.assertEqual(version(text), expected)
            self.assertEqual(publication_bytes(text), b'a\nb\n')
            self.assertEqual(publication_bytes(binary), b'a\r\nb\r\n')

    def test_repeatable_output(self):
        with TemporaryDirectory() as tmp:
            output = Path(tmp) / 'pages'
            export(self.files, output)
            export(self.files, output)
            files = {p.relative_to(output).as_posix(): p.read_bytes() for p in output.rglob('*') if p.is_file()}
            self.assertEqual(files, self.files)
            extra = output / 'extra.txt'
            extra.write_bytes(b'keep')
            with self.assertRaises(ValueError):
                export(self.files, output)
            self.assertEqual(extra.read_bytes(), b'keep')
