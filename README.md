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
  ghl_event_id: "ghlbk_<timestamp>_<random>"   // unique per booking
}
```

Use `ghl_event_id` as the Meta event ID or the Google Ads transaction ID if you need deduplication.

## Install

1. In GTM, create a **Custom HTML** tag. Paste `dist/ghl-booking-listener-v1.0.0.gtm.html` (it already includes the `<script>` wrapper).
2. Trigger: **Page View** on the page(s) with the embedded calendar (for example Page Path contains `/book-tour`), or **All Pages**.
3. Create a **Custom Event** trigger with the event name `ghl_booking_complete`.
4. Optional: create Data Layer Variables for `ghl_calendar_id` and `ghl_event_id`.
5. Attach your conversion tags to that trigger, for example Meta Pixel `Schedule`, a Google Ads conversion, or a GA4 event such as `tour_booking`.
6. Test in GTM Preview with a real booking. You should see exactly one `ghl_booking_complete`, and none on a failed or abandoned booking.

### Config (`window.EC_GHL_BOOKING_CONFIG`, at the top of the tag)

| Key | Default | Notes |
|---|---|---|
| `debug` | `false` | Logs to the browser console. Preview and testing only |
| `onlyCalendarIds` | `[]` | Track only these calendars. Find the ID in the embed URL: `/widget/booking/<calendarId>`. Empty means all |
| `extraHosts` | `[]` | White-label embed domains, for example `['link.youragency.com']`. Subdomains are included |

Messages are accepted only from `leadconnectorhq.com`, `msgsndr.com`, `gohighlevel.com` (and their subdomains) plus anything in `extraHosts`. Lookalike domains such as `leadconnectorhq.com.evil.com` are rejected.

### Running alongside other trackers

The listener uses its own config object (`EC_GHL_BOOKING_CONFIG`), so it never overwrites the `EC_FORM_CONFIG` used by the UFT form trackers. The load guard is `window._ec_ghl_booking_loaded`. It writes no cookies and no storage, and it holds no PII.

**Upgrading from the pre-1.0 tag:** replace the old tag rather than adding a second one. If both are on the page, v1.0.0 sees the old guard (`__ghlBookingListener`) and stands down, so you won't double count, but there's no reason to keep both.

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

There are 38 jsdom checks, all passing: the build and ES5 audit, confirmed bookings and re-posts, allowed and rejected origins, messages that must not count, the calendar filter, install guards, and a parity run that replays the same message sequence through the pre-1.0 listener (`test/fixtures/`) and v1.0.0 and checks they push the same events.

## Repository layout

```
dist/   GTM deploy file (paste this)
src/    documented ES5 source
test/   jsdom suite + the pre-1.0 listener used for the parity check
build/  wraps the source for GTM and checks versions and ES5
```

## License

MIT © Iyke Abel · [LinkedIn](https://www.linkedin.com/in/iykeabel/) · [iyrexmedia.com](https://iyrexmedia.com)
