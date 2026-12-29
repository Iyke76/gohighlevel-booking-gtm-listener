/* jsdom suite for the GHL Booking Listener.
 * Run: npm test   (builds dist first, then runs these checks against dist)
 */
'use strict';
var fs = require('fs');
var path = require('path');
var JSDOM = require('jsdom').JSDOM;

var root = path.join(__dirname, '..');
var pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
var DIST = path.join(root, 'dist', 'ghl-booking-listener-v' + pkg.version + '.gtm.html');
var LEGACY = path.join(__dirname, 'fixtures', 'pre-1.0-listener.gtm.html');

var passed = 0, failed = 0, group = '';
function section(name) { group = name; console.log('\n' + name); }
function check(name, cond) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name); }
}

function scriptBody(file) {
  var html = fs.readFileSync(file, 'utf8');
  var m = /<script>([\s\S]*)<\/script>/.exec(html);
  if (!m) throw new Error('No <script> in ' + file);
  return m[1];
}

// Fresh page with the tag installed. preConfig runs before the tag body,
// overrides let a test change config the way a user would edit the block.
function page(file, opts) {
  opts = opts || {};
  var dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'outside-only', url: 'https://client.example.com/book-tour'
  });
  var w = dom.window;
  if (opts.before) opts.before(w);
  var body = scriptBody(file);
  if (opts.config) {
    body = body.replace(/window\.EC_GHL_BOOKING_CONFIG = \{[\s\S]*?\n\};/,
      'window.EC_GHL_BOOKING_CONFIG = ' + JSON.stringify(opts.config) + ';');
  }
  var times = opts.installTwice ? 2 : 1;
  for (var i = 0; i < times; i++) w.eval(body);
  return w;
}

function post(w, origin, data) {
  w.dispatchEvent(new w.MessageEvent('message', { origin: origin, data: data }));
}
function bookings(w) {
  return (w.dataLayer || []).filter(function (e) { return e.event === 'ghl_booking_complete'; });
}
var GHL = 'https://api.leadconnectorhq.com';
function booking(fp, cal) { return ['msgsndr-booking-complete', { fingerprint: fp, calendarId: cal }]; }

// ---------------------------------------------------------------------------
section('Build');
var dist = fs.readFileSync(DIST, 'utf8');
var body = scriptBody(DIST);
check('dist exists and is wrapped in <script>', /^<script>\n/.test(dist) && /<\/script>\n$/.test(dist));
check('ES5: no const/let', !/\b(const|let)\s/.test(body));
check('ES5: no arrow functions', !/=>/.test(body));
check('ES5: no template literals', body.indexOf('`') === -1);
check('header carries author, LinkedIn and email',
  /Author: Iyke Abel/.test(body) && /linkedin\.com\/in\/iykeabel/.test(body) && /abeliyke05@gmail\.com/.test(body));
check('header version matches package.json', body.indexOf('GHL Booking Listener v' + pkg.version) !== -1);
try { new Function(body); check('parses (node syntax check)', true); }
catch (e) { check('parses (node syntax check): ' + e.message, false); }

// ---------------------------------------------------------------------------
section('GTM import kit');
var KIT = path.join(root, 'dist', 'gohighlevel-booking-gtm-container.json');
var kit = JSON.parse(fs.readFileSync(KIT, 'utf8'));
var cv = kit.containerVersion;
check('kit is an exportFormatVersion 2 container', kit.exportFormatVersion === 2 && !!cv);
var lt = cv.tag.filter(function (t) { return t.type === 'html'; })[0];
var ltHtml = lt && lt.parameter.filter(function (p) { return p.key === 'html'; })[0].value;
check('kit listener tag is byte-identical to dist', ltHtml === dist);
check('kit listener tag name carries the version', lt && lt.name.indexOf('v' + pkg.version) !== -1);
var names = {};
cv.variable.forEach(function (v) { names[v.name] = true; });
['_event', 'Event'].forEach(function (n) { names[n] = true; });
var refs = (JSON.stringify(cv.tag) + JSON.stringify(cv.trigger)).match(/\{\{([^}]+)\}\}/g) || [];
var missing = refs.filter(function (r) { return !names[r.slice(2, -2)]; });
check('every {{variable}} in the kit is defined (' + refs.length + ' refs)', missing.length === 0);
var trig = {};
cv.trigger.forEach(function (t) { trig[t.triggerId] = true; });
var builtIn = { '2147479573': true, '2147479553': true };
check('every tag fires on a trigger that exists',
  cv.tag.every(function (t) { return t.firingTriggerId.every(function (id) { return trig[id] || builtIn[id]; }); }));
check('kit triggers: ghl_booking_complete and ec_booking_interaction',
  cv.trigger.map(function (t) { return t.customEventFilter[0].parameter[1].value; }).sort().join() === 'ec_booking_interaction,ghl_booking_complete');
var ads = cv.tag.filter(function (t) { return t.type === 'awct'; })[0];
check('Google Ads tag uses ghl_event_id as transaction ID and fires on bookings only',
  ads && ads.parameter.some(function (p) { return p.key === 'orderId' && p.value === '{{Dlv - ghl_event_id}}'; }) &&
  ads.firingTriggerId.join() === cv.trigger.filter(function (t) { return t.name === 'CE - ghl_booking_complete'; })[0].triggerId);
check('kit has placeholder IDs only', kit.containerVersion.accountId === '0' && JSON.stringify(kit).indexOf('GTM-XXXXXXX') !== -1 &&
  !/AW-\d{6,}|G-(?!XXXXXXXXXX)[A-Z0-9]{8,}/.test(JSON.stringify(kit).replace(/AW-\{\{/g, '')));

// ---------------------------------------------------------------------------
section('Confirmed booking');
var w = page(DIST);
post(w, GHL, booking('fp1', 'calA'));
var b = bookings(w);
check('one ghl_booking_complete pushed', b.length === 1);
check('ghl_calendar_id is the calendar id', b[0] && b[0].ghl_calendar_id === 'calA');
check('ghl_event_id has ghlbk_ format', b[0] && /^ghlbk_\d+_[a-z0-9]+$/.test(b[0].ghl_event_id));
check('payload keys: v1.0.0 keys plus the UFT keys',
  b[0] && Object.keys(b[0]).sort().join(',') ===
  'ec_detection_method,ec_event_id,ec_tracker_version,event,form_id,form_platform,form_url,ghl_calendar_id,ghl_event_id');
check('ec_event_id equals ghl_event_id', b[0] && b[0].ec_event_id === b[0].ghl_event_id);
check('UFT values: postmessage, ghl_booking, calendar as form_id, version',
  b[0] && b[0].ec_detection_method === 'postmessage' && b[0].form_platform === 'ghl_booking' &&
  b[0].form_id === 'calA' && b[0].ec_tracker_version === pkg.version);
check('form_url is the page, without hash', b[0] && b[0].form_url === 'https://client.example.com/book-tour');
check('version global set', w._ec_ghl_booking_version === pkg.version);

post(w, GHL, booking('fp1', 'calA'));
check('same booking re-posted: still one push', bookings(w).length === 1);
post(w, GHL, booking('fp2', 'calA'));
check('second booking (new fingerprint) pushes again', bookings(w).length === 2);
check('event ids are unique', bookings(w)[0].ghl_event_id !== bookings(w)[1].ghl_event_id);

w = page(DIST);
post(w, GHL, ['msgsndr-booking-complete']);
check('message without payload still counts (empty calendar id)',
  bookings(w).length === 1 && bookings(w)[0].ghl_calendar_id === '');

// ---------------------------------------------------------------------------
section('Origins');
[
  ['https://api.leadconnectorhq.com', true],
  ['https://leadconnectorhq.com', true],
  ['https://widgets.msgsndr.com', true],
  ['https://app.gohighlevel.com', true],
  ['https://leadconnectorhq.com.evil.com', false],
  ['https://evilleadconnectorhq.com', false],
  ['https://client.example.com', false],
  ['null', false],
  ['', false]
].forEach(function (c) {
  var pw = page(DIST);
  post(pw, c[0], booking('x', 'cal'));
  check((c[1] ? 'accepts ' : 'rejects ') + (c[0] || '(empty origin)'), bookings(pw).length === (c[1] ? 1 : 0));
});

w = page(DIST, { config: { debug: false, onlyCalendarIds: [], extraHosts: ['link.agency.com'] } });
post(w, 'https://link.agency.com', booking('x', 'cal'));
check('extraHosts: white-label domain accepted', bookings(w).length === 1);
w = page(DIST, { config: { debug: false, onlyCalendarIds: [], extraHosts: ['Link.Agency.com'] } });
post(w, 'https://link.agency.com', booking('x', 'cal'));
check('extraHosts: case-insensitive', bookings(w).length === 1);

// ---------------------------------------------------------------------------
section('Messages that must not count');
[
  ['date/time click style message', ['msgsndr-booking-step', { step: 2 }]],
  ['object instead of array', { 0: 'msgsndr-booking-complete', 1: {} }],
  ['string message', 'msgsndr-booking-complete'],
  ['iframe resize', ['set-height', 900]],
  ['null data', null]
].forEach(function (c) {
  var mw = page(DIST);
  post(mw, GHL, c[1]);
  check('ignores ' + c[0], bookings(mw).length === 0);
});

// ---------------------------------------------------------------------------
section('Calendar filter');
w = page(DIST, { config: { debug: false, onlyCalendarIds: ['keep'], extraHosts: [] } });
post(w, GHL, booking('a', 'skip'));
post(w, GHL, booking('b', 'keep'));
check('only listed calendars push', bookings(w).length === 1 && bookings(w)[0].ghl_calendar_id === 'keep');

// ---------------------------------------------------------------------------
section('Install guards');
w = page(DIST, { installTwice: true });
post(w, GHL, booking('a', 'cal'));
check('tag fired twice on one page: one listener, one push', bookings(w).length === 1);
w = page(DIST, { before: function (win) { win.__ghlBookingListener = true; } });
post(w, GHL, booking('a', 'cal'));
check('pre-1.0 tag already on page: v1 stands down (no double count)', bookings(w).length === 0);
w = page(DIST, { before: function (win) { win.dataLayer = [{ event: 'gtm.js' }]; } });
post(w, GHL, booking('a', 'cal'));
check('existing dataLayer kept', w.dataLayer.length === 2 && w.dataLayer[0].event === 'gtm.js');
w = page(DIST, { config: { debug: true, onlyCalendarIds: [], extraHosts: [] } });
check('debug: true runs without errors', w._ec_ghl_booking_loaded === true);

// ---------------------------------------------------------------------------
section('Parity with the pre-1.0 tested listener');
var script = [
  [GHL, booking('p1', 'c1')],
  [GHL, booking('p1', 'c1')],
  ['https://evil.com', booking('p2', 'c1')],
  ['https://widgets.msgsndr.com', booking('p3', 'c2')],
  [GHL, ['other-message', {}]],
  [GHL, ['msgsndr-booking-complete', {}]],
  [GHL, ['msgsndr-booking-complete', {}]],
  [GHL, booking('', 'c3')]
];
function run(file) {
  var rw = page(file);
  script.forEach(function (s) { post(rw, s[0], s[1]); });
  return bookings(rw).map(function (e) { return e.event + '|' + e.ghl_calendar_id; }).join(',');
}
var legacy = run(LEGACY), current = run(DIST);
check('same events, same order, same calendar ids (' + current + ')', legacy === current && current.length > 0);
var V100 = path.join(root, 'dist', 'ghl-booking-listener-v1.0.0.gtm.html');
check('same booking events as the published v1.0.0', run(V100) === current);

// ---------------------------------------------------------------------------
// Async checks: interaction, heartbeat, status API.
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
var windows = [];
function calPage(srcs, config) {
  var w = page(DIST, {
    config: config,
    before: function (win) {
      srcs.forEach(function (src, i) {
        var f = win.document.createElement('iframe');
        f.setAttribute(src.attr || 'src', src.url);
        f.id = 'cal' + i;
        win.document.body.appendChild(f);
      });
    }
  });
  windows.push(w);
  return w;
}
function focusOn(w, el) {
  Object.defineProperty(w.document, 'activeElement', { configurable: true, get: function () { return el; } });
  w.dispatchEvent(new w.Event('blur'));
}
function events(w, name) { return (w.dataLayer || []).filter(function (e) { return e.event === name; }); }
var CAL = 'https://api.leadconnectorhq.com/widget/booking/calX';

(async function () {
  section('Interaction');
  var w1 = calPage([{ url: CAL }, { url: 'https://api.leadconnectorhq.com/widget/booking/calY' }]);
  focusOn(w1, w1.document.getElementById('cal0'));
  await sleep(20);
  var ia = events(w1, 'ec_booking_interaction');
  check('click into a calendar pushes ec_booking_interaction', ia.length === 1);
  check('interaction carries the calendar id, platform, uuid and version',
    ia[0] && ia[0].form_id === 'calX' && ia[0].ghl_calendar_id === 'calX' && ia[0].form_platform === 'ghl_booking' &&
    /^[0-9a-f-]{36}$/.test(ia[0].ec_event_id) && ia[0].ec_tracker_version === pkg.version);
  focusOn(w1, w1.document.getElementById('cal0'));
  await sleep(20);
  check('second click into the same calendar: still one', events(w1, 'ec_booking_interaction').length === 1);
  focusOn(w1, w1.document.getElementById('cal1'));
  await sleep(20);
  check('click into a second calendar pushes again', events(w1, 'ec_booking_interaction').length === 2);

  var w2 = calPage([{ url: 'https://evil.example.com/widget/booking/calX' }, { url: 'https://www.youtube.com/embed/abc' }]);
  focusOn(w2, w2.document.getElementById('cal0')); await sleep(20);
  focusOn(w2, w2.document.getElementById('cal1')); await sleep(20);
  check('iframes from other domains, or not a calendar: no interaction', events(w2, 'ec_booking_interaction').length === 0);

  var w3 = calPage([{ url: CAL, attr: 'data-src' }]);
  focusOn(w3, w3.document.getElementById('cal0')); await sleep(20);
  check('lazy-loaded calendar (data-src) is recognised', events(w3, 'ec_booking_interaction').length === 1);

  var w4 = calPage([{ url: 'https://link.agency.com/widget/group/grpZ' }],
    { debug: false, onlyCalendarIds: [], extraHosts: ['link.agency.com'], interaction: true, heartbeat: true });
  focusOn(w4, w4.document.getElementById('cal0')); await sleep(20);
  check('white-label group calendar is recognised', events(w4, 'ec_booking_interaction').length === 1 &&
    events(w4, 'ec_booking_interaction')[0].form_id === 'grpZ');

  var w5 = calPage([{ url: CAL }], { debug: false, onlyCalendarIds: ['other'], extraHosts: [], interaction: true, heartbeat: true });
  focusOn(w5, w5.document.getElementById('cal0')); await sleep(20);
  check('calendar filter applies to interactions', events(w5, 'ec_booking_interaction').length === 0);

  var w6 = calPage([{ url: CAL }], { debug: false, onlyCalendarIds: [], extraHosts: [], interaction: false, heartbeat: true });
  focusOn(w6, w6.document.getElementById('cal0')); await sleep(20);
  check('interaction: false turns it off', events(w6, 'ec_booking_interaction').length === 0);

  var w10 = calPage([{ url: CAL }], { debug: false, onlyCalendarIds: [], extraHosts: [], interaction: true, heartbeat: false });
  var w7 = calPage([]);
  focusOn(w7, w7.document.body); await sleep(1100);
  check('focus on the page itself: no interaction', events(w7, 'ec_booking_interaction').length === 0);

  section('Heartbeat and status');
  await sleep(1600);
  var hb = events(w1, 'ec_tracker_initialized');
  check('heartbeat fires once when calendars are on the page', hb.length === 1);
  check('heartbeat reports the platform and calendar count',
    hb[0] && hb[0].ec_forms_attached === 2 && hb[0].ec_platforms_detected[0] === 'ghl_booking' && hb[0].ec_tracker_version === pkg.version);
  check('heartbeat off when heartbeat: false', events(w10, 'ec_tracker_initialized').length === 0);
  await sleep(4000);
  var hb7 = events(w7, 'ec_tracker_initialized');
  check('heartbeat still fires on a page with no calendar, with 0 found',
    hb7.length === 1 && hb7[0].ec_forms_attached === 0 && hb7[0].ec_platforms_detected.length === 0);
  check('heartbeat never repeats', events(w1, 'ec_tracker_initialized').length === 1);

  post(w1, GHL, booking('fpS', 'calX'));
  var st = w1._ecFormTrackers.ghl_booking.status();
  check('status() reports version, calendars, counts and last event',
    st.version === pkg.version && st.calendarsFound.join() === 'calX,calY' && st.bookings === 1 &&
    st.interactions === 2 && st.widgetMessages === 1 && st.lastEvent.event === 'ghl_booking_complete');
  check('status() reports config', st.config.interaction === true && st.config.heartbeat === true && st.config.extraHosts.length === 0);
  check('status() lists white-label hosts', w4._ecFormTrackers.ghl_booking.status().config.extraHosts.join() === 'link.agency.com');

  section('Debug capture');
  var logged = [];
  var w8 = page(DIST, {
    config: { debug: true, onlyCalendarIds: [], extraHosts: [], interaction: true, heartbeat: true },
    before: function (win) { win.console.log = function () { logged.push([].slice.call(arguments).join(' ')); }; }
  });
  windows.push(w8);
  post(w8, GHL, ['some-other-widget-message', { step: 2 }]);
  post(w8, 'https://evil.example.com', ['secret', {}]);
  check('debug logs every widget message, for the live data check',
    logged.some(function (l) { return l.indexOf('some-other-widget-message') !== -1; }));
  check('debug never logs messages from other domains', !logged.some(function (l) { return l.indexOf('secret') !== -1; }));
  var logged2 = [];
  var w9 = page(DIST, { before: function (win) { win.console.log = function () { logged2.push(1); }; } });
  windows.push(w9);
  post(w9, GHL, ['x', {}]);
  check('debug off: nothing logged', logged2.length === 0);

  windows.forEach(function (x) { x.close(); });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
