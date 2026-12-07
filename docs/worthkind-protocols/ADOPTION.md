# Adoption, applicability and exception policy

## Operating model

The library is reusable and stack-neutral. The owner adopts a pinned version/commit per project. Do not assume every project uses Vercel, Supabase, Paystack, AI, an online connection, a particular design or a specific business model. A rule's scope and the approved project's requirements determine applicability.

1. Record product, accountable owner, repository, branch, actual baseline SHA, architecture, user roles, environments, budget and authorization boundaries.
2. Select core controls P001–P003, P005–P011, P017, P039, P050, P053, P062, P071, P075, P076 and other relevant controls for all engineering tasks. Apply privacy, accessibility, licensing and compliance controls whenever their subject is present. Activate feature and platform protocols according to the actual architecture; do not require payments in an app that has no money.
3. Create an applicability matrix at the protocol or rule level. Status is applicable, not applicable with reason, or decision needed. Do not use not applicable to hide a failed or unrun check.
4. For each change, identify affected requirements, rules, invariants and tests. Read only the relevant protocols plus their dependencies. Implement in bounded increments and preserve existing behavior.
5. Record evidence at the exact tested SHA/tree and verified environment. For high-risk work require review appropriate to the risk. Continue independent work while blocked.
6. Confirm release gates and separate owner approval. Publishing source or documentation does not authorize release, production migration, real payments, paid services, or hosted CI beyond agreed limits.

## Authority and conflicting instructions

- Applicable law, safety and actual external contractual requirements cannot be overridden by project convention.
- Explicit owner-approved project scope and policies take priority over generic recommendations, within the above constraints.
- Core controls require truthful evidence, authorized action and protection of data, money and trust boundaries.
- Adopt current provider/version-specific documentation where a generic recommendation does not fit. Record any deviations with the reason and corresponding tests.
- A later task may supersede an earlier task, but does not silently authorize a new cost, production action, security exception or destructive change.
- If a material conflict remains, stop only the affected action; finish independent authorized work.

## Severity and gates

| Severity | Definition | Default release treatment |
|---|---|---|
| Critical | Unauthorized access to sensitive data, money loss/duplication, severe corruption, dangerous failure or equivalent material harm | Block; remediate and verify |
| High | Material exploitable weakness, broken core journey, significant loss or missing mandatory evidence | Block applicable release until remediation or justified, noncritical risk treatment approved |
| Medium | Limited impact with practical mitigation or workaround | Owner risk decision and tracked correction |
| Low | Minor issue without material safety, correctness or user-impact risk | Track and prioritize |

Classify from actual consequences and exposure, not labels alone. No unresolved exploitable critical/high security or financial-integrity defect may be waived by a generic exception.

## Exceptions

An exception must identify the project, exact rule IDs, affected scope/version, evidence, reason, alternatives, risk, compensating controls, approver, expiration and retest/review date. A missing credential or external authorization is BLOCKED, not a waiver or PASS. An exception does not confer permission to perform production writes. No invented certification, fake provider outcome or misleading copy is permitted.

## Review and versioning

Use stable protocol/rule IDs. Do not repurpose IDs after publication; amend with changelog and migration notes. Review standards at least at major product/release changes and after relevant regulatory, provider, security or architecture changes. Record source versions, compatibility and whether prior evidence remains valid. Avoid needless duplicate documentation. External references are starting points, not exhaustive incorporation of every external requirement.
