/*
 * Isolated-world content script, registered by the background page together
 * with the current rules (TZSPOOF_RULES). It picks the rule for this frame and
 * hands the timezone to content/page.js, which runs in the page's own world.
 * Both run at document_start, in either order, before any page script.
 */
(() => {
  'use strict';

  const GET = '__tzspoof_get__';
  const SET = '__tzspoof_set__';

  function frameUrl() {
    const href = location.href;
    if (/^(https?|file|ftp):/i.test(href)) return href;
    // about:blank, about:srcdoc, blob:, data: frames follow their parent.
    try {
      if (window.parent !== window) return window.parent.location.href;
    } catch {
      /* cross-origin parent */
    }
    try {
      return new URL(href).origin !== 'null' ? new URL(href).origin + '/' : href;
    } catch {
      return href;
    }
  }

  const rule = TZRules.findRule(typeof TZSPOOF_RULES === 'undefined' ? [] : TZSPOOF_RULES, frameUrl());
  const tz = rule ? rule.timezone : '';

  const send = () => document.dispatchEvent(new CustomEvent(SET, { detail: tz }));
  document.addEventListener(GET, send, { capture: true, once: true });
  send();
})();
