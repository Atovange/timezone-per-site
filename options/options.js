'use strict';

const $ = (id) => document.getElementById(id);
const tbody = document.querySelector('#rules tbody');
const rowTemplate = $('row');

let rules = [];
let enabled = true;
let lastWritten = null;
let saveTimer = null;

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  lastWritten = JSON.stringify(rules);
  return browser.storage.local.set({ rules });
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}

function updateRow(tr, rule, index) {
  const error = TZRules.validate(rule);
  tr.querySelector('.f-error').textContent = error || '';
  tr.querySelector('.f-pattern').classList.toggle('invalid', !!error && !/timezone/i.test(error));
  tr.querySelector('.f-tz').classList.toggle('invalid', !TZRules.isValidTimezone(rule.timezone));
  tr.querySelector('.f-pattern').placeholder = rule.type === 'regex' ? '^https://(www\\.)?example\\.com/' : 'example.com';
  tr.querySelector('.f-now').textContent = TZRules.isValidTimezone(rule.timezone)
    ? `${TZRules.timeIn(rule.timezone)} (${TZRules.badgeLabel(rule.timezone)})`
    : '';
  tr.classList.toggle('paused', !rule.enabled);
  tr.querySelector('.f-up').disabled = index === 0;
  tr.querySelector('.f-down').disabled = index === rules.length - 1;
}

function renderSummary() {
  $('global').checked = enabled;
  $('global-label').textContent = enabled ? 'Rules on' : 'All rules off';
  const active = rules.filter((r) => r.enabled).length;
  $('count').textContent = rules.length ? `${active} active, ${rules.length - active} paused` : '';
  $('empty').hidden = rules.length > 0;
}

function render() {
  renderSummary();

  tbody.replaceChildren();
  rules.forEach((rule, index) => {
    const tr = rowTemplate.content.firstElementChild.cloneNode(true);
    tr.dataset.id = rule.id;
    tr.querySelector('.f-enabled').checked = rule.enabled;
    tr.querySelector('.f-type').value = rule.type;
    tr.querySelector('.f-pattern').value = rule.pattern;
    tr.querySelector('.f-tz').value = rule.timezone;
    updateRow(tr, rule, index);
    tbody.append(tr);
  });
  runTest();
}

function ruleFor(el) {
  const tr = el.closest('tr');
  const index = rules.findIndex((r) => r.id === tr.dataset.id);
  return { tr, index, rule: rules[index] };
}

tbody.addEventListener('input', (e) => {
  const { tr, index, rule } = ruleFor(e.target);
  if (!rule) return;
  if (e.target.classList.contains('f-pattern')) rule.pattern = e.target.value.trim();
  else if (e.target.classList.contains('f-tz')) rule.timezone = e.target.value.trim();
  else return;
  updateRow(tr, rule, index);
  runTest();
  saveSoon();
});

tbody.addEventListener('change', (e) => {
  const { tr, index, rule } = ruleFor(e.target);
  if (!rule) return;
  if (e.target.classList.contains('f-enabled')) {
    rule.enabled = e.target.checked;
  } else if (e.target.classList.contains('f-type')) {
    rule.type = e.target.value;
    if (rule.type === 'domain') rule.pattern = TZRules.normalizeDomain(rule.pattern);
    tr.querySelector('.f-pattern').value = rule.pattern;
  } else if (e.target.classList.contains('f-pattern') && rule.type === 'domain') {
    rule.pattern = TZRules.normalizeDomain(e.target.value);
    e.target.value = rule.pattern;
  } else if (e.target.classList.contains('f-tz')) {
    if (TZRules.isValidTimezone(rule.timezone)) browser.storage.local.set({ lastTimezone: rule.timezone });
  }
  updateRow(tr, rule, index);
  renderSummary();
  runTest();
  saveNow();
});

tbody.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  const { index, rule } = ruleFor(button);
  if (!rule) return;
  if (button.classList.contains('f-delete')) {
    if (!confirm(`Delete the rule for "${rule.pattern || '(empty)'}"?\nTo keep it for later, switch it off instead.`)) return;
    rules.splice(index, 1);
  } else if (button.classList.contains('f-up') && index > 0) {
    [rules[index - 1], rules[index]] = [rules[index], rules[index - 1]];
  } else if (button.classList.contains('f-down') && index < rules.length - 1) {
    [rules[index + 1], rules[index]] = [rules[index], rules[index + 1]];
  } else {
    return;
  }
  render();
  saveNow();
});

$('add').addEventListener('click', async () => {
  const { lastTimezone = '' } = await browser.storage.local.get('lastTimezone');
  rules.push({ id: TZRules.newId(), type: 'domain', pattern: '', timezone: lastTimezone, enabled: true });
  render();
  saveNow();
  tbody.lastElementChild.querySelector('.f-pattern').focus();
});

$('global').addEventListener('change', (e) => {
  enabled = e.target.checked;
  browser.storage.local.set({ enabled });
  renderSummary();
  runTest();
});

function runTest() {
  const url = $('test-url').value.trim();
  const out = $('test-result');
  if (!url) {
    out.textContent = '';
    return;
  }
  const valid = rules.filter((r) => !TZRules.validate(r));
  const rule = TZRules.findRule(valid, url);
  if (!enabled) {
    out.textContent = 'All rules are off: this page would see UTC.';
  } else if (rule) {
    out.textContent = `Rule #${rules.indexOf(rule) + 1} (${rule.pattern}) applies: ${rule.timezone}, ${TZRules.timeIn(rule.timezone)}.`;
  } else {
    const paused = rules.find((r) => !r.enabled && TZRules.ruleMatches(r, url));
    out.textContent = paused
      ? `Only paused rule #${rules.indexOf(paused) + 1} (${paused.pattern}) matches: this page would see UTC.`
      : 'No rule matches: this page would see UTC.';
  }
}
$('test-url').addEventListener('input', runTest);

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  let dirty = false;
  if (changes.rules && JSON.stringify(changes.rules.newValue) !== lastWritten && !saveTimer) {
    rules = changes.rules.newValue || [];
    dirty = true;
  }
  if (changes.enabled) {
    enabled = changes.enabled.newValue !== false;
    dirty = true;
  }
  if (dirty) render();
});

async function init() {
  const stored = await browser.storage.local.get(['rules', 'enabled']);
  rules = stored.rules || [];
  enabled = stored.enabled !== false;
  const zones = $('zones');
  for (const z of TZRules.allTimezones()) zones.append(new Option(z));
  render();
  // Keep "time there" current.
  setInterval(() => {
    tbody.querySelectorAll('tr').forEach((tr, i) => rules[i] && updateRow(tr, rules[i], i));
  }, 30000);
}

init();
