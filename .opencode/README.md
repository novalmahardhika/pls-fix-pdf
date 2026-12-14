# .opencode — Pls Fix PDF

Project guidance that OpenCode loads on demand. It is committed so every
contributor and agent gets the same rules.

```text
AGENTS.md                     always-on rules and definition of done
.opencode/
  README.md                   this file
  context/                    deep reference docs (read when relevant)
    architecture.md
    pdf-pipeline.md
    data-layer.md
    design-system.md
    testing.md
  skills/                     task workflows, discovered by SKILL.md
    feature-development/
    pdf-pipeline/
    data-layer/
    design-system/
    accessibility-and-performance/
    e2e-testing/
    code-review/
    commit-conventions/
```

## How loading works

- `AGENTS.md` is loaded for every session.
- Each `.opencode/skills/<id>/SKILL.md` is advertised by its frontmatter
  `description` and loaded with the `skill` tool when the task matches.
- `context/*.md` is not loaded automatically. Skills point at the reference to
  read, keeping the active session small.

## Adding a skill

1. Create `.opencode/skills/<kebab-id>/SKILL.md`.
2. Add frontmatter with a `name` and a concrete `description`.
3. Keep the body a checklist or workflow, not a copy of the codebase.
4. Put longer references in the same skill folder (`references/`) or in
   `context/`.
5. Link the skill from `AGENTS.md` when it belongs to the default workflow.

Keep skill IDs lowercase kebab-case and unique.
