# Worthkind Master Protocol System — v1.0

Published 2026-12-07. Owner: Worthkind product/engineering leadership. Status: proposed baseline, awaiting project-by-project adoption. This is the reusable engineering standard, not a claim that any project already complies.

## Start here

Read [P001](P001.md), [P002](P002.md), [ADOPTION](ADOPTION.md), [AGENT-INSTRUCTIONS](AGENT-INSTRUCTIONS.md), and activate the relevant controls using [project-manifest.yaml](templates/project-manifest.yaml). The [original engineering test protocol](original/Worthkind_Engineering_Test_Protocol.md) is retained in full; P062 references it. Use [task evidence](templates/task-evidence.yaml), [release gates](RELEASE-GATES.md) and [research register](SOURCES.md). For Hotel OS read [project adapter](HOTEL-OS.md).

All mandatory rules within activated protocols are requirements. A project may add stricter domain rules, not silently weaken these requirements. Every relevant rule has a stable ID; use that ID in reviews/tests. Never pretend that publication of a policy proves application conformance.

## Copy-ready execution prompts

Choose the prompt that matches the authorized workstream:

- [Visual engineering prompt](prompts/VISUAL.md): design, frontend, content, responsiveness, accessibility, real interaction and visual acceptance.
- [Nonvisual engineering prompt](prompts/NONVISUAL.md): backend, databases, APIs, security, payments, storage, infrastructure, integrations and nonvisual verification.

Paste the appropriate prompt into the coding agent with the actual assignment. Both prompts require the agent to read the applicable protocols in full, preserve scope and use the evidence and release gates. If visual and nonvisual work run concurrently, assign separate owned paths and a shared contract, then reconcile and verify the combined candidate under P009 and P010. Neither prompt authorizes production side effects, spending or release by itself.

## Inventory (95 protocols)

### Direction and governance

- [P001: Master Engineering Protocol](P001.md)
- [P002: Direction Protocol](P002.md)
- [P003: Requirements Protocol](P003.md)
- [P004: Product Strategy Protocol](P004.md)
- [P005: Research and Verification Protocol](P005.md)
- [P006: Decision Making Protocol](P006.md)
- [P007: Task Execution Protocol](P007.md)
- [P008: Scope Control Protocol](P008.md)
- [P009: Agent Collaboration Protocol](P009.md)
- [P010: Handoff and Continuity Protocol](P010.md)
- [P011: Completion Protocol](P011.md)

### Content and communication

- [P012: Content Writing Protocol](P012.md)
- [P013: UX Microcopy Protocol](P013.md)
- [P014: Error Message Protocol](P014.md)
- [P015: Brand Voice Protocol](P015.md)
- [P016: Marketing Content Protocol](P016.md)
- [P017: Documentation Protocol](P017.md)
- [P018: Localization and Internationalization Protocol](P018.md)

### Design and user experience

- [P019: UI Design Protocol](P019.md)
- [P020: UX Design Protocol](P020.md)
- [P021: Design System Protocol](P021.md)
- [P022: Typography Protocol](P022.md)
- [P023: Colour and Theme Protocol](P023.md)
- [P024: Spacing and Layout Protocol](P024.md)
- [P025: Responsive Design Protocol](P025.md)
- [P026: Animation and Motion Protocol](P026.md)
- [P027: Navigation and Information Architecture Protocol](P027.md)
- [P028: Accessibility Protocol](P028.md)
- [P029: Visual Assets and Photography Protocol](P029.md)
- [P030: Loading, Empty, Error and Success States Protocol](P030.md)
- [P031: User Journey Protocol](P031.md)
- [P032: Design Fidelity and Visual Acceptance Protocol](P032.md)

### Software engineering

- [P033: Software Architecture Protocol](P033.md)
- [P034: Frontend Development Protocol](P034.md)
- [P035: Backend Development Protocol](P035.md)
- [P036: Database Engineering Protocol](P036.md)
- [P037: API Development Protocol](P037.md)
- [P038: Third Party Integration Protocol](P038.md)
- [P039: Code Quality and Maintainability Protocol](P039.md)
- [P040: Dependency Management Protocol](P040.md)
- [P041: Refactoring and Legacy Code Removal Protocol](P041.md)
- [P042: State Management Protocol](P042.md)
- [P043: Offline Functionality Protocol](P043.md)
- [P044: File and Media Storage Protocol](P044.md)
- [P045: Real Time Communication Protocol](P045.md)
- [P046: Notification and Messaging Protocol](P046.md)
- [P047: Mobile Application Development Protocol](P047.md)
- [P048: AI and Machine Learning Engineering Protocol](P048.md)
- [P049: Automation and Background Processing Protocol](P049.md)

### Security, privacy and financial integrity

- [P050: Security Engineering Protocol](P050.md)
- [P051: Authentication Protocol](P051.md)
- [P052: Authorization and Access Control Protocol](P052.md)
- [P053: Secrets and Credentials Management Protocol](P053.md)
- [P054: Data Privacy Protocol](P054.md)
- [P055: Data Retention and Deletion Protocol](P055.md)
- [P056: Payment Integration Protocol](P056.md)
- [P057: Financial Transactions and Ledger Protocol](P057.md)
- [P058: Fraud and Abuse Prevention Protocol](P058.md)
- [P059: Multi Tenant Isolation Protocol](P059.md)
- [P060: Legal and Regulatory Compliance Protocol](P060.md)
- [P061: Copyright and Software Licensing Protocol](P061.md)

### Testing and verification

- [P062: Engineering Testing Protocol](P062.md)
- [P063: Quality Assurance Protocol](P063.md)
- [P064: Functional Acceptance Protocol](P064.md)
- [P065: Integration Verification Protocol](P065.md)
- [P066: End to End Testing Protocol](P066.md)
- [P067: Security Testing Protocol](P067.md)
- [P068: Performance and Load Testing Protocol](P068.md)
- [P069: Browser and Device Compatibility Protocol](P069.md)
- [P070: Regression and Compatibility Protocol](P070.md)
- [P071: Evidence and Verification Reporting Protocol](P071.md)

### Infrastructure and release

- [P072: Infrastructure Engineering Protocol](P072.md)
- [P073: Cloud Resource Management Protocol](P073.md)
- [P074: Development and Production Environment Protocol](P074.md)
- [P075: Git and Version Control Protocol](P075.md)
- [P076: Repository Management Protocol](P076.md)
- [P077: CI/CD Protocol](P077.md)
- [P078: Deployment and Release Protocol](P078.md)
- [P079: Database Migration Protocol](P079.md)
- [P080: Backup and Disaster Recovery Protocol](P080.md)
- [P081: Rollback Protocol](P081.md)
- [P082: Scalability Protocol](P082.md)
- [P083: Reliability and Availability Protocol](P083.md)
- [P084: Monitoring and Observability Protocol](P084.md)
- [P085: Infrastructure Cost Management Protocol](P085.md)

### Operations and improvement

- [P086: Bug Reporting and Resolution Protocol](P086.md)
- [P087: Incident Response Protocol](P087.md)
- [P088: Maintenance and Updates Protocol](P088.md)
- [P089: Technical Debt Management Protocol](P089.md)
- [P090: Customer Support Protocol](P090.md)
- [P091: User Feedback Protocol](P091.md)
- [P092: Product Analytics Protocol](P092.md)
- [P093: Product Improvement Protocol](P093.md)
- [P094: Business Operations Protocol](P094.md)
- [P095: Product Retirement and Data Portability Protocol](P095.md)

## Change control

Propose changes by scoped PR; retain stable IDs, explain rationale, source, impact and compatibility. Mark retired controls explicitly. Record release version and review date. Copy or pin this library by verified commit into other repositories only with authorization. Do not edit the archived original testing protocol; issue a new version if necessary.
