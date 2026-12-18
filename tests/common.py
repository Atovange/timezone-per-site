"""Shared helpers for the browser tests.

The tests drive a headless LibreWolf (or Firefox) through Marionette, the
browser's built-in remote protocol, so they need no extra Python packages and
no geckodriver. Each browser gets a throwaway profile.

Environment variables:
    BROWSER   browser binary to run (default: librewolf)
"""
import functools
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "tests", "site")
BROWSER = os.environ.get("BROWSER", "librewolf")

ADDON_ID = "timezone-per-site@local"
UUID = "11111111-2222-3333-4444-555555555555"  # fixed so tests can open extension pages
EXT_URL = f"moz-extension://{UUID}"
# Zone that resistFingerprinting reports (UTC+0).
RFP_ZONE = "Atlantic/Reykjavik"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class _Handler(http.server.SimpleHTTPRequestHandler):
    """Serves tests/site with a strict CSP, like many real sites."""

    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


def start_server():
    """Start the test site server in a thread. Returns its port."""
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_Handler, directory=SITE))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_address[1]


class Browser:
    """A headless browser driven over Marionette."""

    def __init__(self, prefs=None, env=None, extension_pages=False):
        self.port = free_port()
        self.profile = tempfile.mkdtemp(prefix="tzps-profile-")
        all_prefs = {
            "marionette.port": self.port,
            "browser.shell.checkDefaultBrowser": False,
            "browser.startup.homepage_override.mstone": "ignore",
            "datareporting.policy.dataSubmissionEnabled": False,
            "xpinstall.signatures.required": False,
            "extensions.autoDisableScopes": 0,
            "extensions.webextensions.uuids": json.dumps({ADDON_ID: UUID}),
        }
        all_prefs.update(prefs or {})
        with open(os.path.join(self.profile, "user.js"), "w") as f:
            for k, v in all_prefs.items():
                f.write(f"user_pref({json.dumps(k)}, {json.dumps(v)});\n")
        e = dict(os.environ)
        e.update(env or {})
        e["MOZ_HEADLESS"] = "1"
        if extension_pages:
            # Needed to navigate to moz-extension:// pages.
            e["MOZ_REMOTE_ALLOW_SYSTEM_ACCESS"] = "1"
        self.proc = subprocess.Popen(
            [BROWSER, "--marionette", "--headless", "--no-remote", "--profile", self.profile],
            env=e, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        self.msgid = 0
        for _ in range(300):
            try:
                self.sock = socket.create_connection(("127.0.0.1", self.port), timeout=60)
                break
            except OSError:
                time.sleep(0.2)
        else:
            self.quit()
            raise RuntimeError(f"Marionette did not start ({BROWSER})")
        self._recv()  # handshake
        self.cmd("WebDriver:NewSession", {"capabilities": {}})

    def _recv(self):
        buf = b""
        while not buf.endswith(b":"):
            buf += self.sock.recv(1)
        length = int(buf[:-1])
        data = b""
        while len(data) < length:
            data += self.sock.recv(length - len(data))
        return json.loads(data)

    def cmd(self, name, params=None):
        self.msgid += 1
        data = json.dumps([0, self.msgid, name, params or {}]).encode()
        self.sock.sendall(str(len(data)).encode() + b":" + data)
        while True:
            msg = self._recv()
            if msg[0] == 1 and msg[1] == self.msgid:
                if msg[2]:
                    raise RuntimeError(f"{name}: {msg[2].get('message', msg[2])}")
                return msg[3]

    def install(self, path=ROOT, temporary=True):
        result = self.cmd("Addon:Install", {"path": path, "temporary": temporary})["value"]
        time.sleep(1)  # let the background page register its content script
        return result

    def nav(self, url):
        self.cmd("WebDriver:Navigate", {"url": url})

    def js(self, script, args=None):
        return self.cmd("WebDriver:ExecuteScript", {"script": script, "args": args or []})["value"]

    def ajs(self, script, args=None):
        return self.cmd("WebDriver:ExecuteAsyncScript", {"script": script, "args": args or []})["value"]

    def ext(self, code, args=None):
        """Run async JS in the current extension page.

        `browser` (the WebExtension API) and `args` are in scope; the value
        returned by `code` is returned here.
        """
        return self.ajs(
            "const done = arguments[arguments.length - 1];"
            "const w = window.wrappedJSObject || window; const browser = w.browser;"
            "const args = w.JSON.parse(arguments[0]);"
            f"(async () => {{ {code} }})().then("
            "  v => done(v === undefined ? null : JSON.parse(JSON.stringify(v))),"
            "  e => done({ERROR: String(e)}));",
            [json.dumps(args)],
        )

    def set_storage(self, data, clear=True):
        """Replace the extension's stored settings."""
        self.nav(f"{EXT_URL}/options/options.html")
        r = self.ext(
            ("await browser.storage.local.clear();" if clear else "")
            + "await browser.storage.local.set(args);"
            "await new Promise(r => setTimeout(r, 300)); return true;",
            data,
        )
        if r is not True:
            raise RuntimeError(f"could not set storage: {r}")

    def page_output(self, url, timeout=10):
        """Load a test page and return the JSON it writes to #out."""
        self.nav(url)
        deadline = time.time() + timeout
        while time.time() < deadline:
            text = self.js("const o = document.getElementById('out'); return o && o.textContent")
            if text:
                result = json.loads(text)
                if isinstance(result, dict) and "ERROR" in result:
                    raise RuntimeError(f"page error on {url}: {result['ERROR']}")
                return result
            time.sleep(0.1)
        raise RuntimeError(f"no output from {url}")

    def quit(self):
        try:
            self.cmd("Marionette:Quit", {"flags": ["eForceQuit"]})
        except Exception:
            pass
        try:
            self.proc.wait(10)
        except Exception:
            self.proc.kill()
        shutil.rmtree(self.profile, ignore_errors=True)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.quit()


def rule(pattern, timezone, enabled=True, type="domain", id=None):
    return {"id": id or f"{pattern}-{timezone}", "type": type, "pattern": pattern,
            "timezone": timezone, "enabled": enabled}


class Checks:
    """Collects PASS/FAIL lines and gives the exit status."""

    def __init__(self):
        self.failures = 0

    def check(self, name, got, want):
        ok = got == want
        self.failures += not ok
        print(("PASS " if ok else "FAIL ") + name)
        if not ok:
            print(f"     got:  {got}\n     want: {want}")

    def done(self):
        print(f"\n{self.failures} failure(s)")
        sys.exit(1 if self.failures else 0)
