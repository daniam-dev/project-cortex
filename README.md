# Project Cortex

Project Cortex gives a Codex project selective Markdown memory. Ask in the project chat to recall a decision, check unfinished work or maintain the installation. The agent uses the project files and reports what it finds.

## Get started

Use Node.js 22 or later and make the skill available to Codex. Copy `skills/project-cortex/` into `.agents/skills/project-cortex` in the target project, or into `~/.agents/skills/project-cortex` to use it across projects. If Codex is already open, reopen the session so it can discover the skill.

Open a chat in the target project and say **“Prepara Project Cortex para este proyecto.”** When Codex asks you to review hook trust, review the listed definitions in the Hooks panel. A new session lets Cortex check whether the startup hook ran.

## What to ask

| Say it your way | What the agent does |
| --- | --- |
| “¿Cómo está Cortex en este proyecto?” | Reports the installed version, warnings and pending work. |
| “Comprueba que los hooks están funcionando.” | Checks what Codex detects and which events actually have evidence. |
| “¿Hay una versión nueva? Si la hay, instálala.” | Checks the selected source, installs a newer version and verifies the result. |
| “Audita y arregla Cortex.” | Applies safe repairs and reports any conflicts that need review. |
| “Dime qué cambiarías antes de tocar nada.” | Describes the proposed changes and waits for authorization. |
| “¿Por qué cambiamos el intervalo?” | Looks up decisions and their rationale, with references to the project memory. |
| “¿Por dónde seguimos?” | Checks recorded next steps, blockers and test evidence against the current checkout. |
| “Ordena la memoria y conserva las decisiones.” | Consolidates related notes while keeping their rationale and evidence. |

## Updates and recovery

Cortex checks the latest stable release by default. To install from a development checkout or to recover an older installation, ask the agent to use your trusted source checkout and tell it where to find it. For example, “Usa la copia local de Project Cortex para actualizar y revisar este proyecto.” [Project Cortex releases](https://github.com/daniam-dev/project-cortex/releases)

Updates preserve project memory, settings, turn state and hook definitions. Cortex can restore an interrupted write when the files still match the transaction. If there is a conflicting manual edit, the agent reports it for review.

## Project memory

Markdown under `.codex/memory/` records active work, decisions, preferences and lessons. Cortex preserves the rationale for decisions that have been replaced and records the conditions for retrying failed attempts. Prompts, transcripts and raw tool output stay out of automatic memory. Journal files and operational state are private by default.

The agent maintenance guide covers the runtime, installation recovery and optional local read-only MCP. The audit evaluation describes the development tests and real Codex hook checks. [Agent maintenance guide](skills/project-cortex/references/maintenance.md) · [Audit evaluation](docs/audit-evaluation.md)
