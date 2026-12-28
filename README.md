# GoHighLevel Booking GTM Listener

A Google Tag Manager listener that pushes `ghl_booking_complete` to the dataLayer when a GoHighLevel (LeadConnector) calendar booking is **confirmed**. Date and time clicks, button clicks, failed validation, and abandoned bookings push nothing.

## The problem

GoHighLevel calendars are usually embedded as a cross-origin iframe (`api.leadconnectorhq.com/widget/booking/<calendarId>`). GTM on the parent page can't see inside that iframe, so a click trigger on the calendar counts interactions, not bookings. A thank-you page trigger counts reloads, back-button visits, and shared links.

After a booking is confirmed, the GHL widget posts one message to the parent page:

```
["msgsndr-booking-complete", { fingerprint: "...", calendarId: "..." }]
```

Nothing else in the booking flow posts it. This listener catches that message and turns it into one clean dataLayer event.

## What it pushes

```js
{
  event: "ghl_booking_complete",
  ghl_calendar_id: "<calendar id>",
  ghl_event_id: "ghlbk_<timestamp>_<random>",  // unique per booking
  ec_event_id: "ghlbk_<timestamp>_<random>",   // same value, UFT name
  ec_detection_method: "postmessage",
  ec_tracker_version: "1.1.0",
  form_platform: "ghl_booking",
  form_id: "<calendar id>",
  form_url: "<page the booking was made on>"
}
```

Use `ghl_event_id` (or `ec_event_id`, the same value) as the Meta event ID or the Google Ads transaction ID if you need deduplication. The `ec_*` and `form_*` keys match the UFT form listeners, so the Data Layer Variables you already have for those work here too.

Two supporting events, which you don't have to use:

| Event | When | Keys |
|---|---|---|
| `ec_booking_interaction` | The first time a visitor clicks into a calendar, once per calendar per page view. Use it for a "started booking" step | `ec_event_id`, `ec_tracker_version`, `form_platform`, `form_id`, `ghl_calendar_id`, `form_url` |
| `ec_tracker_initialized` | Once per page view, a few seconds after the tag loads. Proves the tag is running | `ec_event_id`, `ec_tracker_version`, `ec_platforms_detected`, `ec_forms_attached` (calendars found), `form_platform` |

## Install

1. In GTM, create a **Custom HTML** tag. Paste `dist/ghl-booking-listener-v1.1.0.gtm.html` (it already includes the `<script>` wrapper).
2. Trigger: **Page View** on the page(s) with the embedded calendar (for example Page Path contains `/book-tour`), or **All Pages**.
3. Create a **Custom Event** trigger with the event name `ghl_booking_complete`.
4. Optional: create Data Layer Variables for `ghl_calendar_id` and `ghl_event_id`.
5. Attach your conversion tags to that trigger, for example Meta Pixel `Schedule`, a Google Ads conversion, or a GA4 event such as `tour_booking`.
6. Test in GTM Preview with a real booking. You should see exactly one `ghl_booking_complete`, and none on a failed or abandoned booking.

### Config (`window.EC_GHL_BOOKING_CONFIG`, at the top of the tag)

| Key | Default | Notes |
|---|---|---|
| `debug` | `false` | Logs to the browser console, including every message the calendar sends. Preview and testing only |
| `onlyCalendarIds` | `[]` | Track only these calendars. Find the ID in the embed URL: `/widget/booking/<calendarId>`. Empty means all |
| `extraHosts` | `[]` | White-label embed domains, for example `['link.youragency.com']`. Subdomains are included |
| `interaction` | `true` | Push `ec_booking_interaction` on the first click into a calendar |
| `heartbeat` | `true` | Push `ec_tracker_initialized` once the tag has loaded |

Run `window._ecFormTrackers.ghl_booking.status()` in the console to see the version, the calendars found on the page, booking and interaction counts, and the last event.

Messages are accepted only from `leadconnectorhq.com`, `msgsndr.com`, `gohighlevel.com` (and their subdomains) plus anything in `extraHosts`. Lookalike domains such as `leadconnectorhq.com.evil.com` are rejected.

### Running alongside other trackers

The listener uses its own config object (`EC_GHL_BOOKING_CONFIG`), so it never overwrites the `EC_FORM_CONFIG` used by the UFT form trackers. The load guard is `window._ec_ghl_booking_loaded`. It writes no cookies and no storage, and it holds no PII.

**Upgrading:** replace the old tag rather than adding a second one. If two copies are on the page, the newer one sees the older one's guard and stands down, so you won't double count, but there's no reason to keep both. v1.1.0 pushes the same `ghl_booking_complete` events as v1.0.0, with extra keys, so existing triggers and variables keep working.

## Gotchas

- **Double counting from inside the widget.** Check that the GHL calendar or sub-account doesn't also fire a Meta pixel `Schedule` from inside the widget. If it does, turn one of them off.
- **White-label domains.** If the calendar iframe loads from your agency's custom domain, add it to `extraHosts`, or nothing will fire.
- **Once per page view.** A booking is pushed once per page view. A second, different booking on the same page is pushed again.
- **GHL updates.** This relies on GHL's current widget message. If GHL renames it, the listener goes quiet. Re-test after major GHL updates.

## Tests

```
npm install
npm test
```

There are 63 jsdom checks, all passing: the build and ES5 audit, confirmed bookings and re-posts, allowed and rejected origins, messages that must not count, the calendar filter, install guards, interaction detection, the heartbeat, the status API, debug logging, and a parity run that replays the same message sequence through the pre-1.0 listener (`test/fixtures/`), the published v1.0.0 and the current build, and checks they push the same booking events.

## Repository layout

```
dist/   GTM deploy file (paste this)
src/    documented ES5 source
test/   jsdom suite + the pre-1.0 listener used for the parity check
build/  wraps the source for GTM and checks versions and ES5
```

## License

MIT © Iyke Abel · [LinkedIn](https://www.linkedin.com/in/iykeabel/) · [iyrexmedia.com](https://iyrexmedia.com)
