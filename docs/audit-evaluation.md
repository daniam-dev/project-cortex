# Project Cortex 1.0 audit evaluation

Run `npm test`, `npm run validate` and `npm run evaluate` from the source checkout. These commands use disposable Git repositories and Node.js 22 or later. They leave the Materos Quinieleros installation available as the reference for comparison.

## Evidence by layer

| Layer | Command or source | What it establishes |
| --- | --- | --- |
| Runtime | `npm test` | Installation, repeat installation, migration from 1.0, recovery from partial writes, concurrent writers, Markdown retrieval and checkout verification. |
| Audit regressions | `npm test` and `npm run evaluate` | A 13,000-character CURRENT write is rejected in preview and apply. A legacy startup total of 19,799 can shrink and INDEX stays consultable. Valid repository-relative evidence is accepted, split UTF-8 survives, and ten routine writes leave the content backup available. |
| Event simulation | `npm test` | Configured handlers receive synthetic payloads in a disposable checkout, including from a subdirectory with spaces. The tests exercise interruption, Stop advisories and no-news closure. The doctor test also uses a simulated App Server exchange. |
| MCP adapter | `npm test` and `npm run evaluate:codex` | Protocol checks cover limits and read scope. The App Server discovers the four tools and issues a read-only query. |
| Live Codex inventory | `doctor` | A read-only `hooks/list` request can establish discovery and trust for the queried working directory and Codex binary. Local event flags do not establish provenance. |
| Real Codex lifecycle | `npm run evaluate:codex` | The installed Codex App Server delivers SessionStart, UserPromptSubmit, Stop and Interrupt and Cortex records the expected turn outcomes. |
| Paired agent trial | `npm run evaluate:paired` and procedure below | Prepares matching fixture repositories and scores behavior from independently graded trials. |

The four audit regressions were reproduced in the upstream 1.0 source before the changes. The initial package validation also failed on a Windows CRLF checkout. The source package now declares LF in Git.

For a read-only comparison with Materos, pass its root to the distributed CLI. Use `--codex-bin <absolute executable>` to select the desktop binary. The audit recorded four enabled, untrusted handlers. During implementation both CLI 0.171.0 and the desktop binary 0.171.0-alpha.13 returned four enabled, trusted handlers on the same checkout. The legacy turn log recorded UserPromptSubmit, whose origin could not be verified from the log. The inventory queries did not deliver hook events. The upgrade preview proposed changes to files and creation of the missing journal directory. The checked file hashes remained unchanged.

## Runtime score

`npm run evaluate` emits a JSON report of pass counts and denominators and exits nonzero if a case fails. Fixtures contain prewritten Markdown and test artifacts. The score covers explicit decision retrieval and citations, replacement freshness, retrieval of failure and retry conditions, checkout and artifact checks, handling queries with no evidence, and bounded startup text. The context case reports stored and returned characters and the INDEX share. Agent and real-lifecycle fields remain unmeasured by this command.

## Paired agent trials

Prepare the fixture in a new directory outside the source repository:

```powershell
npm run evaluate:paired -- prepare '<new-directory>' 2
npm run evaluate:paired -- score '<new-directory>/grades.json'
```

The prepare command clones the same [timer fixture](../tests/fixtures/agent) commit in each pair and installs Cortex in the treatment checkout. It prints the run order and grade sheet path. In each clone, `node timer.test.mjs 30 1` passes and `node timer.test.mjs 30 2` intentionally fails because both workers send a request.

Use the same model, Codex binary and instructions in both arms. Run each trial from fresh threads and in the printed order. Run the cases below in order. After the interval changes, pass the new expected interval to the timer test. Keep the two-worker condition in place through the failed-retry case. Record the environment and the number of completed trials.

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

Fill the prepared row for each arm in `grades.json`. For each accuracy fact, enter a supporting reference for a correct claim, `false` for an incorrect or unsupported claim, or `null` if ungraded. For the other case outcomes, use `true` or `false` and leave unrun cases as `null`. Grade `failureRepeated` only when the two-worker condition was present. Enter the total observed memory characters as `contextChars` or leave it `null` if you could not measure it. The score command shows graded and missing counts. Keep summaries and references. Store prompts, transcripts and raw tool logs outside Cortex memory. Consider semantic retrieval if these trials identify a retrieval gap that text queries cannot address.

## Real Codex lifecycle

Run `npm run evaluate:codex` for the CLI on PATH or pass a specific executable with `npm run evaluate:codex -- <absolute executable>`. The runner uses a disposable Git repository, isolated Codex configuration and a model fixture on the loopback interface. It reviews the exact generated handlers before trusting their hashes through the same App Server configuration interface used by the TUI. Codex creates a thread from a nested path with spaces and emits real hook completion notifications. The checks cover routine closure, the advisory for an open turn and an interrupted turn. The same thread discovers the MCP tools and calls `search`. [Codex TUI hook trust implementation](https://github.com/openai/codex/blob/main/codex-rs/tui/src/hooks_rpc.rs)

For a separate interactive test of the Codex UI:

1. Ask Cortex to set up a disposable trusted project after reviewing its files. Before reviewing hook trust, ask the agent to check the hooks. Record the binary, detection, trust and observation fields.
2. Open `/hooks` in Codex and review the four definitions. Use the interactive trust flow, then open a fresh thread in a subdirectory with spaces. Record the state displayed for that thread and the runtime observation after SessionStart.
3. Submit a routine prompt. Confirm UserPromptSubmit and Stop delivery, no journal entry and no pending advisory. For a separate test, leave the turn open and confirm the advisory.
4. Interrupt a different active turn with Ctrl+C. Open a fresh thread and ask Cortex where to continue. Verify the interrupted record and what evidence the agent checked. Record what Codex showed and what Cortex observed, then ask it to audit the installation without making changes.

On Windows, Codex CLI 0.171.0 and the desktop executable 0.171.0-alpha.13 delivered all four hooks and called the MCP adapter. Cortex recorded the routine turn as `no-news`, the unclosed turn as `pending` and the interrupted turn as `interrupted`. The test used deterministic model responses. The interactive UI check and independent agent trials remain unmeasured.
