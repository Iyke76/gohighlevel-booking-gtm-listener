# Changelog

## 1.0.0 (2026-12-10)

First public release. Detection logic is unchanged from the listener tested live on a client booking page.

- IyrexMedia header (author, contact, repo) and documented ES5 source.
- Settings moved to `window.EC_GHL_BOOKING_CONFIG` at the top of the tag: `debug`, `onlyCalendarIds`, `extraHosts`. White-label domains no longer need a code edit.
- `extraHosts` matching is case-insensitive.
- New load guard `window._ec_ghl_booking_loaded` and version global `window._ec_ghl_booking_version`. The pre-1.0 guard `__ghlBookingListener` is still honoured, so the old and new tag never both count.
- Build script with version and ES5 checks; 38-check jsdom suite including a parity run against the pre-1.0 listener.
