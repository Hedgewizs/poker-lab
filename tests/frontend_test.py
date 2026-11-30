"""Browser-level tracer for the Poker Lab frontend (TDD).

Run with the local Playwright venv:
  /root/.hermes/cache/scratch/pwvenv/bin/python tests/frontend_test.py

Exercises the production model.
"""
from __future__ import annotations

import functools
import http.server
import pathlib
import socketserver
import sys
import threading
import traceback

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
BASE = None


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def setUpModule():
    global BASE
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(
        ("127.0.0.1", 0), functools.partial(Handler, directory=str(ROOT))
    )
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    BASE = f"http://127.0.0.1:{httpd.server_address[1]}"
    setUpModule.httpd = httpd


def tearDownModule():
    setUpModule.httpd.shutdown()


def new_page(browser, path="/", width=1280, height=900):
    ctx = browser.new_context(viewport={"width": width, "height": height})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(BASE + path, wait_until="load")
    page.wait_for_function(
        "() => document.body.dataset.ready === 'true'", timeout=5000
    )
    return ctx, page, errors


def text(page, selector):
    return page.locator(selector).inner_text().strip()


def test_en_metadata_and_shell(browser):
    ctx, page, errors = new_page(browser)
    try:
        assert "Poker Lab" in page.title()
        assert page.locator('link[rel="canonical"]').get_attribute("href") == "https://poker.iamthecasino.com/"
        alts = {
            el.get_attribute("hreflang"): el.get_attribute("href")
            for el in page.locator('link[rel="alternate"]').all()
        }
        assert alts["en"] == "https://poker.iamthecasino.com/"
        assert alts["zh-Hant"] == "https://poker.iamthecasino.com/tw/"
        assert alts["x-default"] == "https://poker.iamthecasino.com/"
        assert page.locator('html').get_attribute("lang") == "en"
        assert page.locator('link[rel="manifest"]').get_attribute("href") == "./manifest.json"
        assert page.locator('link[rel="icon"][href="assets/icon-192.png"]').count() == 1

        pwa = page.locator('script[src="assets/pwa.js"]')
        assert pwa.count() == 1
        assert pwa.get_attribute("defer") is not None
        assert pwa.get_attribute("type") in (None, "", "text/javascript")

        nav = page.locator("header nav")
        for href in (
            "https://iamthecasino.com/directory/",
            "https://cruise.iamthecasino.com/",
            "https://iamthecasino.com/",
            "https://iamthecasinocombethehouse.substack.com/subscribe",
        ):
            assert nav.locator(f'a[href="{href}"]').count() >= 1, href
        assert page.locator('footer a[href="privacy.html"]').count() == 1
        assert page.locator('#offline-status[data-ready]').count() == 1

        # Inert ad hook only.
        hook = page.locator("[data-ad-hook]")
        assert hook.count() == 1
        assert hook.is_hidden()
        assert hook.inner_html().strip() == ""
        html = page.content()
        assert "adsbygoogle" not in html
        assert "ads.txt" not in html
        assert "googletagmanager" not in html

        # No remote scripts; local only.
        remote = page.eval_on_selector_all(
            "script[src]", "els => els.map(e => e.src).filter(s => !s.startsWith(location.origin))"
        )
        assert remote == [], remote

        # Section order: monitor first, chart second, bankroll third.
        order = page.eval_on_selector_all(
            "#table, #ranges, #bankroll", "els => els.map(e => e.id)"
        )
        assert order == ["table", "ranges", "bankroll"], order
        assert not errors, errors
    finally:
        ctx.close()


def test_table_monitor_and_presets(browser):
    ctx, page, errors = new_page(browser)
    try:
        page.locator('button[data-stakes="2/5"]').click()
        assert page.locator("#bb").input_value() == "5"
        page.fill("#grossBBHr", "12")
        page.locator("#grossBBHr").dispatch_event("input")
        page.wait_for_timeout(120)
        net = text(page, "#out-netBBHr")
        assert net not in ("", "—")
        hourly = text(page, "#out-hourlyEV")
        assert hourly not in ("", "—")
        be = text(page, "#out-breakEvenBB100")
        assert be not in ("", "—")
        fee = text(page, "#out-feeHr")
        assert fee not in ("", "—")
        assert text(page, "#out-play") not in ("", "—")
        assert text(page, "#out-score") not in ("", "—")
        assert page.locator("#table").get_attribute("data-invalid") != "true"

        page.fill("#bb", "0")
        page.locator("#bb").dispatch_event("input")
        page.wait_for_timeout(120)
        assert page.locator("#table").get_attribute("data-invalid") == "true"
        assert not errors, errors
    finally:
        ctx.close()


def test_range_matrix_keyboard_and_actions(browser):
    ctx, page, errors = new_page(browser)
    try:
        cells = page.locator('#grid [role="gridcell"]')
        assert cells.count() == 169
        assert page.locator("#grid").get_attribute("role") == "grid"

        count_before = text(page, "#range-count")
        page.locator('#matrix button[data-action="three"]').click()
        page.wait_for_timeout(80)
        assert page.locator('#matrix button[data-action="three"]').get_attribute("aria-pressed") == "true"
        assert text(page, "#range-count") != count_before

        page.locator('#matrix button[data-action="open"]').click()
        page.wait_for_timeout(80)
        assert page.locator("#grid .alt").count() > 0

        # Roving keyboard navigation on the 13x13 grid.
        first = page.locator('#grid [data-hand="AA"]')
        first.focus()
        page.keyboard.press("ArrowRight")
        active = page.evaluate("() => document.activeElement && document.activeElement.dataset.hand")
        assert active == "AKs", active
        page.keyboard.press("ArrowLeft")
        page.keyboard.press("ArrowDown")
        active = page.evaluate("() => document.activeElement && document.activeElement.dataset.hand")
        assert active == "AKo", active
        page.keyboard.press("Enter")
        page.wait_for_timeout(80)
        detail = text(page, "#hand-detail")
        assert "AKo" in detail

        # Tap/click details and accessible textual alternative.
        page.locator('#grid [data-hand="QQ"]').click()
        page.wait_for_timeout(80)
        assert "QQ" in text(page, "#hand-detail")
        assert page.locator("#range-list").count() == 1
        assert len((page.locator("#range-list").text_content() or "").strip()) > 20
        assert page.locator("#ranges").get_attribute("aria-labelledby")
        assert not errors, errors
    finally:
        ctx.close()


def test_model_units_table_read_verdict_and_four_bet(browser):
    ctx, page, errors = new_page(browser)
    try:
        page.locator('button[data-stakes="2/5"]').click()
        page.fill('#rakePct', '0')
        page.fill('#drop', '0')
        page.fill('#grossBBHr', '3')
        page.fill('#hours', '4')
        assert text(page, '#out-hourlyEV') == '+$15.00'
        assert text(page, '#out-sessionEV') == '+$60.00'
        assert text(page, '#out-play') == 'Play'
        score = text(page, '#out-score')
        note = text(page, '#table-status')
        page.fill('#pfr', '4')
        assert text(page, '#out-score') == score
        assert text(page, '#table-status') != note
        page.fill('#grossBBHr', '0')
        assert text(page, '#out-play') == 'Table Change'
        page.locator('#matrix [data-action="call"]').click()
        aa = page.locator('#grid [data-hand="AA"]')
        aa.click()
        assert '4-bet' in text(page, '#hand-detail')
        assert '4-bet' in aa.get_attribute('aria-label')
        assert not errors, errors
    finally:
        ctx.close()


def test_bankroll_links_table_and_recomputes(browser):
    ctx, page, errors = new_page(browser)
    try:
        page.fill("#grossBBHr", "9")
        page.locator("#grossBBHr").dispatch_event("input")
        page.wait_for_timeout(150)
        assert "%" in text(page, "#out-risk")
        assert text(page, "#out-requiredBuyins") not in ("", "—")
        assert text(page, "#out-kellyFraction") not in ("", "—")
        assert text(page, "#out-kellyBuyIn") not in ("", "—")
        assert text(page, "#out-availableBuyins") not in ("", "—")
        assert text(page, "#link-netBBHr") not in ("", "—")
        linked = text(page, "#link-netBBHr")
        assert text(page, "#out-netBBHr") in linked or linked in text(page, "#out-netBBHr")

        ev1 = text(page, "#out-sessionEV")
        page.fill("#hours", "6")
        page.locator("#hours").dispatch_event("input")
        page.wait_for_timeout(120)
        ev2 = text(page, "#out-sessionEV")
        assert ev1 != ev2

        # Kelly background cites Thorp, and the copy separates it from Lab assumptions.
        bank = text(page, "#bankroll")
        assert "Thorp" in bank
        page.locator('a[href*="edwardothorp.com"]').first.scroll_into_view_if_needed()
        assert page.locator('a[href*="edwardothorp.com"]').count() >= 1
        assert not errors, errors
    finally:
        ctx.close()


def test_tw_localized_and_paths(browser):
    ctx, page, errors = new_page(browser, "/tw/")
    try:
        assert page.locator("html").get_attribute("lang") == "zh-Hant"
        assert "撲克" in page.title()
        assert page.locator('link[rel="canonical"]').get_attribute("href") == "https://poker.iamthecasino.com/tw/"
        alts = {
            el.get_attribute("hreflang"): el.get_attribute("href")
            for el in page.locator('link[rel="alternate"]').all()
        }
        assert alts["en"] == "https://poker.iamthecasino.com/"
        assert alts["zh-Hant"] == "https://poker.iamthecasino.com/tw/"
        assert page.locator('link[rel="manifest"]').get_attribute("href") == "../manifest.json"
        assert page.locator('script[src="../assets/pwa.js"][defer]').count() == 1
        assert page.locator('footer a[href="privacy.html"]').count() == 1
        assert page.locator('#offline-status[data-ready]').get_attribute("data-ready")
        body = page.locator("body").inner_text()
        assert "德州撲克" in body or "撲克" in body
        assert "教育" in body
        for href in (
            "https://iamthecasino.com/directory/",
            "https://cruise.iamthecasino.com/",
            "https://iamthecasino.com/",
            "https://iamthecasinocombethehouse.substack.com/subscribe",
        ):
            assert page.locator(f'header nav a[href="{href}"]').count() >= 1, href
        assert page.locator('#grid [role="gridcell"]').count() == 169
        assert text(page, "#range-count") not in ("", "—")
        assert not errors, errors
    finally:
        ctx.close()


def test_mobile_layout_no_body_overflow(browser):
    ctx, page, errors = new_page(browser, "/", width=390, height=844)
    try:
        overflow = page.evaluate(
            "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
        )
        assert overflow <= 1, overflow
        assert page.locator("#table").is_visible()
        grid_metrics = page.evaluate(
            "() => { const g = document.querySelector('.matrix-scroll'); return [g.scrollWidth, g.clientWidth]; }"
        )
        assert grid_metrics[0] > grid_metrics[1]  # scrollable alternative to shrinking taps
        page.locator('#grid [data-hand="AA"]').click()
        assert "AA" in text(page, "#hand-detail")
        assert not errors, errors
    finally:
        ctx.close()


def main():
    setUpModule()
    failures = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, fn in sorted(globals().items()):
            if name.startswith("test_") and callable(fn):
                try:
                    fn(browser)
                    print(f"PASS {name}")
                except Exception as exc:  # noqa: BLE001 - tracer reports all failures
                    failures.append((name, exc))
                    print(f"FAIL {name}: {exc}")
                    traceback.print_exc()
        browser.close()
    tearDownModule()
    if failures:
        print(f"\n{len(failures)} failing test(s)")
        sys.exit(1)
    print("\nAll frontend tracer tests passed")


if __name__ == "__main__":
    main()
