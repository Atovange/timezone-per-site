# Timezone per Site

A LibreWolf/Firefox extension that gives chosen websites a real timezone while
`privacy.resistFingerprinting` keeps every other site on UTC.

- **Domain rules**: `example.com` matches `example.com` and all its subdomains.
- **Regex rules** are tested case-insensitively against the full URL, e.g.
  `^https://calendar\.example\.com/team/`.
- **Pause** any rule with its switch, or pause them all with the switch at the
  top. Paused rules are kept, not deleted.
- Rules are checked top to bottom and the first active match wins. Reorder them
  with the arrows.
- The toolbar badge shows the UTC offset in use on the current tab, for
  example `+1` or `+5:30`.

## Install

Build the package with `./build.sh`, which writes `dist/timezone-per-site-<version>.xpi`.

**Permanent install (unsigned):**
1. Open `about:config` and set `xpinstall.signatures.required` to `false`.
2. Open `about:addons`, click the gear icon, choose *Install Add-on From File…*
   and pick the `.xpi` file.

**Temporary install (removed when the browser restarts):** open
`about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on…* and pick
`manifest.json`.

Requires Firefox/LibreWolf 128 or later.

## Use

- On a site: click the toolbar button, check the domain and timezone, then
  click **Add rule** and **Reload**.
- To edit all rules, add regex rules, or test which rule a URL gets, open
  **Manage all rules** (or the add-on's *Preferences*).
- Changes apply the next time a page loads.

## How it works

- `content/page.js` runs in the page's own JavaScript world at
  `document_start`, before any page script. It does nothing until it is told a
  timezone. Then it patches the following:
  - `Date`: the constructor, `Date()`, `Date.parse`, the local getters and
    setters, `getTimezoneOffset`, `toString`, `toDateString`, `toTimeString`
    and `toLocale*String`.
  - The default `timeZone` of `Intl.DateTimeFormat`.
  - `Temporal.Now`.
- `content/bridge.js` runs in the extension's isolated world and gets the
  current rules with no delay: the background page registers it through
  `contentScripts.register` with the rules built in. It picks the rule for the
  frame's URL and passes the timezone to `page.js` with a DOM event. A strict
  Content-Security-Policy on the page doesn't block this.
- Timezone math uses `Intl` with an explicit `timeZone`, which
  `resistFingerprinting` doesn't change.

I tested it against LibreWolf 161 in a differential test. LibreWolf with RFP
and this extension spoofing a zone had to give the same results as LibreWolf
without RFP running natively in that zone (`TZ=…`). The test covered 10 zones,
including New York, Lord Howe, Chatham, St John's, Dublin and São Paulo. It
checked these:
- Getters every 37 minutes through 2024, and every 9 days from 1850 to 1990.
- About 35,000 local-time constructions.
- 42 date-string formats.
- Setters across DST transitions.
- `Intl` and `Temporal`.
- Subclassing.

All the numbers matched.

## Tests

```sh
tests/run.sh                      # everything, about 2 minutes
tests/test_functional.py          # rules, pausing, iframes, badge, popup, options page, packaged .xpi
tests/test_differential.py        # spoofed vs. native, for the zones listed in the file
tests/test_differential.py Asia/Tokyo,Europe/Paris   # or for chosen zones
tests/screenshots.py              # light and dark screenshots of the UI, in tests/screenshots/
```

The tests need `python3`, `zip` and LibreWolf. No Python packages or
geckodriver are needed: the tests drive a headless browser over Marionette,
using a throwaway profile, so your own profile is never touched. To use
Firefox instead, set `BROWSER=firefox`. Each test page is served locally with a
strict Content-Security-Policy, as many real sites use.

## Limitations

- **Web Workers and Service Workers** still see UTC. Content scripts can't run
  in them.
- **Frames** are matched against their own URL, so a cross-origin iframe needs
  its own rule. `about:blank` frames follow their parent.
- **Browser startup**: a tab that loads before the extension has started can
  show UTC until you reload it.
- For some historical dates, such as WWII "war time" or local mean time
  before 1900, the zone name inside `Date#toString()`'s parentheses can differ
  from what the browser would print. The time and offset are still correct.
- A site that has a rule sees the timezone you chose. That makes you more
  identifiable to that site than RFP's UTC does. That is the point of the rule,
  but only add rules for sites where you want it.

## License

[MIT](LICENSE)
