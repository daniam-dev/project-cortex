# Cortex agent maintenance

Use these commands to carry out the user's request from chat. Target the repository that owns the files you are working on. A shared skill can maintain many repositories, each with its own `.codex/memory/` and local runtime state. Resolve the owning root separately when touching more than one repository. Node.js 22 or later is required for the runtime. Use the installed runtime when it is intact, or the trusted distributed `scripts/cortex.mjs` with the same arguments. Keep the source checkout separate from a test installation.

| Intent | Runtime arguments |
| --- | --- |
| Prepare Cortex for this project | `--init`, then `--check` |
| Summarize installation and recent turns | `--status` |
| Audit the files and memory without writing | `--check` |
| Inspect Codex discovery, effective trust and events | `doctor` |
| Read the startup context | `context` |
| Find memory by topic, file, symbol or text | `search <query>` with optional `--kind decision` or `--kind attempt` |
| Read a cited section or record | `show <reference>` with a Markdown path, line reference or record ID |
| Resume pending work and verify evidence | `resume` |
| Repair using the current distribution | `--repair`, then `--check` |
| Preview initialization, repair or consolidation | Add `--dry-run` to the corresponding operation |

For example, run `node .codex/cortex/cortex.mjs --root <project> --status`. During setup, use the distributed script because the installed copy does not exist yet. For a preview, stop after reviewing the intended changes. Check project scope, report unresolved conflicts, and keep hook trust decisions in Codex's review interface.

Search returns six sections by default and puts relevant active notes before historical sections. Use `histórico: <query>` or `history: <query>` to focus on historical matches. Exact record IDs and paths still work. Set `--limit` to return up to twenty. Use the line references and any continuation returned by `show` to read just the needed text. For diagnostics, `doctor --codex-bin <path>` selects a particular Codex executable. Discovery and trust are scoped to the queried directory. Local event records can come from simulation.

## Repository layout

Keep repository-wide instructions and the short Cortex entry in `AGENTS.md`. Keep durable product, architecture and validation guidance where the repository already documents it. Read the relevant code and tests for implementation details.

- `INDEX.md` points to the right source for each recurring task. Inspect the repository's existing guides when setting up Cortex. Write task links under `## Rutas por tarea` outside the generated block, each with a short explanation of when to open it. For example, link to `../../docs/publishing.md` if that file exists and say which publication checks it covers. Apply the index change through consolidation. The generated list tracks memory files as they are created.
- `CURRENT.md` holds active work, the next concrete step and supporting evidence. Review it when resuming interrupted or unfinished work.
- Add `DECISIONS.md` for rationale and replacements, `LEARNINGS.md` for lessons and failed attempts, `PREFERENCES.md` for project-specific choices, and `ROADMAP.md` for proposals or commitments when there is content to record. Keep focused notes under `topics/` and consult `topics/archive/` for historical questions.

Keep one source for each fact and link to it from the index. Use repository-relative links within each repository. Keep general work habits in user instructions. Open journal files only for a named entry, and keep prompts, transcripts, raw tool output and secrets out of memory.

## Saving and closing turns

Run the distributed or installed CLI with `--root` set to the project root. Use `--consolidate` to collect the SHA-256 snapshot of all memory documents. Read the files needed for the change and pass the plan as UTF-8 JSON on stdin with `--consolidate --plan -`.

```json
{
  "base": {".codex/memory/CURRENT.md": "<hash from snapshot; include every snapshot entry>"},
  "writes": {".codex/memory/CURRENT.md": "# Current\n\nRevised summary.\n"},
  "close": {"session": "session-id", "turn": "turn-id", "outcome": "consolidated"}
}
```

Omit `close` for standalone maintenance. Record durable decisions, useful failures, blockers and next steps with their origin and supporting files or commits. Keep proposals separate from approved decisions. Use `--status` to find the IDs of your own turn. If hooks are unavailable, use `begin` with `{session, turn}` on stdin to prepare it manually. For a routine turn use `no-news` with `{"session":"session-id","turn":"turn-id"}` on stdin. This checks the turn state under the write lock and skips the Markdown snapshot. The legacy empty plan with `close.outcome: "no-news"` also works. Reuse the same IDs on retry.

Run `--consolidate --plan - --dry-run` before applying a plan. Both commands reject stale snapshots and startup content that introduces or increases a budget overrun. Existing excess can stay level or shrink as you consolidate. The preview includes before-and-after content for changed files. Send JSON as data using a process pipe. Avoid interpolating session text into a shell command.

## Startup and evidence

`context` gives INDEX first use of its independent `indexChars` allowance, capped by `contextChars`. CURRENT gets the rest of the combined allowance. Defaults are 3,000 and 12,000 UTF-16 code units. A large generated index may omit some topics and direct you to `search`. Manual notes remain in the Markdown. `documentBytes`, `topicCount` and `turnCount` provide maintenance warnings.

Use paths relative to the Markdown document for repository evidence, such as `[report](../../docs/test%20report.md#L4-L6)` from CURRENT. The target must resolve to a regular file inside the checkout. Absolute paths, escapes, symlinks, hard links, Git internals and private operational metadata are rejected. Use percent encoding or angle brackets for whitespace. General web targets and Markdown fragments are outside `--check`. `resume` can verify a local line range.

## Decisions and failed attempts

Keep the rationale and evidence in the section body. Fields use the English names below. IDs are stable throughout the public memory and across moves to `topics/archive/`. Legacy Markdown stays readable as plain sections. Search does not assign a status to an unstructured decision.

```markdown
## D-interval-45: Use a 45-second polling interval

- Origin: Approved by the user in turn t12 of session s4.
- Status: active
- Effective from: 2026-11-20
- Supersedes: D-interval-60

The shorter interval reduces response latency.

## A-concurrent-poll: Overlapping poll retries

- Origin: Local scheduler test.
- Status: open
- Conditions: Two workers start a retry while the timer is active.
- Outcome: The same request was sent twice.
- Retry when: A single worker owns the scheduler.
```

Decision fields `Origin` and `Status` are required. Status accepts `active`, `superseded` and `withdrawn`. Supply the prior ID or comma-separated IDs on the replacement's `Supersedes` field. Dates are optional in `YYYY-MM-DD`. `Effective from` starts at UTC midnight and `Valid until` includes the indicated UTC day. A scheduled replacement takes effect on its start date. The CLI reports the calculated validity and IDs of replacements. Keep old reasoning when adding replacements. Attempt fields `Origin`, `Status`, `Conditions` and `Outcome` are required. Set the attempt status to `open` or `resolved`. `Retry when` records the condition that justifies retrying.

## Resume

Run `resume` before recommending a saved next step. Use `matched` to confirm the recorded checkout. Review the cited tests and any external claims separately. If the record or a relevant test is `stale`, `unknown` or `unverified`, describe what the note recorded and check the current files or artifact before presenting it as current. Report any remaining gap.

Add a single `## Resume` section in CURRENT. Use the full Git commit and branch as observed. A detached checkout uses `detached`. Give each blocker and test its own row. Link to evidence for active work and record implementation, publication and live verification separately when they can advance independently.

```markdown
## Resume

- Next step: Verify the single-owner scheduler.
- Blocker: The scheduler change is still pending.
- Branch: codex/scheduler
- Commit: 0123456789abcdef0123456789abcdef01234567
- Test: npm test | passed | [report](../../docs/test-report.md#L2-L4) | <SHA-256 of the report>
- Test: npm run e2e | not-run
```

Test outcomes are `passed`, `failed` and `not-run`. An executed test needs a repository-local artifact and its SHA-256 for `evidence-matched`. Use a durable, selective record of the result, without including a full terminal output or transcript in memory. A dirty non-memory tree, changed branch or commit, or changed artifact makes the record stale. Cortex treats a verified index-only manifest change as part of the memory update. A missing artifact, digest or Git state leaves the claim unverified. Cortex checks the recorded checkout and artifact. It never runs a recorded command.

## Recovery and compatibility

The private `.codex/cortex/local/backups/` directory holds transaction originals. `backupCount` retains ten completed or rolled-back content transactions by default. `transactionCount` independently retains ten completed or rolled-back operational transactions. Existing transactions are classified by their recorded paths. A pending transaction stays available until recovery.

Run `--repair --dry-run` to inspect a rollback. `--repair` restores only files that still match their original or the transaction's expected write. Resolve conflicts manually if a later edit is present. Cortex reclaims a lock only after it verifies that its local owner no longer exists and the lock is at least 30 seconds old.

## Version discovery and self-repair

`node .codex/cortex/update.mjs --root . --check` checks the installed manifest and managed hashes and compares its version with the latest stable GitHub Release. `--source <path>` or `PROJECT_CORTEX_SOURCE` selects a trusted local checkout or skill package instead. Use the distributed `scripts/update.mjs` entry point to bootstrap 1.0 or 1.1, or when the installed entry point is missing. A release tagged `vX.Y.Z` must contain a matching `skills/project-cortex/distribution.json` and the corresponding runtime.

`--apply` authorizes work on that checkout. When the candidate is newer, the updater runs the supported migration. When the version matches, it applies the same mechanical repairs as `--repair`. A newer installed version is kept. Add `--expect X.Y.Z` and, for a published release, `--expect-commit <sha>` to use the candidate seen earlier. The updater verifies the installed files and returns the final `--check` and `doctor` results. It treats hook trust and local delivery as separate evidence.

For a question about a new version, stop after the check. When the user asks to install a newer version, apply only when `updateAvailable` is true and pin the candidate by version and release commit where available. For an explicit repair request, apply even when the version matches. To preview an update from a trusted distribution already on disk, run its runtime with `--maintain --dry-run`. When only release metadata is available, report the candidate and the limits of that inspection. If the release is unavailable, say which source you checked and use any trusted local source already selected by the user or operator.

The 1.3 distribution can migrate earlier schema 1 releases and the 0.9.0/schema 0 development fixture. It preserves existing notes, task links outside the managed INDEX block, repository instructions outside the Cortex block, local state, custom settings and the four hook definitions. An interrupted transaction is recovered only when the original and expected bytes still match. Unexpected edits to managed files and unsupported versions require review. Use a trusted distributed copy when the project's updater itself cannot load.

## Optional local MCP

The read-only MCP server offers the same bounded context, search, section lookup and resume operations as the runtime. Register it explicitly in the project's local Codex configuration and replace both example paths. The journal and transaction data are outside its query scope. [MCP stdio transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

```toml
[mcp_servers.project_cortex]
command = "node"
args = ["/absolute/project/.codex/cortex/cortex-mcp.mjs", "--root", "/absolute/project"]
```
