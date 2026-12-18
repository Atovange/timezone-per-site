#!/usr/bin/env python3
"""Spoofed vs native: does the extension behave like the real timezone?

For each zone, site/battery.html runs a few thousand Date/Intl/Temporal
checks twice:
  - spoofed: resistFingerprinting on, this extension set to the zone;
  - native:  resistFingerprinting off, browser started with TZ=<zone>.
Every result must be identical.

One known, tolerated difference: for some historical dates (WWII "war time",
local mean time before 1900) the zone *name* in the parentheses of
Date#toString() can differ, because Intl does not expose whether such a date
was in DST. Those are reported but don't fail the test.

Usage: tests/test_differential.py [Zone/One,Zone/Two,...]
"""
import re
import sys

from common import Browser, rule, start_server

ZONES = [
    "America/New_York", "Europe/Brussels", "Asia/Kolkata", "Australia/Lord_Howe",
    "Pacific/Chatham", "America/St_Johns", "Asia/Tokyo", "Europe/Dublin",
    "America/Sao_Paulo", "UTC",
]
ZONE_NAME = re.compile(r" \([^)]*\)")


def name_only(a, b):
    return isinstance(a, str) and isinstance(b, str) and ZONE_NAME.sub("", a) == ZONE_NAME.sub("", b)


def compare(spoofed, native, zone):
    """Print differences; return (real differences, name-only differences)."""
    real = names = 0
    for key in sorted(set(spoofed) | set(native)):
        a, b = spoofed.get(key), native.get(key)
        if a == b:
            continue
        pairs = list(zip(a, b)) if isinstance(a, list) and isinstance(b, list) and len(a) == len(b) else [(a, b)]
        diffs = [(i, x, y) for i, (x, y) in enumerate(pairs) if x != y]
        bad = [d for d in diffs if not name_only(d[1], d[2])]
        names += len(diffs) - len(bad)
        if bad:
            real += len(bad)
            print(f"  FAIL {key}: {len(bad)}/{len(pairs)} differ")
            for i, x, y in bad[:4]:
                print(f"      #{i}\n        spoofed: {str(x)[:300]}\n        native:  {str(y)[:300]}")
    return real, names


def main():
    zones = sys.argv[1].split(",") if len(sys.argv) > 1 else ZONES
    port = start_server()
    page = f"http://127.0.0.1:{port}/battery.html"
    failures = 0
    with Browser(extension_pages=True) as spoof:
        spoof.install()
        for zone in zones:
            spoof.set_storage({"rules": [rule("127.0.0.1", zone)]})
            spoofed = spoof.page_output(page, timeout=60)
            with Browser(prefs={"privacy.resistFingerprinting": False}, env={"TZ": zone}) as native:
                expected = native.page_output(page, timeout=60)
            if expected["tz"] != zone:
                print(f"SKIP {zone}: the native browser reports {expected['tz']}, not the zone asked for")
                continue
            real, names = compare(spoofed, expected, zone)
            failures += real
            note = f" ({names} historical zone-name differences)" if names else ""
            print(f"{'FAIL' if real else 'PASS'} {zone}{note}")
    print(f"\n{failures} failure(s)")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
