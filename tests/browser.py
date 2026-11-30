"""Chromium checks for root/project deployments, links and genuine offline routing."""
import json
import mimetypes
import os
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CANON = 'https://poker.iamthecasino.com/'
VIEWPORTS = [(1440, 1000), (390, 844)]
mimetypes.add_type('application/javascript', '.mjs')


class Site(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def audit_links(ctx, pages, base):
    local = set()
    external = set()
    local_origin = urlsplit(base).netloc
    for page in pages:
        links = page.locator('a[href], link[href], script[src], img[src]').evaluate_all('''els => els.map(el => {
          const u = new URL(el.getAttribute('href') ?? el.getAttribute('src'), location.href);
          return {url:u.href, target:!u.hash || u.pathname !== location.pathname || !!document.getElementById(decodeURIComponent(u.hash.slice(1)))};
        })''')
        for link in links:
            url = link['url']
            assert link['target'], url
            parts = urlsplit(url)
            if parts.scheme not in ('http', 'https'):
                continue
            url = url.split('#', 1)[0]
            if url.startswith(CANON):
                local.add(base + url[len(CANON):])
            elif parts.netloc == local_origin:
                assert url.startswith(base), url
                local.add(url)
            else:
                external.add(url)
    for url in sorted(local):
        assert ctx.request.get(url, timeout=10000).status == 200, url
    return external


def audit_live(url):
    import subprocess
    output = subprocess.check_output(['curl', '-sS', '-L', '--max-time', '18', '-o', os.devnull, '-w', '%{http_code} %{url_effective}', url], text=True)
    status, effective = output.split(' ', 1)
    assert status == '200', (url, output)
    assert urlsplit(effective).scheme == 'https', (url, output)
    return output


with sync_playwright() as p:
    browser = p.chromium.launch()
    external = set()
    for directory, subpath, (width, height) in zip((ROOT, ROOT.parent), ('/', '/poker-lab/'), VIEWPORTS, strict=True):
        with ThreadingHTTPServer(('127.0.0.1', 0), partial(Site, directory=str(directory))) as server:
            worker = Thread(target=server.serve_forever, daemon=True)
            worker.start()
            base = f'http://127.0.0.1:{server.server_port}{subpath}'
            ctx = browser.new_context(viewport={'width': width, 'height': height})
            try:
                errors = []
                unexpected = []

                def watch(page):
                    page.on('pageerror', lambda error: errors.append(str(error)))
                    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
                    page.on('request', lambda req: unexpected.append(req.url) if req.url.startswith(('http:', 'https:')) and not req.url.startswith(base) else None)
                    return page

                # First load directly in Chinese: worker must pre-cache untouched English and privacy routes.
                page = watch(ctx.new_page())
                page.goto(base + 'tw/')
                assert page.locator('html').get_attribute('lang') == 'zh-Hant'
                page.wait_for_function('!!navigator.serviceWorker.controller')
                assert page.locator('#table').is_visible() and page.locator('#bankroll').is_visible()
                await_urls = page.evaluate('''async () => {
                  const key = (await caches.keys()).find(k => k.startsWith('poker-lab:'));
                  return (await (await caches.open(key)).keys()).map(req => req.url);
                }''')
                for path in ('', 'tw/', 'privacy.html', 'tw/privacy.html', 'manifest.json', 'assets/app.mjs', 'assets/model.mjs'):
                    assert base + path in await_urls, (base + path, await_urls)
                ctx.set_offline(True)
                offline = page.reload()
                assert offline and offline.from_service_worker
                assert page.locator('#ranges').is_visible()
                page.wait_for_function("document.body.dataset.ready === 'true'")
                assert page.locator('#grid [role=gridcell]').count() == 169
                page.locator('#matrix button[data-action=call]').click()
                assert '4-bet' in (page.locator('#grid [data-hand=AA]').get_attribute('aria-label') or '')
                before = page.locator('#out-sessionEV').inner_text()
                page.fill('#grossBBHr', '25')
                assert page.locator('#out-play').inner_text() == '可打'
                assert page.locator('#out-sessionEV').inner_text() != before
                page.locator('a[hreflang=en]').first.click()
                assert page.url == base and page.locator('html').get_attribute('lang') == 'en'
                assert page.locator('#table').is_visible()
                assert page.locator('#ranges').is_visible()
                assert page.locator('#bankroll').is_visible()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), page.url
                page.locator('a[hreflang=zh-Hant]').first.click()
                assert page.url == base + 'tw/' and page.locator('html').get_attribute('lang') == 'zh-Hant'
                page.goto(base + 'tw/privacy.html')
                page.locator('a[hreflang=en]').click()
                assert page.url == base + 'privacy.html'
                ctx.set_offline(False)
                en, zh, pre = [watch(ctx.new_page()) for _ in range(3)]
                for tab, path in ((en, ''), (zh, 'tw/'), (pre, 'tw/privacy.html')):
                    response = tab.goto(base + path)
                    assert response and response.ok
                    assert tab.evaluate('document.documentElement.scrollWidth <= innerWidth'), tab.url
                external |= audit_links(ctx, [en, zh, pre, page], base)
                for path, mime in (('manifest.json', 'application/json'), ('sw.js', 'javascript'), ('sitemap.xml', 'xml')):
                    resp = ctx.request.get(base + path)
                    assert resp.status == 200 and mime in resp.headers.get('content-type', ''), (path, resp.headers)
                manifest = json.loads(ctx.request.get(base + 'manifest.json').body())
                assert ctx.request.get(base + manifest['start_url']).status == 200
                for app_icon in manifest['icons']:
                    assert ctx.request.get(base + app_icon['src']).status == 200
                sitemap = ET.fromstring(ctx.request.get(base + 'sitemap.xml').body())
                for loc in sitemap.findall('.//{http://www.sitemaps.org/schemas/sitemap/0.9}loc'):
                    assert loc.text and loc.text.startswith(CANON)
                    assert ctx.request.get(base + loc.text[len(CANON):]).status == 200
                assert ctx.request.get(base + 'definitely-not-a-route.html').status == 404
                assert not unexpected, unexpected
                assert not errors, errors
                print(f'PASS {width}px {subpath}: both locales, offline routes from cold TW entry, PWA files, sitemap, links, 404, no third-party requests/errors')
                if folder := os.environ.get('POKER_SCREENSHOTS'):
                    Path(folder).mkdir(exist_ok=True, parents=True)
                    for tab, locale in ((en, 'en'), (zh, 'tw')):
                        tab.screenshot(path=Path(folder) / f'{locale}-{width}.png', full_page=False)
            finally:
                ctx.close()
                server.shutdown()
                worker.join()
    if os.environ.get('POKER_SKIP_OUTBOUND') != '1':
        with ThreadPoolExecutor(max_workers=8) as pool:
            for output in pool.map(audit_live, sorted(external)):
                print('PASS outbound', output)
    browser.close()
