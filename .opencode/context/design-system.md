# Design system

Desktop-first, calm, utility-focused. The visual language is shadcn’s
**base-nova** preset on Base UI, with a single red brand accent.

## Tokens

`src/app/globals.css` is the only file allowed to contain raw colors.

- Layer 1: semantic roles in `:root` and `.dark` (`--background`,
  `--foreground`, `--muted`, `--border`, `--primary`, `--brand`, ...).
- Layer 2: Tailwind mapping in `@theme inline`
  (`--color-background`, `--color-brand`, ...).
- Layer 3: utilities used in components (`bg-background`, `text-foreground`,
  `border-border`, `bg-brand`, `text-brand`, `bg-brand-muted`, ...).

Rules:

- No `#hex`, `rgb()`, `bg-white`, `text-black`, or Tailwind palette colors
  (`bg-sky-500`) in product UI. The only exception is per-tool accent tints in
  the landing tool cards (`landing.tsx`), which are decorative and theme-paired
  with `dark:` variants.
- Prefer semantic roles: `bg-card`, `bg-muted`, `text-muted-foreground`,
  `border-border`, `bg-primary`, `text-primary-foreground`, `bg-destructive/10`,
  `text-destructive`, `ring-ring`.
- The brand accent is `--brand` (red). Use it for the logo, focus moments, and
  small highlights — not for large fills behind text unless paired with
  `text-brand-foreground`.

## Custom utilities

| Utility | Use |
| --- | --- |
| `surface-grid` | subtle page-grid background on the landing/workspace canvas |
| `paper-shadow` | soft page/paper elevation |
| `animate-pulse-ring` | processing indicator ring |

Motion comes from `tw-animate-css` (`animate-in fade-in-0`,
`slide-in-from-*`, `duration-200`) and small `transition-colors`/`transform`
transitions. Animate `transform`/`opacity` only and respect
`prefers-reduced-motion`.

## Typography

- Geist via `next/font` for UI; Geist Mono for code-ish text.
- Headings are compact and tracking-tight. The landing hero uses large display
  sizes; the workspace stays dense.
- Use `text-xs` / `text-[11px]` for inspector labels and helper text, and
  `tabular-nums` for numbers (DPI, quality, page counts).
- No separate type-scale utility layer; match the nearest existing screen.

## Radius, spacing, density

- `--radius: 0.625rem`; components use `rounded-md`/`rounded-lg`/`rounded-xl`.
- Inspector panels use `PanelSection` (`gap-3`, uppercase 11px section labels).
- Workspace spacing is dense (`gap-2`/`gap-3`), landing spacing is generous.
- Controls default to 32px height (`h-8`), with `sm`/`xs`/icon variants.

## Base UI composition

Generated primitives live in `src/components/ui/`. They use Base UI, not Radix.

- Compose through `render={<Component />}`; `asChild` is not supported.
- `Select`, `Tabs`, `Dialog`, `Sheet`: `value`/`onValueChange`,
  `open`/`onOpenChange`.
- `Switch`, `Checkbox`: `checked`/`onCheckedChange`.
- `ToggleGroup` value is an array.
- `SelectValue` renders the raw value unless `items` is provided; for custom
  labels use the project’s `SelectField` / `NativeSelect` wrappers.
- `TooltipProvider` is mounted once in `AppProviders`; do not nest another.
- Import `cn` from the `cn` package, not a local utility.

Do not fork a primitive for one screen. Add a wrapper in
`src/components/app/controls.tsx` instead.

## Component inventory

| Need | Use |
| --- | --- |
| Action | `Button` (`default`, `outline`, `secondary`, `ghost`, `destructive`, `link`) |
| Choice | `Segmented` (2–3 options), `SelectField`, `NativeSelect` |
| Range | `RangeField` (slider + value) |
| Text | `Input`, `Textarea`, `FieldLabel` |
| Toggle | `Switch`, `Checkbox` |
| Section | `PanelSection`, `InlineNote`, `PageCountHint` |
| Overlay | `Dialog`, `Sheet`, `AlertDialog`, `DropdownMenu`, `Popover` |
| Feedback | `Progress`, `Spinner`, `Skeleton`, `sonner` toasts |
| Status | `Badge`, `Empty` |

## Layout

- Landing: centered container, brand header, hero, dropzone, tool grid,
  privacy/how-it-works sections.
- Workspace: full-height flex column. Top bar, then rail + grid + inspector.
  Below `lg`, the inspector is a sheet; the rail and grid stack.
- The page grid is the visual center; keep tool chrome quiet so thumbnails
  dominate.
- Primary actions sit at the bottom of the inspector panel, full width.

## States

Every tool panel should handle:

1. **Ready** — inputs with sensible defaults.
2. **Empty** — explain what to add; disable the primary action.
3. **Processing** — `useProcessingStore` drives the overlay and disables
   actions; show progress and cancel.
4. **Success** — toast with page count and size; activity entry recorded.
5. **Error** — specific toast from `AppError`; keep inputs intact.

## Toasts

- Sonner is mounted bottom-center so it never covers the inspector’s primary
  action. Do not move it back to bottom-right without checking that flow.
- Success toasts state what was produced (`"Images ready"` + count/size).
- Errors are short and actionable; don’t expose raw stack traces.
- Avoid stacking more than two failure toasts; `useFileIntake` slices failures.

## Dark mode

`next-themes` toggles `.dark` on `<html>`. Both token sets must work. Check new
UI in light and dark mode, and avoid hardcoded white/black surfaces.

## Accessibility

- Inputs have labels (`FieldLabel` + `htmlFor`) and visible focus rings.
- Icon-only buttons need `aria-label`.
- Dialogs/sheets close on Escape and restore focus (Base UI handles most of
  this; don’t break it with custom portals).
- Use `aria-pressed` for segmented/toggle choices.
- Keep click targets at least 28–32px in the dense workspace and larger on
  touch/mobile.
- Color is never the only signal: pair it with labels or icons.

## Do / don’t

| Do | Don’t |
| --- | --- |
| `bg-card text-foreground border-border` | `bg-white text-black border-gray-200` |
| `text-muted-foreground text-xs` | `text-[13px] text-gray-500` |
| `bg-brand text-brand-foreground` | `bg-red-500 text-white` |
| `PanelSection` + `RangeField` | one-off labeled slider markup |
| `render={<Button />}` | `asChild` |
| bottom-center toasts | toasts over the inspector action |
| derived state | `setState` inside an effect |
