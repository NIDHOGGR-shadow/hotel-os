# Hotel OS: Complete Frontend, Visual Implementation and Quality Acceptance

## 1. Primary objective

Take full responsibility for completing the entire frontend and visual experience of Hotel OS across all development quarters, modules, pages, interfaces and user journeys.

This is not a request for another design proposal, prototype, roadmap or partial implementation. This is an execution task involving an existing production application intended for real hotels, guests, staff and business owners.

Deliver a complete, premium, responsive, accessible and functionally connected frontend ready for final production acceptance. Do not restrict work to Q1. Complete every remaining approved frontend requirement.

## 2. Project context and source of truth

Repository: `NIDHOGGR-shadow/hotel-os`

Development branch: `chatgpt/guest-experience-20261204`

Before making changes, establish the latest repository state and recover any newer unpublished frontend changes already completed.

Review:

- Existing application source code.
- [Engineering handoff](ENGINEERING_HANDOFF.md).
- [Design screen route map](DESIGN_SCREEN_ROUTE_MAP.csv).
- Latest frontend implementation and verification reports.
- Latest available Worthkind Engineering Test Protocol.
- Existing frontend components, stylesheets and design assets.
- Existing API contracts and integration dependencies.
- Previously identified frontend defects.
- Approved Brilliant Design references.

Preserve everything that already works. Resolve inconsistencies and unfinished functionality rather than rebuilding completed features or replacing the existing architecture unnecessarily.

### Existing design references

- Guest Experience: https://brilliant.design/playground?seed=cg-ns4gcbqnmkd6p0f2fnap
- Guest Billing and Checkout: https://brilliant.design/playground?seed=cg-knwbij7unjoyhdocrozl
- Guest Services, Billing and Recovery: https://brilliant.design/playground?seed=cg-321p65cs1jhx8zfjwwe1
- Reservation Approvals and Payment Control: https://brilliant.design/playground?seed=cg-k3jl0n1l26qaa7reylr2

Use the existing inventory of 260 design frames as a reference for routes, components, responsive variants and interface states. Do not mistake 260 design frames for 260 independent application pages. Where no approved design exists, extend the established design language rather than introducing an unrelated visual system.

## 3. Scope and engineering boundaries

Responsibilities: frontend engineering, UI/UX implementation, responsive layouts, browser interactions, client-side state management, frontend API consumption, accessibility, visual assets, navigation, frontend performance, browser testing, and visual and interaction acceptance.

Do not modify backend business logic, server-side API implementations, database schemas or migrations, database permissions, Supabase infrastructure, storage infrastructure, payment provider implementations, authentication infrastructure, server-side authorization or production secrets. The companion [backend and infrastructure assignment](HOTEL_OS_BACKEND_INFRASTRUCTURE_ASSIGNMENT.md) owns these areas.

Connect frontend interfaces to existing authorized backend endpoints and inspect their contracts. Where a backend dependency is missing or defective, document the precise dependency and communicate it through the handoff. Continue independent frontend work. Never simulate unavailable backend functionality.

## Part A: Public hotel website

### 4. Homepage and hotel discovery

Complete and verify:

- Hero section and hotel introduction.
- Navigation and mobile menu.
- Room and suite discovery and availability search.
- Featured dining, events, meeting spaces, facilities and amenities.
- Special offers, packages and hotel photography.
- Guest information, contact and location information.
- Footer, legal links, booking actions and property-specific branding.

The homepage should resemble a professionally designed hospitality website, not a software development dashboard. Remove unnecessary explanations, technical labels, repeated descriptions and development-oriented content. Use approved imagery with appropriate cropping, responsive sizing and loading optimization. Ensure every visible action leads to its intended destination.

### 5. Rooms and suites

Complete room collection and individual room pages, galleries and lightboxes, descriptions, amenities, capacity, bed configurations, policies, availability indicators, pricing, date and guest selection, comparison where supported, booking actions, unavailable room states, loading and error states.

Room prices, availability and inventory must come from authorized application data. Never invent availability or pricing. Preserve gallery quality across screen sizes.

### 6. Dining and restaurants

Complete restaurant discovery and detail pages, menu categories, food and beverage listings, photography, descriptions and prices, supported customization, cart and quantity management, order summaries, table reservation or enquiry interfaces, checkout, payment status, order progress, food receipts, QR receipts, order recovery and unavailable item handling.

Distinguish enquiries, confirmed reservations, pending orders, paid orders and fulfilled orders. Never represent a transaction as successful before backend confirmation.

### 7. Meetings, events and banquets

Complete event discovery, venue details and galleries, capacity and configurations, configured packages, date and time selection, guest counts, enquiry forms, enquiry tracking, confirmed arrangement details, pending approval, declined requests, cancellation and reassignment interfaces where supported.

An enquiry is not a confirmed event booking without authoritative confirmation.

### 8. Facilities and experiences

Complete interfaces for spa, wellness, swimming pool, gym, recreation, business facilities, transportation, concierge and property-configured experiences. Provide approved photography, descriptions, hours, pricing and booking or enquiry actions using actual configured information. Support appointment selection, availability, status tracking and recovery where backend functionality exists.

### 9. Offers, information and contact

Complete hotel information, contact forms, location and directions, FAQs, offers and packages, hotel policies, privacy information, terms and accessibility information where applicable. Avoid dead links, generic placeholder content and unnecessary promotional writing.

## Part B: Guest experience

### 10. Reservation and booking journey

Complete the full journey:

1. Select arrival and departure dates and guest count.
2. Search actual available rooms and review room details.
3. Choose a room and supported extras.
4. Enter guest details.
5. Review reservation summary, policies and charges.
6. Select an available payment method and proceed to provider checkout.
7. Return from the provider and verify payment status.
8. Display confirmed reservation details, booking reference and receipt.
9. Allow access to My Stay.

Test unavailable rooms, invalid dates, expired holds, changed prices, payment cancellation, interrupted connections and uncertain outcomes. Prevent duplicate submissions and confusing states. A successful redirect does not establish payment verification.

### 11. My Stay and guest access

Complete verified reservation lookup, booking reference entry, guest access codes, cross-device access, expiry, read-only restrictions, reservation details, guest information, privacy and consent preferences, contact change requests, data access and deletion requests, arrival information, itinerary, purchased services, payments, receipts, pending requests, supported notifications and hotel assistance.

Preserve the approved accountless guest architecture and permission boundaries. Do not introduce mandatory guest registration or redesign authentication without authorization. Recovery must not expose private reservation information.

### 12. Reservation modification and cancellation

Complete date change and cancellation requests, policy review, revised price quotations, explicit consent to changed charges, pending hotel approval, approved and declined requests, expired requests, refund status, recovery and support.

The original reservation remains visually active until an authoritative replacement or cancellation occurs. Distinguish a request from an approved change.

### 13. Before arrival and check-in

Complete arrival instructions, reservation confirmation, guest preparation, check-in information, relevant arrival preferences, check-in status, room readiness, contact options and supported access instructions.

Do not represent rooms as ready or guests as checked in based solely on client-side state.

### 14. During the stay

Complete room service, housekeeping, maintenance, laundry, concierge, transportation, restaurant reservations, food ordering, facility appointments, additional service requests, guest feedback and request progress/completion.

Provide clear status indicators, appropriate actions and understandable recovery options. Guests should know what they requested, whether the hotel received it and its current verified status.

### 15. Billing, folio and checkout

Complete guest folios, room/dining/service charges, taxes, fees, discounts, adjustments, payments, outstanding balances, payment history, receipt viewing and supported downloads, refund status, checkout requests, final bill review, checkout confirmation, post-stay feedback and return booking actions.

Use authoritative financial records. Do not invent balances or substitute client-side calculations for authoritative backend balances.

## Part C: Staff application

### 16. Staff access and shared workspace

Complete staff sign-in, owner-issued invitation acceptance, password recovery, session expiry, access denial, staff profile, role-specific navigation, assigned work overview, task status, search, filters, supported operational notifications and sign-out.

Staff roles must see appropriate interfaces according to actual permissions. Hiding controls is not a substitute for server-enforced authorization.

### 17. Reservations and front desk

Complete reservation directory/details, guest search, arrivals, departures, check-in, checkout, room allocation, room readiness, booking modification requests, cancellation approvals, reservation exceptions, guest assistance, receipt verification, booking status and history.

Optimize for staff processing multiple guests during the day.

### 18. Housekeeping and laundry

Complete room status, cleaning assignments, pending turnover, work in progress, completion, inspection requests/results, recleaning, maintenance escalation, supported laundry requests, staff assignment and progress. Prioritize urgent rooms and tasks. Every status change must correspond to an authorized backend operation.

### 19. Engineering, maintenance and IT

Complete maintenance queues, assigned work, room/facility issues, priority, issue details, progress, exceptions, completion, room readiness handoffs and operational history. Do not show maintenance completion or availability before authoritative confirmation.

### 20. Guest service and concierge

Complete guest request queues, assignments, concierge requests, transport enquiries, assistance, request details, acceptance, escalation, progress, completion and guest-facing updates. Do not expose unrelated guest information to departments.

### 21. Restaurant, bar, kitchen and stockroom

Complete order queues/details, payment status, preparation, service/delivery, fulfilment, exceptions, receipt verification, QR scanning, redemption, duplicate redemption warnings, authorized menu management, inventory, stock movements, purchase requests, receiving, counts and approval queues.

Test camera permission requests, successful scanning, invalid/expired codes and camera denial. Provide a manual verification alternative only when supported by the backend.

### 22. Events, banquets, spa and recreation

Complete department enquiries, assigned tasks, resource calendars, availability management, venues, appointment slots, capacity, confirmed bookings, conflicts, exceptions, resumption, completion and guest arrangement summaries.

Assignment, acceptance and actual resource confirmation are distinct operations.

### 23. Security and duty management

Complete applicable incident reporting, assigned security tasks, duty management, operational exceptions, escalation and relevant activity records. Expose only approved supported operations. Document missing backend dependencies.

### 24. Cashier, finance and night audit

Complete applicable transaction records, payment verification, cashier operations, guest folios, outstanding balances, refunds, reconciliation, financial exceptions, daily summaries, night audit, financial reporting, authorized adjustments and operational closing. All financial states must be accurate and based on verified records.

## Part D: Owner, management and administration

### 25. Management dashboard

Complete business overview, occupancy, reservations, revenue, outstanding payments, guest requests, department performance, operational alerts, relevant charts, date filtering, supported property selection and recent activity. Do not invent metrics or sample performance. Provide genuine empty states.

### 26. Hotel configuration and content management

Complete management interfaces for hotel information, branding, images, room types, physical rooms, amenities, pricing, availability, dining venues, menus, event venues, facilities, offers, policies, public content and configurable services. Verify that authorized changes are reflected in the public interfaces.

### 27. Staff and permissions management

Complete staff directory, invitations, role and department assignment, access management, activation/deactivation, permission-aware actions, staff activity, approvals and audit history. Do not expose owner-only actions to unauthorized staff.

### 28. Revenue, marketing and reporting

Complete applicable interfaces for revenue management, occupancy, reservation distribution, sales, marketing, loyalty, operations, finance, department performance, data exports, date ranges and filtering. Document unsupported backend dependencies. Never fabricate analytics or report figures.

### 29. Property settings and integrations

Complete applicable general settings, property/group configuration, booking policies, payment configuration presentation, notification preferences, integration status, security settings, system status, audit/activity views and business preferences. Never expose secrets, service keys or sensitive integration configuration to unauthorized users.

## Part E: Visual quality

### 30. Design system

Normalize typography, weights, sizes, line heights, colour tokens, spacing, margins, padding, alignment, component dimensions, border radii, borders, shadows, icons, buttons, forms, tables, dialogs, menus, navigation and notifications.

Public pages should have an editorial, premium hospitality aesthetic. Staff and management interfaces should prioritize operational clarity and efficiency while remaining polished. Do not force one layout onto fundamentally different workflows.

### 31. Remove development-oriented visual clutter

Inspect every page and remove unnecessary developer notes, implementation descriptions, technical terminology, component explanations, redundant headings and statuses, excessive labels and badges, decorative cards, placeholder copy, debug information and test environment references presented as ordinary product content.

Retain essential user instructions, accessibility labels, financial disclosures, legal information and safety-critical guidance. The product must not look like an engineering demonstration.

### 32. Responsive design

Test public, guest, staff and management interfaces at 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 CSS pixels. Cover portrait and landscape where relevant.

Correct horizontal overflow, clipping, overlaps, broken grids, inconsistent spacing, excessive whitespace, fixed widths, inaccessible navigation, oversized headings, unreadable tables, misplaced dialogs, obstructed controls, mobile keyboard interference, sticky navigation collisions and incorrect viewport-height calculations.

Use appropriate responsive transformations rather than simply shrinking desktop interfaces.

### 33. Motion and transitions

Use subtle, purposeful transitions, fading, menu and dialog motion, image transitions, accordion expansion, loading indicators and interaction feedback where they improve usability. Avoid distracting effects, excessive animation, unnecessary gradients and motion that delays operational tasks. Respect reduced-motion preferences.

### 34. Light and dark themes

Where supported, verify text contrast, surfaces, borders, icons, forms, charts, tables, images, dialogs, navigation and status indicators. Prevent theme flashes, unreadable content and inconsistent components. Do not introduce a theme that conflicts with the approved visual direction.

### 35. Photography and assets

Use approved Brilliant Design assets and available hotel imagery. Verify image loading, quality, aspect ratios, cropping, responsive sizing, lazy loading, alternative text, galleries, missing image recovery and optimization. Do not misrepresent illustrative images as actual hotel photography.

## Part F: Interaction and accessibility

### 36. Interface states

Cover default, hover, focus, active, selected, disabled, loading, empty, success, error, pending, unavailable, expired, unauthorized, offline/interrupted connection and recovery states wherever applicable.

Avoid indefinite loading and blank screens. Preserve appropriate input after recoverable failures without retaining sensitive information insecurely.

### 37. Navigation and functionality

Verify every button, link, menu, tab, dropdown, breadcrumb, form, search field, filter, pagination control, dialog, toggle, calendar, gallery, download and back action.

Verify browser refresh, back navigation, direct URLs and interrupted workflows. Remove dead controls or connect them to genuine supported functionality.

### 38. Accessibility

Target WCAG 2.2 AA where applicable. Review semantic HTML, keyboard navigation, visible focus, focus order, screen reader names, form labels, accessible dialogs, error and status announcements, contrast, touch targets, text resizing, zoom, reduced motion and alternative text.

Automated accessibility checks alone are insufficient. Perform manual keyboard and interaction checks wherever available. Report unperformed acceptance.

### 39. Performance and reliability

Review initial load, image sizes, JavaScript execution, duplicate styles, unnecessary network requests, layout shifts, rendering delays, long operations, caching, mobile performance, low-bandwidth behavior and client memory usage.

Measure actual performance where possible. Do not claim optimization based on source changes alone.

## Part G: Frontend integration

### 40. Genuine backend consumption

Verify consumption of authentication, reservations, availability, payment initialization/status, guest access, dining orders, service requests, staff operations, management data, uploads, storage-backed assets, receipts, reporting and notifications.

Do not introduce fake databases, simulated production responses, fabricated records, placeholder integrations, hardcoded successful transactions, client-only authorization, false confirmations or mocked financial operations. Synthetic fixtures are permitted exclusively within isolated tests.

### 41. Backend dependency handoff

For each missing backend dependency record the affected page and component, required operation, existing endpoint or expected contract, missing behavior, expected and actual response, reproduction steps, user impact, required backend correction and whether independent frontend work can continue.

Do not abandon unrelated modules or implement unauthorized backend changes to bypass a blocker.

## Part H: Engineering testing and acceptance

### 42. Mandatory testing protocol

Use the latest available Worthkind Engineering Test Protocol. For each module: inspect existing implementation; identify gaps; reproduce confirmed defects; implement focused corrections; run tests; inspect actual results; correct failures; retest; record evidence; continue.

Do not repeatedly test unchanged functionality without a valid engineering reason.

### 43. Browser and device verification

Perform actual browser acceptance using available Chromium, Firefox, WebKit/Safari, Android, iOS, tablet and desktop environments. Capture and inspect screenshots of key pages, responsive variants and corrected defects.

Use developer tools to identify runtime errors, failed requests, accessibility issues and layout defects. Distinguish browser emulation from physical-device testing.

### 44. User journey acceptance

Verify successful and failure journeys for anonymous visitors, prospective guests, booking guests, guests recovering access, requesting changes, purchasing dining, requesting assistance, arriving, checking in, reviewing bills and checking out; front desk, housekeeping, maintenance, restaurant, concierge, events/facilities and finance staff; managers, owners and administrators.

Use authorized synthetic accounts and isolated test records.

### 45. Required testing categories

Run applicable frontend regression, component tests, JavaScript/TypeScript checks, build verification, routes, links/assets, responsive layouts, accessibility, browser interaction, authenticated interfaces, API integration, form validation, permission-aware interfaces, loading and failure recovery, visual regression and complete end-to-end frontend acceptance.

Use authorized cloud testing infrastructure. Avoid unnecessary GitHub Actions consumption and obtain authorization before additional resource-consuming runs. Do not substitute local tests for required hosted acceptance.

## Part I: Working rules

### 46. Protect existing work and infrastructure

- Preserve concurrent backend and unpublished frontend work.
- Inspect branch and worktree before editing; do not reset, overwrite or discard existing work.
- Avoid unnecessary dependency changes.
- Do not expose secrets or private records, use real guest data for tests or initiate real payments.
- Do not modify the existing production deployment at `hotel-os-livid.vercel.app`.
- Do not merge into main, publish, deploy to production or push implementation changes without separate applicable authorization.
- Use isolated approved preview and testing environments.

### 47. Execution approach

Work through all actionable frontend requirements within the available execution environment. Do not stop at Q1, one page, one dashboard or an isolated suite. Prioritize implementation over lengthy planning.

Order of priority: broken functionality and misleading states; incomplete journeys; missing integration; visual inconsistencies; responsive defects; accessibility; performance; consolidated acceptance. Independent work may proceed in parallel.

Finish every actionable part before reporting unavoidable blockers. Code written is not equivalent to verified completion.

## Part J: Final deliverables

### 48. Consolidated frontend delivery

Provide updated frontend code, change summary, exact base and resulting revision or apply-ready patch, modified files, completed modules, corrected defects, design coverage, responsive evidence, screenshots, accessibility results, performance measurements, actual regression and authenticated journey results, backend dependency handoff and remaining limitations.

Preserve existing evidence and identify tests that actually apply to the final combined revision.

### 49. Completion status reporting

- **COMPLETED:** Implemented and verified against applicable acceptance criteria.
- **PASS:** A specific test actually executed successfully.
- **FAIL:** A specific test executed and failed.
- **PARTIAL:** Only part of the required functionality or acceptance is complete.
- **BLOCKED:** A specific external dependency prevents completion.
- **NOT RUN:** A required test has not been executed.

Do not convert PARTIAL, BLOCKED, NOT RUN or unverified implementation into PASS. Provide evidence for important claims. Distinguish earlier test results from tests performed against the final revision.

### 50. Definition of done

Every applicable approved module is implemented; every intended interface has been visually reviewed; working functionality is preserved; responsive layouts are verified; navigation and controls work; approved designs are respected; genuine backend integrations are consumed correctly; interface states are handled; accessibility is addressed; confirmed defects are corrected and retested; applicable acceptance tests pass; backend dependencies are documented; the consolidated frontend is ready for final integration.

If an outstanding dependency prevents full acceptance, state exactly what remains and do not describe the entire frontend as production-ready.

**Final instruction: Finish the whole visual and frontend workstream of Hotel OS. Do not return another roadmap, unnecessary redesign, isolated Q1 completion or unverified success report. Execute, test, correct, retest and deliver the actual consolidated implementation and evidence.**
