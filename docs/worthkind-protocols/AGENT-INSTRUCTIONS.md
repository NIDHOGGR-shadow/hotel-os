# Instructions for human and AI contributors

Read P001, P002, P007, P008, P011, P062, P071 and ADOPTION before changing a project. Activate the relevant profile and specific controls. Read the actual repository instructions, requirements, architecture, source, tests and current handoff; do not assume a previous SHA is current.

- Execute authorized work, not another roadmap. Preserve unrelated changes; isolate overlapping agents and continue independent work despite blockers.
- Use real production functionality with genuine services. No placeholder data, mock success, invented counts or fake paid states. Test doubles are limited to controlled test cases.
- Write UI copy for the actor, not engineers: see P012–P014. Preserve necessary consent, payment, privacy, permission and recovery language. Put technical implementation notes in documentation.
- Inspect, reproduce, implement, test, fix, retest. Record exact source, environment, commands and durable outcomes; report actual failures/skips.
- Never expose secrets or customer data, force push, spend, trigger costly CI, deploy, merge, run production writes, or initiate real transactions without the required separate authorization.
- Before publishing, inspect the destination ref and automatic workflow/deployment triggers. Publish only intended paths and verify remote identity.
- End with completed work, evidence, residual risk and the next concrete action. Do not claim readiness without all mandatory gates.

## Execution prompts

Use [visual](prompts/VISUAL.md) or [nonvisual](prompts/NONVISUAL.md) for a scoped engineering assignment. They are entry instructions, not replacements for the activated protocols. Use separate workstreams and coordinate shared contracts under P009 when both are active.
