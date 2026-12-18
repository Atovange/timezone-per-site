/*
 * Runs in the page's own JavaScript world (MAIN) at document_start, before any
 * page script. It stays inert until the isolated content script (bridge.js),
 * which knows the rules, tells it which timezone to use for this document.
 *
 * Patched: Date (constructor, parse, local getters/setters, string methods,
 * getTimezoneOffset), Intl.DateTimeFormat default timeZone, and Temporal.Now.
 */
(() => {
  'use strict';

  const GET = '__tzspoof_get__';
  const SET = '__tzspoof_set__';

  const onSet = (event) => {
    document.removeEventListener(SET, onSet, true);
    const tz = event.detail;
    if (typeof tz === 'string' && tz) {
      try {
        install(tz);
      } catch (e) {
        console.error('[Timezone per site] failed to apply', tz, e);
      }
    }
  };
  document.addEventListener(SET, onSet, true);
  // If the bridge already ran, it answers synchronously; otherwise it sends
  // SET itself when it starts. Both happen before any page script runs.
  document.dispatchEvent(new CustomEvent(GET));

  function install(tz) {
    const { apply, construct, defineProperty } = Reflect;
    const OrigDate = Date;
    const DP = OrigDate.prototype;
    const OrigDTF = Intl.DateTimeFormat;
    const origParse = OrigDate.parse;
    const origUTC = OrigDate.UTC;
    const origNow = OrigDate.now;
    const getTime = DP.getTime;
    const setTime = DP.setTime;
    const origGetTimezoneOffset = DP.getTimezoneOffset;
    const formatToParts = OrigDTF.prototype.formatToParts;
    const ObjectCreate = Object.create;
    const MapGet = Map.prototype.get;
    const MapSet = Map.prototype.set;
    const MapClear = Map.prototype.clear;
    const WeakMapGet = WeakMap.prototype.get;
    const WeakMapSet = WeakMap.prototype.set;
    const RegExpTest = RegExp.prototype.test;
    const ToPrimitive = Symbol.toPrimitive;
    const { floor, min, abs, trunc } = Math;

    // Throws a RangeError for an unknown zone: nothing gets patched then.
    const partsFormatter = new OrigDTF('en-US', {
      timeZone: tz, hourCycle: 'h23', era: 'short',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    const nameFormatter = new OrigDTF(undefined, { timeZone: tz, timeZoneName: 'long' });

    const U = {};
    for (const k of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
      U['get' + k] = DP['getUTC' + k];
      if (k !== 'Day') U['set' + k] = DP['setUTC' + k];
    }

    // Scratch Date holding a "local wall clock as if UTC" value.
    const scratch = new OrigDate(0);
    const onScratch = (L, fn, args) => {
      apply(setTime, scratch, [L]);
      return apply(fn, scratch, args || []);
    };
    // Read one field of a wall-clock time. Near the ends of the Date range the
    // wall clock can lie outside it: shift by 400 years, the Gregorian cycle,
    // which keeps month, day and weekday.
    const CYCLE = 146097 * 864e5;
    const field = (L, getter) => {
      const shift = L > 8.64e15 ? -1 : L < -8.64e15 ? 1 : 0;
      const v = onScratch(L + shift * CYCLE, getter);
      return getter === U.getFullYear ? v - shift * 400 : v;
    };

    // ---- timezone math ---------------------------------------------------

    // Offset (ms, local - UTC) of the target zone at UTC time t.
    function computeOffset(t) {
      // Lookups around the ends of the Date range may fall just outside it.
      if (t > 8.64e15) t = 8.64e15;
      else if (t < -8.64e15) t = -8.64e15;
      const sec = t - (((t % 1000) + 1000) % 1000);
      const parts = apply(formatToParts, partsFormatter, [sec]);
      let year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0, bc = false;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        switch (p.type) {
          case 'year': year = +p.value; break;
          case 'month': month = +p.value; break;
          case 'day': day = +p.value; break;
          case 'hour': hour = +p.value; break;
          case 'minute': minute = +p.value; break;
          case 'second': second = +p.value; break;
          case 'era': bc = p.value[0] === 'B'; break;
        }
      }
      if (bc) year = 1 - year;
      // Keep the wall clock inside the Date range (see CYCLE above).
      const shift = year > 200000 ? 1 : year < -200000 ? -1 : 0;
      apply(setTime, scratch, [0]);
      apply(U.setFullYear, scratch, [year - shift * 400, month - 1, day]);
      const local = apply(U.setHours, scratch, [hour % 24, minute, second, 0]) + shift * CYCLE;
      return local - sec;
    }

    // Offsets only change at transitions, so cache per 15-minute bucket when
    // both ends of the bucket agree.
    const BUCKET = 9e5;
    const cache = new Map();
    function offsetAt(t) {
      const b = floor(t / BUCKET);
      const hit = apply(MapGet, cache, [b]);
      if (hit !== undefined) return hit;
      const start = b * BUCKET;
      const o1 = computeOffset(start);
      const o2 = computeOffset(start + BUCKET - 1);
      if (o1 !== o2) return computeOffset(t);
      if (cache.size > 20000) apply(MapClear, cache, []);
      apply(MapSet, cache, [b, o1]);
      return o1;
    }

    const toLocal = (t) => t + offsetAt(t);

    // Wall clock (as if UTC) -> UTC time. Ambiguous times (clocks going back)
    // resolve to the earlier instant; times in a gap (clocks going forward)
    // use the offset from before the transition, like the native engine.
    function toUTC(L) {
      if (L !== L) return NaN;
      const before = offsetAt(L - 864e5);
      const after = offsetAt(L + 864e5);
      const t1 = L - before;
      const t2 = L - after;
      const ok1 = toLocal(t1) === L;
      const ok2 = toLocal(t2) === L;
      if (ok1 && ok2) return min(t1, t2);
      if (ok1) return t1;
      if (ok2) return t2;
      if (before !== after) return t1;
      const t3 = L - offsetAt(L - offsetAt(L));
      return toLocal(t3) === L ? t3 : t1;
    }

    // ---- helpers -----------------------------------------------------------

    const nativeNames = new WeakMap();
    function define(obj, name, value, nativeName) {
      apply(WeakMapSet, nativeNames, [value, nativeName || name]);
      defineProperty(obj, name, { value, writable: true, enumerable: false, configurable: true });
    }
    function setLength(fn, n) {
      defineProperty(fn, 'length', { value: n, configurable: true });
      return fn;
    }

    const timeOf = (d) => apply(getTime, d, []); // TypeError if not a Date

    function isDate(v) {
      if (v === null || typeof v !== 'object') return false;
      try { apply(getTime, v, []); return true; } catch { return false; }
    }

    function toPrimitive(v) {
      if (v === null || (typeof v !== 'object' && typeof v !== 'function')) return v;
      const exotic = v[ToPrimitive];
      if (exotic != null) {
        const r = apply(exotic, v, ['default']);
        if (r === null || (typeof r !== 'object' && typeof r !== 'function')) return r;
        throw new TypeError('can\'t convert to primitive');
      }
      const methods = ['valueOf', 'toString'];
      for (let i = 0; i < 2; i++) {
        const f = v[methods[i]];
        if (typeof f === 'function') {
          const r = apply(f, v, []);
          if (r === null || (typeof r !== 'object' && typeof r !== 'function')) return r;
        }
      }
      throw new TypeError('can\'t convert to primitive');
    }

    function withTimeZone(options) {
      if (options === undefined) return { timeZone: tz };
      if (options === null) return options; // let the native code throw
      const o = Object(options);
      if (o.timeZone !== undefined) return options;
      return ObjectCreate(o, { timeZone: { value: tz, enumerable: true } });
    }

    // ---- parsing -----------------------------------------------------------

    // Strings the engine reads as UTC or with their own zone; anything else
    // is a local wall-clock time.
    const ISO_DATE_ONLY = /^[+-]?\d{4,6}(?:-\d\d(?:-\d\d)?)?$/;
    const ZONE_INFO = [
      /\dz(?![a-z])/i,
      /(?:^|[^a-z])(?:gmt|utc|ut|[ecmp][sd]t)(?![a-z])/i,
      /\d:\d\d(?::\d\d(?:[.,]\d+)?)?\s*(?:[ap]\.?m\.?\s*)?[+-]\d{1,2}(?::?\d\d)?(?!\d)/i,
    ];
    const matches = (re, s) => apply(RegExpTest, re, [s]);

    function parse(value) {
      const s = `${value}`;
      const t = apply(origParse, OrigDate, [s]);
      if (t !== t || matches(ISO_DATE_ONLY, s)) return t;
      for (let i = 0; i < ZONE_INFO.length; i++) if (matches(ZONE_INFO[i], s)) return t;
      // The engine read it in its own zone (UTC under resistFingerprinting).
      const engineOffset = -apply(origGetTimezoneOffset, new OrigDate(t), []) * 6e4;
      return toUTC(t + engineOffset);
    }

    // ---- string formatting -------------------------------------------------

    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pad = (n, w = 2) => `${n}`.padStart(w, '0');

    function datePart(L) {
      const y = field(L, U.getFullYear);
      const year = y < 0 ? `-${pad(-y, 4)}` : pad(y, 4);
      return `${DAYS[field(L, U.getDay)]} ${MONTHS[field(L, U.getMonth)]} ${pad(field(L, U.getDate))} ${year}`;
    }

    function nameAt(t) {
      const parts = apply(formatToParts, nameFormatter, [t]);
      for (let i = 0; i < parts.length; i++) if (parts[i].type === 'timeZoneName') return parts[i].value;
      return '';
    }

    // The engine names the zone with today's standard or daylight name
    // ("Eastern Standard Time"), picked by whether the date is in DST, even
    // where ICU has no name for that date (it says "GMT-04:56:02" for LMT).
    const GMT_FALLBACK = /^GMT(?:[+-]|$)/;
    const yearStart = (y, m) => onScratch(0, U.setFullYear, [y, m, 1]);
    const inRange = (t) => t === t && t >= -8.64e15 && t <= 8.64e15;
    let names = null;
    function currentNames() {
      if (names) return names;
      const y = onScratch(apply(origNow, OrigDate, []), U.getFullYear);
      const jan = yearStart(y, 0), jul = yearStart(y, 6);
      const oj = offsetAt(jan), ol = offsetAt(jul);
      names = { standard: nameAt(oj <= ol ? jan : jul), daylight: oj === ol ? null : nameAt(oj < ol ? jul : jan) };
      return names;
    }
    function daylightName() {
      const n = currentNames();
      if (n.daylight) return n.daylight;
      // No DST today: look for the most recent year that had it.
      const now = onScratch(apply(origNow, OrigDate, []), U.getFullYear);
      for (let y = now - 1; y > now - 100; y--) {
        const jan = yearStart(y, 0), jul = yearStart(y, 6);
        const oj = offsetAt(jan), ol = offsetAt(jul);
        if (oj === ol) continue;
        const name = nameAt(oj < ol ? jul : jan);
        if (!matches(GMT_FALLBACK, name)) return (n.daylight = name);
      }
      n.daylight = matches(/Standard/, n.standard) ? n.standard.replace('Standard', 'Daylight') : n.standard;
      return n.daylight;
    }
    function zoneName(t) {
      const n = currentNames();
      const name = nameAt(t);
      if (name === n.standard || (name && name === n.daylight)) return name;
      let dst;
      if (matches(/Daylight|Summer/, name)) {
        dst = true;
      } else if (matches(/Standard|Mean Time/, name)) {
        dst = false;
      } else {
        // In DST when ahead of the smaller of that year's January/July offsets.
        const off = offsetAt(t);
        const y = field(t, U.getFullYear);
        let std = off;
        for (let m = 0; m <= 6; m += 6) if (inRange(yearStart(y, m))) std = min(std, offsetAt(yearStart(y, m)));
        dst = off > std;
      }
      return dst ? daylightName() : n.standard;
    }

    function timePart(t, L) {
      const off = L - t;
      const a = floor(abs(off) / 6e4);
      const name = zoneName(t);
      return `${pad(field(L, U.getHours))}:${pad(field(L, U.getMinutes))}:${pad(field(L, U.getSeconds))}` +
        ` GMT${off < 0 ? '-' : '+'}${pad(floor(a / 60))}${pad(a % 60)}${name ? ` (${name})` : ''}`;
    }

    // ---- Date.prototype ----------------------------------------------------

    const getters = {
      getFullYear: U.getFullYear, getMonth: U.getMonth, getDate: U.getDate, getDay: U.getDay,
      getHours: U.getHours, getMinutes: U.getMinutes, getSeconds: U.getSeconds,
      getMilliseconds: U.getMilliseconds,
    };
    for (const name of Object.keys(getters)) {
      const utc = getters[name];
      const fn = ({ [name]() {
        const t = timeOf(this);
        return t !== t ? NaN : field(toLocal(t), utc);
      } })[name];
      define(DP, name, fn);
    }

    const setters = {
      setMilliseconds: [U.setMilliseconds, 1], setSeconds: [U.setSeconds, 2],
      setMinutes: [U.setMinutes, 3], setHours: [U.setHours, 4], setDate: [U.setDate, 1],
      setMonth: [U.setMonth, 2], setFullYear: [U.setFullYear, 3],
    };
    for (const name of Object.keys(setters)) {
      const [utc, length] = setters[name];
      const fn = ({ [name](...args) {
        const t = timeOf(this);
        // setUTCFullYear treats NaN as +0, which here means local midnight 1970-01-01.
        const L = onScratch(t !== t ? NaN : toLocal(t), utc, args);
        return apply(setTime, this, [toUTC(L)]);
      } })[name];
      define(DP, name, setLength(fn, length));
    }

    if (typeof DP.getYear === 'function') {
      define(DP, 'getYear', ({ getYear() {
        const t = timeOf(this);
        return t !== t ? NaN : field(toLocal(t), U.getFullYear) - 1900;
      } }).getYear);
    }
    if (typeof DP.setYear === 'function') {
      define(DP, 'setYear', ({ setYear(year) {
        const t = timeOf(this);
        let y = +year;
        if (y !== y) return apply(setTime, this, [NaN]);
        y = trunc(y);
        if (y >= 0 && y <= 99) y += 1900;
        const L = onScratch(t !== t ? 0 : toLocal(t), U.setFullYear, [y]);
        return apply(setTime, this, [toUTC(L)]);
      } }).setYear);
    }

    define(DP, 'getTimezoneOffset', ({ getTimezoneOffset() {
      const t = timeOf(this);
      return t !== t ? NaN : -offsetAt(t) / 6e4;
    } }).getTimezoneOffset);

    const dateToString = (t) => {
      if (t !== t) return 'Invalid Date';
      const L = toLocal(t);
      return `${datePart(L)} ${timePart(t, L)}`;
    };
    define(DP, 'toString', ({ toString() { return dateToString(timeOf(this)); } }).toString);
    define(DP, 'toDateString', ({ toDateString() {
      const t = timeOf(this);
      return t !== t ? 'Invalid Date' : datePart(toLocal(t));
    } }).toDateString);
    define(DP, 'toTimeString', ({ toTimeString() {
      const t = timeOf(this);
      return t !== t ? 'Invalid Date' : timePart(t, toLocal(t));
    } }).toTimeString);

    for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
      const orig = DP[name];
      define(DP, name, ({ [name](...args) {
        args[1] = withTimeZone(args[1]);
        return apply(orig, this, args);
      } })[name]);
    }

    // ---- Date constructor ----------------------------------------------------

    const DateProxy = new Proxy(OrigDate, {
      apply() {
        return dateToString(apply(origNow, OrigDate, []));
      },
      construct(target, args, newTarget) {
        let tv;
        if (args.length === 0) {
          return construct(target, [], newTarget);
        } else if (args.length === 1) {
          const v = args[0];
          if (isDate(v)) {
            tv = timeOf(v);
          } else {
            const p = toPrimitive(v);
            tv = typeof p === 'string' ? parse(p) : p;
          }
        } else {
          tv = toUTC(apply(origUTC, OrigDate, args));
        }
        return construct(target, [tv], newTarget);
      },
    });
    apply(WeakMapSet, nativeNames, [DateProxy, 'Date']);
    define(OrigDate, 'parse', setLength(({ parse(s) { return parse(s); } }).parse, 1));
    define(DP, 'constructor', DateProxy, 'Date');
    define(window, 'Date', DateProxy);

    // ---- Intl.DateTimeFormat -------------------------------------------------

    const DTFProxy = new Proxy(OrigDTF, {
      apply(target, thisArg, args) {
        return apply(target, thisArg, [args[0], withTimeZone(args[1])]);
      },
      construct(target, args, newTarget) {
        return construct(target, [args[0], withTimeZone(args[1])], newTarget);
      },
    });
    apply(WeakMapSet, nativeNames, [DTFProxy, 'DateTimeFormat']);
    define(OrigDTF.prototype, 'constructor', DTFProxy, 'DateTimeFormat');
    define(Intl, 'DateTimeFormat', DTFProxy);

    // ---- Temporal ------------------------------------------------------------

    if (typeof Temporal === 'object' && Temporal && Temporal.Now) {
      const Now = Temporal.Now;
      define(Now, 'timeZoneId', ({ timeZoneId() { return tz; } }).timeZoneId);
      for (const name of ['zonedDateTimeISO', 'plainDateTimeISO', 'plainDateISO', 'plainTimeISO']) {
        const orig = Now[name];
        if (typeof orig !== 'function') continue;
        define(Now, name, ({ [name](...args) {
          if (args[0] === undefined) args[0] = tz;
          return apply(orig, Now, args);
        } })[name]);
      }
      const IP = Temporal.Instant && Temporal.Instant.prototype;
      if (IP && typeof IP.toLocaleString === 'function') {
        const orig = IP.toLocaleString;
        define(IP, 'toLocaleString', ({ toLocaleString(...args) {
          args[1] = withTimeZone(args[1]);
          return apply(orig, this, args);
        } }).toLocaleString);
      }
    }

    // ---- keep patched functions looking native ---------------------------------

    const origFnToString = Function.prototype.toString;
    define(Function.prototype, 'toString', ({ toString() {
      const name = apply(WeakMapGet, nativeNames, [this]);
      return name === undefined
        ? apply(origFnToString, this, [])
        : `function ${name}() {\n    [native code]\n}`;
    } }).toString);
  }
})();
