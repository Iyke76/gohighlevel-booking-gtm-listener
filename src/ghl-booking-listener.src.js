/* GHL Booking Listener v1.0.0 | Author: Iyke Abel | MIT
 * Linkedin: https://www.linkedin.com/in/iykeabel/
 * Email: abeliyke05@gmail.com
 * Repo: https://github.com/Iyke76/gohighlevel-booking-gtm-listener
 *
 * Pushes ONE dataLayer event when a GoHighLevel (LeadConnector) calendar
 * widget confirms a booking. Date/time clicks, button clicks, failed
 * validation and abandoned bookings push nothing.
 *
 * Event:        ghl_booking_complete
 * Keys:         ghl_calendar_id, ghl_event_id
 * GTM trigger:  Custom Event, event name ghl_booking_complete
 *
 * DETECTION
 *   The calendar is a cross-origin iframe
 *   (api.leadconnectorhq.com/widget/booking/<calendarId>), so GTM on the
 *   parent page cannot see inside it. After a confirmed booking the widget
 *   posts this message to the parent page:
 *     ["msgsndr-booking-complete", { fingerprint: "...", calendarId: "..." }]
 *   The listener accepts it only from LeadConnector / GoHighLevel / msgsndr
 *   hosts (plus any extraHosts you add) and pushes it once per page view.
 *
 * Isolation (safe alongside UFT standalones and the UFT universal):
 *   config        window.EC_GHL_BOOKING_CONFIG (does not touch EC_FORM_CONFIG)
 *   load guard    window._ec_ghl_booking_loaded
 *                 (also honours the pre-1.0 guard window.__ghlBookingListener)
 *   version       window._ec_ghl_booking_version
 *   storage       none (no cookies, no localStorage, no PII)
 *
 * ES5 only: GTM Custom HTML rejects const/let, arrow functions and
 * template literals.
 */

// ---- Configuration (edit here) -------------------------------------------
window.EC_GHL_BOOKING_CONFIG = {
  debug: false,           // true = log to the console (Preview / testing only)
  onlyCalendarIds: [],    // e.g. ['aBcD1234eFgH5678iJkL']; empty = all calendars
  extraHosts: []          // white-label embed domains, e.g. ['link.youragency.com']
};
// ---------------------------------------------------------------------------

(function () {
  'use strict';

  // ---- Load guard ---------------------------------------------------------
  if (window._ec_ghl_booking_loaded || window.__ghlBookingListener) return;
  window._ec_ghl_booking_loaded = true;
  window.__ghlBookingListener = true;
  window._ec_ghl_booking_version = '1.0.0';

  // ---- Settings -----------------------------------------------------------
  var USER = (typeof window.EC_GHL_BOOKING_CONFIG === 'object' && window.EC_GHL_BOOKING_CONFIG) || {};
  var EVENT_NAME = 'ghl_booking_complete';
  var MESSAGE_NAME = 'msgsndr-booking-complete';
  var BASE_HOSTS = ['leadconnectorhq.com', 'msgsndr.com', 'gohighlevel.com'];
  var ALLOWED_HOSTS = BASE_HOSTS.concat(isArray(USER.extraHosts) ? USER.extraHosts : []);
  var ONLY_CALENDAR_IDS = isArray(USER.onlyCalendarIds) ? USER.onlyCalendarIds : [];
  var DEBUG = !!USER.debug;

  var seen = {};

  // ---- Helpers ------------------------------------------------------------
  function isArray(v) {
    return Object.prototype.toString.call(v) === '[object Array]';
  }

  function log() {
    if (DEBUG && window.console && console.log) {
      console.log.apply(console, ['[EC ghl_booking]'].concat([].slice.call(arguments)));
    }
  }

  // Exact host or any subdomain of an allowed host.
  // "leadconnectorhq.com.evil.com" and "evilleadconnectorhq.com" are rejected.
  function hostAllowed(origin) {
    var host = '';
    try { host = new URL(origin).hostname; } catch (e) { return false; }
    for (var i = 0; i < ALLOWED_HOSTS.length; i++) {
      var h = String(ALLOWED_HOSTS[i]).toLowerCase();
      if (host === h || host.slice(-(h.length + 1)) === '.' + h) return true;
    }
    return false;
  }

  function calendarAllowed(id) {
    if (!ONLY_CALENDAR_IDS.length) return true;
    for (var i = 0; i < ONLY_CALENDAR_IDS.length; i++) {
      if (ONLY_CALENDAR_IDS[i] === id) return true;
    }
    return false;
  }

  // ---- Listener -----------------------------------------------------------
  window.addEventListener('message', function (e) {
    if (!hostAllowed(e.origin)) return;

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

    var payload = {
      event: EVENT_NAME,
      ghl_calendar_id: calendarId,
      ghl_event_id: 'ghlbk_' + new Date().getTime() + '_' + Math.random().toString(36).slice(2, 10)
    };

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
    log('Pushed', payload);
  }, false);

  log('Listener ready (v' + window._ec_ghl_booking_version + ')');
})();
