(() => { try {
const R = {};
const pick = (d) => [d.getTime(), d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds(), d.getTimezoneOffset()].join(',');
const strs = (d) => [d.toString(), d.toDateString(), d.toTimeString(), d.toLocaleString('en-US'), d.toLocaleDateString('en-GB'),
  d.toLocaleTimeString('en-US', {timeZoneName: 'short'}), new Intl.DateTimeFormat('en-US', {dateStyle: 'full', timeStyle: 'long'}).format(d)].join(' | ');
R.tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
R.tz2 = new Intl.DateTimeFormat('en-US', {hour: 'numeric'}).resolvedOptions().timeZone;
R.callDTF = Intl.DateTimeFormat().resolvedOptions().timeZone;
R.typeofDate = typeof Date() + ':' + Date().length;
// Getters over 2024, every 37 minutes
const g = []; const s = [];
const start = Date.UTC(2024, 0, 1), end = Date.UTC(2025, 0, 1);
for (let t = start; t < end; t += 37 * 60000) { const d = new Date(t); g.push(pick(d)); if (g.length % 97 === 0) s.push(strs(d)); }
R.getters2024 = g; R.strings2024 = s;
// History: every 9 days 1850..1990
const h = []; const hs = [];
for (let t = Date.UTC(1850, 0, 1); t < Date.UTC(1990, 0, 1); t += 9 * 864e5 + 3600e3) { const d = new Date(t); h.push(pick(d)); if (h.length % 50 === 0) hs.push(strs(d)); }
R.history = h; R.historyStrings = hs;
R.extremes = [-62198755200000, -62135596800001, -1e14, 8.64e15, -8.64e15, 253402300800000].map(t => { const d = new Date(t); return pick(d) + ' ' + d.toString(); });
// Constructor from local components: every 15 minutes through 2024 (overflowing minutes)
const c = [];
for (let m = 0; m < 366 * 24 * 60; m += 15) c.push(new Date(2024, 0, 1, 0, m).getTime());
R.ctor = c;
R.ctorMisc = [[2024, 2], [99, 0], [0, 0], [-1, 0], [2024, 0, 1, 0, 0, 0, 500], [2024, 13, 40, 25, 61, 61, 1001], [1900, 0, 1], [1850, 5, 5, 12], [NaN, 0], [2024, 'x']]
  .map(a => new Date(...a).getTime());
R.dateCall = [new Date(new Date(2024, 5, 1)).getTime(), new Date({valueOf() { return 5; }}).getTime(), new Date({toString() { return '2024-03-10T02:30'; }, valueOf: undefined}).getTime(), new Date(undefined).getTime(), new Date(null).getTime(), new Date(true).getTime()];
// Parsing
const P = ['2024-03-10T02:30', '2024-03-10T02:30:00', '2024-03-10', '2024-03', '2024', '2024-03-10T02:30Z', '2024-03-10T02:30:00+05:00',
  '2024/03/10 02:30', 'March 10, 2024 02:30:00', 'Mar 10 2024', 'Sun Mar 10 2024 02:30:00 GMT-0500 (EST)', 'Sun, 10 Mar 2024 07:30:00 GMT',
  '10 Mar 2024 07:30 UTC', '2024-11-03T01:30', '11/3/2024 1:30 AM', '2024-11-03 01:30', '2024-1-5', 'Jan 5 2024 10:00 EST', 'Jan 5 2024 10:00 PDT',
  '2024-01-05T10:00:00.000', '2024-07-01T12:00:00.123456', '2024-07-01T12:00z', '1970-01-01T00:00', 'Tue Jan 02 2024', 'July 4 1776 12:00',
  '2024-07-01 12:00:00 +0200', '2024-07-01T12:00:00-0300', 'Thu, 01 Jan 1970 00:00:00', '12/25/2024', '2024-12-25T25:00', 'garbage',
  '2024-10-27T02:30', '2024-03-31T02:30', '2024-04-07T01:45', '2024-10-06T02:15', '1 January 2024', '2024-06-15T08:00:00.000+00:00',
  'Sat Jun 15 2024 10:00:00', '2024-06-15T10:00:00 GMT+0200', '6/15/2024, 10:00:00 AM', '+002024-06-15T10:00', '2024-06-15T10:00:00.5'];
R.parse = P.map(p => [p, Date.parse(p), new Date(p).getTime()].join(' => '));
// toString round trips
R.roundtrip = g.filter((_, i) => i % 50 === 0).map(x => { const d = new Date(+x.split(',')[0]); return [new Date(d.toString()).getTime(), new Date(d.toLocaleString('en-US')).getTime()].join(','); });
// Setters around transitions
const st = [];
const bases = [];
for (const [y, mo, da] of [[2024, 2, 9], [2024, 2, 30], [2024, 3, 6], [2024, 9, 5], [2024, 9, 26], [2024, 10, 2], [2024, 5, 30], [2024, 1, 29]])
  for (let i = 0; i < 4 * 24 * 2; i++) bases.push(Date.UTC(y, mo, da) + i * 30 * 60000);
const ops = [d => d.setHours(2, 30), d => d.setHours(1, 30, 0, 0), d => d.setMinutes(30), d => d.setDate(15), d => d.setDate(31), d => d.setMonth(5), d => d.setMonth(1, 29),
  d => d.setFullYear(2023), d => d.setFullYear(2025, 2, 30), d => d.setSeconds(10), d => d.setMilliseconds(5), d => d.setYear(99), d => d.setYear(2010), d => d.setHours(NaN), d => d.setHours(),
  d => d.setDate(d.getDate() + 1), d => d.setHours(d.getHours() + 1), d => d.setMinutes(d.getMinutes() + 90)];
for (const b of bases) st.push(ops.map(op => { const d = new Date(b); return op(d) + '/' + d.getTime(); }).join(','));
R.setters = st;
const nan = new Date(NaN);
R.nanSetters = [nan.setFullYear(2024), new Date(NaN).setFullYear(2024, 5, 6), new Date(NaN).setYear(2024), new Date(NaN).setHours(5), new Date(NaN).setMonth(1)];
R.invalid = [pick(new Date(NaN)), String(new Date(NaN)), new Date(NaN).toDateString(), new Date(NaN).toTimeString(), new Date(NaN).toLocaleString()];
R.getYear = [new Date(2024, 0, 1).getYear(), new Date(1899, 11, 31, 23, 30).getYear()];
// Intl variants
const d0 = new Date(Date.UTC(2024, 6, 1, 12));
R.intl = [new Intl.DateTimeFormat('en-US').format(d0), new Intl.DateTimeFormat('en-US', {timeZone: 'Asia/Tokyo', timeStyle: 'full'}).format(d0),
  d0.toLocaleString('en-US', {timeZone: 'UTC'}), d0.toLocaleString('de-DE', {hour: 'numeric', minute: 'numeric'}),
  JSON.stringify(new Intl.DateTimeFormat('en-US', {dateStyle: 'short'}).formatToParts(d0)),
  new Intl.DateTimeFormat('en-US', {timeStyle: 'short'}).formatRange(d0, new Date(+d0 + 7200e3)),
  Intl.DateTimeFormat.supportedLocalesOf(['en-US']).join(), (new Intl.DateTimeFormat()) instanceof Intl.DateTimeFormat,
  (new Date()) instanceof Date, Date.prototype.constructor === Date, Date.name, Date.length, Date.UTC(2024, 0), typeof Date.now(),
  Object.getPrototypeOf(new Date()) === Date.prototype, Date.prototype.getHours.length, Date.prototype.setHours.length, Date.prototype.setFullYear.length,
  Date.prototype.toLocaleString.length, Date.parse.length, Object.keys(Date.prototype).length,
  String(Date.prototype.getHours), String(Date), String(Intl.DateTimeFormat), String(Function.prototype.toString)];
class MyDate extends Date { foo() { return this.getHours(); } }
const md = new MyDate(2024, 6, 1, 15);
R.subclass = [md instanceof MyDate, md instanceof Date, md.foo(), md.getTime()];
if (typeof Temporal === 'object') {
  R.temporal = [Temporal.Now.timeZoneId(), Temporal.Instant.fromEpochMilliseconds(Date.UTC(2024, 6, 1, 12)).toLocaleString('en-US'),
    Temporal.Now.zonedDateTimeISO().timeZoneId, Temporal.Now.zonedDateTimeISO('UTC').timeZoneId,
    Math.abs(Temporal.Now.plainDateTimeISO().hour - new Date().getHours()) % 23 === 0, Temporal.Now.plainDateISO().day === new Date().getDate() || 'edge'];
}
document.getElementById('out').textContent = JSON.stringify(R);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ERROR: String(e) + '\n' + e.stack}); } })();
