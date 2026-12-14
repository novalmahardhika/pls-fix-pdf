---
name: Pls Fix PDF commit conventions
description: Write Conventional Commit messages and PR notes for Pls Fix PDF - type, scope, summary, body, verification, and one logical change per commit.
---

# Commit conventions

Use Conventional Commits:

```text
<type>(<scope>): <summary>

[optional body]

[optional footer]
```

## Types

| Type | Use |
| --- | --- |
| `feat` | new user-facing capability |
| `fix` | bug fix |
| `perf` | performance improvement |
| `refactor` | internal restructuring, no behavior change |
| `test` | tests only |
| `docs` | documentation only |
| `style` | formatting, no logic change |
| `build` | build system / dependencies |
| `chore` | maintenance |

## Scopes

Use the area that changed:

`workspace`, `organize`, `merge`, `split`, `compress`, `convert`, `watermark`,
`page-numbers`, `fill-sign`, `pdfjs`, `worker`, `storage`, `ui`, `a11y`,
`e2e`, `unit`, `config`, `deps`, `docs`, `opencode`.

## Examples

```text
feat(convert): add PDF to JPG export with zip packaging
fix(worker): transfer output buffers instead of copying
fix(ui): keep toasts from covering the inspector action
perf(pdfjs): cap concurrent page renders at two
docs(opencode): add project context and skills
test(e2e): cover split, compress, watermark, and form fill
```

## Rules

- Summary is imperative, lower-case, no trailing period, under ~72 chars.
- Put the “why” and user-visible impact in the body.
- One logical change per commit; do not mix formatting with behavior.
- Mention verification (`pnpm verify`, `pnpm e2e`).
- Never commit `out/`, `.next/`, `public/pdfjs/`, `e2e/fixtures/`, traces, or
  debug screenshots.
- Keep the generated Next.js blocks in `AGENTS.md` intact.

## PR notes

- **Summary** — what changed and why.
- **Privacy** — confirm no new network/persistence path.
- **Verification** — commands and results.
- **Screenshots** — light and dark for visible UI changes.
- **Notes** — limitations or follow-ups.
