# Project Cortex

Project Cortex gives a Codex project selective Markdown memory. The session agent decides what is worth keeping. The Node.js CLI manages the local installation, reads, transactions and recovery. Text search runs locally and requires no service or additional model.

## Install or upgrade

Use Node.js 22 or later. Git is needed for `resume` to verify branches and commits.

Copy `skills/project-cortex/` to `~/.agents/skills/project-cortex` for personal use or to `.agents/skills/project-cortex` in the target project. That directory is the complete skill package. Open Codex in the target project and run `$project-cortex --init`. If the skill is missing from `/skills`, reopen the session. From this source checkout you can also run:

```powershell
node skills/project-cortex/scripts/cortex.mjs --root '<project>' --init --dry-run
node skills/project-cortex/scripts/cortex.mjs --root '<project>' --init
```

In the target project chat, ask “Is there a new version of Project Cortex? If so, install it.” From 1.2, the installed instructions route this to the updater. The updater checks the current installation and the latest stable GitHub Release. An explicit install request authorizes the update in that project, and “audit and fix Cortex” also applies the safe repairs for the current version.

```powershell
node .codex/cortex/update.mjs --root . --check
node .codex/cortex/update.mjs --root . --apply --expect 1.2.0
```

For a development checkout or a project still on 1.0 or 1.1, use the trusted distributed updater and supply the source explicitly. It also works when the installed runtime is missing or fails to load.

```powershell
node '<source>/skills/project-cortex/scripts/update.mjs' --root '<project>' --source '<source>' --check
node '<source>/skills/project-cortex/scripts/update.mjs' --root '<project>' --source '<source>' --apply
```

The updater pins a published package to the Git commit behind its release tag before downloading files. It checks that the candidate matches its version and runs it from a temporary directory. The project transaction keeps existing memory, settings, turn state and hook definitions, restores safe missing components and reports manual changes that need review. A query reports when a release or network evidence is missing. Use the local source for changes that have yet to be published. A reusable skill shared across projects is managed separately from the target project's installation. [Project Cortex releases](https://github.com/daniam-dev/project-cortex/releases)

For a Codex process that should use a development checkout by default, set `PROJECT_CORTEX_SOURCE` to the trusted local source path in its environment. An explicit `--source` takes precedence.

## CLI

Examples below use the installed runtime from the root of the target repository. The distributed CLI accepts the same commands with `--root`.

```powershell
node .codex/cortex/cortex.mjs doctor
node .codex/cortex/cortex.mjs context
node .codex/cortex/cortex.mjs search 'poll() src/polling.mjs' --limit 5
node .codex/cortex/cortex.mjs search 'duplicate requests' --kind attempt
node .codex/cortex/cortex.mjs show D-interval-45
node .codex/cortex/cortex.mjs show '.codex/memory/topics/polling.md:L10'
node .codex/cortex/cortex.mjs resume
```

| Command | Result |
| --- | --- |
| `--status` | Installed version, compatibility, recent turns and available actions. |
| `--check` | Files, hook definitions, links, record metadata, budgets and recovery warnings. |
| `doctor` | Installation, hook discovery, effective trust and locally observed events. |
| `context` | Bounded INDEX and CURRENT excerpts. INDEX gets up to 3,000 of the default 12,000 character units before CURRENT is read. |
| `search` | Text matches across public memory sections, headings, paths and symbols. Results include snippets and reference lines. Defaults to six results and accepts up to twenty. |
| `show` | A section by decision or attempt ID, or by file and optional `:L<n>`. Long sections return a continuation reference. |
| `resume` | Recorded next step, blockers, branch, commit and tests, with a check of the current checkout and test evidence. |

The commands in the table are read-only. For content writes, supply a snapshot-backed plan with `--consolidate --plan -`. The preview and apply both enforce the combined startup and independent INDEX budgets. For a turn with no news, send only `{"session":"…","turn":"…"}` to `no-news` over stdin. See the plan, record and evidence formats. [Maintenance guide](skills/project-cortex/references/maintenance.md)

## Hooks and trust

Cortex prepares SessionStart, UserPromptSubmit, Stop and Interrupt in `.codex/hooks.json`. It preserves existing configuration and unrelated handlers. Open `/hooks` in Codex to review the exact definitions and their trust state for the session. Open a new thread to check SessionStart. Higher-level policy or hook settings can affect execution.

`doctor` requests `hooks/list` and checks the hooks feature through `config/read` when Codex App Server exposes those interfaces. Use `--codex-bin <path>` to select another Codex executable, such as the desktop binary. The probe is scoped to a working directory and reports when evidence is missing. Use the Codex `/hooks` view for the state of a live thread. Local events may have come from simulation. Manual `begin` is tracked separately.

SessionStart points to selective memory reads. UserPromptSubmit records turn identifiers without the prompt. Stop reports pending closure and returns without requesting a continuation. Interrupt records the turn as interrupted when Codex delivers the event.

## Optional read-only MCP

To let an MCP client query one installation, launch `node <project>/.codex/cortex/cortex-mcp.mjs --root <project>` as a local stdio server. Cortex does not register the server automatically. It exposes `context`, `search`, `show` and `resume` through the same Markdown readers as the CLI. The private journal and transaction data stay outside those queries. [MCP stdio transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

For example, add this entry to the local Codex configuration you use for that project and replace both paths:

```toml
[mcp_servers.project_cortex]
command = "node"
args = ["/absolute/project/.codex/cortex/cortex-mcp.mjs", "--root", "/absolute/project"]
```

## Installed files and recovery

```text
AGENTS.md                         # managed block alongside project instructions
.codex/
  config.toml                     # existing settings preserved
  hooks.json
  memory/
    CURRENT.md  INDEX.md
    DECISIONS.md  PREFERENCES.md  LEARNINGS.md  ROADMAP.md
    journal/                      # private, selective notes
    topics/                       # optional archive/ for historical topics
  cortex/
    cortex.mjs  doctor.mjs  queries.mjs  cortex-mcp.mjs  update.mjs
    protocol.md  maintenance.md
    manifest.json  settings.json
    local/                        # private state, locks and transaction backups
```

Markdown is the source of truth. Decisions keep stable IDs, origin, validity and replacement links. Failed attempts record what happened and the conditions for a retry. Existing unstructured memory stays available as sections. Prompts, transcripts and raw tool output stay out of automatic memory. Cortex filters some known secret patterns. Review content before sharing it.

Writers cooperate through an exclusive lock and reject stale snapshots. A partial multi-file write leaves a pending transaction. Inspect it with `--repair --dry-run`, then run `--repair` to restore originals if the destinations still match the expected hashes. Leave any later manual edits in place and resolve the conflict before retrying. Content backups and operational transactions have independent retention settings. Journal and local state are ignored by Git unless already tracked. [Maintenance guide](skills/project-cortex/references/maintenance.md)

## Development and evaluation

```text
npm test
npm run validate
npm run evaluate
npm run evaluate:codex
```

The test suite uses temporary repositories, including simulated hook delivery and partial transaction failures. The optional Codex evaluation requires an App Server that supports the hook APIs. It uses an isolated Codex configuration and a local response fixture. [Audit evaluation](docs/audit-evaluation.md) · [1.0 validation history](docs/validation.md)
