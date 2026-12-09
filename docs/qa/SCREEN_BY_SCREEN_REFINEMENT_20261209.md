# Screen-by-screen Hotel OS refinement — 9 December 2026

Base verified: `7068ee047deba835e24b001e67a134c943be2329` (918 regressions and 21 real-browser appearance checks passed on run [48314308804](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/48314308804)). Those results do not certify this new tree.

## Reference inventory

Recovered the complete 260-frame Brilliant Design handoff archive: 33 Guest Billing and Checkout, 41 Reservation Approvals and Payment Control, 126 Guest Experience, 60 Guest Services/Billing/Recovery. All 260 manifest checksums matched. Extracted reference text from all 260 SVGs and reviewed the module/route inventory. The manifest explicitly has no verified separate staff design board. See the existing [screen/route inventory](../DESIGN_SCREEN_ROUTE_MAP.csv). A frame is not an independent application route. Source and reference inspection is not screenshot-level pixel parity.

The recovered reference photo archive contains 12 JPEGs (lobby, dark room, light room, suite, dining room, outdoor pool, dining table, poolside, guest room, ballroom, resort pool, restaurant). Its own README restricts these to private QA until rights and truthful property identity are confirmed. No archive or unverified photo is published into the repository, storage or live hotel.

## Screen and state review

| Surface | Scoped refinements | Remaining acceptance |
|---|---|---|
| Home | Direct navigation, icon contacts, shorter sections, existing verified media and review data | Populated actual property |
| Rooms | Compact headings, category-specific images, Book now, real nightly rate | Actual photo inventory |
| Room details | Concise capacity/price/availability, real gallery | Actual published gallery |
| Booking | Existing real availability quote, room photographs, check-in/out icons, brown CTA, price before checkout | Actual provider acceptance |
| Dining | Short menu and table request headings, gallery-photo fallback, existing ordering | Actual menu and delivery |
| Events | Direct event request, concise labels, conditional property listing | Actual venue fulfilment |
| Experiences | Facility, transport and concierge routes retained, no invented amenities | Actual configured resources |
| Guest services | Request/tracking labels and conditional availability, private code warning | Real service records |
| About | Short property information and task links | Actual property description |
| Gallery | Real property-scoped media and photo dialog | Actual photo rights/publication |
| Offers | Direct offer heading; no invented deals | Actual property offers |
| Contact | WhatsApp/email/call icons, contact form, feedback routes | Actual owner contact settings |
| My Stay | Concise access, departure, folio, change and privacy copy; essential consent and terms retained | Real authorized stay and transfer |
| Receipts | Recovery, verification and device-copy information, no false proof of payment | Actual verified receipts |
| Feedback/support | Private feedback and complaint actions, concise data disclosure | Real support request |
| Food receipt | Clear payment/QR state, print and order actions | Actual food payment/attendance |
| Payment callback | Concise pending and verified states; recovery and receipt details retained | Real Paystack/Stripe acceptance |
| Staff sign-in/recovery/invitation | Existing auth forms and guards; management styling | Real Supabase auth/session/revocation |
| Owner and manager | 11 owner/10 manager tabs: daily overview, reservations, enquiries, rates, inventory, housekeeping, menu, stock, finance, property profile, owner-only staff access. Iconography, brown selection, compact hierarchy. | Actual authorized records and permissions |
| Front desk | Reservation workspace, arrival/departure and requests | Actual role journey |
| Housekeeping | Cleaning and inspection workspace, no readiness shortcut | Actual turnover |
| Facilities | Assigned maintenance workspace | Actual assigned work |
| Restaurant | Paid dining and internal orders remain distinct | Actual kitchen/attendance |
| Concierge | Guest and transport requests | Actual confirmation |
| Events staff | Venue enquiries | Actual capacity |
| Inventory | Stock movements, purchases and counts | Actual ledger |
| Accountant | Authorized payment records | Actual ledger |
| Finance standalone | Theme, action icons and report readability; no totals reinterpreted | Actual financial evidence |
| Marketing dashboard | Compact metrics, responsive access, accurate attribution caveats | Actual reporting access |

Sales site and test-purchase tooling are intentionally outside the hotel guest/operations redesign; no production, migration, server or provider mode changes. No separate React project: preserve the existing working static architecture.

## Browser evidence

`tests/visual-screen-matrix.browser.mjs` runs on the free public GitHub Linux runner against the exact static build with the network blocked. The matrix covers 17 guest routes × 4 viewport widths × 3 appearance choices and 3 staff/reporting routes × 4 widths × 2 themes. It exercises the real UI with explicit unavailable-service responses, plus controlled, isolated catalog and role fixtures. No real guest records, provider transactions, external service calls or database writes. Staff fixtures pass through the actual frontend access/role presentation code, never prove server authorization, and never set hidden panes visible directly. The booking fixture uses labelled QA artwork, not a hotel photograph. Actual screenshots and per-case layout/interaction/axe results are saved as the workflow artifact. An unchecked, failed, or unavailable case is not a pass. Automated accessibility checks do not certify WCAG.

## Release decision

Source changes may be reviewed on the refinement branch. Separate full authenticated integrated acceptance, comparison of every individual frame to its matching rendered application state, physical device checks, approved publication of actual photography and explicit production release authorization remain required. Do not merge or promote merely because static browser checks pass.
