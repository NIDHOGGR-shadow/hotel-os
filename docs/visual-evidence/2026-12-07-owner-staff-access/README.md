# Owner staff-access visual review

Isolated Chromium review of the owner-only staff invitation and access view using synthetic active/inactive staff accounts and one pending invitation. It found that tab setup renamed the staff tab's id before owner setup tried to unhide it, leaving owners unable to reach staff access. The owner loader now selects the stable `data-tab="staff"` control; the route is visible and renders granted roles and pending invitations. The fixture blocked every mutation, so no invite, role or access state changed.

Widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 had no horizontal overflow. At 390 px, axe reported zero WCAG 2.1 A/AA violations, keyboard focus had a visible 3 px outline, and there were no page errors.

Real owner authentication, invitation delivery, role-change authorization, audit visibility, screen-reader/device review, operator acceptance and a dedicated approved design frame remain unverified.
