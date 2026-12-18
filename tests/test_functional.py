#!/usr/bin/env python3
"""Rule matching, pausing, iframes, the badge, the popup and the options page."""
import os
import subprocess
import sys
import time

from common import EXT_URL, RFP_ZONE, ROOT, Browser, Checks, rule, start_server

c = Checks()
port = start_server()
A = f"http://127.0.0.1:{port}/tz.html"
B = f"http://localhost:{port}/tz.html"
FRAMES = f"http://127.0.0.1:{port}/frames.html"


def zone(b, url):
    return b.page_output(url)["tz"]


with Browser(extension_pages=True) as b:
    b.install()

    # --- rules -------------------------------------------------------------
    c.check("no rules: page keeps the RFP zone", zone(b, A), RFP_ZONE)
    b.set_storage({"rules": [rule("127.0.0.1", "Asia/Tokyo")]})
    c.check("domain rule applies", b.page_output(A), {"tz": "Asia/Tokyo", "off": -540})
    c.check("other host untouched", zone(b, B), RFP_ZONE)
    b.set_storage({"rules": [rule("localhost", "Asia/Kolkata")]})
    c.check("domain rule on localhost", zone(b, B), "Asia/Kolkata")
    b.set_storage({"rules": [rule("127.0.0.1", "Asia/Tokyo", enabled=False)]})
    c.check("paused rule ignored", zone(b, A), RFP_ZONE)
    b.set_storage({"rules": [rule("127.0.0.1", "Asia/Tokyo", enabled=False), rule("127.0.0.1", "Europe/Paris")]})
    c.check("paused rule skipped, next rule wins", zone(b, A), "Europe/Paris")
    b.set_storage({"rules": [rule("127.0.0.1", "Asia/Tokyo"), rule("127.0.0.1", "Europe/Paris")]})
    c.check("first matching rule wins", zone(b, A), "Asia/Tokyo")
    b.set_storage({"rules": [rule("127.0.0.1", "Asia/Tokyo")], "enabled": False})
    c.check("global switch off", zone(b, A), RFP_ZONE)
    b.set_storage({"rules": [rule(r"^http://localhost:\d+/tz\.html$", "America/Denver", type="regex")]})
    c.check("regex rule matches", zone(b, B), "America/Denver")
    c.check("regex rule leaves other URLs", zone(b, A), RFP_ZONE)
    b.set_storage({"rules": [rule("(broken", "America/Denver", type="regex"), rule("localhost", "Europe/Oslo")]})
    c.check("invalid regex skipped", zone(b, B), "Europe/Oslo")
    b.set_storage({"rules": [rule("127.0.0.1", "Not/AZone"), rule("127.0.0.1", "Europe/Oslo")]})
    c.check("unknown timezone skipped", zone(b, A), "Europe/Oslo")
    b.set_storage({"rules": [rule("127.0.0.1", "Pacific/Auckland")]})
    c.check("iframes: same-origin and about:blank", b.page_output(FRAMES),
            {"top": "Pacific/Auckland", "child": "Pacific/Auckland", "blank": "Pacific/Auckland"})

    # --- shared/rules.js helpers -------------------------------------------
    b.nav(f"{EXT_URL}/options/options.html")
    c.check("matching helpers", b.ext("""
        const T = (window.wrappedJSObject || window).TZRules;
        const r = (p, t = 'domain') => ({type: t, pattern: p, timezone: 'UTC', enabled: true});
        return [
          T.ruleMatches(r('example.com'), 'https://www.example.com/x'),
          T.ruleMatches(r('example.com'), 'https://notexample.com/'),
          T.ruleMatches(r('*.example.com'), 'https://example.com/'),
          T.ruleMatches(r('https://Example.com/path'), 'https://a.example.com'),
          T.ruleMatches(r('EXAMPLE\\\\.com/Path', 'regex'), 'https://example.com/path'),
          T.normalizeDomain(' https://WWW.Foo.org/bar '),
          T.badgeLabel('Asia/Kolkata'), T.badgeLabel('UTC'),
          T.badgeLabel('America/St_Johns', new Date(Date.UTC(2024, 0, 1))),
          T.validate(r('x(', 'regex')) !== null,
          T.validate({type: 'domain', pattern: 'a.com', timezone: 'Mars/Base'}),
        ];"""),
        [True, False, True, True, True, "www.foo.org", "+5:30", "0", "-3:30", True, "Unknown timezone"])

    # --- badge ---------------------------------------------------------------
    b.set_storage({"rules": [rule("127.0.0.1", "Asia/Kolkata")]})
    options_tab = b.cmd("WebDriver:GetWindowHandle")["value"]
    site_tab = b.cmd("WebDriver:NewWindow", {"type": "tab"})["handle"]
    b.cmd("WebDriver:SwitchToWindow", {"handle": site_tab})
    b.nav(A)
    time.sleep(0.5)
    b.cmd("WebDriver:SwitchToWindow", {"handle": options_tab})
    b.nav(f"{EXT_URL}/options/options.html")
    badges = b.ext("""
        const tabs = await browser.tabs.query({});
        return Promise.all(tabs.map(async t => [new URL(t.url).protocol, await browser.browserAction.getBadgeText({tabId: t.id})]));""")
    c.check("badge shows the offset on matching tabs only", sorted(badges), [["http:", "+5:30"], ["moz-extension:", ""]])
    b.cmd("WebDriver:SwitchToWindow", {"handle": site_tab})
    b.cmd("WebDriver:CloseWindow")
    b.cmd("WebDriver:SwitchToWindow", {"handle": options_tab})

    # --- popup ---------------------------------------------------------------
    # Opened as a page, the popup's "active tab" would be itself: stub
    # tabs.query so it acts as if opened on a site, then re-run init().
    def open_popup(url):
        b.nav(f"{EXT_URL}/popup/popup.html")
        time.sleep(0.3)
        return b.ajs("""
            const [url, done] = arguments; const w = window.wrappedJSObject || window;
            w.browser.tabs.query = () => Promise.resolve([{id: -1, url}]);
            document.getElementById('zones').replaceChildren();
            w.init().then(() => done(document.getElementById('host').textContent), e => done('ERR ' + e));""", [url])

    def shown(*ids):
        return b.js("return arguments[0].map(id => !document.getElementById(id).hidden)", [list(ids)])

    b.set_storage({"rules": [rule("127.0.0.1", "Asia/Kolkata")], "lastTimezone": "Europe/Brussels"})
    c.check("popup: page without a rule", open_popup("https://www.example.net/page"), "www.example.net")
    c.check("popup: add form shown, prefilled", shown("add", "matched") + b.js(
        "return [document.getElementById('add-domain').value, document.getElementById('add-tz').value]"),
        [True, False, "example.net", "Europe/Brussels"])
    b.js("document.querySelector('#add button[type=submit]').click()")
    time.sleep(0.4)
    c.check("popup: rule added first", b.ext("return (await browser.storage.local.get('rules')).rules.map(r => [r.pattern, r.timezone, r.enabled])"),
            [["example.net", "Europe/Brussels", True], ["127.0.0.1", "Asia/Kolkata", True]])
    c.check("popup: now shows the rule and offers a reload", shown("matched", "add", "reload-bar"), [True, False, True])
    b.js("document.getElementById('rule-enabled').click()")
    time.sleep(0.3)
    c.check("popup: pausing keeps the rule", b.ext("return (await browser.storage.local.get('rules')).rules.map(r => r.enabled)"), [False, True])
    c.check("popup: paused rule still shown", [open_popup("https://example.net/")] + shown("matched", "add") +
            [b.js("return document.getElementById('rule-enabled-label').textContent")],
            ["example.net", True, False, "Paused"])
    c.check("popup: unsupported page", [open_popup("about:config")] + shown("unsupported", "add", "matched"), ["about:config", True, False, False])

    # --- options page --------------------------------------------------------
    b.set_storage({"rules": [], "lastTimezone": "Europe/Brussels"})
    b.nav(f"{EXT_URL}/options/options.html")
    time.sleep(0.4)
    b.js("document.getElementById('add').click()")
    time.sleep(0.4)
    b.js("""const i = document.querySelector('#rules tbody tr:last-child .f-pattern');
            i.value = 'https://News.Example.org/x';
            i.dispatchEvent(new Event('input', {bubbles: true})); i.dispatchEvent(new Event('change', {bubbles: true}));""")
    time.sleep(0.6)
    c.check("options: add rule, domain normalized, last timezone used",
            b.ext("return (await browser.storage.local.get('rules')).rules.map(r => [r.type, r.pattern, r.timezone, r.enabled])"),
            [["domain", "news.example.org", "Europe/Brussels", True]])
    b.js("document.querySelector('#rules tbody tr .f-enabled').click()")
    time.sleep(0.4)
    c.check("options: pausing keeps the rule", b.ext("return (await browser.storage.local.get('rules')).rules.map(r => r.enabled)"), [False])
    c.check("options: paused row and count", b.js(
        "return [document.querySelector('#rules tbody tr').classList.contains('paused'), document.getElementById('count').textContent]"),
        [True, "0 active, 1 paused"])
    b.js("""const s = document.querySelector('#rules tbody tr .f-type'); s.value = 'regex';
            s.dispatchEvent(new Event('change', {bubbles: true}));
            const i = document.querySelector('#rules tbody tr .f-pattern'); i.value = '(unclosed';
            i.dispatchEvent(new Event('input', {bubbles: true}));""")
    time.sleep(0.6)
    c.check("options: invalid regex flagged",
            b.js("return document.querySelector('#rules tbody tr .f-error').textContent.startsWith('Invalid regex')"), True)
    b.js("const t = document.getElementById('test-url'); t.value = 'https://x.org'; t.dispatchEvent(new Event('input'));")
    c.check("options: URL tester", b.js("return document.getElementById('test-result').textContent"),
            "No rule matches: this page would see UTC.")

# --- packaged .xpi, installed for good ---------------------------------------
xpi = subprocess.run([os.path.join(ROOT, "build.sh")], capture_output=True, text=True, check=True).stdout.strip()
with Browser(extension_pages=True) as b:
    b.install(os.path.join(ROOT, xpi), temporary=False)
    b.set_storage({"rules": [rule("127.0.0.1", "America/Los_Angeles")]})
    c.check("packaged .xpi installs and works", zone(b, A), "America/Los_Angeles")

c.done()
