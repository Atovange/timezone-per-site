#!/usr/bin/env python3
"""Save screenshots of the options page and the popup, to eyeball the UI.

Usage: tests/screenshots.py [output folder]   (default: tests/screenshots/)
"""
import base64
import os
import sys
import time

from common import EXT_URL, ROOT, Browser, rule, start_server

out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "tests", "screenshots")
os.makedirs(out, exist_ok=True)
port = start_server()


def shot(b, name):
    png = b.cmd("WebDriver:TakeScreenshot", {"full": True})["value"]
    path = os.path.join(out, f"{name}.png")
    with open(path, "wb") as f:
        f.write(base64.b64decode(png))
    print(path)


def open_popup(b, url):
    b.nav(f"{EXT_URL}/popup/popup.html")
    time.sleep(0.3)
    b.ajs("""const [url, done] = arguments; const w = window.wrappedJSObject || window;
             w.browser.tabs.query = () => Promise.resolve([{id: -1, url}]);
             document.getElementById('zones').replaceChildren();
             w.init().then(() => done(), () => done());""", [url])


for theme, dark in (("light", 0), ("dark", 1)):
    # content-override: 0 = dark, 1 = light
    with Browser(prefs={"ui.systemUsesDarkTheme": dark, "layout.css.prefers-color-scheme.content-override": 1 - dark},
                 extension_pages=True) as b:
        b.install()
        b.set_storage({"lastTimezone": "Asia/Kolkata", "rules": [
            rule("127.0.0.1", "Asia/Kolkata"),
            rule(r"^https://calendar\.example\.com/team/", "America/New_York", type="regex"),
            rule("news.example.org", "Europe/Brussels", enabled=False),
            rule("(broken", "Asia/Tokyo", type="regex"),
        ]})
        b.cmd("WebDriver:SetWindowRect", {"width": 1100, "height": 700})
        b.nav(f"{EXT_URL}/options/options.html")
        time.sleep(0.5)
        shot(b, f"options-{theme}")
        b.cmd("WebDriver:SetWindowRect", {"width": 340, "height": 360})
        open_popup(b, f"http://127.0.0.1:{port}/tz.html")
        shot(b, f"popup-matched-{theme}")
        open_popup(b, "https://www.example.net/page")
        shot(b, f"popup-add-{theme}")
