# Public enquiry recovery acceptance

**Date:** 2026-12-07  
**Pages:** `contact.html`, `dining.html`, `events.html`, `services.html`
**Viewport:** Chromium, 390 × 844  
**Scope:** Isolated frontend acceptance using synthetic API responses. No live hotel data or backend writes were used.

## Checked journeys

- Event enquiry and facility appointment forms loaded the property date from the API fixture and applied it as the date minimum.
- Dining table enquiry submitted the selected venue preference, preferred date (`2026-12-15`), time (`15:00`), party size (`3`), contact details and request details through the existing enquiry contract.
- Private feedback and complaint follow-up selections on the contact form both submitted as general enquiries with the selected topic, and received pending references after retry.
- Facility appointment preferences appeared for `facility_appointment` and remained hidden for other service topics.
- A simulated first submission failure kept the guest's entered name and request details in the form and explained how to retry.
- Retrying each of the dining, event and facility enquiries sent the same idempotency `requestKey`; accepted fixture responses rendered a reference with **Pending confirmation**.
- Service tracking rendered the confirmed facility details only after the fixture's tracking response included a confirmed booking.
- Browser page errors: none.

## Result and limits

**PASS:** All assertions in `/workspace/scratch/hotel-browser/guest-enquiry-retry-acceptance.mjs` passed after waiting for the asynchronous status updates. The dining payload assertions confirm that date/time/party size and selected venue reach the API request. The first harness run read the UI while it still said “Sending”; the harness was corrected to wait for the final status. No product code change was needed.

This is a frontend contract/recovery check, not live API acceptance. The API responses were synthetic and isolated. Public availability, table/event booking, and event enquiry tracking remain unsupported; pending enquiry copy is therefore the correct outcome. No mobile device, assistive technology, staff account, or property operator acceptance was performed.
