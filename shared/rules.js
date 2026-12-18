/*
 * Rule matching shared by the background page, popup, options page and the
 * isolated content script.
 *
 * A rule: { id, type: 'domain' | 'regex', pattern, timezone, enabled }
 *  - domain: "example.com" matches example.com and every subdomain;
 *            "*.example.com" is accepted and means the same.
 *  - regex:  tested (case-insensitive) against the full URL.
 * The first enabled rule that matches wins.
 */
var TZRules = (() => {
  'use strict';

  const regexCache = new Map();

  function compileRegex(pattern) {
    if (regexCache.has(pattern)) return regexCache.get(pattern);
    let re = null;
    try {
      re = new RegExp(pattern, 'i');
    } catch {
      re = null;
    }
    regexCache.set(pattern, re);
    return re;
  }

  function normalizeDomain(input) {
    let d = String(input || '').trim().toLowerCase();
    if (d.includes('://')) {
      try {
        d = new URL(d).hostname;
      } catch {
        /* keep as typed */
      }
    }
    return d.replace(/^\*\./, '').replace(/^\.+|\.+$/g, '').replace(/\/.*$/, '');
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.toLowerCase().replace(/\.$/, '');
    } catch {
      return '';
    }
  }

  function ruleMatches(rule, url) {
    if (!rule || !rule.pattern || !url) return false;
    if (rule.type === 'regex') {
      const re = compileRegex(rule.pattern);
      return !!re && re.test(url);
    }
    const domain = normalizeDomain(rule.pattern);
    const host = hostOf(url);
    return !!domain && !!host && (host === domain || host.endsWith('.' + domain));
  }

  function findRule(rules, url) {
    for (const rule of rules || []) {
      if (rule.enabled && ruleMatches(rule, url)) return rule;
    }
    return null;
  }

  function isValidTimezone(tz) {
    if (!tz) return false;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }

  function regexError(pattern) {
    try {
      new RegExp(pattern, 'i');
      return null;
    } catch (e) {
      return e.message;
    }
  }

  function validate(rule) {
    if (!rule.pattern || !String(rule.pattern).trim()) return 'Pattern is empty';
    if (rule.type === 'regex') {
      const err = regexError(rule.pattern);
      if (err) return `Invalid regex: ${err}`;
    } else if (!normalizeDomain(rule.pattern)) {
      return 'Invalid domain';
    }
    if (!isValidTimezone(rule.timezone)) return 'Unknown timezone';
    return null;
  }

  // "+05:30", "-08:00", "+00:00" for the given zone at the given instant.
  function offsetLabel(tz, date = new Date()) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
        .formatToParts(date);
      const name = (parts.find((p) => p.type === 'timeZoneName') || {}).value || '';
      const m = /([+-]\d\d:\d\d)/.exec(name);
      return m ? m[1] : '+00:00';
    } catch {
      return '';
    }
  }

  // Compact label for the toolbar badge: "+1", "-5", "+5:30", "0".
  function badgeLabel(tz, date = new Date()) {
    const label = offsetLabel(tz, date);
    const m = /^([+-])(\d\d):(\d\d)$/.exec(label);
    if (!m) return '';
    const hours = String(Number(m[2]));
    if (hours === '0' && m[3] === '00') return '0';
    return m[1] + hours + (m[3] === '00' ? '' : ':' + m[3]);
  }

  function timeIn(tz, date = new Date()) {
    try {
      return date.toLocaleString(undefined, {
        timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  function allTimezones() {
    let zones = [];
    try {
      zones = Intl.supportedValuesOf('timeZone');
    } catch {
      zones = [];
    }
    if (!zones.includes('UTC')) zones = ['UTC', ...zones];
    return zones;
  }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  return {
    normalizeDomain, hostOf, ruleMatches, findRule, isValidTimezone, validate,
    offsetLabel, badgeLabel, timeIn, allTimezones, newId,
  };
})();
