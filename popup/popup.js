'use strict';

const $ = (id) => document.getElementById(id);
let tab = null;
let rules = [];
let enabled = true;

function suggestedDomain(host) {
  return host.replace(/^www\./, '');
}

function showReload() {
  $('reload-bar').hidden = false;
}

async function save(patch) {
  await browser.storage.local.set(patch);
  showReload();
}

function render() {
  $('global').checked = enabled;
  $('global-off').hidden = enabled;

  const url = tab && tab.url;
  const host = url ? TZRules.hostOf(url) : '';
  const supported = /^(https?|file|ftp):/.test(url || '');
  $('host').textContent = host || (url || '');
  $('unsupported').hidden = supported;
  if (!supported) {
    $('matched').hidden = true;
    $('add').hidden = true;
    return;
  }

  // The rule in effect, or else the first paused rule matching this URL.
  const rule = TZRules.findRule(rules, url) || rules.find((r) => TZRules.ruleMatches(r, url));
  $('matched').hidden = !rule;
  $('add').hidden = !!rule;

  if (rule) {
    $('rule-kind').textContent = rule.type === 'regex' ? 'regex' : 'domain';
    $('rule-pattern').textContent = rule.pattern;
    $('rule-tz').textContent = rule.timezone;
    $('rule-time').textContent = `${TZRules.timeIn(rule.timezone)} · UTC${TZRules.offsetLabel(rule.timezone)}`;
    $('rule-enabled').checked = rule.enabled;
    $('rule-enabled-label').textContent = rule.enabled ? 'Active' : 'Paused';
    $('rule-enabled').dataset.id = rule.id;
  }
}

function updatePreview() {
  const tz = $('add-tz').value.trim();
  $('add-preview').textContent = TZRules.isValidTimezone(tz)
    ? `${TZRules.timeIn(tz)} · UTC${TZRules.offsetLabel(tz)}`
    : '';
}

async function init() {
  [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const stored = await browser.storage.local.get(['rules', 'enabled', 'lastTimezone']);
  rules = stored.rules || [];
  enabled = stored.enabled !== false;

  const zones = $('zones');
  for (const z of TZRules.allTimezones()) zones.append(new Option(z));

  if (tab && tab.url) $('add-domain').value = suggestedDomain(TZRules.hostOf(tab.url));
  $('add-tz').value = stored.lastTimezone || '';
  updatePreview();
  render();
}

$('global').addEventListener('change', async (e) => {
  enabled = e.target.checked;
  await save({ enabled });
  render();
});

$('rule-enabled').addEventListener('change', async (e) => {
  const rule = rules.find((r) => r.id === e.target.dataset.id);
  if (!rule) return;
  rule.enabled = e.target.checked;
  await save({ rules });
  render();
});

$('add-tz').addEventListener('input', updatePreview);

$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rule = {
    id: TZRules.newId(),
    type: 'domain',
    pattern: TZRules.normalizeDomain($('add-domain').value),
    timezone: $('add-tz').value.trim(),
    enabled: true,
  };
  const error = TZRules.validate(rule);
  $('add-error').textContent = error || '';
  if (error) return;
  // New rules go first so they take precedence over broader ones.
  rules.unshift(rule);
  await save({ rules, lastTimezone: rule.timezone });
  render();
});

$('rule-edit').addEventListener('click', () => {
  browser.runtime.openOptionsPage();
  window.close();
});

$('manage').addEventListener('click', (e) => {
  e.preventDefault();
  browser.runtime.openOptionsPage();
  window.close();
});

$('reload').addEventListener('click', () => {
  if (tab) browser.tabs.reload(tab.id);
  window.close();
});

init();
