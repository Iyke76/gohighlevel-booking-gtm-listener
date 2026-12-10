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
section('Confirmed booking');
var w = page(DIST);
post(w, GHL, booking('fp1', 'calA'));
var b = bookings(w);
check('one ghl_booking_complete pushed', b.length === 1);
check('ghl_calendar_id is the calendar id', b[0] && b[0].ghl_calendar_id === 'calA');
check('ghl_event_id has ghlbk_ format', b[0] && /^ghlbk_\d+_[a-z0-9]+$/.test(b[0].ghl_event_id));
check('payload has only event, ghl_calendar_id, ghl_event_id',
  b[0] && Object.keys(b[0]).sort().join(',') === 'event,ghl_calendar_id,ghl_event_id');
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

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
