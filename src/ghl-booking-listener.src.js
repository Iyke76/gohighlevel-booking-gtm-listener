/* GHL Booking Listener v1.1.0 | Author: Iyke Abel | MIT
 * Linkedin: https://www.linkedin.com/in/iykeabel/
 * Email: abeliyke05@gmail.com
 * Repo: https://github.com/Iyke76/gohighlevel-booking-gtm-listener
 *
 * Pushes ONE dataLayer event when a GoHighLevel (LeadConnector) calendar
 * widget confirms a booking. Date/time clicks, button clicks, failed
 * validation and abandoned bookings push nothing.
 *
 * Events:
 *   ghl_booking_complete    a confirmed booking (the conversion)
 *   ec_booking_interaction  first time a visitor clicks into a calendar
 *   ec_tracker_initialized  the tag loaded (heartbeat, once per page view)
 * GTM trigger:  Custom Event, event name ghl_booking_complete
 *
 * ghl_booking_complete keys:
 *   ghl_calendar_id, ghl_event_id            (unchanged from v1.0.0)
 *   ec_event_id          same value as ghl_event_id, so UFT variables work
 *   ec_detection_method  "postmessage"
 *   ec_tracker_version   "1.1.0"
 *   form_platform        "ghl_booking"
 *   form_id              the calendar ID
 *   form_url             the page the booking was made on
 *
 * DETECTION
 *   The calendar is a cross-origin iframe
 *   (api.leadconnectorhq.com/widget/booking/<calendarId>), so GTM on the
 *   parent page cannot see inside it. After a confirmed booking the widget
 *   posts this message to the parent page:
 *     ["msgsndr-booking-complete", { fingerprint: "...", calendarId: "..." }]
 *   The listener accepts it only from LeadConnector / GoHighLevel / msgsndr
 *   hosts (plus any extraHosts you add) and pushes it once per page view.
 *   Interaction: when the page loses focus to a calendar iframe (the visitor
 *   clicked into it), ec_booking_interaction is pushed once per calendar.
 *
 * Isolation (safe alongside UFT standalones and the UFT universal):
 *   config        window.EC_GHL_BOOKING_CONFIG (does not touch EC_FORM_CONFIG)
 *   load guard    window._ec_ghl_booking_loaded
 *                 (also honours the pre-1.0 guard window.__ghlBookingListener)
 *   version       window._ec_ghl_booking_version
 *   debug API     window._ecFormTrackers.ghl_booking.status()
 *   storage       none (no cookies, no localStorage, no PII)
 *
 * ES5 only: GTM Custom HTML rejects const/let, arrow functions and
 * template literals.
 */

// ---- Configuration (edit here) -------------------------------------------
window.EC_GHL_BOOKING_CONFIG = {
  debug: false,           // true = console logs, including every message the widget sends
  onlyCalendarIds: [],    // e.g. ['aBcD1234eFgH5678iJkL']; empty = all calendars
  extraHosts: [],         // white-label embed domains, e.g. ['link.youragency.com']
  interaction: true,      // push ec_booking_interaction on the first click into a calendar
  heartbeat: true         // push ec_tracker_initialized once the tag has loaded
};
// ---------------------------------------------------------------------------

(function () {
  'use strict';

  // ---- Load guard ---------------------------------------------------------
  if (window._ec_ghl_booking_loaded || window.__ghlBookingListener) return;
  window._ec_ghl_booking_loaded = true;
  window.__ghlBookingListener = true;
  window._ec_ghl_booking_version = '1.1.0';

  // ---- Settings -----------------------------------------------------------
  var USER = (typeof window.EC_GHL_BOOKING_CONFIG === 'object' && window.EC_GHL_BOOKING_CONFIG) || {};
  var VERSION = window._ec_ghl_booking_version;
  var PLATFORM = 'ghl_booking';
  var EVENT_NAME = 'ghl_booking_complete';
  var MESSAGE_NAME = 'msgsndr-booking-complete';
  var BASE_HOSTS = ['leadconnectorhq.com', 'msgsndr.com', 'gohighlevel.com'];
  var ALLOWED_HOSTS = BASE_HOSTS.concat(isArray(USER.extraHosts) ? USER.extraHosts : []);
  var ONLY_CALENDAR_IDS = isArray(USER.onlyCalendarIds) ? USER.onlyCalendarIds : [];
  var DEBUG = !!USER.debug;
  var INTERACTION = USER.interaction !== false;
  var HEARTBEAT = USER.heartbeat !== false;
  var CALENDAR_PATH = /\/widget\/(?:booking|group)\/([^\/?#]+)/;

  var seen = {};
  var touched = {};
  var stats = { bookings: 0, interactions: 0, messages: 0, lastEvent: null };
  var calendarsFound = [];
  var heartbeatFired = false;

  // ---- Helpers ------------------------------------------------------------
  function isArray(v) {
    return Object.prototype.toString.call(v) === '[object Array]';
  }

  function log() {
    if (DEBUG && window.console && console.log) {
      console.log.apply(console, ['[EC ghl_booking]'].concat([].slice.call(arguments)));
    }
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) {
      try { return crypto.randomUUID(); } catch (e) {}
    }
    var d = new Date().getTime();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (d + Math.random() * 16) % 16 | 0;
      d = Math.floor(d / 16);
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  function pageUrl() {
    return String(window.location.href).split('#')[0];
  }

  function push(payload) {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
    stats.lastEvent = { event: payload.event, at: new Date().toISOString() };
    log('Pushed', payload);
  }

  // Exact host or any subdomain of an allowed host.
  // "leadconnectorhq.com.evil.com" and "evilleadconnectorhq.com" are rejected.
  function hostOk(host) {
    host = String(host || '').toLowerCase();
    if (!host) return false;
    for (var i = 0; i < ALLOWED_HOSTS.length; i++) {
      var h = String(ALLOWED_HOSTS[i]).toLowerCase();
      if (host === h || host.slice(-(h.length + 1)) === '.' + h) return true;
    }
    return false;
  }

  function hostAllowed(origin) {
    var host = '';
    try { host = new URL(origin).hostname; } catch (e) { return false; }
    return hostOk(host);
  }

  function calendarAllowed(id) {
    if (!ONLY_CALENDAR_IDS.length) return true;
    for (var i = 0; i < ONLY_CALENDAR_IDS.length; i++) {
      if (ONLY_CALENDAR_IDS[i] === id) return true;
    }
    return false;
  }

  // Calendar ID of a GoHighLevel calendar iframe, or null if it isn't one.
  function calendarIdOf(el) {
    if (!el || el.tagName !== 'IFRAME') return null;
    var src = el.getAttribute('src') || '';
    if (!src || /^about:/i.test(src)) {
      src = el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || src;
    }
    var u;
    try { u = new URL(src, window.location.href); } catch (e) { return null; }
    if (!hostOk(u.hostname)) return null;
    var m = CALENDAR_PATH.exec(u.pathname);
    return m ? m[1] : null;
  }

  function scanCalendars() {
    var frames = document.getElementsByTagName('iframe');
    for (var i = 0; i < frames.length; i++) {
      var id = calendarIdOf(frames[i]);
      if (id !== null && calendarsFound.indexOf(id) === -1) calendarsFound.push(id);
    }
    return calendarsFound.length;
  }

  // ---- Booking (the conversion) ------------------------------------------
  window.addEventListener('message', function (e) {
    if (!hostAllowed(e.origin)) return;

    stats.messages++;
    if (DEBUG) {
      // Every widget message, so a live booking can be checked for contact data.
      var shown;
      try { shown = JSON.stringify(e.data); } catch (err) { shown = String(e.data); }
      log('Message from', e.origin, shown);
    }

    var d = e.data;
    if (!d || !isArray(d)) return;
    if (d[0] !== MESSAGE_NAME) return;

    var p = d[1] || {};
    var calendarId = p.calendarId ? String(p.calendarId) : '';
    if (!calendarAllowed(calendarId)) {
      log('Ignored booking for calendar', calendarId);
      return;
    }

    // One push per booking per page view, even if the widget re-posts.
    var key = String(p.fingerprint || '') + '|' + calendarId;
    if (seen[key]) {
      log('Duplicate booking message ignored');
      return;
    }
    seen[key] = true;

    var eventId = 'ghlbk_' + new Date().getTime() + '_' + Math.random().toString(36).slice(2, 10);
    stats.bookings++;
    push({
      event: EVENT_NAME,
      ghl_calendar_id: calendarId,
      ghl_event_id: eventId,
      ec_event_id: eventId,
      ec_detection_method: 'postmessage',
      ec_tracker_version: VERSION,
      form_platform: PLATFORM,
      form_id: calendarId,
      form_url: pageUrl()
    });
  }, false);

  // ---- Interaction (first click into a calendar) --------------------------
  function checkFocus() {
    var el = document.activeElement;
    var id = calendarIdOf(el);
    if (id === null || !calendarAllowed(id)) return;
    if (el._ecGhlBookingTouched) return;
    el._ecGhlBookingTouched = true;
    if (touched[id]) return;          // same calendar embedded twice: count once
    touched[id] = true;
    stats.interactions++;
    push({
      event: 'ec_booking_interaction',
      ec_event_id: uuid(),
      ec_tracker_version: VERSION,
      form_platform: PLATFORM,
      form_id: id,
      ghl_calendar_id: id,
      form_url: pageUrl()
    });
  }

  if (INTERACTION) {
    // Clicking into a cross-origin iframe blurs the page; activeElement is
    // the iframe right after. The interval catches keyboard focus too.
    window.addEventListener('blur', function () { setTimeout(checkFocus, 0); });
    setInterval(checkFocus, 1000);
  }

  // ---- Heartbeat ----------------------------------------------------------
  function fireHeartbeat() {
    if (heartbeatFired || !HEARTBEAT) return;
    heartbeatFired = true;
    push({
      event: 'ec_tracker_initialized',
      ec_event_id: uuid(),
      ec_tracker_version: VERSION,
      ec_platforms_detected: calendarsFound.length ? [PLATFORM] : [],
      ec_forms_attached: calendarsFound.length,
      form_platform: PLATFORM
    });
  }

  function bootstrap() {
    // Calendars often load late (lazy embeds, page builders), so look for a
    // few seconds and report once the count stops changing.
    var tries = 0, stable = 0, last = scanCalendars();
    var poll = setInterval(function () {
      tries++;
      var n = scanCalendars();
      if (n === last) stable++; else { stable = 0; last = n; }
      if ((n > 0 && stable >= 2) || tries >= 10) {
        clearInterval(poll);
        log('Calendars found:', calendarsFound.join(', ') || 'none');
        fireHeartbeat();
      }
    }, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }

  // ---- Debug API ----------------------------------------------------------
  window._ecFormTrackers = window._ecFormTrackers || {};
  window._ecFormTrackers.ghl_booking = {
    version: VERSION,
    status: function () {
      scanCalendars();
      return {
        version: VERSION,
        calendarsFound: calendarsFound.slice(),
        bookings: stats.bookings,
        interactions: stats.interactions,
        widgetMessages: stats.messages,
        lastEvent: stats.lastEvent,
        config: {
          debug: DEBUG,
          onlyCalendarIds: ONLY_CALENDAR_IDS.slice(),
          extraHosts: ALLOWED_HOSTS.slice(BASE_HOSTS.length),
          interaction: INTERACTION,
          heartbeat: HEARTBEAT
        }
      };
    }
  };

  log('Listener ready (v' + VERSION + ')');
})();
