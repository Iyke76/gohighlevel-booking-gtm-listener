# Changelog

## GTM import container (2026-12-29)

- New `dist/gohighlevel-booking-gtm-container.json`: the v1.1.0 listener tag, GA4 `book_appointment` and `booking_started`, a Google Ads booking conversion keyed on `ghl_event_id`, and placeholder constants. No change to the listener itself.
- Built by `build/make-gtm-kit.py` as part of `npm test`; 8 new checks (71 total).

## 1.1.0 (2026-12-28)

Booking detection is unchanged: the same messages produce the same `ghl_booking_complete` events as 1.0.0.

- `ghl_booking_complete` also carries the UFT keys `ec_event_id` (same value as `ghl_event_id`), `ec_detection_method`, `ec_tracker_version`, `form_platform` (`ghl_booking`), `form_id` (the calendar ID) and `form_url`.
- New `ec_booking_interaction`: the first click into a calendar, once per calendar per page view. Recognises lazy-loaded (`data-src`), group and white-label calendars, and respects `onlyCalendarIds`. Turn off with `interaction: false`.
- New `ec_tracker_initialized` heartbeat once the tag has loaded, with the number of calendars found. Turn off with `heartbeat: false`.
- New debug API: `window._ecFormTrackers.ghl_booking.status()`.
- `debug: true` now logs every message the calendar sends, so a live booking can be checked for contact data before any Enhanced Conversions work.
- Suite grows to 63 checks, including parity with the published 1.0.0.

## 1.0.0 (2026-12-10)

First public release. Detection logic is unchanged from the listener tested live on a client booking page.

- IyrexMedia header (author, contact, repo) and documented ES5 source.
- Settings moved to `window.EC_GHL_BOOKING_CONFIG` at the top of the tag: `debug`, `onlyCalendarIds`, `extraHosts`. White-label domains no longer need a code edit.
- `extraHosts` matching is case-insensitive.
- New load guard `window._ec_ghl_booking_loaded` and version global `window._ec_ghl_booking_version`. The pre-1.0 guard `__ghlBookingListener` is still honoured, so the old and new tag never both count.
- Build script with version and ES5 checks; 38-check jsdom suite including a parity run against the pre-1.0 listener.
