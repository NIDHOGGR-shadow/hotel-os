# Release gates

Record each gate in task-evidence.yaml or the project's existing evidence system. An unchecked gate is NOT RUN, not a pass. For a documentation-only change, mark application/runtime gates not applicable with a reason; verify documentation integrity and scoped source publication instead.

| Gate | Required evidence |
|---|---|
| Scope and source | Approved requirements; exact final tree; reviewed diff; no unrelated edits or leaked data |
| Function and UX | Applicable real journeys, visual/state coverage, accessibility and responsive/device acceptance |
| Security and privacy | Threat/control mapping; auth and cross-tenant denial; secret and dependency review; applicable rights and consent |
| Financial integrity | B01–B10 where applicable; durable invariants, actual verification/reconciliation, required owner/provider acceptance |
| Regression and integrations | Actual final-tree build/typecheck and relevant full regression; genuine isolated service connections; failures/exclusions recorded |
| Operational readiness | Target identity, configuration, quotas, monitoring, alerts, backup/restore, migration and recovery rehearsal |
| Legal and commercial | Applicable obligations, permissions, terms, truthful product availability, accountable approval |
| Release authorization | Separate explicit target/action approval; safe rollout and rollback; post-release verified identity and health |

Critical/high unresolved defects and required missing evidence block affected release. A green build is not production readiness. Do not trigger live or expensive checks merely to fill this table.
