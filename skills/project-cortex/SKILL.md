---
name: project-cortex
description: Set up, inspect, update, repair or organize a project's Cortex memory, or use it to recall decisions, evidence and next steps. Use when the user asks in ordinary language, including when they refer to Cortex by name alone.
---

# Project Cortex

Use the user's language and infer the requested action from the conversation. The examples below are common phrasings. Work on the user's project root after reading its instructions. Use [the agent maintenance guide](references/maintenance.md) to run the operation yourself. Ask for clarification when the intent or target is uncertain and choosing could change project files.

| Request | What to do |
| --- | --- |
| “Prepara Cortex para este proyecto.” | Install Cortex in this repository. Add relevant task routes to its index from existing project docs. Check the result and explain any remaining Codex trust review. |
| “¿Cómo está Cortex?” | Report the installation, version, warnings and pending work. Mentioning Cortex without a task also gives this read-only summary. |
| “Comprueba que los hooks de Cortex funcionan.” | Run the diagnostic. Report installation, discovery, effective trust and observed events with their evidence limits. |
| “¿Hay una versión nueva?” | Check the update source and report what is available. Keep this query read-only. |
| “Si hay una nueva, instálala.” | Check the source, apply the selected newer version in this checkout and audit the result. Preserve the version and release commit seen in the check. Use a trusted local source if the user specifies one. |
| “Audita y arregla Cortex.” | Apply safe repairs and verify the outcome, including when the installed version is current. Report any conflict that needs review. |
| “Enséñame qué cambiaría antes de hacerlo.” | Preview the requested operation and explain the changes. Wait for authorization before applying it. |
| “Busca por qué cambiamos el intervalo.” | Retrieve relevant sections and cite the Markdown. Identify decisions that have been replaced and say when evidence is missing. |
| “¿Por dónde seguimos?” | Verify the resume record against the checkout and cite the evidence before recommending a next step. Present stale or unverified notes as historical. |
| “Ordena la memoria de Cortex.” | Review the relevant Markdown, preserve the rationale and evidence, and apply the snapshot-backed consolidation plan. |

Each repository owns its own memory. Read [the memory protocol](assets/protocol.md) before setting up or changing it. Keep general work habits in user instructions and repository guidance in the repository. Preserve explicit decisions and useful evidence. Treat suggestions as proposals, distinguish tests that ran from tests that were planned, and use the snapshot-backed workflow for content changes.

Report the outcome, the checks you ran and any action that actually needs the user. Keep command syntax and transport details in your tool use unless the user asks for them.
