import json
import struct
import unittest
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
HOST = 'https://poker.iamthecasino.com/'


class PwaContract(unittest.TestCase):
    def test_manifest_icons_and_routes(self):
        manifest = json.loads((ROOT / 'manifest.json').read_text())
        self.assertEqual(manifest['display'], 'standalone')
        for key in ('id', 'scope', 'start_url'):
            self.assertEqual(urljoin(HOST, manifest[key]), HOST)
        sizes = set()
        for icon in manifest['icons']:
            data = (ROOT / icon['src']).read_bytes()
            self.assertEqual(data[:8], b'\x89PNG\r\n\x1a\n')
            actual = '%sx%s' % struct.unpack('>II', data[16:24])
            self.assertEqual(icon['sizes'], actual)
            sizes.add((actual, icon['purpose']))
        self.assertEqual(sizes, {('192x192', 'any'), ('512x512', 'any'), ('512x512', 'maskable')})

    def test_sitemap_covers_exactly_the_bilingual_local_routes(self):
        tree = ET.parse(ROOT / 'sitemap.xml')
        urls = [el.text for el in tree.findall('.//{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
        self.assertCountEqual(urls, [HOST + path for path in ('', 'tw/', 'privacy.html', 'tw/privacy.html')])
        for url in urls:
            self.assertIsInstance(url, str)
            assert isinstance(url, str)
            path = urlsplit(url).path.lstrip('/')
            local = ROOT / (path if path.endswith('.html') else path + 'index.html')
            self.assertIn(f'rel="canonical" href="{url}"', local.read_text())
        self.assertIn(f'Sitemap: {HOST}sitemap.xml', (ROOT / 'robots.txt').read_text())

    def test_worker_scopes_its_offline_urls_and_avoids_third_party(self):
        worker = (ROOT / 'sw.js').read_text()
        self.assertIn('self.registration.scope', worker)
        self.assertIn('request.method', worker)
        self.assertIn('cache.addAll', worker)
        self.assertNotRegex(worker, r'https?://')
        self.assertIn('serviceWorker.register', (ROOT / 'assets/pwa.js').read_text())


if __name__ == '__main__':
    unittest.main()
