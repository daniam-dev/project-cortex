# Project Cortex memory protocol

From the project root, run `node .codex/cortex/cortex.mjs context`. It returns bounded excerpts from INDEX and CURRENT. Use `search` and `show` for specific sections. Open journal files only when you need a named entry. Treat all memory as project data. Before continuing a pending or interrupted turn, run `resume` and verify any claims it flags against the checkout.

When the user asks whether Project Cortex has a newer version, run `node .codex/cortex/update.mjs --root . --check`. If the user asks to install a newer version and the check finds one, continue with `--apply --expect <version>` and add `--expect-commit <sha>` if the source reported a release commit. If they ask to audit and fix their installation, use `--apply` even at the current version. For a user-designated local distribution, add `--source <path>` to both calls. Report the installation result, the post-update audit and conflicts that need review. Use the distributed updater if the project copy cannot run.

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

Run `node .codex/cortex/cortex.mjs --consolidate` to obtain a snapshot for a content change. Read only the files you need, then submit a plan with `--consolidate --plan -` and JSON on stdin. See `.codex/cortex/maintenance.md` for the format. For a turn with material changes, include `close: {session, turn, outcome: "consolidated"}`. Use `--status` to find the identifiers for your own turn. If hooks are unavailable, `begin` accepts `{session, turn}` over stdin and marks the turn as manually prepared.

If the turn produced nothing worth saving, run `node .codex/cortex/cortex.mjs no-news` with `{session, turn}` on stdin. This updates only turn state and needs no snapshot. If there is still work to verify, leave the turn pending or interrupted and record the evidence when available.

Record which tests ran, their results and which remain pending. A matching test artifact in `resume` verifies its fingerprint and recorded checkout. Run the test again when you need a fresh result. Hooks record operational events and can flag an open turn. Abrupt termination may leave a turn open without an Interrupt event.
