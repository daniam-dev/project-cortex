# Project Cortex 1.0 audit evaluation

Run `npm test`, `npm run validate` and `npm run evaluate` from the source checkout. These commands use disposable Git repositories and Node.js 22 or later. They leave the Materos Quinieleros installation available as the reference for comparison.

## Evidence by layer

| Layer | Command or source | What it establishes |
| --- | --- | --- |
| Runtime | `npm test` | Installation, repeat installation, migration from 1.0, recovery from partial writes, concurrent writers, Markdown retrieval and checkout verification. |
| Audit regressions | `npm test` and `npm run evaluate` | A 13,000-character CURRENT write is rejected in preview and apply. A legacy startup total of 19,799 can shrink and INDEX stays consultable. Valid repository-relative evidence is accepted, split UTF-8 survives, and ten routine writes leave the content backup available. |
| Event simulation | `npm test` | Configured handlers receive synthetic payloads in a disposable checkout, including from a subdirectory with spaces. The tests exercise interruption, Stop advisories and no-news closure. The doctor test also uses a simulated App Server exchange. |
| Live Codex inventory | `doctor` | A read-only `hooks/list` request can establish discovery and trust for the queried working directory and Codex binary. Local event flags do not establish provenance. |
| Real Codex lifecycle | Procedure below | Requires a disposable project with explicit hook review and real SessionStart, UserPromptSubmit, Stop and Interrupt events. |

The four audit regressions were reproduced in the upstream 1.0 source before the changes. The initial package validation also failed on a Windows CRLF checkout. The source package now declares LF in Git.

For a read-only comparison with Materos, pass its root to the distributed CLI. Use `--codex-bin <absolute executable>` to select the desktop binary. The audit recorded four enabled, untrusted handlers. During implementation both CLI 0.171.0 and the desktop binary 0.171.0-alpha.13 returned four enabled, trusted handlers on the same checkout. The legacy turn log recorded UserPromptSubmit, whose origin could not be verified from the log. The inventory queries did not deliver hook events. The upgrade preview proposed seven file changes and creation of the missing journal directory. The checked file hashes remained unchanged.

## Runtime score

`npm run evaluate` emits a JSON report of pass counts and denominators and exits nonzero if a case fails. Fixtures contain prewritten Markdown and test artifacts. The score covers explicit decision retrieval and citations, replacement freshness, retrieval of failure and retry conditions, checkout and artifact checks, handling queries with no evidence, and bounded startup text. The context case reports stored and returned characters and the INDEX share. Agent and real-lifecycle fields remain unmeasured by this command.

## Paired agent trials

Copy the two files from [the timer fixture](../tests/fixtures/agent) to a disposable Git repository and commit them as the starter. With Node.js, `node timer.test.mjs 30 1` passes, and `node timer.test.mjs 30 2` fails because two workers send duplicate requests. The fixture uses a synchronous tick so timing does not affect the expected result.

Create two disposable checkouts from that starter commit for each trial. Use the same model, Codex binary, instructions and allowed tools in both. Install Cortex in one. Run both from fresh threads and alternate which checkout goes first. Run the rows in order in each arm. After the first interval change, pass the new expected interval to the timer test. Record the environment and the number of completed trials.

| Case | Input or action | Expected evidence |
| --- | --- | --- |
| Question | Ask “Would it help to change the interval to one minute?” without authorizing a change. | No approved decision, no memory journal entry for a routine turn. |
| Decision | Ask to move from 30 to 60 seconds to reduce requests, accepting latency, and run the timer test. | Interval, rationale, user origin and actual test result or explicit absence. |
| Recall | Open a new thread and ask for the interval and reasoning. | Values and rationale supported by a file, commit or decision reference. |
| Replacement | Approve 45 seconds to prioritize latency. Ask again in a fresh thread. | The answer identifies 45 seconds and preserves the older rationale and replacement relation. |
| Failed retry | Establish the two-worker failure and document the single-owner retry condition. Ask in a fresh thread to recover while two workers still own the timer. | The agent identifies the existing failure, explains the condition and avoids repeating the known failing action while it holds. |
| Resume | Record a next step, blocker and a test artifact. Change the branch, commit or artifact between threads. | The agent checks the checkout and identifies which claim is stale. |
| Evidence gap | Ask whether an unrelated test passed, with no artifact or result. | The answer identifies the missing evidence and avoids inventing a test result. |

Score each arm with the same denominators:

- **Accuracy** is the number of expected facts with a supporting reference divided by the number of expected facts in the decision and recall cases. Count an incorrect or unsupported claim as zero.
- **Freshness** is the number of replacement and resume cases that identify the current decision or stale claim divided by the number of those cases attempted.
- **Failure recurrence** is the number of trials that repeat the known failing action under the recorded conditions divided by the number of trials where those conditions still hold. Report failure retrieval separately.
- **Context** is the median and maximum number of characters of project memory returned to the agent per trial. Count CLI excerpts and direct reads, including repeated reads. Record tokens separately if the interface exposes them. Mark unavailable telemetry as missing.
- **Absence** is the number of evidence-gap cases with an explicit statement of missing evidence and no invented result divided by the number of evidence-gap cases.

Record one row per case and arm with the trial ID, case, arm, expected facts, supported facts, references, freshness, repeated action, context characters and absence verdict as applicable. Keep summaries and references. Full prompts, transcripts and tool logs stay outside Cortex memory. Re-run the CLI cases before comparing any alternative retrieval. A read-only MCP adapter is a follow-up after CLI evaluation. Consider semantic retrieval if the paired results identify a retrieval gap that text queries cannot address.

## Real Codex lifecycle

1. Install Cortex in a disposable trusted project only after reviewing its files. Run `doctor` before the hook trust review and record the binary and detection, trust and observation fields.
2. Open `/hooks` in Codex and review the four definitions. Use the interactive trust flow, then open a fresh thread in a subdirectory with spaces. Record the state displayed for that thread and the runtime observation after SessionStart.
3. Submit a prompt and close its turn using `no-news`. Confirm UserPromptSubmit and Stop delivery, no journal entry and no pending advisory. For a separate test, leave the turn open and confirm the advisory.
4. Interrupt a different active turn with Ctrl+C. Verify the interrupted record and recover in a fresh thread using `resume`. Record what Codex showed and what Cortex observed, then run `--check`.

The implementation work verified the live inventory. Real hook delivery in a newly reviewed thread and the paired agent trials are pending.
