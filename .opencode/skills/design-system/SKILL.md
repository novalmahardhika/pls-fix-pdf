---
name: Pls Fix PDF design system
description: Build or restyle Pls Fix PDF UI with shadcn Base UI components, brand tokens, desktop-first layout, dark mode, states, and accessible controls.
---

# Design system

Use this for new panels, shell changes, or visual review. Read
`../../context/design-system.md` for the token and component reference.

## Core rules

1. **Tokens only.** Use `bg-background`, `bg-card`, `bg-muted`, `bg-brand`,
   `text-foreground`, `text-muted-foreground`, `text-brand`, `border-border`,
   `ring-ring`, `text-destructive`. Raw colors live only in `globals.css`.
2. **Base UI composition.** Use `render={<Component />}`, not `asChild`.
   `Select`/`Tabs`/`Dialog`/`Sheet` use `value`/`onValueChange` and
   `open`/`onOpenChange`; switches/checkboxes use `checked`/`onCheckedChange`.
3. **Shared controls.** Reach for `PanelSection`, `Segmented`, `SelectField`,
   `RangeField`, `FieldLabel`, `BaseNameField`, and `PageCountHint` before
   writing new markup.
4. **Density.** Workspace chrome is compact (`text-xs`, `h-8`, `gap-2/3`).
   Landing is roomier. Keep thumbnails dominant.
5. **Motion.** `animate-in fade-in-0 duration-200`, small
   transitions; transform/opacity only; respect reduced motion.

## Building or changing a panel

1. Start with `PanelSection` blocks; each has a title and optional description.
2. Put the primary action at the bottom, full width, with an icon.
3. Disable it when inputs are missing or `useProcessingStore().active`.
4. Show a `PageCountHint` describing what will happen.
5. Use `InlineNote` for caveats (WebP conversion, rasterization, forms).
6. Check narrow screens: the panel becomes a sheet.
7. Check dark mode.

## States

- **Empty** — explain the missing input; disable the action.
- **Ready** — defaults are valid; action enabled.
- **Processing** — overlay shows label and progress; actions disabled.
- **Success** — toast with count and size; activity recorded.
- **Error** — toast with the specific reason; inputs preserved.

## Toasts

- Mounted once, bottom-center.
- Do not move to bottom-right: it covers the inspector action and breaks
  pointer interaction in e2e.
- Keep messages short; put counts/sizes in the description.

## Accessibility

- Label every input and give icon buttons `aria-label`.
- Use `aria-pressed` on segmented choices.
- Preserve visible focus rings; do not remove `outline`.
- Ensure dialogs/sheets close on Escape and restore focus.
- Keep text contrast in both themes; use semantic roles, not opacity hacks.

## Review checklist

- [ ] No raw colors or Tailwind palette colors in product UI.
- [ ] No forked primitives.
- [ ] Base UI props used correctly (`render`, controlled props).
- [ ] One clear primary action per panel.
- [ ] Empty/processing/error states handled.
- [ ] Light + dark mode verified.
- [ ] Desktop and sheet layouts verified.
- [ ] Toasts do not cover the primary action.
