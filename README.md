# Poker Lab — Phase 7C

An installable, bilingual live no-limit hold’em study dashboard for I Am The Casino. It is plain static HTML/CSS/JS: no API, account, dependency install, or production build step. No real-money wagering. It is an educational study tool, not a solver or a promise of results. Check cardroom rules for device use during play.

## Local preview

```sh
python -m http.server 8077 --bind 127.0.0.1
```

Open `http://127.0.0.1:8077/` or `/tw/` on that local server. Load once online before going offline. Use localhost rather than `file://` so the service worker can install. External network, articles, and newsletter links still require a connection. Opening the newsletter goes to Substack’s own signup page; this app does not collect email. The ad hook is inert.

## Tests

```sh
node --test tests/*.test.mjs
python tests/pwa.test.py
python tests/frontend_test.py   # requires Python Playwright and its Chromium browser
python tests/browser.py          # offline, routing, and link audit
```

`tests/browser.py` runs its own local server, checks the site both at `/` and under `/poker-lab/`, verifies external links by default, and requires `curl` for the latter. Set `POKER_SKIP_OUTBOUND=1` for a local-only run. `POKER_SCREENSHOTS=/absolute/path` optionally saves the desktop and mobile views.

## Release gates — not yet live

1. Get approval for the pinned commit, GitHub Pages repo, custom-domain setup, and any later inbound links from sibling sites. No network repository, CNAME, DNS, Pages, ad files, or existing websites are changed by this local stage. The public canonical URLs intentionally target the requested hostname; do not publish an interim indexed copy whose canonicals point to an unserved site.
2. Confirm control of `poker.iamthecasino.com`; provision/verify its DNS and the authorized GitHub Pages custom-domain configuration. Serve the approved commit from `poker-lab`; confirm Pages source and enforce HTTPS when available. No ad code or seller records are part of this release.
3. On the custom HTTPS host, read back the approved version. Check every `sitemap.xml` URL, robots declaration, canonical and language alternates, manifest, icon URLs, worker content type and control, both directions of the language toggle, and offline reload from a cold Traditional Chinese entry. Confirm an unknown route returns 404. Link back from the hub/network only once the target is verified live and the inbound change approved.
4. Bump the version suffix in `sw.js` whenever shipped offline HTML/assets change so the complete offline snapshot is replaced.
