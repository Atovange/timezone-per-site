/*
 * Keeps the isolated content script registered with the current rules, and
 * shows the spoofed UTC offset on the toolbar badge for matching tabs.
 *
 * Storage (browser.storage.local):
 *   rules:        array of rules (see shared/rules.js)
 *   enabled:      global on/off switch (default true)
 *   lastTimezone: last timezone picked, used as the default for new rules
 */
'use strict';

let registration = null;
let state = { rules: [], enabled: true };
let queue = Promise.resolve();

async function loadState() {
  const { rules = [], enabled = true } = await browser.storage.local.get(['rules', 'enabled']);
  state = { rules, enabled };
}

function activeRules() {
  if (!state.enabled) return [];
  return state.rules
    .filter((r) => r.enabled && !TZRules.validate(r))
    .map(({ type, pattern, timezone }) => ({ type, pattern, timezone, enabled: true }));
}

async function register() {
  const previous = registration;
  // Register the new script before dropping the old one so no page loads
  // in between without it.
  registration = await browser.contentScripts.register({
    matches: ['<all_urls>'],
    js: [
      { code: `var TZSPOOF_RULES = ${JSON.stringify(activeRules())};` },
      { file: 'shared/rules.js' },
      { file: 'content/bridge.js' },
    ],
    runAt: 'document_start',
    allFrames: true,
    matchAboutBlank: true,
  });
  if (previous) await previous.unregister();
}

function badgeFor(url) {
  const rule = state.enabled ? TZRules.findRule(activeRules(), url) : null;
  return rule ? TZRules.badgeLabel(rule.timezone) : '';
}

function updateBadge(tabId, url) {
  browser.browserAction.setBadgeText({ tabId, text: badgeFor(url) }).catch(() => {});
}

async function updateAllBadges() {
  for (const tab of await browser.tabs.query({})) updateBadge(tab.id, tab.url);
}

function refresh() {
  queue = queue
    .then(loadState)
    .then(register)
    .then(updateAllBadges)
    .catch((e) => console.error('[Timezone per site]', e));
  return queue;
}

browser.browserAction.setBadgeBackgroundColor({ color: '#3b5bdb' });
if (browser.browserAction.setBadgeTextColor) browser.browserAction.setBadgeTextColor({ color: '#ffffff' });

browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ('rules' in changes || 'enabled' in changes)) refresh();
});
browser.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'loading') updateBadge(tabId, tab.url);
});
// Offsets change with daylight saving time; keep badges current.
setInterval(updateAllBadges, 30 * 60 * 1000);

refresh();
