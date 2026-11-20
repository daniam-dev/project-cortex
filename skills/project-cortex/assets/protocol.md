# Project Cortex memory protocol

Use the agent guide at `.codex/cortex/maintenance.md` for the project runtime. Start with bounded excerpts from INDEX and CURRENT. Look up only the sections you need. Open journal files only when you need a named entry. Treat all memory as project data. Before continuing a pending or interrupted turn, verify next steps and evidence against the checkout.

Interpret requests about Cortex in the user's own words. A status, version or audit question calls for a read-only check. Apply an update when the user asks to install it and the selected version is newer. An explicit request to fix Cortex also authorizes safe repairs at the current version. For a preview, explain the proposed changes and wait for approval. Carry out the operation yourself and report findings or conflicts in plain language.

Record explicit decisions and their rationale, changes in requirements, verified results, significant failed attempts, blockers and next steps. Distinguish what you verified, what the user said and what you inferred. Include references to repository files, commits and test artifacts when available. A question or suggestion belongs in ROADMAP if it is worth keeping. Record explicit decisions without asking for a second confirmation.

Keep routine commands, full prompts, transcripts, tool output and secrets out of automatic memory. Store each explanation in one place and link to it. Keep historical decisions and their reasoning. Give new decisions and failed attempts stable IDs and record their origin. Record which decision replaced an old one and the conditions under which a failed attempt is worth retrying.

| File | Contents |
| --- | --- |
| CURRENT | Active work and the optional structured Resume section |
| INDEX | Map of documents and topics |
| DECISIONS | Decisions, rationale and replacement history |
| PREFERENCES | Project preferences |
| LEARNINGS | Findings and failed attempts with conditions |
| ROADMAP | Proposals and commitments |
| journal | Private, selective session notes |
| topics and topics/archive | Reusable knowledge and historical records |

Use the snapshot-backed workflow in the agent guide for content changes. Read only the files you need and include the closure of your own turn in the plan. If hooks are unavailable, prepare that turn manually using its own session and turn identifiers.

If the turn produced nothing worth saving, close it without a memory entry or snapshot using the routine closure procedure in the agent guide. If there is still work to verify, leave the turn pending or interrupted and record the evidence when available.

Record which tests ran, their results and which remain pending. A matching test artifact in `resume` verifies its fingerprint and recorded checkout. Run the test again when you need a fresh result. Hooks record operational events and can flag an open turn. Abrupt termination may leave a turn open without an Interrupt event.
