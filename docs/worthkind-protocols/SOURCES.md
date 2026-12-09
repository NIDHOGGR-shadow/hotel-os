# Research register

Source review date: 2026-12-07. These are authoritative starting points for the controls, not a claim of exhaustive standards review or certification. Worthkind's rules are original operational adaptations; provider and legal details must be checked against actual versions, accounts, jurisdictions and current requirements before action. Source IDs are stable; S28 is reserved and unused. Exa searches returned a credit-limit error (HTTP 402); public web retrieval was used instead. Several sources are overview or index pages; full clause-level compliance assessment remains project-specific. Legal sources are leads for qualified review, not a legal opinion.

## S01

[UK Government Service Standard and Service Manual](https://www.gov.uk/service-manual/service-standard)

Use: User needs, end-to-end service, iterative delivery, measurable success and reliability.

## S02

[UK Department for Education: Plain language](https://design.education.gov.uk/content-design/plain-language)

Use: Audience language, short clear writing and purposeful technical terms. Additional user-centred content guidance: https://service-manual.ons.gov.uk/content/writing-for-users/user-needs

## S03

[W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Use: Accessibility criteria, contrast, reflow, focus, labels, errors, target size and authentication. Default Worthkind web target is AA; this is not a conformance certification.

## S04

[NIST SP 800-218 SSDF v1.1](https://csrc.nist.gov/pubs/sp/800/218/final)

Use: Secure development lifecycle, software protection, secure production and vulnerability response.

## S05

[OWASP Application Security Verification Standard](https://asvs.owasp.org/)

Use: Risk-based verifiable application security requirements; select controls and applicable release for each project.

## S06

[OWASP API Security Project](https://owasp.org/projects/api-security-project)

Use: Object/function/property authorization, resource limits and API trust boundaries.

## S07

[Google SRE books](https://sre.google/books/)

Use: Reliability principles, service health, monitoring and operational engineering.

## S08

[Google Site Reliability Workbook](https://sre.google/workbook/table-of-contents/)

Use: SLOs, alerting, incident response, postmortems, overload and canary release.

## S09

[AWS Well-Architected Framework](https://docs.aws.amazon.com/wellarchitected/latest/userguide/waf.html)

Use: Architecture tradeoffs, operational excellence, reliability, security, performance, cost and sustainability. Cloud-neutral adaptation; AWS is not mandated.

## S10

[Playwright best practices](https://playwright.dev/docs/best-practices)

Use: User-visible test behavior, isolated tests, resilient locators and diagnostic evidence.

## S11

[GitHub Actions secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

Use: Workflow permissions, trusted/pinned actions and untrusted input handling.

## S12

[SLSA specification v1.2](https://slsa.dev/spec/v1.2/)

Use: Build and source provenance, supply-chain threat mitigation and artifact verification.

## S13

[PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html)

Use: Isolation, concurrent transactions and retry semantics. Verify against deployed major version, including Hotel OS PostgreSQL 16 QA.

## S14

[IETF RFC 9110 HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html)

Use: HTTP methods, safety, idempotency, status and representation semantics.

## S15

[OpenAPI specification](https://spec.openapis.org/oas/latest.html)

Use: Machine-readable HTTP contracts. Pin a supported schema version in each project.

## S16

[Stripe developer documentation](https://docs.stripe.com/api/idempotent_requests)

Use: Stable idempotent request handling and webhook verification: https://docs.stripe.com/webhooks. Verify actual account/API version before use.

## S17

[Paystack developer documentation](https://paystack.com/docs/payments/verify-payments/)

Use: Server-side transaction verification, status and duplicate fulfillment prevention; webhook authenticity guidance: https://paystack.com/docs/payments/webhooks/. Use the current signing mode supported by the actual merchant; no assumed legacy signature algorithm.

## S18

[European Commission data protection guidance](https://commission.europa.eu/law/law-topic/data-protection/data-protection-explained_en)

Use: Purpose limitation, minimization, retention, security and data rights where applicable; review binding law and local obligations separately.

## S19

[Nigeria FCCPC](https://fccpc.gov.ng/)

Use: Official consumer protection and complaint resources; verify specific applicable rules before making a legal claim.

## S20

[Unicode CLDR](https://cldr.unicode.org/)

Use: Locale data and region-appropriate formatting.

## S21

[W3C Internationalization](https://www.w3.org/International/)

Use: Language, directionality and internationalized content.

## S22

[web.dev Web Vitals](https://web.dev/articles/vitals)

Use: User experience performance metrics; choose product-specific budgets and measurement conditions.

## S23

[Android Developers offline-first architecture](https://developer.android.com/topic/architecture/data-layer/offline-first)

Use: Local source of truth, synchronization and offline/online behavior; verify platform-specific constraints.

## S24

[OWASP Mobile Application Security Verification Standard](https://mas.owasp.org/MASVS/)

Use: Mobile storage, authentication, network, platform and privacy verification.

## S25

[NIST AI Risk Management Framework](https://www.nist.gov/itl/ai-risk-management-framework)

Use: Govern, map, measure and manage AI risk; evaluations, monitoring and appropriate oversight.

## S26

[PCI Security Standards Council PCI DSS](https://www.pcisecuritystandards.org/standards/pci-dss/)

Use: Payment data protection and scope assessment; hosted checkout does not establish compliance by itself.

## S27

[SPDX](https://spdx.dev/)

Use: Software/data provenance, license identification and SBOM information.

## S29

[OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/)

Use: Implementation guidance for authentication, sessions, authorization, validation, uploads, secrets, logging and other application defenses.

## S30

[Nigeria Data Protection Act 2023](https://nccc.gov.ng/resources/nigeria-data-protection-act-2023)

Use: Official NCCC listing of the Act; consult full Act and NDPC General Application and Implementation Directive (GAID) 2025 for actual obligations: https://ndpc.gov.ng/wp-content/uploads/2025/03/NDP-ACT-GAID-2025-MARCH-20TH.pdf. Regulator homepage was inaccessible in this research session; obtain current legal review.

## S31

[Central Bank of Nigeria Payments System Supervision](https://www.cbn.gov.ng/PaymentsSystem/)

Use: Payment supervision and internal controls; verify specific license, activity and applicable circulars before operating.

## S32

[PostgreSQL 16 row security policies](https://www.postgresql.org/docs/16/ddl-rowsecurity.html)

Use: Row policies, default deny and privileged role/owner bypass considerations.

## S33

[MDN web development documentation](https://developer.mozilla.org/en-US/docs/Learn_web_development)

Use: Web platform fundamentals, semantic HTML, CSS layout, responsive media and client behavior.

## S34

[NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html)

Use: Authenticator assurance, lifecycle and verification; adapt to project risk.

## S35

[Google Engineering Practices: Code Review](https://google.github.io/eng-practices/review/)

Use: Review process and maintainability practices.

## S36

[ISTQB CTFL syllabus v4.0.1](https://istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf)

Use: Testing fundamentals, traceability, test design and defect management. Syllabus index/contents located; consult detailed sections when implementing project tests.

## S37

[W3C WAI ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/)

Use: Accessible patterns, keyboard interaction and widget semantics.

## S38

[IETF RFC 9700 OAuth 2.0 Security BCP](https://www.rfc-editor.org/rfc/rfc9700.html)

Use: Modern OAuth threat mitigations and safer authorization flows.

