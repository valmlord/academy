# Design system v1

Issue #50. The token file `tokens.css` is the contract with `apps/web` (ADR-0006 section 1); `proto.css`
and `proto.js` serve the prototypes only and are never imported by the app; `components.html` shows every
component below in both themes. Base: shadcn/ui, default neutral theme
(ui.shadcn.com/docs/theming, fetched through Context7 `/websites/ui_shadcn` on 2026-10-29) and the
`new-york-v4` Button source (github.com/shadcn-ui/ui, `apps/v4/registry/new-york-v4/ui/button.tsx`,
fetched 2026-10-29). RadioGroup and Checkbox (#70): the `new-york-v4` sources `ui/radio-group.tsx` and
`ui/checkbox.tsx` of the same repository and ui.shadcn.com/docs/components/radix/radio-group, fetched
2026-11-10. Toggle, ToggleGroup and the Tabs line variant (#517): Context7 `/shadcn-ui/ui`, fetched
2026-12-17: `apps/v4/registry/bases/radix/ui/toggle.tsx`, `ui/toggle-group.tsx`, `ui/tabs.tsx` and
`apps/v4/registry/styles/style-vega.css` (the `cn-toggle` classes). The flag icon is lucide `flag` from
`lucide-react` 1.65.0 (`dist/esm/icons/flag.mjs`, ISC), the version `apps/web` pins. #525 (the signed-in
frame and the lesson steps): Sheet, Table and Item from the `new-york-v4` sources `ui/sheet.tsx`, `ui/table.tsx`
and `ui/item.tsx` (github.com/shadcn-ui/ui, `apps/v4/registry/new-york-v4/ui/`), ui.shadcn.com/docs/components/radix/sheet
and `/table`, ui.shadcn.com/docs/theming and ui.shadcn.com/docs/dark-mode/next, all fetched 2026-12-22; the icons
`menu`, `moon`, `arrow-right` and `x` from the same `lucide-react` 1.65.0 (`dist/esm/icons/<name>.mjs`). Validator:
`python3 -I scripts/design_tokens.py check design`.

#525 asked for a light, airy, calm look: light by default, a readable step column of about 700px, generous
spacing, one accent (`primary`) for primary actions and progress only, and a clear hierarchy. No token value
changed for it (the #525 research found every contrast already in place); what changed is layout, spacing and
where the accent is used.

## Token decisions

Every shadcn default token is kept by name. Values kept as the shadcn default are listed in `tokens.css`
without comment; every changed or added value is here, with the reason.

| Token | Theme | shadcn default | v1 value | Why |
|-------|-------|----------------|----------|-----|
| `muted-foreground` | light | `oklch(0.556 0 0)` | `oklch(0.53 0 0)` | the default measures 4.349:1 on `muted` (below 4.5:1, text); 0.53 measures 4.816:1 |
| `input` | light | `oklch(0.922 0 0)` | `oklch(0.62 0 0)` | the default measures 1.260:1 on white, below 3:1 for a control boundary (WCAG 1.4.11) |
| `input` | dark | `oklch(1 0 0 / 15%)` | `oklch(0.52 0 0)` | the translucent default is far below 3:1; opaque, so the boundary is the same on `background` and `card` |
| `primary` | light | `oklch(0.205 0 0)` | `oklch(0.5 0.19 272)` | #517 stakeholder review: the neutral theme left the exam screens with no focal point. One calm indigo accent carries the selected option card, the progress fill, the answered navigator squares, the default Button and Badge. Hue 272, not `info`'s 255 / 240, so the accent does not read as the running status. `primary-foreground` on it 6.060:1; as a control state on `background` 6.325:1 (radio, checkbox, 3:1 needed) |
| `primary` | dark | `oklch(0.922 0 0)` | `oklch(0.7 0.13 272)` | the same hue, light enough to sit on the dark surfaces: 7.247:1 on `background`, 6.562:1 on `card`, 5.539:1 on `muted`. shadcn's blue `oklch(0.488 0.243 264.376)` measures 2.898:1 on dark `background`, below 3:1 for a checked control |
| `primary-foreground` | dark | `oklch(0.205 0 0)` | `oklch(0.145 0 0)` | dark text on the light accent (7.247:1); white on it is 2.582:1. Light keeps the default `oklch(0.985 0 0)` |
| `sidebar-primary` (+ `-foreground`) | both | light `oklch(0.205 0 0)`, dark `oklch(0.488 0.243 264.376)` / `oklch(0.985 0 0)` | light `oklch(0.5 0.19 272)` / `oklch(0.985 0 0)`, dark `oklch(0.7 0.13 272)` / `oklch(0.145 0 0)` (`tokens.css:40-41`, `:102-103`): `primary` and `primary-foreground` | one product accent. From #525 the frame pages draw a sidebar (`.sidebar`, coloured by `sidebar`, `sidebar-foreground`, `sidebar-accent`, `sidebar-border`); it draws nothing in `sidebar-primary`, because the accent marks primary actions and progress only and the current item is marked without colour ("Frame and step layout"). The tokens stay in step for parity |
| `ring` | light | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` | the default measures 2.584:1 on white, below 3:1 |
| `ring` | dark | `oklch(0.556 0 0)` | `oklch(0.708 0 0)` | the default measures 4.175:1 on `background` but is drawn on `card`, `popover` and `terminal` too; 0.708 keeps every surface above 6:1. The ring stays neutral after the #517 accent: a selected option card already has a `primary` edge, and an indigo ring outside it would read as a second selection |
| `sidebar-ring` | light | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` | same as `ring`; the validator checks it on `sidebar` |
| `destructive` | light | `oklch(0.577 0.245 27.325)` | `oklch(0.55 0.2 27.325)` | the default is outside sRGB; same hue, in gamut, 5.386:1 as text on white |
| `destructive` | dark | `oklch(0.704 0.191 22.216)` | `oklch(0.704 0.182 22.216)` | the default is outside sRGB; same lightness and hue, chroma reduced into gamut |
| `destructive-foreground` | both | absent | light `oklch(0.985 0 0)`, dark `oklch(0.145 0 0)` | see below |
| `chart-1` .. `chart-5` | both | several outside sRGB | each out-of-gamut value: chroma reduced to 97 % of the sRGB maximum at the same lightness and hue; in-gamut ones kept | the validator rejects out-of-gamut colours; no v1 page draws a chart, the tokens stay for shadcn parity |
| `success`, `warning`, `info` (+ `-foreground`) | both | absent | see `tokens.css` | check statuses of `checks.md` (#50 design notes §2); light fills are dark with near-white text, dark fills are light with near-black text |
| `terminal`, `terminal-foreground` | both, same value | absent | `oklch(0.18 0 0)`, `oklch(0.92 0 0)` | the terminal is dark in both themes because xterm's ANSI palette is tuned for a dark background (#50 design notes §2); the surface of both environment frames, the editor frame's too (A73-8) |
| `terminal-ansi-*` (16), `terminal-cursor`, `terminal-cursor-accent`, `terminal-selection` | both, same value | absent | hex, see `tokens.css` | passed to xterm's `theme` by #32, which takes hex; based on xterm's defaults with red, blue, magenta and bright black lightened to reach 4.5:1 on `terminal`; `bright-blue` lightened to stay brighter than `blue`; selection is opaque because a translucent surface has no defined contrast |

Unchanged defaults the validator also measured (output under "Validator output"): `border` stays
`oklch(0.922 0 0)` / `oklch(1 0 0 / 10%)` (1.260:1, decorative: no component relies on `border` alone to
show a control boundary; inputs and outline buttons use `input`).

### `destructive-foreground`

Added, as a `<name>` / `<name>-foreground` pair, so the validator checks it in both themes. shadcn v4's
default theme has no such token; its Button destructive variant is
`bg-destructive text-white hover:bg-destructive/90 ... dark:bg-destructive/60`. Measured with our
in-gamut values: white on a solid dark `destructive` is 2.851:1 (fails), and the shadcn dark style only
passes (6.410:1 on the composited `#9c4244`) because the fill is 60 % over `background`, so its contrast
depends on the surface underneath (it changes on `card` and `popover`). A solid fill with its own
foreground does not.

Rules for dev and the prototypes:
- Button `destructive` (only "Сбросить" in the reset dialog, F11.3): solid `bg-destructive
  text-destructive-foreground` in both themes; drop `text-white` and `dark:bg-destructive/60`. Hover:
  `destructive` mixed 90 % with `foreground` (measured below), not `/90` alpha, which drops light hover
  to 4.214:1.
- Fail statuses ("Не пройден", "Не пройдено") stay the outline Badge with the `destructive` icon and word
  (#50 design notes §2), never a filled `destructive` badge: filled colour is reserved for the one
  destructive action on the page.
- `destructive` as text (field errors, the destructive Alert title, the fail badge) sits only on
  `background` or `card`: measured in both themes.

## Type scale

System font stacks (`--font-sans`, `--font-mono` in `proto.css`); the app's font is a dev decision.
Sizes are Tailwind's, so every value is a class in the app.

| Step | Size / line height | Used for |
|------|--------------------|----------|
| `text-xs` | 0.75rem / 1rem | badges, key hint, R1 reason in a menu item, gallery notes |
| `text-sm` | 0.875rem / 1.25rem | controls, labels, status bars, check rows, alerts, breadcrumbs, tables, code; the h4 of a mentor block (weight 600); the question eyebrow h3 in a `.question-card` (500, `muted-foreground`), navigator numbers, the quiz clock (#517) |
| `text-base` | 1rem / 1.5rem | body text, inputs (16px avoids iOS zoom on focus) |
| `text-lg` | 1.125rem / 1.75rem | card, dialog and Sheet titles; empty-state titles; h3 on pages; h4 in prose; the question prompt in a `.question-card` (#517); the "Задание" trigger of `.task-block` (#525) |
| `text-xl` | 1.25rem / 1.75rem | h2 on pages; h3 in prose |
| `text-2xl` | 1.5rem / 2rem | page h1; the step page h1 `.step-title` below 48rem (#525); h2 in prose; the quiz score line `.quiz-score-line` (#517) |
| `text-3xl` | 1.875rem / 2.25rem | the step page h1 `.step-title` from 48rem (#525: the largest text of the page, so the step name leads the hierarchy); h1 in prose (rare) |

`h5` and `h6` take the `h4` look (`text-base` 600, no margin): rendered Markdown reaches them (task.md in the
quiz step's "Задание" block), and the UA's 0.83em and 0.67em are off the scale.

Weights: 400 body and nav rows (`.nav-link`), 500 controls and titles of rows, 600 headings, status-icon
glyphs, the current nav row (`aria-current="page"`) and the current link of the prototype state index. No other weight (700 was replaced by 600). Numbers that tick (timers)
use `tabular-nums`.

**Prose (`.prose`, theory.md and task.md, 107-163 lines):** `text-base` with line height 1.7, measure
`70ch` (readable line length, WCAG 1.4.8 advisory); `space-4` between blocks, `space-10` above h2,
`space-8` above h3, `space-6` above h4; lists indented `space-6`; inline `code` in `text-sm` (`--text-sm`,
not an `em` factor); tables full width in a horizontally scrollable wrapper
(`.table-wrap`), `text-sm`, row rules in `border`; inline `code` on `muted`; code blocks (`.code-block`)
on `muted` with a header holding "Копировать", scrolling sideways inside the block only; a block that
overflows takes Tab ("Scrollable code"); headings that
"Содержание" jumps to carry `tabindex="-1"`.

## Spacing scale

Tailwind's 0.25rem step, as `--space-*` in `proto.css`: 0.5 (0.125rem), 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10,
12, 16 (4rem). Step 2.5 (0.625rem, Tailwind `size-2.5`) was added in #517 for one size: the flag glyph inside
the navigator's 1rem corner badge, where 0.5rem is too small to read as a flag and 0.75rem fills the disc. Controls: height 2.25rem (`--control-height`: buttons, the icon button as a square, inputs), small 2rem
(`--control-height-sm`: small buttons, tab triggers); every pointer target at least 24px
(WCAG 2.5.8), the split handle included: its grid column `--handle-width` equals `--hit-min` (1.5rem), so
the 24px target sits between the panes and never overlaps a pane's scrollbar. Page gutter `space-4`, card
padding `space-6`.

Border widths: 1px for boundaries (cards, inputs, separators, rules), 2px for strokes (status icons, the
Collapsible chevron, blockquote rule, the focus ring); in a Badge the status icon
uses 1px. Fixed sizes: status icon 1.25rem (`space-5`, one `text-sm` line), in a Badge 1rem (one
`text-xs` line, glyph `text-xs`); radio and checkbox 1rem (shadcn `size-4`, also the review's
`.choice-indicator`); the "Ваш ответ" dot `space-2`; the checked radio's dot `space-1-5` (on the filled
control, #517); chevron `space-1-5`.

Exam screen (#517): option card and review option padding `space-4`, cards `space-3` apart; `.question-card`
padding `space-6` (`space-4` when the `.quiz` container is under 30rem), `space-6` between the question and
the footer (`space-5` narrow), `space-4` inside the question block plus `space-2` above the options; footer
rule `space-5` above its controls; navigator squares `--control-height` (2.25rem), `space-3` apart (the 6px
focus offset plus the 2px ring stays inside the gap), corner badge `space-4` with the glyph `space-2-5`,
`space-1-5` over the corner; legend swatches `space-5`; score bar track `space-3` tall, the pass-mark 2px wide
(the stroke width) and `space-3` + `space-2` tall, its label `space-0-5` below; domain bar track `space-1-5`
tall; sticky strip padding `space-3` above and below; Toggle `--control-height` tall (as the Button), icon
`space-4` (shadcn `size-4`); ToggleGroup items `--control-height-sm`. The #517 rail layout and its values
`--quiz-main-max` (46rem), `--quiz-rail-width` (17rem) and `--lesson-column-max` (65rem, the centred column of a
lesson with no environment) are retired in #525: the navigator stacks under the question at every width
(A525-6), the right column of a step page is the step rail, and no step page has a lesson pane without an
environment. Their place is taken by `--step-column-max` below.

Frame and step pages (#525; "Frame and step layout" below). Widths are custom properties in `proto.css`
`:root`; the breakpoints are named constants, because a custom property cannot be read in a media query: each
media query that uses one carries its name in a comment, and the app uses the Tailwind breakpoint of the same
value.

| Name | Value | What it sets |
|------|-------|--------------|
| `--sidebar-width` | 16rem | the sidebar column of frame pages (shadcn Sidebar's `SIDEBAR_WIDTH`) |
| `--rail-width` | 18rem | the step rail ("Далее" at full width, lesson titles of about 30 characters on one line) |
| `--step-column-max` | 44rem (704px) | the readable step column: theory text, the quiz, the "Задание" block; the 70ch prose measure fits inside it |
| `SIDEBAR_BREAKPOINT` | 64rem (1024px), Tailwind `lg` | from here the sidebar shows; below it "Меню" in the header opens the "Меню" Sheet. The same value as the two-pane breakpoint (A8) |
| `RAIL_BREAKPOINT` | 80rem (1280px), Tailwind `xl` | from here the rail shows beside the step column; below it "Далее" and "Уроки модуля" sit in the step header. On the practice step it folds before the two panes lose their minimum widths: at 1280px the rail leaves 960px for two `--pane-min` (20rem) panes and the handle |

Frame spacing: from 64rem the frame page content pads `space-10` at the top and sides and `space-16` at the
bottom (below 64rem `.page` keeps `space-6` / `space-4`); the sidebar list
`space-6` by `space-3`; nav rows `space-2` by `space-3`, `space-0-5` apart, at least `--control-height` tall;
a nested list indents `space-5` plus `space-2` behind a 1px rule. Step spacing: `.step-layout` pads
`space-6` / `space-4` on a phone and `space-10` / `space-8` from 48rem (`space-16` at the bottom), column and
rail `space-12` apart; the step header's items `space-3` apart and `space-8` above the content; rail sections
`space-6` apart, each after a 1px rule; table cells `space-4` by `space-3`.

Links: underline offset `--underline-offset` (0.2em, so it scales with the text and clears descenders),
hover thickens the underline to `--underline-hover-width` (2px, the stroke width above); both in
`proto.css`, used by `a` and the link Button. Heading link `.heading-link`: on an `h2` whose whole
text is one `a` (the dashboard course block heading, `ia.md` "Rules (#218)" row "course
block"). The heading keeps its level, size and weight; the link inherits them and the heading's colour,
keeps the underline and hover of every `a`, and is an `inline-block` with `max-width: 100%`, so a long name
wraps inside it and the target is the whole box, at least one heading line tall. Focus: the global ring ("Focus ring"), outside
the link. Page column `--column-max` (48rem, Tailwind `max-w-3xl`).

## Radius

`--radius: 0.625rem` (shadcn default) and the steps of `@theme inline`, aliased with identical values in
`proto.css`: sm 0.6x (controls inside menus, kbd, the checkbox and its review indicator, the warning status
icon, the navigator legend swatches), md 0.8x (buttons, inputs, badges, tabs, code blocks, Toggle, navigator
squares, nav rows `.nav-link`), lg 1x (alerts, dialogs, tab lists, check list, option cards and review options, the ToggleGroup
track), xl 1.4x (cards, `.question-card`, `.quiz-nav`, `.task-block`), full (`--radius-full: calc(infinity * 1px)`,
Tailwind's `rounded-full`; the Progress track (the thin quiz bar too), status icons (the `partial` half fill too), the radio and its review indicator, the radio
dot, the "Ваш ответ" dot, the top of the lock shackle, the quiz clock pill, the flag badge and the score
pass-mark). The Sheet has square corners (it meets the window edges, as shadcn's). 2xl-4xl exist for parity and are unused in v1. `--radius-full` lives only in `proto.css`:
`rounded-full` is a Tailwind utility, not a theme token. One value is not a step: the corners of a code
block's `pre` that meet the block's corners are `calc(var(--radius-md) - 1px)`, the block's inner radius
inside its 1px border, so the inset focus ring the `pre` takes when it overflows ("Scrollable code") follows
the block's corners. Which corners: all four in a header-less block (a quiz prompt, a quiz explanation), the
bottom two under a header (lesson prose), whose top corners are square (0). In the app per corner:
`rounded-[calc(var(--radius-md)-1px)]` header-less, `rounded-b-[calc(var(--radius-md)-1px)]` under a header.

## Motion and reduced motion

`--duration-fast` 150ms (hover, chevrons), `--duration-normal` 200ms (progress width); easing
`cubic-bezier(0.2, 0, 0, 1)`. Spinner 800ms per turn, skeleton pulse 1.6s. Nothing moves on its own
except the spinner, the running status icon and the skeleton. Under `prefers-reduced-motion: reduce`
every duration is 0, the spinner and the `running` icon stop and keep their open ring (the app's
`motion-reduce:animate-none`; a dotted ring would be `muted`'s shape), and the skeleton stops pulsing. The Sheet: the prototype opens and closes it with no slide; the app keeps shadcn's
`slide-in-from-left` / `-right` (500ms in, 300ms out) and the overlay fade, both off under
`prefers-reduced-motion: reduce` (`motion-reduce:animate-none` on `SheetContent` and `SheetOverlay`), because
a sliding panel is motion the learner did not start. `running-still` never moves in any motion setting and
keeps its open side; the reduced-motion rule selects only the exact value `running`, so it does not select it.
Under reduced motion `running` then looks like `running-still`, which loses nothing: both stand for a run
going, and no product page shows both (`running` in the lesson's check rows and Проверки tab,
`running-still` only in the dashboard's "Последние попытки", `progress.md` A72-8); the gallery
(`components.html`) shows both, next to each other. Spinners always sit next to a word
("Создаём окружение", "Входим..."), so stopping them removes no information.

## Focus ring

`:focus-visible` draws a 2px solid `ring` outline with a 2px offset, outside the element. Not shadcn's
`ring-ring/50` 3px halo: a 50 % ring halves its contrast, and the measured 3:1 holds only for the solid
colour. Exceptions: elements focused programmatically with `tabindex="-1"` (`main`, headings) draw the
ring inset; each environment frame ("Environment frames") draws it outside the frame while focus is
inside it, so it is measured on `background` (validator) and on `terminal` (pair run). Invalid inputs draw the ring in `destructive`.
DropdownMenu items keep shadcn's `accent` background on focus but also draw the ring, inset
(`outline-offset: -2px`) so it stays inside the menu; `aria-disabled` items draw it on `muted`. shadcn's
`focus:bg-accent outline-hidden` alone measures 1.090:1 (light) and 1.185:1 (dark) on `popover`. The
ring measures 4.742:1 / 6.939:1 on `popover` and 4.349:1 / 5.857:1 on `accent` = `muted` (light / dark,
"Contrast runs"). A code block's `pre` that is a Tab stop (it overflows, "Scrollable code") draws the ring
inset (`outline-offset: calc(var(--focus-offset) * -1)`), inside the block, so it lies on `muted`: the
4.349:1 / 5.857:1 above. Two `tabindex="-1"` targets draw the ring outside instead (2px offset), and only these two: a
received hint level (`.hint-level`) and the busy display (`.mentor-busy`), because neither has padding and an
inset ring would lie on its first glyph; outside, it lies on the check row panel's `background`, the pair the
validator measures for `ring`. The other mentor focus targets keep the inset ring of `tabindex="-1"`: the
block's `h4`, the review text (`pre.check-row-message`, which has padding) and a failed call's
`p.alert-title`. The browser decides `:focus-visible`: the ring Radix Tabs draws on the first mouse click
on a tab is accepted (ia.md R4). Two #517 placements: an option card draws the ring on the card
(`.choice:has(> :focus-visible)`), not on its input, because the card is the target the learner sees; a
navigator square draws it at a 6px offset (`calc(var(--focus-offset) * 3)`), outside the current question's
2px `foreground` ring at 2px, so on the current square both show; it lies on `card`: 4.742:1 / 6.939:1. "К отправке"
in the grid takes the same 6px offset, since it draws the same current ring in the summary view.

Nav rows (#525: sidebar, both Sheets, rail): the global ring outside the row, on `sidebar` (4.543:1 / 6.939:1,
"Contrast runs") or `background` (validator). The current row (`aria-current="page"`) is not a focus look: it
is weight 600, the `accent` (`sidebar-accent` in the sidebar) surface and a 2px inset bar in `foreground`
(`sidebar-foreground`) at its start edge, 18.160:1 / 14.499:1 on the surface; the surface alone, 1.090:1, is
never the only cue. The rail and the sidebar list scroll by themselves when taller than the window, so both keep
`space-1` or more of padding inside their scrollport, and the 4px of ring and offset of an edge row is not cut.
A Sheet's first link takes focus on open (the "Focus after a step change" rule does not apply to it: the Sheet
is a dialog, "The two Sheets").

Selected tab: shadcn's default pill (`background` on the `muted` tab list, `shadow-sm`), with a 1px
`muted-foreground` border around the whole pill. The surface alone measures 1.090:1 (light) and 1.308:1
(dark), and shadcn's own dark `border-input` 2.757:1 on `muted`, so neither marks it. The border
measures 4.816:1 / 5.857:1 on `muted` (the track) and 5.251:1 / 7.663:1 on `background` (the pill),
WCAG 1.4.11. No underline or bottom bar. The focus ring stays distinct: 2px `ring` outside the pill with
a 2px offset, the selected border is 1px and hugs it. Label and status icon are `space-2` apart.

## Dark-mode rules

- The theme is a class. Prototypes: `proto.js` sets `.dark` on `<html>` from `prefers-color-scheme` and
  follows its changes until a `[data-theme-toggle]` button is used (ADR-0006 section 3; the next-themes
  `attribute="class"` strategy); the header's "Тёмное оформление" is that button. The app, from #525
  (`frame-and-steps.md` A525-9): light whatever the OS setting, the two-state toggle "Тёмное оформление"
  (`aria-pressed`) in the header switches to dark and back, the choice is kept in `localStorage` and applied
  before first paint; with JavaScript off, light. With next-themes (ui.shadcn.com/docs/dark-mode/next, fetched
  2026-12-22, whose example passes `defaultTheme="system"` and `enableSystem`): `attribute="class"`,
  `defaultTheme="light"`, `enableSystem={false}`, `disableTransitionOnChange`, `suppressHydrationWarning` on
  `<html>`; its inline script applies a stored choice before first paint. Not "тема" in any label: the glossary
  keeps that word for topics (`ia.md` Vocabulary).
- Every colour token has a light and a dark value; nothing in `proto.css` picks a colour by theme except
  the prototype-only `--scrim` and shadows (a mix with `foreground` in light, with `background` in dark),
  and `color-scheme` ("UA colour scheme" below).
- Status fills invert: dark fill with near-white text in light, light fill with near-black text in dark.
- The environment frames are dark in both themes; their focus ring is measured on `terminal` in both.
- UA colour scheme: `html { color-scheme: light }` and `.dark { color-scheme: dark }`, the second on any
  element with the class (not `html.dark`). The root is `light`, not `light dark` and not unset, because
  neither of those follows the class.
- JS off: outside forced colours, with no class the page is light, tokens and UA parts alike, whatever the
  OS.
- No meta: no `<meta name="color-scheme">` and no framework equivalent (Next `viewport.colorScheme`),
  because a static meta cannot follow the class and a second declaration is a second place to drift.
- Frame colour scheme: each environment frame declares `color-scheme: dark` in both themes. For the editor
  frame this also keeps its `iframe` transparent: a browser paints an opaque canvas behind an embedded
  document whose colour scheme differs from its `iframe`'s, so the document in the frame is dark too
  (code-server's dark theme, A73-8; in the prototypes `<html class="dark">` with `body.editor-mock`).
- Scrollbars: no `scrollbar-color`, `scrollbar-width`, `::-webkit-scrollbar` or `accent-color` on any
  element, because a UA-drawn scrollbar falls under WCAG 1.4.11's user-agent exception and a styled one
  would carry a 3:1 obligation.
- App: the app follows "UA colour scheme", "No meta" and "Frame colour scheme". The "UA colour scheme"
  declarations go into `apps/web/app/globals.css` outside the design-tokens block (in the base layer), not
  as a `dark:` utility: `@custom-variant dark` matches descendants of `.dark` only. In the app the terminal
  frame is `[data-terminal-frame]` and the editor frame, from #40, `[data-editor-frame]`. xterm draws its
  own scrollbar from `ITheme.scrollbarSlider*`; `color-scheme` does not reach it, and it is not designed
  here. The dev tester checks in the light theme, in Chromium with classic scrollbars, that no light native
  scrollbar shows in or around the terminal. From #525 a light first paint on a dark OS, with no stored choice,
  is the intended default (A525-9), not a defect to send back; a stored dark choice is applied before first
  paint, so a dark first paint then is required and a light flash is the defect. The e2e asserts the computed
  `color-scheme` of `<html>`: `light` under both emulated OS schemes with no stored choice, `dark` with the
  stored choice; and each environment frame `dark` in all of them; it is watched fail with the declaration
  removed.
- No opacity on text or on any container with text (disabled controls, a lost terminal connection): it
  would lower contrast below what was measured. Disabled uses `muted` / `muted-foreground`; a lost
  connection uses a dashed `warning` frame and hides the cursor.
- Elevation: borders first, shadows only on cards, menus and dialogs.

## Component inventory

shadcn names (ui.shadcn.com/docs/components/radix/<name>). Prototype markup: class `<name>` plus
`data-variant` / `data-size` / `data-tone`.

| shadcn component | Prototype class | Used on | Variants in v1 |
|------------------|-----------------|---------|----------------|
| Button | `.button` | all | default, secondary, outline, ghost, link, destructive; sizes default, sm, icon; `aria-disabled` + `.disabled-reason` (R1), cursor `not-allowed`; busy: `aria-busy` plus `aria-disabled` with Spinner, the busy label is the reason (R1), cursor `progress` |
| Card | `.card`, `.card-header`, `.card-title`, `.card-description`, `.card-footer` | sign-in, dashboard (the "Следующий урок" Card, #525), sign-up, reset-password, account (from #525 the sections "Профиль", "Пароль", "Выход и удаление") | one |
| Field, Label, Input | `.field`, `.label`, `.input`, `.field-description`, `.field-error` | sign-in, sign-up, reset-password, account; lesson, Квиз (`.field-description` and `.field-error` in the question block; `.field-description` also for the quiz rules note in `.quiz-intro`) | default, `aria-invalid="true"` |
| RadioGroup | `.choice-group` (`role="radiogroup"`), `label.choice`, `input.radio`, `.choice-text` | lesson, Квиз (from #36; option cards from #517) | option card: unchecked, hover, checked (`:has(:checked)`), focused (ring on the card), locked (`aria-disabled="true"` on the group and every option: no hover, cursor `not-allowed`). Not in `apps/web` yet |
| Checkbox | `.choice-group` (`role="group"`), `label.choice`, `input.checkbox`, `.choice-text` | lesson, Квиз (from #36) | as RadioGroup. Not in `apps/web` yet (only the menu's `DropdownMenuCheckboxItem`, `ui/dropdown-menu.tsx:76`, a menu item, not a form control) |
| Alert | `.alert`, `.alert-title`, `.alert-description`, `.alert-actions`, `.alert-links` | all | default, destructive, warning (custom: border in `warning`, words in `foreground`; for the prerequisite alert F6.2 and the API key note). A message that takes focus instead of a live region (sign-in, R2; the quiz result block, error summary and send error) is `<div class="alert" role="group" tabindex="-1" aria-labelledby="<title id>" [aria-describedby="<description ids>"]>`: a name on a `div` without a role is not exposed. A load error whose failed retry focuses its title (`ia.md` R2 page-level retry table: the dashboard course error, the lesson text load error, the quiz load error) keeps the plain Alert (no role, no tabindex on the Alert) and makes its title a heading, `h1`-`h3` by its place, with `class="alert-title text-sm"` and `tabindex="-1"`, as the catalog course error. Every part after the leading icon sits in the text column, however many `p.alert-description` lines follow (the app's `col-start-2`, `ui/alert.tsx:47`, `:58`). `.alert-links`: a `ul role="list"` of links after the title (the quiz error summary), each link at least `--hit-min` tall; a link Button entry (`li > .button[data-variant="link"]`, the pre-send error summary) wraps (`white-space: normal`, start-aligned) instead of widening the Alert, and a list of such entries flows into rows (`space-1` by `space-4`, as `.quiz-summary-list`) |
| DropdownMenu | `.dropdown`, `.dropdown-menu`, `.dropdown-item`, `.dropdown-item-reason`, `.dropdown-check`, `.dropdown-label`, `.dropdown-separator` | top bar, lesson | item (`button`), link item (`a.dropdown-item`, for an item that navigates: "Выйти"; no underline), checkbox item, `aria-disabled` item with a reason line (`.dropdown-item-reason` is `aria-hidden="true"` with an `id`, tied to the item by `aria-describedby` only, so the name is the label alone). The user menu is named by its trigger (`aria-labelledby="<trigger id>"`, the email), never by an `aria-label`. A menu owns only items, groups and separators, so a `.dropdown-label` is `role="presentation"` with an `id` and names a `<div role="group" aria-labelledby="<label id>">` wrapping the label, the separator and the items it heads |
| Breadcrumb | `.breadcrumb` (`nav > ol > li`) | lesson; from #525 lesson-theory, lesson-quiz, lesson-practice (in `.step-header`) | links plus `aria-current="page"` on the lesson page's last crumb; from #525 every crumb a link: the lesson crumb opens the bare lesson URL and has no `aria-current` (A525-16, D9) |
| Tabs | `.tabs`, `.tabs-list`, `.tabs-trigger`, `.tabs-content` | lesson; from #525 lesson-practice (the left pane "Задание" and "Проверки" only; the environment tabs; the one-pane switch) | default pill: environment, one-pane switch (`.pane-switch`); line (`.tabs-list[data-variant="line"]`, shadcn `TabsList variant="line"`, #517): the left pane's "Разделы урока" |
| Toggle | `button.toggle` (`aria-pressed`), `data-variant="outline"` | lesson, Квиз (from #517); from #525 every page with the header ("Тёмное оформление"), lesson-quiz exam mode (the flag) | outline, off and pressed; the flag toggle "Отметить вопрос" with `svg.icon.icon-flag`. Header toggle (#525): default variant (no border at rest), `data-theme-toggle`, `aria-pressed`, the lucide `moon` icon and `span.topbar-label` "Тёмное оформление" (visually hidden below 48rem); pressed draws the `input` edge around the `muted` fill instead of the `primary` edge, because it is pressed on every dark page ("Header rules"). Not in `apps/web` yet |
| ToggleGroup | `.toggle-group` (`role="group"`, `aria-label`) holding `button.toggle` items (`role="radio"`, `aria-checked`, roving `tabindex`) | lesson, Квиз review (from #517) | single, spacing 0, on a `muted` track: the review switch "Показать". Not in `apps/web` yet |
| Badge | `.badge` | dashboard, catalog, lesson; from #525 dashboard and catalog only: "Следующий урок" (the default variant, in a lesson line's `.item-actions`); the lesson type badge, the lesson status badges and "Доступен" leave every page (A525-15, A525-16) | default, secondary, outline (+ `data-tone="muted"` or `"destructive"`), success, warning, info, muted (custom fills: one per status token). Check-status badges are deferred: no v1 page draws them (v1 check rows show the status icon and the word, F13.3); they serve no designed page (the dashboard's recent attempts, F18.3, show a `.status-icon` and the attempt summary text) |
| Progress | `.progress`, `.progress-indicator` (`--progress-value`); `.progress[data-size="thin"]` (#525) | dashboard, my-courses, catalog, lesson-theory, lesson-quiz, lesson-practice (#525); lesson, Квиз (from #517: the quiz progress line, the score bar, domain bars). Not account: from #525 its "Мои курсы" section, the only Progress there, goes (A525-13) | one; track bordered in `input`; in `.score-bar` `space-3` tall with a pass-mark, `data-outcome="passed"` filling it `success`, any other outcome `muted-foreground`; in `.domain-bar` `space-1-5` tall, `primary`, or `warning` with `data-tone="warning"` on the row; in `.module-line` `space-1-5` tall; `data-size="thin"`: `space-1` tall, no border, `muted` track (the ordinary quiz bar). Semantics: `aria-hidden="true"` wherever a visible line says every number (the quiz bars: strip, score, domain, the ordinary-mode thin bar). From #525, as the dashboard ships them (`frame-and-steps.md` "Module and course lines", E5): every course bar is `role="progressbar"`, `aria-labelledby` its course line, `aria-valuemin="0"`, `aria-valuemax` M, `aria-valuenow` N, `aria-valuetext` "N из M"; every module bar, the rail's and its Sheet's included, is `aria-hidden="true"`, because its module line says "N из M уроков" |
| Item | `.item-group`, `.item`, `.item-content`, `.item-title`, `.item-description`, `.item-actions`, `.item-note`; `.item.lesson-line` (#525) | catalog, dashboard, lesson; from #525 the dashboard program and the course page lesson lines (`.lesson-line`). Not account: from #525 its "Мои курсы" section, the only Item there, goes (A525-13). Not the rail: its rows are `.nav-link` (below) | link row, static row; Item content in the attempt row ("Attempt row" below); `.item-note`: a note under a row (the prerequisite note F6.1), a `p` after the `.item` in the same `li`, so its links are not nested in the row link; lesson line: a grid of the status icon, the title block (title, "около N мин") and `.item-actions` ("Следующий урок", the status label), the actions under the title below 30rem |
| Collapsible | `[data-collapsible]` trigger, `.collapsible-trigger` chevron | lesson; from #525 catalog ("Чему научитесь" per module, closed), lesson-theory ("Чему научитесь" in the step header, closed), lesson-quiz (the "Задание" block, open on load), lesson-practice (the check and attempt rows and "Подробности", as on lesson) | outcomes, check row, attempt row, "Подробности" (environment status bar and check row panel: a ghost sm `.collapsible-trigger` controlling one `pre.error-details`); the closed disclosure under a heading (#525: a ghost sm `.collapsible-trigger` inside the `h2`/`h3`, its text on the column edge); built as a Button with the list `hidden`, not the Radix Collapsible (Radix drops `aria-controls` and the content while closed) |
| Resizable | `.lesson-layout`, `.resizable-handle` | lesson; from #525 lesson-practice (the working surface, "Frame and step layout") | horizontal, presets 50 / 35 / 65 |
| ScrollArea | `.scroll-area` | lesson | native overflow; scrollbar: "Dark-mode rules", "Scrollbars" |
| AlertDialog | `dialog.alert-dialog`, `.alert-dialog-title`, `.alert-dialog-description`, `.alert-dialog-list`, `.alert-dialog-footer` | lesson, account | reset (F11.3: destructive action "Сбросить"); budget confirmation (F13.1, from #37 / #39: default action "Запустить", the checks in a `.alert-dialog-list` after the description); delete account (F29.2, from #223): destructive action "Удалить", a password Field between the description and the footer, inside one form |
| Spinner | `.spinner` | lesson, sign-in, sign-up, reset-password, account | one |
| Kbd | `.kbd` | lesson | one |
| Tooltip | `.tooltip-anchor`, `.tooltip` (`data-side`) | lesson | top, right, left; the anchor may itself be the trigger (split handle) |
| Skeleton | `.skeleton`; `.quiz-skeleton`, `.quiz-skeleton-strip`, `.quiz-skeleton-lines`, `.skeleton[data-shape]` (#517) | dashboard, lesson | one; the exam screen loading composition (strip and one question card, "Exam screen" below) |
| Empty | `.empty`, `.empty-title`, `.empty-description` | dashboard, catalog; from #525 lesson-practice (the gated block, `section.gated`) | one; in `.gated` aligned to the column start (`align-items: flex-start`, `text-align: left`), so it reads under the step h1 |
| Sheet (#525) | `dialog.sheet` (`data-side="right"`), `.sheet-header`, `.sheet-title`, `.sheet-body`, `.sheet-close` | every page with the header ("Меню": lesson step pages always, frame pages below `SIDEBAR_BREAKPOINT`); lesson-theory, lesson-quiz, lesson-practice ("Уроки модуля", below `RAIL_BREAKPOINT`) | side left ("Меню", where the sidebar is) and right ("Уроки модуля", where the rail is). Upstream kept: `w-3/4 sm:max-w-sm`, `bg-background`, the side border, `shadow-lg` (here `--shadow-md`), header `p-4` with the title `font-semibold`, the overlay. Changed: the close button is a ghost icon Button "Закрыть" (`aria-label`), last in DOM, instead of `opacity-70` with sr-only "Close" (no opacity on controls, the global ring instead of `focus:ring-2 ... outline-hidden`); the slide is off under reduced motion ("Motion"); the trigger keeps Radix's `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls`. Behaviour: "The two Sheets" (`frame-and-steps.md`) and "proto.js API", Sheet |
| Table (#525) | `.table-container`, `table.table` (`thead`, `tbody`, `th scope="col"`, `td`) | my-courses | one. Upstream kept: the scrolling container, `w-full text-sm`, row rules `border-b` (none on the last row), head `h-10 px-2 text-left align-middle font-medium text-foreground` (`px-3` here, as the cells). Changed: no `whitespace-nowrap` on `th`/`td`, so a long course name wraps instead of widening the page at 320px (WCAG 1.4.10); cells `py-4 px-3` instead of `p-2`, the airy rows #525 asks for; no row `hover:bg-muted/50`, because a row is not a target, only its course link is |
| none: custom sidebar `nav` (#525) | `nav.sidebar` holding a `ul.nav-list` of `a.nav-link` rows, a nested `ul.nav-list` for the courses | dashboard, my-courses, catalog, account, not-found (from `SIDEBAR_BREAKPOINT`; below it the same list in the "Меню" Sheet) | one. Not shadcn Sidebar: its provider binds Ctrl+B, which the agent CLI uses in the terminal (`ia.md` A3's reason), and brings a collapse state and an icon mode nobody designed; a plain `nav` list is all A525-8 needs. Coloured by `sidebar`, `sidebar-foreground`, `sidebar-accent`, `sidebar-border` |
| none: rail `nav` "Навигация по модулю" (#525) | `nav.rail`, `.rail-body`, `.rail-next`, `.rail-section`, `.rail-heading`, `.module-line`, `ol.nav-list` of `a.nav-link`; below `RAIL_BREAKPOINT` `.step-header-nav` and the "Уроки модуля" Sheet | lesson-theory, lesson-quiz, lesson-practice | a composition of Button ("Далее", a link Button: default where it is the page's primary action, outline elsewhere, the gated form `aria-disabled` with its R1 reason), the nav rows and Progress (the module bar). shadcn has no rail or stepper (the mentor row records the same gap). Its rows are `.nav-link`, not Item: Item's smallest size (sm, `px-4 py-3`, 44px a row) makes a module of 13 lessons with three step rows taller than a 900px window, and the sidebar and both Sheets already use `.nav-link` |
| none: step header (#525) | `.step-header`, `.step-title`, `.step-header-nav`, `.step-meta`; the closed `.outcomes` disclosure; `.step-end-nav` | lesson-theory, lesson-quiz, lesson-practice (`.step-end-nav`: lesson-theory, lesson-quiz) | a layout of Breadcrumb, the h1, Button ("Далее", "Уроки модуля" below `RAIL_BREAKPOINT`) and Collapsible ("Чему научитесь", theory); `.step-end-nav` repeats the header's "Далее" Button at the end of the step content below `RAIL_BREAKPOINT` |
| none: "Источники" (#525) | `.sources` (`div.sources > h2 + ul`) in `.step-main` | lesson-theory | one: the text's source list after the prose, on `--prose-measure`, `space-12` below the text with a `border` rule and `space-8` above its `h2` (`text-lg`), the list `text-sm`, items `space-2` apart. No shadcn component is a titled link list after an article; the lesson page (pre-#525) keeps its own page copy |
| Separator | `.separator` (`data-orientation`) | catalog, lesson | horizontal, vertical |
| none: a composition of Button, Alert and Spinner ("Hint ladder" below) | `.mentor-block`, `.hint-levels`, `.hint-level`, `.hint-level-name`, `.mentor-actions`, `.mentor-action`, `.mentor-busy` | lesson, Проверки (check row panel, attempt panel) and Квиз (closed quiz block) (from #37) | review block: pending, done (with the transcript note and the cost line), failed and budget spent (destructive Alert with "Повторить" in its `.alert-actions`); ladder: nothing received, levels received, a locked level (its controls `aria-disabled` with one lock reason), every control `aria-disabled` with one reason (a call running, no mentor key), a failed hint (destructive Alert); busy display: plain (review block) and focusable (ladder). shadcn has no ladder or stepper; ButtonGroup (`ui/button-group.tsx`, new-york-v4) joins its buttons into one segmented control (`rounded-l-none`, `border-l-0` on every button after the first, `w-fit`, no wrap), so it leaves no room for each control's "до $N" and cannot wrap at 320px |

Custom pieces, each with its reason: `svg.icon` (#517): an inline lucide icon, `space-4`, `currentColor`
stroke, `aria-hidden="true" focusable="false"`; `[data-filled="true"]` fills it. Only `.icon-flag` (lucide
`flag`) exists: the learner's own mark, not a status, so not a `.status-icon` value; the app renders lucide-react
`Flag`. From #525 the same `svg.icon` carries lucide `menu` ("Меню"), `moon` ("Тёмное оформление"), `arrow-right`
(after "Далее") and `x` (the Sheet's "Закрыть"), the app's lucide-react `Menu`, `Moon`, `ArrowRight`, `X`.
`.status-icon` (`data-status` success, destructive, warning, info,
queued, running, running-still, muted, closed, chosen, partial): one icon per status with a different shape, except
`running-still`, the motionless form of `running`, which keeps its shape; shapes differ because colour is
never the only signal (`checks.md`) and the app draws them with lucide icons of the same meaning (the mapping
below); `running-still`
is the `running` ring (`info`, right side open) with no animation in any motion setting, for a snapshot of a
run that is not updated until the next load (dashboard "Последние попытки", "Идёт проверка"; the app's icon:
lucide `LoaderCircle`, imported as `Loader2Icon` like `apps/web/components/ui/spinner.tsx:2`, without the
spin class); `closed` is a lock in the
`destructive` ring, drawn by `::before` (shackle) and `::after` (body) on the same empty `aria-hidden` span as
every other status, never an SVG child or a glyph, so it differs from the failed cross by shape (the app's
icon: lucide `Lock`, `lucide-react` `^1.65.0` in `apps/web/package.json:23`); `chosen` is not a status but the
quiz review mark "Ваш ответ": a solid `foreground` ring with a dot, a shape no status uses, so the mark never
reads as a result ("Верный ответ" takes the `success` check mark); `partial` (#525) is the lesson status "В
процессе": a `primary` ring with its right half filled 2px inside it (6.325:1 / 7.247:1 on `background`, 5.802:1 /
5.539:1 on `accent`), a shape no other status uses; the app's icon: lucide `Contrast` (a circle with its right
half filled), in `text-primary`.
The app's icon for each `data-status` (`apps/web/components/status-icon.tsx`, #424, #448), one shape per status
as in the prototype, though not the prototype's shapes: `success` `CircleCheck`, `destructive` `CircleX`,
`warning` `TriangleAlert` (the prototype: "!" in a rounded square), `info` `Info`, `queued` `Clock` in `info`
(the prototype: a dashed ring, which in the app is `muted`'s `CircleDashed`, and two statuses must not share a
shape), `running` `LoaderCircle` (`Loader2Icon`), whose ring sits inside the 1.25rem box and so draws smaller
than the prototype's bordered ring, `muted` `CircleDashed` (the prototype: a dotted ring), `closed` `Lock`,
`partial` `Contrast`, `chosen` an svg of its own (a ring with a dot); `running-still` is not built yet. The
app's Alerts lead with an icon of their tone where the prototype puts a `.status-icon`: the form messages
`CircleCheck` success, `CircleX` destructive, `TriangleAlert` warning, `Info` info
(`apps/web/components/auth-form-parts.tsx`); the check-state error, the course error and the notifications'
error `CircleX`, their notices `Info`; the quiz Alerts the `StatusIcon` of their status
(`apps/web/components/quiz/quiz-result.tsx`, `quiz-panel.tsx`), so the shapes above.
Lesson status set (#525, `ia.md` "Closed status sets", one shape each, never colour alone): "Не начат" `muted`
(dotted ring), "В процессе" `partial`, "Пройден" `success` (check mark), "Не пройден" `destructive` (cross); the
app's lucide icons: `CircleDashed`, `Contrast`, `CircleCheck`, `CircleX` (`apps/web/components/status-icon.tsx:57-71`).
`.lesson-status`: the icon and its label as muted `text-sm` (`span.lesson-status` with a leading `.status-icon`),
where the label is visible (course page, dashboard program); in a lesson line the icon leads the row and
`.lesson-status` holds the label alone; in the rail and its Sheet the label is the row's hidden text
(`.sr-only-inline`, ". Пройден"). `.choice-indicator`
(`data-type="radio|checkbox"`, `data-checked="true"`, `aria-hidden`): the RadioGroup or Checkbox drawing on a
span, for the quiz review, which shows answers without inputs; `.disabled-reason`: the R1
reason text, next to its control, or, for a row of adjacent controls that share a reason (R1's row form: the
hint ladder's controls, `ia.md` A71-6, A71-7), one `p.disabled-reason` right after the row, its `id` in the
`aria-describedby` of every `aria-disabled` control of the row and of no enabled one; `.timer`: a standalone
elapsed time, `role="timer"`, used in the check bar, the environment status bar and the mentor busy display
(`.mentor-busy`, `ia.md` A71-7, from #37), a sibling of their `[data-live-key]` container or of the busy
display's words, never inside a button or a live container;
`.check-row-time`: the running time inside a check row button ("0:42 из 2:00"), no role, read as part of
the button's name, because a button's children are presentational and a role there is dropped; one rule
gives both the same look (`tabular-nums`, `muted-foreground`); `.icon-note`: a muted `text-sm` line with a leading `.status-icon`
("Прогресс недоступен" on dashboard and catalog), on a `p` or a heading (weight 400, the heading keeps
its level), the icon on the first line when the text wraps. shadcn has no such piece; the Alert is too
heavy for a one-line note. `.sr-only-inline`: visually hidden text that stays in its line, for the ". "
joins between the fields of an attempt row and a "Где трудно" row (`progress.md` A72-19), where the layout
shows no punctuation. `.sr-only` is `position: absolute`, which blockifies the span, and Chromium then puts a
space before it when it computes a name from content: "модели . 5 ноября, 15:20 . Идёт проверка" (measured
with CDP `Accessibility.getFullAXTree`, #72). `.sr-only-inline` (`font-size: 0`, `line-height: 0`,
`clip-path: inset(50%)`, `white-space: nowrap`) keeps the span inline, so the name is "модели. 5 ноября, 15:20. Идёт проверка",
and leaves the line box unchanged (the row measures the same height with either class). It stays inline
only inside a text run: a child of a flex or grid container (`.tabs-trigger`, `.check-row-trigger`,
`.item-content`) is blockified and the space comes back, so it sits inside the field's own span
(`<span class="item-title">№ 3<span class="sr-only-inline">. </span></span>`), or the text and it are wrapped
in one span (the running Проверки tab: `<span>Проверки<span class="sr-only-inline">, идёт проверка</span></span>`,
then the status icon; #139). Use `.sr-only` for hidden headings and live containers, which are blocks of their own;
`.sr-only-inline` only for hidden text joined to visible text. The app's equivalent of `.sr-only-inline` is a
span with the same four declarations (Tailwind's `sr-only` is the absolute one, so it is not that). One instance
keeps `.sr-only`: the one-pane switch's " остановлено" and " ошибка" after "Окружение", a direct child of the
flex `.tabs-trigger` after the status icon, whose separator is a space. The space Chromium puts before that
blockified span is the separator ("Окружение остановлено", measured in #134), and the app builds the same name
with a space text node before Tailwind's `sr-only` span (`apps/web/components/lesson/pane-switch.tsx:73-80`).

Compositions (no new primitives): the header `.topbar` (with `.topbar-brand`, `.topbar-menu`, `.topbar-end`,
`.topbar-label`, `.user-email`; `.topbar-nav` is removed in #525, "Header rules"), the frame and step shells
(#525, "Frame and step layout": `.app[data-shell="frame"]`, `.frame`, `.sidebar`, `.nav-list`, `.nav-link`,
`.app[data-shell="step"]`, `.step-layout` with `data-width="full"`, `.step-main`, `.rail`, `.rail-body`,
`.rail-next`, `.rail-section`, `.rail-heading`, `.step-header`, `.step-title`, `.step-header-nav`, `.step-meta`,
`.step-end-nav`, `.course-line`, `.module-line`, `.lesson-status`, `.item.lesson-line`, `.task-block`, `.task-block-body`,
`.question-progress`), `.notifications` (R2), `.env-statusbar` (`.env-status`, `.env-status-text`,
`.env-status-note`, `.env-status-note[data-tone="warning"]` with a leading warning `.status-icon` for
the API key note F8.3, `.env-actions`, `.env-hint`, `.error-details`), `.check-bar` (`.check-bar-controls`,
`.check-bar-status`), `.check-list` / `.check-row-trigger` (`.check-row-line` with `.check-row-title` and `.check-row-status`,
`.check-row-meta` with `.check-row-time` and `[data-tone="warning"]`) / `.check-row-panel` /
`.check-row-message` / `.error-details`, the mentor block and hint ladder (`.mentor-block`, `.hint-levels`,
`.hint-level`, `.hint-level-name`, `.mentor-actions`, `.mentor-action`, `.mentor-busy`; "Hint ladder" below), the attempt row and attempt panel (`.history-plain`,
`.history-results`, `.history-result-title`; below),
`.prose` (`.table-wrap`, `.code-block`, `.toc`), `.terminal-frame` (`.terminal-output`, `.ansi-<color>`,
`.ansi-bright-<color>`, `.terminal-cursor`, `.terminal-selection`, `data-connection="lost"`,
`.terminal-placeholder`), `.editor-frame` (an `iframe`; `.editor-mock` is the prototype placeholder
document inside it), `.lesson-layout` with `.pane`, `.pane-switch`, `.lesson-header`,
`.lesson-meta`, `.toc` (sizes its heading `text-sm` at any level; in `.step-main` a bordered block hidden from `RAIL_BREAKPOINT`); `.theory-text`, `.sources` (theory step); `.quiz-step` (quiz step); `.checks-panel`, `.gated` (practice step); the frame page columns `.dashboard` (`.next-lesson`, `.next-lesson-title`, `.course-summary`, `.program`, `.program-module`, `.program-module-head`), `.my-courses`, `.catalog` (`.course-header`, `.course-header-line`, `.modules`, `.module-section`), `.account-form`, `.delete-field` ("Frame and step layout" below); `.quiz` (`.quiz-intro`, `.quiz-header`,
`.question`, `.verdict`, `.review-options`, `.review-option`, `.review-option-body`, `.review-marks`,
`.review-mark`, `.explanation`; "Quiz panel" below); the exam screen (#517: `.quiz-progress`,
`.quiz-progress-label`, `.question-card`, `.quiz-footer`, `.quiz-footer-nav`, `.quiz-nav`, `.quiz-nav-head`,
`.quiz-nav-title`, `.quiz-nav-grid`, `.quiz-nav-item`, `.quiz-nav-flag`, `.quiz-nav-legend`, `.quiz-nav-swatch`,
`.quiz-clock`, `.quiz-clock-time`, `.quiz-clock-group`, `.quiz-clock-note`, `.quiz-score`, `.quiz-score-line`,
`.score-bar`, `.score-bar-mark`, `.score-bar-mark-label`, `.domain-bars`, `.domain-bar`, `.domain-bar-text`,
`.domain-bar-value`, `.review-option[data-verdict]`, `.quiz-summary`, `.quiz-summary-list`; round 2:
`.quiz-progress[data-sticky]`, `.quiz-score-need`, `.domain-bar[data-tone="warning"]`,
`.quiz-body`, `.quiz-main`, `.quiz-summary-head`, `.quiz-summary-send`, `.quiz-skeleton`; "Exam screen" below; retired
in #525: `.quiz[data-layout="rail"]` and `.quiz-rail` (the navigator stacks, A525-6, D10; a page that still has a
`.quiz-rail` wrapper gets a plain block under the question) and `.quiz-summary-retry` (its line and button moved into
the result block, A525-7)); page shell `.app`, `.page`, `.column`, `.skip-link`, `.sr-only`, `.sr-only-inline`; `.outcomes`; prototype chrome `.proto-chrome`
(state index, theme toggle; not product UI).

Environment frames: the terminal frame (`.terminal-frame`) and the editor frame (`.editor-frame`, F12, from
#40), the two working surfaces of the "Окружение" region. One surface for both, one rule list in `proto.css`:
`terminal` background with `terminal-foreground`, 1px `border`, `radius-md`, at least 12rem tall, filling the
tab panel, the focus ring of "Focus ring" and the dark scheme of "Dark-mode rules". No colour or token of its
own for the editor frame. What only the terminal frame has: `space-3` padding, the mono `text-sm` type, its
own scroll and the lost-connection look. The editor frame has no padding and clips its child; its one child
is `<iframe title="Редактор" aria-describedby="<the key hint id>">` (`ia.md` page copy), which draws no ring
of its own. When focus is inside: the terminal frame matches `:focus-within`; the editor frame does not,
because focus inside an iframe matches no `:focus` or `:focus-within` in the page and fires no `focus` or
`blur` on the `iframe` element (measured 2026-12-02, headless Chromium and WebKit, Playwright 1.64.1, Tab
into and out of the gallery's frame). So the editor frame draws the ring on `[data-focus-inside]`, which the
page sets on the parent window's `blur` while `document.activeElement` is the frame's `iframe` and removes on
the window's `focus` ("Editor frame focus" below). The rule also keeps
`:focus-within`, for an engine that matches it. In the prototypes the editor frame holds a `srcdoc`
placeholder: `<html class="dark" lang="en">` linking `tokens.css` and `proto.css` (a `srcdoc` document
resolves links against the page's URL), `<body class="editor-mock">`, plain text in a `pre`, no script.

`.column` is the one readable column inside `.page` (dashboard, catalog): `<div class="column">`, children
`space-8` apart, at most `--column-max`. `.outcomes` is the "Чему научитесь" block on catalog and lesson,
one structure: `<div class="outcomes"><hN>Чему научитесь</hN><ul><li>...</li></ul></div>`, the heading
at the page's level (`h3` in a catalog module section, `h2` in the lesson header), set in `text-sm`;
lists indented `space-6`, `text-sm`, items `space-1` apart; extra wrappers inside keep the list rules.
The collapsible variant (lesson, gallery "Collapsible") wraps the lists and the trigger in one stack:
`<div class="outcomes"><hN>...</hN><div class="stack" data-gap="2"><ul>...</ul><ul id="..." hidden>...</ul>
<button ... data-collapsible>...</button></div></div>`. From #525 the step header and each course page module
use the closed disclosure instead, the heading holding the trigger:
`<div class="outcomes"><hN><button class="button collapsible-trigger" type="button" data-variant="ghost"
data-size="sm" data-collapsible aria-expanded="false" aria-controls="ID">Чему научитесь</button></hN><ul id="ID"
hidden>...</ul></div>`. Pages define none of them.

Check row (F13.3, F14; `design/flows/checks.md` "Check row fields" decides which item shows for which status
word):
- Collapsed: `button.check-row-trigger` holds, in order, the status icon, `span.check-row-line` holding
  `.check-row-title` and `.check-row-status`, and, when the meta table says so, `.check-row-meta` with the running time
  (`span.check-row-time`), "лимит M:SS" (a plain `span`), then the last-attempt warning
  `<span data-tone="warning"><span class="status-icon" data-status="warning" aria-hidden="true"></span>Осталась 1 попытка</span>`.
  The warning's words are `foreground`, not muted (S4 asks for a visible warning, and colour alone is not
  one), `accent-foreground` on the trigger's hover surface as the trigger itself; the 1.25rem icon equals
  the `text-sm` line, so it stays on the first line when the words wrap. Same pattern as
  `.env-status-note[data-tone="warning"]`. The quiz header shows the same element with the same markup
  (`.quiz-header > [data-tone="warning"]`, one rule with the row's in `proto.css`), because one string has
  one look wherever it shows (`quiz.md`, "Quiz panel, in DOM order").
  The trigger is a two-column grid (`grid-template-columns: auto minmax(0, 1fr)`): the status icon, then
  `.check-row-line`, one wrapping flex line with the title and the status word, and `.check-row-meta` under
  it in the second column. The title has a 12rem basis and grows (`flex: 1 1 12rem`) and wraps anywhere
  (`overflow-wrap: anywhere`, the app's `wrap-anywhere`), so a single word wider than the column, such as a
  file path, stays in it. The status word sits at the end of the title's line while the title keeps its 12rem
  beside it, and otherwise wraps under the title, left-aligned, because it then starts where the title
  starts. The line's items share the text baseline. The icon and `.check-row-line` share the grid's first
  row and the meta sits under them in the second, so the icon is centred on the line with the title and
  the status word, a wrapped status included (`align-items: center`), not on the meta below. 12rem (192px)
  is wider than the 188px the title column gets on the practice step at 320px (320px less 16px page padding
  on each side, the lesson layout's 1px borders, the pane's 16px padding on each side and the list's 1px
  borders leaves the row 252px; less its 16px padding on each side, 220px; less the 20px icon and one 12px
  gap, 188px), so there the status always takes its own line. The app builds the same two columns
  (`apps/web/components/check-bar/check-rows.tsx`, #607, #648). The history's attempt rows share the grid
  rule (`.history-plain` and the history `.check-row-trigger`): each has two children, the status icon and
  `.item-content` in the second column, and no `.check-row-line`.
- Open: `.check-row-panel` holds, in order, the closed note and the sticky-pass note (`p.text-sm`), the
  grader message (`pre.check-row-message`), "Подробности" (`button.button.collapsible-trigger`, ghost, sm,
  `data-collapsible`, collapsed by default, controlling one `pre.error-details`: the environment's markup
  and class), the cost and the counter (`p.text-sm.muted`), then the quiz row's "Пройти квиз". Items are
  `space-2` apart; a hidden item takes no space.
- The quiz check row (F15, from #36; `quiz.md` "Quiz check row in Проверки"): status "Ответы не
  отправлялись" with the `muted` dotted ring before any attempt; no closed note; the panel holds the counter,
  then, while an attempt can be made, "Пройти квиз": `button.button`, outline, sm, a direct child of the
  panel drawn on a line of its own (`.check-row-panel > .button`). Outline, not default, because the page's
  one default action in the check area is "Проверить" and this is a way into another tab; sm, as
  "Подробности", the other button a panel holds; 2rem tall, above the 24px target minimum. Its boundary is
  `input` on `background` (3.641:1 / 3.606:1, validator).
- `.error-details` is the one class for every "Подробности" block (environment status bar F8, check row
  runner error F13): mono `text-xs` on `muted`, wrapping. It replaces `.env-details` (#69); the class was
  renamed, not aliased, so a page still using `.env-details` renders unstyled.

Attempt row (F18.3 dashboard "Последние попытки", F19.1 lesson "История попыток"; `progress.md` A72-19):
one row content on both pages, Item content after a leading `.status-icon` (`aria-hidden`):
`<span class="item-content"><span class="item-title">FIELD 1<span class="sr-only-inline">. </span></span>
<span class="item-description"><time datetime="...">4 ноября, 14:05</time><span class="sr-only-inline">. </span></span>
<span class="item-description">SUMMARY</span></span>`. Field 1 is the lesson title on the dashboard and "№ N"
in the history; a field that already ends in ".", "!", "?", "…" or ":" takes `<span class="sr-only-inline"> </span>`
(A72-19). The row element differs by what it does:
- dashboard: `a.item` in an `.item-group` (the Item link row);
- history, an attempt with check results: `button.check-row-trigger` (`data-collapsible`, `aria-expanded`,
  `aria-controls`) in a `.check-list`, its panel a `.check-row-panel`;
- history, an attempt with no check result (A72-14): `li.history-plain` with `tabindex="-1"`, the same
  children directly in the `li`: the trigger's grid and padding (one rule with `.check-row-trigger`), no
  hover, no Tab stop.

The "Где трудно" row (F18.4) is the same Item link row without the status icon: check title, lesson title,
note, joined the same way.

Attempt panel (F19.2): `.check-row-panel` > `ul.history-results`, one `li` per check result, in order
`p.history-result-title` (the check title, or `<code>` id plus "Этой проверки больше нет в уроке"), `p` >
`.check-row-status` (status icon and word), `pre.check-row-message`, the "Подробности" trigger and
`pre.error-details`, the cost `p.text-sm.muted`; results `space-4` apart, a result's items `space-2` apart,
as in a check row panel. A quiz result (the quiz attempt record, `#state-history-quiz-open`) shows its score
line "Верно C из Q." as `p.text-sm` (14px, `foreground`) in place of the grader message: no `pre`, no cost
line. Where the history sits on the Проверки panel (the `.history` section and its gaps)
is page layout.

The history status container (`role="status"`, `ia.md` R2) stays page script, not `proto.js`: it is written
in one state only, once per page view, only while the Проверки panel is shown, and only after the check
status line holds that state's end text (`progress.md` F19 error states); those conditions are F19's, and no
other container has them. Its one dependency on the system, the gap, it reads from
`window.proto.statusTextGapMs` ("proto.js API", status-text gap), so the gap has one value.

The quiz load status container (`role="status"`, `ia.md` R2, `quiz.md` "The quiz load status container")
is page script too, for the same reason: it is written in one case only, once per failed load, with
"Не удалось загрузить квиз" (a load fails with the Квиз panel shown and no focus move announces it), only
while the Квиз panel is shown, after the panel's `aria-busy` is removed, `window.proto.statusTextGapMs` after
a recent check bar text, and no sooner than `QUIZ_LOAD_STATUS_MIN_AGE_MS` (100 ms) after the panel was shown;
it is emptied when a load starts.

AlertDialog with a list (the budget confirmation): `p.alert-dialog-description` then
`ul.alert-dialog-list`, siblings, because a `ul` cannot sit inside the description's `p` (shadcn's
`AlertDialogDescription` renders Radix `Description`, `Primitive.p` in `@radix-ui/react-dialog` 1.3.1
`dist/index.mjs:297`); `aria-describedby` names both ids. Radix points the content's `aria-describedby` at
the Description's id alone, so the app either passes `aria-describedby` with both ids or renders the
Description `asChild` on a `div` that holds the paragraph and the list. The list
is on the `.outcomes` list scale (indent `space-6`, `text-sm`, items `space-1` apart; the app's outcome list
is `list-disc pl-6 text-sm [&>li+li]:mt-1`, `apps/web/components/lesson/outcomes.tsx:56`) and muted like
the description. Buttons: "Отмена" outline with initial focus, "Запустить" default; filled `destructive`
stays reserved for "Сбросить".

`apps/web` now ships the check pieces built from this section and `checks.md` (rechecked for #536 on
2026-12-22): the check bar and check rows (`components/check-bar/`), the status icon
(`components/status-icon.tsx`), and `alert-dialog`, `collapsible`, `sheet` and `table` in `components/ui`.
The environment status bar and its timer shipped with #105 (`components/environment/environment-panel.tsx`).

### Hint ladder and mentor busy display (F16, F17, from #37)

`design/flows/ia.md` A71-1, A71-2, A71-4 to A71-8, A71-10. None of it is in `apps/web`; #37 builds it from
this section. No new token: every colour is one the check row panel and the Alert already use
(`foreground`, `muted-foreground` on `background` and on `card`, `muted`, the outline, secondary and
disabled Button, the destructive Alert), each measured in "Contrast runs" or by the validator.

- Mentor block: `div.mentor-block`, led by an `h4` ("Подсказки", or "Разбор ментора" for the review block,
  which reuses the same class) in `text-sm`, weight 600, its own items `space-2` apart; a hidden item takes
  no space. Placements, each with its parent and the gap above the block (`proto.css` "mentor block"):

  | Placement (flows) | Parent | Gap above | Why this gap |
  |-------------------|--------|-----------|--------------|
  | check row panel, Проверки: review block and ladder (A71-5, A71-6) | `.check-row-panel` | `space-4` | one step above the panel's `space-2`, so the `h4` starts a part of the row |
  | closed quiz block, Квиз: review block (A71-5) | `.quiz` (a direct child, after the closed result Alert) | `space-6` | the quiz panel's part gap: the review is one of its parts, as the result block and each question; no override |
  | attempt panel, Проверки history: done review (A71-10) | `.history-results > li` | `space-2` | results are `space-4` apart; a larger gap would put the review as far from its result as from the next result |

  "Разобрать с ментором" sits in the same parent at the same gap: after the counter in the check row panel
  (`space-2`, a panel item), after the closed result Alert in the quiz (`space-6`).
- Score line (A71-4): `p.text-sm` in `foreground`, "Оценка S%, нужно P%", the first item of a rubric row's
  panel, right before the grader message, `space-2` apart like every panel item. Not muted: it says why the
  row failed or passed, as the grader message does; the muted lines (cost, counter) are bookkeeping. Not in
  attempt panels.
- Review block forms (A71-5), in the `h4`'s block: pending, the busy display (below); done, the review in
  `pre.check-row-message` with `tabindex="-1"` and an `id` (the A71-8 focus target), then the transcript note
  `p.icon-note` with the `info` status icon ("Ментор не видел транскрипт работы с агентом") when it applies,
  then "Стоимость разбора: $N" as `p.text-sm.muted`; failed and budget spent, the destructive Alert (no live
  role) with its `p.alert-title` ("Ментор не ответил", "Бюджет на разбор исчерпан") with `tabindex="-1"` and
  an `id`, the A71-8 focus target; the budget form puts "Стоимость разбора: $N" in the Alert as a
  `p.alert-description` after the title (A71-5: the Alert "with the cost line"). Then, inside the Alert, the
  retry: `div.alert-actions` holding one `div.mentor-action` with a secondary sm Button "Повторить" and its
  `span.text-sm.muted` "до $N" (`aria-describedby`, A71-2). Its cost sits beside it as on every mentor
  control; `muted-foreground` on `card` measures
  5.251:1 / 6.939:1 ("Contrast runs"). When it is `aria-disabled` (another call on the check, no mentor key:
  A71-7) its reason is a `p.disabled-reason` right after `.alert-actions`, still in the Alert's text column,
  and the Button lists it first: `aria-describedby="<reason id> <cost id>"`. The attempt panel draws the done
  form only, without a control (A71-10).
- Levels: `ol.hint-levels` with `role="list"` (WebKit drops the list role when `list-style` is none), four
  `li.hint-level` in ladder order, each `p.hint-level-name` ("Вопрос", "Направление", "Скелет", "Скажи
  прямо"). A level not received shows its name only, `muted-foreground`; a received level is
  `data-received="true"` and `tabindex="-1"` (A71-8 focuses it when its hint arrives), its name in
  `foreground` at weight 500, followed by the hint in `pre.check-row-message`, `space-1` below the name.
  The grader message's `pre` is reused because a hint is data shown verbatim (A71-6) and the "Скелет" level
  holds code whose line breaks and indentation `pre-wrap` keeps; it wraps, so it never overflows and is no
  Tab stop. A locked level looks like any level not received: the lock is on its controls, with its reason
  text, because the copy set "mentor (D3)" has no lock word for an item and colour or an icon alone would
  say it without words.
- Controls: `div.mentor-actions` after the list, one `div.mentor-action` per control: an outline sm Button
  ("Попросить подсказку" or "Следующая подсказка", then "Скелет" and "Скажи прямо" where A71-6 offers
  them), then its visible cost `span.text-sm.muted` "до $N" with an `id`, named in the Button's
  `aria-describedby` (A71-2). Outline, as "Пройти квиз": the check area's one default action is
  "Проверить". Pairs are `space-4` apart and wrap as whole pairs; inside a pair the cost moves under its
  Button when the panel is too narrow (320px). An `aria-disabled` control lists the reason first, then its
  cost: `aria-describedby="<reason id> <cost id>"`. The reason is one `p.disabled-reason` right after
  `.mentor-actions` (R1 row form): "Откроется, когда проверка будет закрыта" on the controls that ask
  "Скелет" or "Скажи прямо" (the others stay enabled), "Дождитесь ответа ментора" or "Ключ API для ментора
  не задан" on all of them. "Разобрать с ментором" is one `.mentor-action` directly in the check row
  panel or the `.quiz`, on a line of its own (`width: fit-content`), its reason a `p.disabled-reason` right
  after it.
- Failed hint: the destructive Alert after the controls and their reason, no live role, its `p.alert-title`
  ("Ментор не ответил", "Бюджет на подсказку исчерпан") with `tabindex="-1"` and an `id`, the A71-8 focus
  target. The review's failed Alert without `.alert-actions`: A71-6 gives the hint no retry in the Alert (the
  controls stay and a press of the same ladder button asks again), so there is no "Повторить" here and the
  secondary retry look does not apply.
- Busy display: `div.mentor-busy` holding `span.spinner` (`aria-hidden`), the words in a `span` ("Ментор
  читает попытку", "Ментор готовит подсказку") and `span.timer` with `role="timer"`, never a live region
  (R2). In the ladder it comes after the controls and their reason and takes focus after a press (A71-6):
  `role="group"`, `tabindex="-1"`, `aria-labelledby` the words' `id`, so it is named by its words and not
  by the ticking time (the Alert's focus form, for the same reason: a name on a `div` without a role is not
  exposed). In the review block it follows the `h4`, which holds focus, so it has no role and no tabindex.
  The time counts from the server's request time (A71-7); the prototypes draw it still, as every timer.

### Quiz panel (F15, from #36)

The Квиз tab panel, `design/flows/quiz.md` "Quiz panel, in DOM order" and "Question block". None of it is in
`apps/web` yet: no RadioGroup, Checkbox, quiz component or `chosen` icon; #36 builds them from this section.
Markup, in DOM order (ids are the page's):

```html
<div class="quiz">
  <div class="quiz-intro">
    <h2 id="quiz-heading" tabindex="-1"><!-- the quiz check title --></h2>
    <div class="sr-only" role="status" aria-live="polite" id="quiz-load-status"></div>
    <div class="quiz-header">
      <p>Нужно 5 из 6</p>
      <p>Попытка 3 из 3</p>
      <span data-tone="warning"><span class="status-icon" data-status="warning" aria-hidden="true"></span>Осталась 1 попытка</span>
    </div>
    <!-- on question 1's view of attempt 1 only: <p class="field-description" id="quiz-rules-note">...</p> -->
  </div>
  <!-- result block, error summary: focusable Alerts (below) -->
  <div class="question" data-anchor-block>
    <h3 id="q5-heading">Вопрос 5 из 6</h3>
    <div class="prose" id="q5-prompt"><!-- the prompt Markdown --></div>
    <p class="field-description" id="q5-note">Засчитывается только точный набор ответов</p>
    <p class="field-error" id="q5-error">Выберите хотя бы один вариант</p>
    <div class="choice-group" role="group" aria-labelledby="q5-heading" aria-describedby="q5-prompt q5-note q5-error">
      <label class="choice"><input class="checkbox" type="checkbox" name="q5" id="q5-a"><span class="choice-text">...</span></label>
    </div>
  </div>
  <!-- send error: a focusable destructive Alert -->
  <button class="button" type="button" id="quiz-send">Отправить ответы</button>
</div>
```

- `.quiz`: parts `space-6` apart; `.quiz-intro` keeps its parts (heading, the visually hidden load status
  container, header, the quiz rules note) `space-2` apart. The button
  keeps its own width.
- `.quiz-header`: muted `text-sm` items, wrapping, as in `.lesson-meta` (the colour, size and wrap; not its
  gap): `space-4` between items in a line, `space-1` between wrapped lines; the warning is the
  check row's `[data-tone="warning"]` element (Check row, above).
- `.question`: `space-3` between its parts; `scroll-margin-top: space-4`. A `single` question uses
  `role="radiogroup"` and `input.radio` with one `name`; a `multiple` one `role="group"` and `input.checkbox`
  plus the note. The note is `.field-description` (the app's `FieldDescription`, `ui/field.tsx:123-136`, the
  same muted `text-sm`); the message is `.field-error`, plain text: never the app's `FieldError`, which renders
  `role="alert"` (`ui/field.tsx:204`), but a plain `p` as sign-in's `FieldErrorText`
  (`components/sign-in-form.tsx:208-215`). `aria-describedby` lists prompt, note, error, only those shown.
- RadioGroup and Checkbox (`.choice-group`, `.choice`, `.radio`, `.checkbox`): native inputs drawn after
  shadcn's `new-york-v4` `ui/radio-group.tsx` and `ui/checkbox.tsx`. Boundary `input` (3.641:1 / 3.606:1 on
  `background`; never `border`, 1.260:1). The app vendors both files and changes exactly the tokens marked
  changed or removed below, nothing else; every token of the upstream class strings is listed.
  - Kept, radio (`RadioGroupItem`): `aspect-square size-4 shrink-0 rounded-full border border-input
    text-primary`; indicator `relative flex items-center justify-center`.
  - Changed in #517, radio checked: upstream draws only the `CircleIcon` `size-2 fill-primary` dot and keeps
    `border-input`; here a checked radio is filled, as the checked checkbox is: `data-[state=checked]:border-primary
    data-[state=checked]:bg-primary`, and the dot is `size-1.5 fill-primary-foreground`. The plan asks for a
    selected option "obvious at a glance", and a filled control plus the card edge reads at any size;
    `primary-foreground` on `primary` measures 17.176:1 / 14.232:1. `RadioGroup` keeps `grid gap-3`.
  - Kept, checkbox: `peer size-4 shrink-0 border border-input data-[state=checked]:border-primary
    data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground
    dark:data-[state=checked]:bg-primary`; indicator `grid place-content-center text-current transition-none`.
    `text-primary` is the radio's only: upstream's checkbox has no text colour until checked.
  - checkbox `rounded-[4px]` -> `rounded-sm` (6px, the sm step, "Radius"): an arbitrary 4px is off the scale
    every other control uses.
  - `outline-none` (both) -> removed: the utility beats the global `:focus-visible` outline in `@layer base`
    (`apps/web/app/globals.css:222`), so kept it would leave both controls with no visible focus (WCAG 2.4.7);
    `ui/tabs.tsx:11` records the same removal.
  - `focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50` (both) -> removed; the
    global 2px `ring` outline with a 2px offset ("Focus ring") draws focus, because the 50 % halo halves its
    measured contrast. The border stays `input` on focus.
  - `dark:bg-input/30` (both) -> removed: the control sits on `background` in both themes (a translucent fill
    is not measured).
  - `shadow-xs` (both) -> removed: shadows only on cards, menus and dialogs ("Dark-mode rules", Elevation).
  - `transition-[color,box-shadow]` (radio), `transition-shadow` (checkbox) -> removed: with no halo and no
    shadow nothing is left to animate.
  - `disabled:cursor-not-allowed disabled:opacity-50` (both) -> kept in the file, not reached: options are
    never `disabled`, only `aria-disabled` while sending, which keeps the look and sets `cursor-not-allowed`
    (below); no opacity on text ("Dark-mode rules").
  - `aria-invalid:border-destructive aria-invalid:ring-destructive/20` and `dark:aria-invalid:ring-destructive/40`
    (both) -> kept in the file, not reached: no option carries `aria-invalid`; a question's error is the
    `.field-error` text in the group's `aria-describedby`.
  - Check mark: the app keeps upstream's lucide `CheckIcon className="size-3.5"`. The prototype draws a
    `\2713` glyph at `text-xs` 600 in its place because it loads no icon set; the glyph is not the target.
  `.choice-group` is one class for both groups, option cards `space-3` apart (shadcn's RadioGroup `grid gap-3`; shadcn has
  no checkbox group), a custom name because neither shadcn name covers both. The `label.choice` wraps the
  control and `.choice-text`, so the whole label is the target, drawn since #517 as an option card: full
width, padding `space-4`, 1px `border` edge, `radius-lg`, `background` fill (inside a `card`-coloured
`.question-card`, so in dark the options sit a step darker than the card), `text-base` 400 (option text is
content, not a control label). The card edge is decorative (`border`, 1.260:1); the control inside keeps the
`input` boundary for 1.4.11. Hover: `input` edge and a 60 % `muted` tint over `background` (`input` on the tint
3.458:1 / 3.170:1; the full `accent` fill would drop it to 2.757:1 in dark). Checked (`:has(:checked)`): 1px
`primary` border plus a 1px inset `primary` shadow (a 2px edge without moving the text), a 10 % `primary` tint and
the filled control: three cues, none of them colour alone. Focus: the ring on the card ("Focus ring"). Locked:
hover dropped, cursor `not-allowed`, the checked look kept. In the app: the "Choice Card" pattern (`FieldLabel`
wrapping `Field` with the item), class string `flex w-full items-start gap-3 rounded-lg border bg-background p-4
text-base hover:border-input hover:bg-[color-mix(in_oklab,var(--muted)_60%,var(--background))]
has-data-[state=checked]:border-primary has-data-[state=checked]:shadow-[inset_0_0_0_1px_var(--primary)]
has-data-[state=checked]:bg-[color-mix(in_oklab,var(--primary)_10%,var(--background))] has-[:focus-visible]:outline-2
has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring`. (Radix's item is a `button`, so the prototype's `:checked` is `[data-state=checked]` there, hence
`has-data-[state=checked]`.) `.choice-text` wraps anywhere, so an option of long inline code
(`.choice-text code`, the `.prose code` look) never widens the page at 320px (WCAG 1.4.10). No letter
prefixes. Forced colours: the inputs fall back to the native controls (`appearance: auto`) and the checked
option card takes a 2px `Highlight` border (its shadow and tint are dropped there). The review drawing
  has no native control: the chosen radio's dot, the "Ваш ответ" dot and the closed lock's body are
  `background: currentColor`, which forced colours paint `Canvas`, and the text backplate behind a glyph cuts
  the top and bottom of the checked checkbox box and of the glyph status rings. So `.choice-indicator` and
  `.status-icon` take `forced-color-adjust: none` and draw in system colours: `CanvasText` strokes, dots and
  glyphs on `Canvas` (the `running` and `running-still` icons keep their open right side). The app checks the same states (chosen
  radio, checked checkbox, review marks, closed lock) under forced colours and does the same for any fill or
  glyph it draws there.
- Locked while sending: `aria-disabled="true"` on every option input and on its group, never `disabled`
  (R1). The look stays (a muted fill fails as above; the busy button holds the reason); only the cursor turns
  `not-allowed`. proto.js cancels the change (click, Space, arrow keys); the app cancels value changes and the
  arrow keys before Radix handles them (`quiz.md` "Sending").
- Prompt code: the `.code-block` composition without its header; the `pre` carries
  `data-scroll-label="Код к вопросу"`, and proto.js gives it `tabindex="0"`, `role="group"` and that
  `aria-label` only while it overflows. The rule and the inset ring: "Scrollable code".
- Result block, error summary, send error: the focusable-message Alert (inventory, Alert), never
  `role="alert"`; the app's `Alert` renders `role="alert"` (`ui/alert.tsx:36`) and is overridden with
  `role="group" tabIndex={-1}` as sign-in does (`components/sign-in-form.tsx:232-238`). Result block: default
  variant, leading icon by outcome (`destructive` cross failed, `success` check mark passed, `closed` lock
  closed, `warning` refused), the title, then one `p.alert-description` per line, the lesson line last, every
  line id in `aria-describedby`. Error summary: destructive variant, the title, then `ul.alert-links`, one link
  per unanswered question to its first option (`href="#<option id>"`). Each link is at least 24px tall, so it
  meets WCAG 2.5.8 by size; the spacing exception is not needed. Send error: destructive variant, the title
  only. Load error: the plain destructive Alert (no role, no tabindex on the Alert), its title an
  `h3.alert-title.text-sm` with `tabindex="-1"` (`#quiz-load-error-title`, focused when "Повторить" fails
  again), with "Повторить" (secondary, sm) described by the title; on the page a visually hidden
  `role="status" aria-live="polite"` container (`#quiz-load-status`) sits right after the panel heading.
- Review (F15.5): the group is replaced by `ul.review-options` (`role="list"`, because `list-style: none`
  drops the list role in Safari). Each `li.review-option` holds the `.choice-indicator` (`aria-hidden`, the
  control's look, `data-checked="true"` for the learner's choice), then `.review-option-body` with
  `.choice-text` and, when a mark applies, `.review-marks`: `span.review-mark` "Ваш ответ" with the `chosen`
  icon, "Верный ответ" with the `success` check mark, `text-sm` in `foreground`, a space between the two
  marks. Not inputs: `readonly` does not apply to radios and checkboxes, `disabled` drops Tab and contrast
  (`quiz.md` "Question block").
- Verdict in the h3: `<h3 id="q5-heading">Вопрос 5 из 6 <span class="verdict"><span class="status-icon"
  data-status="destructive" aria-hidden="true"></span>Неверно</span></h3>` (`success` check mark with
  "Верно"). Inline, not flex, so the space before the verdict is rendered and the heading's name reads "Вопрос
  5 из 6 Неверно" (checked in Chromium's accessibility tree); the heading keeps its size and weight, which
  `.icon-note` would drop.
- Explanation: `div.explanation` holding `h4` "Пояснение" (the base h4: `text-base`, 600) and the rendered
  Markdown in `.prose`, `space-2` apart, after the review list.
- Quiz notice (P9): the idle warning's composition (default Alert, info icon, title, sm "Открыть квиз" in
  `.alert-actions`, no role on the Alert) in a third container of `.notifications`; no new class.

Header rules (#525, `frame-and-steps.md` A525-8; "header" is the bar earlier text calls the top bar). The same
on every page with it (all but sign-in, sign-up, reset-password); the one difference by page type is "Меню":

```html
<header class="topbar" data-region>
  <a class="topbar-brand" href="/">Академия</a>
  <button class="button topbar-menu" type="button" data-variant="ghost" data-size="sm" aria-haspopup="dialog"
    aria-expanded="false" aria-controls="sheet-menu" data-dialog-open="sheet-menu">MENU-ICON Меню</button>
  <div class="topbar-end">
    <button class="toggle" type="button" data-theme-toggle aria-pressed="false">MOON-ICON<span class="topbar-label">Тёмное оформление</span></button>
    <div class="dropdown"><!-- the user menu, as before: trigger with .user-email, .dropdown-menu --></div>
  </div>
</header>
```

- `<header class="topbar" data-region>` is the banner; a lesson step page may name it "Верхняя панель" (an F6
  stop). It is not sticky at any width, so it never covers a focused element (WCAG 2.4.11).
- No `nav` in the header and no `.topbar-nav`: "Главная" and "Курс" left it in #525, and an empty `nav` landmark
  is not rendered (E11). `aria-current` moved to the sidebar and the "Меню" Sheet. The A218-3 links sentence of
  the earlier top bar is replaced by A525-8.
- "Меню" (`.topbar-menu`): a ghost sm Button with the lucide `menu` icon and its word, the Sheet trigger
  (`aria-haspopup="dialog"`, `aria-expanded`, `aria-controls` the Sheet). Rendered on every lesson step page
  (`.app[data-shell="step"]`) and on a frame page (`.app[data-shell="frame"]`) only below `SIDEBAR_BREAKPOINT`;
  in the app a frame page renders it with `lg:hidden`.
- "Тёмное оформление": the Toggle (inventory) with the lucide `moon` icon; its words are `.topbar-label`, visually
  hidden below 48rem, so on a phone the control is the icon and its name stays the words.
- The user menu as before (`.user-email` cut at 14rem, 6rem below 480px, the full email in the trigger's name and
  in the menu label).
- 320px and 400 % zoom: the row wraps and `.topbar-end` moves to a second row, right-aligned; at 375px one row
  holds "Академия", "Меню", the icon toggle and a 6rem email (the header's inline padding is `space-3` below 480px).
  Pages add no header overrides.

### Frame and step layout (#525)

`design/flows/frame-and-steps.md` A525-8 to A525-17, "Module and course lines", "The two Sheets". Named values:
"Spacing scale". Markup the pages reuse (ids are the page's; the gallery demotes headings by two levels):

```html
<!-- Frame page: dashboard, my-courses, catalog, account, not-found -->
<div class="app" data-shell="frame">
  <a class="skip-link" href="#main">К содержимому</a>
  <header class="topbar" data-region>...</header>
  <div class="notifications" data-notifications data-region>...</div>
  <div class="frame">
    <nav class="sidebar" aria-label="Меню" data-region>
      <ul class="nav-list" role="list">
        <li><a class="nav-link" href="/" aria-current="page">Главная</a></li>
        <li><a class="nav-link" href="/courses">Мои курсы</a>
          <ul class="nav-list" role="list"><li><a class="nav-link" href="/courses/ID">COURSE NAME</a></li></ul></li>
      </ul>
    </nav>
    <main class="page" id="main" tabindex="-1" data-region>...</main>
  </div>
</div>

<!-- Lesson step page: theory, quiz, practice (data-width="full" on .step-layout for practice) -->
<div class="app" data-shell="step">
  <a class="skip-link" href="#main">К содержимому</a>
  <header class="topbar" data-region>...</header>
  <div class="notifications" data-notifications data-region>...</div>
  <div class="step-layout">
    <main class="step-main" id="main" tabindex="-1" data-region>
      <div class="step-header">
        <nav class="breadcrumb" aria-label="Навигация"><ol><li><a>COURSE</a></li><li><a>MODULE</a></li><li><a href="LESSON">LESSON</a></li></ol></nav>
        <h1 class="step-title" tabindex="-1">Теория: LESSON</h1>
        <div class="step-header-nav">
          <a class="button" href="NEXT">Далее ARROW-ICON</a>
          <button class="button" type="button" data-variant="outline" aria-haspopup="dialog" aria-expanded="false"
            aria-controls="sheet-lessons" data-dialog-open="sheet-lessons">Уроки модуля</button>
        </div>
        <p class="step-meta">около 25 мин</p>                       <!-- theory only -->
        <div class="outcomes"><h2><button class="button collapsible-trigger" type="button" data-variant="ghost"
          data-size="sm" data-collapsible aria-expanded="false" aria-controls="outcomes">Чему научитесь</button></h2>
          <ul id="outcomes" hidden>...</ul></div>                      <!-- theory only -->
      </div>
      <!-- the step's content -->
      <div class="step-end-nav">                                     <!-- theory and quiz; below RAIL_BREAKPOINT -->
        <a class="button" href="NEXT">Далее ARROW-ICON</a>
      </div>
    </main>
    <nav class="rail" aria-label="Навигация по модулю" data-region>
      <div class="rail-body">
        <a class="button rail-next" href="NEXT">Далее ARROW-ICON</a>
        <div class="rail-section">
          <h2 class="rail-heading">Уроки модуля</h2>
          <div class="module-line"><p>2 из 6 уроков</p><div class="progress" aria-hidden="true" style="--progress-value: 33.33%"><span class="progress-indicator"></span></div></div>
          <ol class="nav-list" role="list">
            <li><a class="nav-link" href="LESSON-1"><span class="status-icon" data-status="success" aria-hidden="true"></span><span>01. TITLE<span class="sr-only-inline">. Пройден</span></span></a></li>
            <li><a class="nav-link" href="LESSON-2"><span class="status-icon" data-status="partial" aria-hidden="true"></span><span>02. TITLE<span class="sr-only-inline">. В процессе</span></span></a>
              <ol class="nav-list" role="list">
                <li><a class="nav-link" href="THEORY" aria-current="page">Теория</a></li>
                <li><a class="nav-link" href="QUIZ"><span>Квиз<span class="sr-only-inline">, пройден</span></span><span class="status-icon" data-status="success" aria-hidden="true"></span></a></li>
                <li><a class="nav-link" href="PRACTICE">Практика</a></li>
              </ol></li>
          </ol>
        </div>
        <div class="rail-section">                                    <!-- theory only -->
          <h2 class="rail-heading" id="toc-heading">Содержание</h2>
          <ol class="nav-list" role="list" aria-labelledby="toc-heading"><li><a class="nav-link" href="#SECTION">SECTION</a></li></ol>
        </div>
      </div>
    </nav>
  </div>
</div>

<!-- The two Sheets: "Меню" (left) holds the sidebar's list; "Уроки модуля" (right) the module line and the list -->
<dialog class="sheet" id="sheet-menu" aria-labelledby="sheet-menu-title">
  <div class="sheet-header"><h2 class="sheet-title" id="sheet-menu-title">Меню</h2></div>
  <div class="sheet-body"><nav aria-labelledby="sheet-menu-title"><ul class="nav-list" role="list">...</ul></nav></div>
  <button class="button sheet-close" type="button" data-variant="ghost" data-size="icon" aria-label="Закрыть" data-dialog-close>X-ICON</button>
</dialog>
<dialog class="sheet" id="sheet-lessons" data-side="right" aria-labelledby="sheet-lessons-title">
  <div class="sheet-header"><h2 class="sheet-title" id="sheet-lessons-title">Уроки модуля</h2></div>
  <div class="sheet-body"><div class="module-line">...</div><ol class="nav-list" role="list">...</ol></div>
  <button class="button sheet-close" ...>X-ICON</button>
</dialog>
```

- Frame (A525-8): from `SIDEBAR_BREAKPOINT` `.frame` is two columns, the sidebar (`--sidebar-width`, `sidebar`
  surface, a `sidebar-border` rule on its right, the list sticky at the top) and main, whose `.page` starts
  beside it (not centred in what is left) with `space-10` gutters. Below it the sidebar is `display: none` (no Tab
  or F6 stop, as the app's `hidden lg:block`) and the same list is in the "Меню" Sheet. The sidebar `nav` comes
  before `main` in DOM order, so the F6 cycle is "Верхняя панель", "Уведомления", "Меню", `main` (`ia.md` R3).
  The course list cannot be read: the sidebar shows "Главная" and "Мои курсы" only (F30 error states).
- Nav rows `.nav-link`: one look for the sidebar, both Sheets and the rail ("Focus ring" for the current row).
  A lesson row leads with its lesson status icon and carries the status label as hidden text after the title
  (". Пройден"; the label in the name, never colour alone); a step row of the current lesson ends with its mark
  icon (`success` for ", пройден" and ", пройдена", `closed` for ", не пройден") with the mark as hidden text
  (A525-12); theory never has a mark. Rows are at least `--control-height` (36px) tall, above the 24px target
  (WCAG 2.5.8).
- Step layout (A525-10, A525-16): `.step-layout` is one column below `RAIL_BREAKPOINT` (`.step-main` at most
  `--step-column-max`, centred) and from it `minmax(0, --step-column-max)` plus `--rail-width`, `space-12` apart, the
  pair centred in the window. The page scrolls as a document. The rail is sticky `space-8` below the window top,
  in its own column (it never covers `main`, WCAG 2.4.11), and scrolls by itself when taller than the window.
  Below `RAIL_BREAKPOINT` the rail is `display: none` (the app does not render it) and `.step-header-nav` shows
  "Далее" and "Уроки модуля" after the h1; from it `.step-layout .step-header-nav` is `display: none`. On the
  theory step "Содержание" goes back to the top of the text below `RAIL_BREAKPOINT`: `.step-main .toc` is a bordered
  block (`radius-lg`, padding `space-4` / `space-5`, `space-10` above the text) and from `RAIL_BREAKPOINT` it is
  `display: none`, so the rail's "Содержание" section is the only copy (no duplicate links in the Tab order). The practice step sets `data-width="full"`: `.step-main` has no maximum and the rail column stays
  `--rail-width`; the panes, the check bar and the environment inside `main` are the lesson page's (A525-18).
- Theory step (A525-10): `div.theory-text` (`tabindex="-1"`, the retry target of the text load error, with the
  `--focus-offset` ring) holds `.toc`, the `.prose` text (its first child has no top margin, so the text starts at
  the step header's `space-8`) and `.sources` ("Источники", inventory). The prerequisite Alert (F6.2) in
  `.step-header` has `space-2` more above it than the header's item gap.
- Quiz step (A525-6, A525-17): `div.quiz-step` holds the "Задание" block and the `.quiz`, `space-8` apart; inside
  `.quiz` the parts keep `space-6`. The quiz's `h2` in `.quiz-intro` is `text-xl`; an Alert inside a `.question`
  (the load error, the result block) has `space-2` above and below it on top of the question's `space-3` gap.
- Practice working surface (A525-18): on `.step-layout[data-width="full"]` the page gutters are `space-4` (from
  48rem `space-4` top, `space-6` sides and bottom) and the column-to-rail gap `space-6`; the rail is sticky
  `space-4` from the window top with `space-4` above its content. `.step-main > .lesson-layout` is a bordered
  `radius-xl` box on `background` filling the window under the header (`100vh - --topbar-height - space-10`, at
  least 34rem); below the 30rem height breakpoint it grows with its content (the lesson layout's document mode).
  Inside, the lesson pane's `.step-header` is `space-6` above the tabs, and the first child of a tab panel's
  `.prose` has no top margin (the tab list keeps its own `space-6`). `.checks-panel` stacks the Проверки panel's
  parts `space-4` apart on `--prose-measure`. The gated state (`section.gated`, from ADR-0015) drops
  `data-width="full"` (page script), so its column takes the reading width; its Empty is start-aligned.
- Frame page columns (A525-8): each frame page's `.column` carries its page class. `.dashboard` and `.catalog` set
  the column gap to `space-10`, `.my-courses` keeps `space-8`. Dashboard: `.next-lesson` (`space-2` stack,
  `.next-lesson-title` `text-xl` 600), `.course-summary` (wrapping row, `space-3` by `space-8`, its blocks at least
  18rem), `.program` (modules `space-8` apart), `.program-module` (`space-3`), `.program-module-head` (`space-2`),
  its `h3` `text-base` and its `.module-line` at most 20rem. Catalog: `.course-header` (`space-3`),
  `.course-header-line` (at most 24rem, `space-2` above), `.modules` (`space-10`), `.module-section` (`space-3`,
  its `h2` `text-xl`). Account: `.account-form` (`space-4` stack; a following form has a `border` rule and
  `space-6` above it) and `.delete-field` (the delete AlertDialog's password Field, `space-4` below the
  description). These rules are in `proto.css` so no page carries a `<style>` block of its own.
- Prototype only: lesson-theory `#state-narrow` draws the form below `RAIL_BREAKPOINT` at any window width
  (`html[data-active-state="narrow"]` rules in the prototype chrome section of `proto.css`); the app has no such
  override.
- The exam strip on a step page: `--quiz-sticky-top` stays 0 (the document scrolls and the header is not sticky),
  so the strip sticks at the window top and its `scroll-margin-top` rule (Exam screen) keeps a focused question
  clear of it; an open "Задание" block above the exam scrolls away under the strip like any content above it.
- Step end "Далее" (`.step-end-nav`, orchestrator decision in judge_ux round 1): below `RAIL_BREAKPOINT` a second
  "Далее" is the last child of `main`, so a learner at the end of a long text or review goes on without scrolling
  back to the step header. A `div` (no landmark, no heading): a `border` rule, `space-10` above, `space-6` inside,
  the button start-aligned, a gated reason `space-2` under it. From `RAIL_BREAKPOINT` `.step-layout .step-end-nav`
  is `display: none`, as `.step-header-nav` (the sticky rail's "Далее" is in view). Its Button is a copy of the
  first button of `.step-header-nav` in the same state: the same href, the same variant (rule below), the same
  gated form with its R1 reason (its own `id` for `aria-describedby`), "Открыть курс" on the last step. Where:
  theory, after "Источники" (the end of `.theory-text`); quiz, after the review list or after the result block (a
  failed attempt's result on question Q's view, a pass, a closing failure), never while a question with no result
  is shown (there "Следующий вопрос" or "Отправить ответы" is the step's action at the end of the view and the
  header's "Далее" is a short scroll up). Not on practice: its working surface is a box of the window's
  height (`100vh` minus the header, "Practice working surface" above), so the page does not scroll the step header
  away; the text scrolls inside the lesson pane, and a "Далее" at the end of a tab panel would be the end of one
  tab, not of the step. lesson-theory `#state-narrow` shows it at any width, as `.step-header-nav`.
- "Далее" (`.rail-next`, the first button of `.step-header-nav`, and `.step-end-nav`): a link Button with the lucide `arrow-right`
  icon after the word. Default variant where it is the page's primary action (`ia.md` Navigation model: the theory
  step; the quiz step after a pass or the closing failure); `data-variant="outline"` on the quiz step while the
  quiz is open and on the practice step, so "Следующий вопрос", "Отправить ответы", "Пройти заново" or
  "Проверить" stays the one default Button in view and "Далее" is visibly secondary to it. "Открыть курс"
  (the last step of the course) takes the same place and look, with no icon. Gated (from ADR-0015): `role="link"`,
  `tabindex="0"`, no `href`, `aria-disabled="true"`, the R1 `p.disabled-reason` right after it, tied by
  `aria-describedby` ("Практика откроется, когда квиз будет пройден или закрыт"); the disabled Button look.
- Step header (A525-16): `.step-header` items `space-3` apart, `space-8` above the content: the breadcrumb (every
  crumb a link), the h1 `.step-title` (`tabindex="-1"`, the focus target of a step change; `text-2xl`, `text-3xl`
  from 48rem; the same words as the `<title>`), `.step-header-nav`, then on the theory step `.step-meta` ("около
  N мин") and the closed "Чему научитесь". No lesson type, no lesson status.
- The two Sheets ("The two Sheets"): `dialog.sheet`, left for "Меню", `data-side="right"` for "Уроки модуля";
  named by `.sheet-title`, which repeats the button's text; the first link takes focus on open; Esc, "Закрыть"
  or the scrim close it onto its button; a press of a link closes it at the press. "Уроки модуля" holds the
  module line and the list, not "Далее" (it is next to the button that opened the Sheet).
- Module and course lines ("Module and course lines", E5): `.course-line` is the course figure: `p` (`text-sm`,
  `foreground`) labelling the course bar (`role="progressbar"`, `aria-labelledby` the `p`, `aria-valuemin="0"`,
  `aria-valuemax` M, `aria-valuenow` N, `aria-valuetext` "N из M"); first run "Пока нет пройденных уроков" with
  the bar at 0; "Платформа пока не проверяет ни один урок курса" and "В курсе пока нет готовых уроков" as one
  muted `p` with no bar; "Прогресс недоступен" as `p.icon-note` with the `info` icon. `.module-line` is muted
  `text-sm`: `p` "N из M уроков", the `aria-hidden` bar (`space-1-5` tall), then the module row caption `p` when it
  applies; the caption alone for a module with no counted lesson; "Уроки модуля готовятся" alone (program only).
- Lesson line (course page F33.2, dashboard program F32.2): `a.item.lesson-line` in an `.item-group`: the lesson
  status icon, `.item-content` (`.item-title` "NN. Title", `.item-description` "около N мин"), `.item-actions` with
  the Badge "Следующий урок" on the next lesson and `.lesson-status` holding the status label; an `.item-note`
  ("Сначала пройдите: ...") after the link in the same `li` starts under the title.
- my-courses table (F31): `.table-container > table.table`, `th scope="col"` "Курс" and "Прогресс"; a row holds
  the course name as a link and a `.course-line` (at least 9rem wide, so the bar keeps a readable length); a course
  that cannot be read: the name as plain text, no link, and one muted `p` "Не удалось загрузить курс", `text-sm`, no
  bar (F31 error states).
- "Задание" on the quiz step (A525-17): `div.task-block` (no landmark), after the step header and before the
  quiz's own heading (the quiz check title `h2`), so the question headings do not nest under the task:

  ```html
  <div class="task-block">
    <h2><button class="button collapsible-trigger" type="button" data-variant="ghost" data-size="sm" data-collapsible
      aria-expanded="true" aria-controls="task-body">Задание</button></h2>
    <div class="prose task-block-body" id="task-body"><!-- task.md without its first heading --></div>
  </div>
  ```

  A bordered block (`radius-xl`, no fill, so inline code and code blocks keep their `muted` surface), padding
  `space-3` / `space-6` (`space-4` sides below 30rem). The trigger is the block's title (`text-lg` 600). task.md's
  first heading ("# Задание: ...") is not rendered: the button already says "Задание" and the step h1 names the
  lesson, so the name "Задание" shows once. Its other headings render one level under the block's `h2` (`##`
  as `h3`, `###` as `h4`), all at `text-base` 600. Folded, the block keeps its heading row; it returns as the
  learner left it when question 1 is shown again (page script).
- The idle warning and the idle stop line (F36 time limits, E2): the page-status container of `.notifications`.
  The warning as before (default Alert, `info` icon, "Продолжить работу" default sm). On the theory and quiz steps
  the stop replaces the container's content: a default Alert with the `muted` (dotted ring) icon, the environment
  status bar's icon for "Окружение остановлено", the title "Окружение остановлено. Файлы в рабочей папке
  сохранены." and `.alert-actions` holding `a.button` "Открыть практику", secondary sm (as every in-Alert action but
  the warning's time-critical "Продолжить работу"). No new class. The page sets the text first, then moves focus
  to the link when focus was in the warning; the line leaves with the page and a new warning replaces it.

### Exam screen (#517)

`design/flows/quiz.md` "Views and navigation (#517)" and "Review list (#517)". The look follows the plan's
"Visual bar": the question is the hero on a Card-like surface, options are cards, a header strip with progress
and the clock, a footer bar with the actions, a compact navigator. `.quiz` is a query container (`quiz`), so
the cards tighten in a narrow pane at any window width. Markup contracts (ids are the page's; FLAG is the
inline SVG below):

From #525 the exam screen is the exam mode of the quiz step (a quiz of more than 12 questions, A525-6): unchanged
except the renames of A525-7 ("Назад" to "Предыдущий вопрос", "Далее" to "Следующий вопрос", "К вопросу 1" to
"Пройти заново", now in the result block) and the navigator, which stacks under the question at every width.

```html
<!-- Body: one column; the navigator follows .quiz-main (the #517 rail layout is retired) -->
<div class="quiz">
  <div class="quiz-intro">...</div>
  <div class="quiz-body">
    <div class="quiz-main"><!-- the strip first, then the question card / summary / result / review --></div>
    <div class="quiz-nav">...</div>
  </div>
</div>

<!-- Loading: in place of the strip and the question card (inside .quiz-main) -->
<div class="quiz-skeleton" aria-hidden="true">
  <div class="quiz-skeleton-strip"><span class="skeleton" data-shape="label"></span><span class="skeleton" data-shape="bar"></span></div>
  <div class="question-card">
    <div class="quiz-skeleton-lines"><span class="skeleton" data-shape="eyebrow"></span><span class="skeleton" data-shape="prompt"></span><span class="skeleton" data-shape="prompt"></span></div>
    <div class="quiz-skeleton-lines"><span class="skeleton" data-shape="option"></span> <!-- x4 --></div>
    <div class="quiz-footer"><span class="skeleton" data-shape="button"></span><span class="skeleton" data-shape="button"></span></div>
  </div>
</div>

<!-- Header strip: the first child of .quiz-main; data-sticky="true" makes it a sticky bar -->
<div class="quiz-progress" data-sticky="true">
  <p class="quiz-progress-label">Отвечено 12 из 35</p>
  <p class="quiz-clock">Осталось <span class="quiz-clock-time">42:13</span></p>   <!-- only with a limit -->
  <div class="progress" aria-hidden="true" style="--progress-value: 34.29%"><span class="progress-indicator"></span></div>
</div>
<!-- Clock, warning (5 minutes) and over -->
<p class="quiz-clock" data-tone="warning"><span class="status-icon" data-status="warning" aria-hidden="true"></span>Осталось <span class="quiz-clock-time">04:51</span></p>
<div class="quiz-clock-group">
  <p class="quiz-clock" data-tone="warning"><span class="status-icon" data-status="warning" aria-hidden="true"></span>Время вышло: <span class="quiz-clock-time">+03:12</span></p>
  <p class="quiz-clock-note">Ответы ещё можно отправить.</p>
</div>

<!-- Question view -->
<div class="question-card">
  <div class="question">
    <h3 id="q13-heading" tabindex="-1">Вопрос 13 из 35</h3>
    <div class="prose" id="q13-prompt">...</div>
    <div class="choice-group" role="radiogroup" aria-labelledby="q13-heading" aria-describedby="q13-prompt">
      <label class="choice"><input class="radio" type="radio" name="q13" id="q13-a"><span class="choice-text">...</span></label>
    </div>
  </div>
  <div class="quiz-footer">
    <button class="toggle" type="button" data-variant="outline" aria-pressed="false">FLAG Отметить вопрос</button>
    <div class="quiz-footer-nav">
      <button class="button" type="button" data-variant="secondary">Предыдущий вопрос</button>
      <button class="button" type="button">Следующий вопрос</button>
    </div>
  </div>
</div>

<!-- Navigator: one Tab stop, tabindex="0" on the shown question's button ("К отправке" in the summary) -->
<div class="quiz-nav">
  <div class="quiz-nav-head"><p class="quiz-nav-title" id="quiz-nav-title">Вопросы</p></div>
  <div class="quiz-nav-grid" role="group" aria-labelledby="quiz-nav-title">
    <button class="quiz-nav-item" type="button" data-answered="true" aria-label="Вопрос 1, отвечен" tabindex="-1">1</button>
    <button class="quiz-nav-item" type="button" aria-label="Вопрос 5, без ответа" tabindex="-1">5</button>
    <button class="quiz-nav-item" type="button" data-answered="true" aria-current="step" aria-label="Вопрос 13, отвечен, отмечен" tabindex="0">13<span class="quiz-nav-flag" aria-hidden="true">FLAG</span></button>
    <button class="button" type="button" data-variant="outline" data-size="sm" tabindex="-1">К отправке</button>
    <!-- summary view shown: <button class="button" ... aria-current="step" tabindex="0">К отправке</button> -->
  </div>
  <ul class="quiz-nav-legend" role="list" aria-hidden="true">
    <li><span class="quiz-nav-swatch" data-answered="true"></span>Отвечен</li>
    <li><span class="quiz-nav-swatch"></span>Без ответа</li>
    <li><span class="quiz-nav-flag">FLAG</span>Отмечен</li>
  </ul>
</div>

<!-- Result score, domain breakdown, review switch, review option -->
<div class="quiz-score">
  <p class="quiz-score-line">Верно 31 из 35. <span class="quiz-score-need">Нужно 27.</span></p>
  <div class="score-bar" data-outcome="passed" aria-hidden="true" style="--progress-value: 88.57%; --mark-value: 77.14%">
    <div class="progress"><span class="progress-indicator"></span></div>
    <span class="score-bar-mark"><span class="score-bar-mark-label">27</span></span>
  </div>
</div>
<h3>По доменам</h3>
<ul class="domain-bars" role="list">
  <li class="domain-bar"><span class="domain-bar-text"><span>Messages API Mechanics<span class="sr-only-inline">:</span></span> <span class="domain-bar-value">верно 6 из 7</span></span>
    <div class="progress" aria-hidden="true" style="--progress-value: 85.71%"><span class="progress-indicator"></span></div></li>
  <li class="domain-bar" data-tone="warning">...</li>   <!-- X / Y below K / Q -->
</ul>
<div class="toggle-group" role="group" aria-label="Показать">
  <button class="toggle" type="button" role="radio" aria-checked="true" tabindex="0">Неверные: 4</button>
  <button class="toggle" type="button" role="radio" aria-checked="false" tabindex="-1">Все вопросы: 35</button>
</div>
<li class="review-option" data-verdict="correct">...</li>   <!-- "wrong": a chosen option that is not correct -->

<!-- Pre-send summary, on the question card surface -->
<section class="question-card" aria-labelledby="quiz-summary-heading">
  <div class="quiz-summary-head"><h3 id="quiz-summary-heading" tabindex="-1">Перед отправкой</h3><button class="button" type="button" data-variant="secondary" data-size="sm">Предыдущий вопрос</button></div>
  <div class="alert" data-variant="destructive" ...><ul class="alert-links" role="list"><li><button class="button" type="button" data-variant="link">Вопрос 5 из 35: выберите ответ</button></li></ul></div>
  <div class="quiz-summary">...</div>
  <div class="quiz-summary-send"><!-- send error Alert, then the send button --></div>
</section>
```

FLAG, lucide `flag` verbatim (24 viewBox, `stroke-width="2"`); the Toggle fills it when pressed, the badge
always:

```html
<svg class="icon icon-flag" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/></svg>
```

- Header strip `.quiz-progress`: a two-column grid, the label (`text-sm` 500, tabular) left, the clock right,
  the Progress across both on the second row, `space-2` / `space-4` gaps. Without a limit the clock is not
  rendered. Items align to the top and the label is one pill (`--control-height-sm`) tall with its text centred,
  so with the over note under the clock the label stays level with the pill. In a quiz under 30rem the over
  clock group goes under the label, left-aligned (moved from the lesson page into `proto.css`).
  `data-sticky="true"`: `position: sticky` at `--quiz-sticky-top`, which counts from the scroll container's
  padding edge: 0 by default; a scroll area with top padding sets minus that padding (`.pane > .scroll-area`
  -space-4, the lesson scroll area -space-6 below 1024px and -space-8 from 1024px), so the stuck strip sits flush at the
  scrollport top and no band of content shows above it; a page that scrolls under a fixed bar sets the bar's
  height. `z-index` 10, opaque `background`, `space-3` padding above and below and a
  1px `border` rule under it, so the question scrolls under it cleanly in both themes. While a visible strip is
  there (`:not([hidden])`, so review states with the strip hidden get no clearance), the rest of `.quiz-main`
  keeps `scroll-margin-top` of `max(0, --quiz-sticky-top)` plus 6rem (9.5rem in a quiz under 30rem), so a focused
  or linked target is never hidden under the strip (WCAG 2.4.11). Scroll margins count from the scrollport top,
  where the strip sits, so a page needs no `scroll-padding-top` for it.
- `.quiz-clock`: a `p`, plain text, not live, never `role="timer"` (unlike `.timer`, which is muted elapsed time
  beside a live container). A pill: `--control-height-sm` tall, `border` edge, `foreground` words, the digits in
  `.quiz-clock-time` (600), `tabular-nums`. `data-tone="warning"` (5 minutes left, and over): `warning` edge,
  a 10 % `warning` tint, the warning `.status-icon` first; `foreground` on the tint 17.078:1 / 16.934:1. Over:
  "Время вышло: +MM:SS" in the same look, then `.quiz-clock-note` in a `.quiz-clock-group` (right-aligned
  column).
- `.question-card`: `card` surface, `border`, `radius-xl`, `shadow-sm`, padding `space-6`; holds one `.question`
  and, in the question view, the `.quiz-footer`. Inside it the question h3 is the eyebrow (`text-sm` 500
  `muted-foreground`; a verdict in it stays `foreground`), the first `.prose` (the prompt) is `text-lg`, the
  options start `space-2` lower. The review uses one `.question-card` per question (no footer).
- `.quiz-footer`: a `border` rule, then "Отметить вопрос" (first in DOM and on the left) and `.quiz-footer-nav`
  ("Предыдущий вопрос" secondary, "Следующий вопрос" / "К отправке" default) on the right; in a narrow panel the
  toggle takes the first row and the two buttons share the second row at equal width, or stack full width when the
  pair does not fit one row (320px).
- Toggle (shadcn `Toggle`, outline): `--control-height`, `radius-md`, `text-sm` 500, `input` border, hover the
  60 % `muted` tint. Departures from the registry `cn-toggle` style: `aria-pressed:bg-muted` alone is 1.090:1 on
  `background`, so pressed adds a 2px `primary` edge (border plus inset shadow) and the filled icon in `warning`
  (5.664:1 / 7.960:1 on `muted`); `focus-visible:ring-ring/50` replaced by the global ring; `shadow-xs` removed
  (Elevation). The label never changes (flow "Flag").
- ToggleGroup (shadcn `ToggleGroup type="single"`, spacing 0): a `muted` track (`radius-lg`, padding `space-1`),
  items `--control-height-sm`, `muted-foreground`; the selected item (`aria-checked="true"`) is the default
  Tabs pill (`background`, 1px `muted-foreground` border, `shadow-sm`; 4.816:1 / 5.857:1 on `muted`). Radix
  renders single items as `role="radio"` with `aria-checked` and `data-state`; the prototypes leave
  `data-state` out because `proto.js` reads it as the prototype state list.
- Navigator `.quiz-nav`: a `card` block (`radius-xl`, padding `space-5`, `space-4` narrow): the title, the
  `.quiz-nav-grid` group (`space-3` gaps), then the legend. `.quiz-nav-item`: a `--control-height` square,
  `radius-md`, `text-sm` 500 tabular. Unanswered: `input` edge on `background` (3.641:1 / 3.266:1 against the
  `card` around it). Answered (`data-answered="true"`): `primary` fill, `primary-foreground` number. Current
  (`aria-current="step"`): a 2px `foreground` ring 2px outside (19.798:1 / 17.176:1 on `card`), weight 600.
  Flagged: `.quiz-nav-flag` at the top right corner, a `warning` disc (6.175:1 / 9.429:1 on `card`) with the
  filled flag in `warning-foreground`, cut out by a 2px `card` ring; independent of answered. Locked while
  sending: `aria-disabled="true"`, cursor `not-allowed`. The legend draws each state with the same parts and
  is `aria-hidden`, since each button name says it.
- `.quiz-score`: `.quiz-score-line` (`text-2xl` 600) over `.score-bar`: the Progress at `space-3`, the pass-mark
  at `--mark-value` (K / Q): a 2px `foreground` stroke on a 2px `background` halo, so it reads on the fill and on
  the track in both themes, with K under it in `text-xs` `muted-foreground`. `data-outcome="passed"` fills it
  `success` (the halo on it: 5.640:1 / 9.503:1); a failed score fills it `muted-foreground` (4.816:1 / 5.857:1 on
  the track), so it neither repeats the `primary` strip above it nor reads as a pass. "Нужно K." sits in
  `span.quiz-score-need` (`nowrap`), so the line breaks only before it.
- `.domain-bars`: rows `space-4` apart; `.domain-bar-text` puts the title left and `.domain-bar-value` right
  (`muted-foreground`, tabular) in one text run, then an `aria-hidden` Progress `space-1-5` tall (thinner than the
  score bar: detail under the score). The colon after the title is in `span.sr-only-inline` inside the title span,
  so the read text stays "<title>: верно X из Y" and no colon is drawn. A domain whose share X / Y is below the pass
  share K / Q takes `data-tone="warning"` on the `li` and fills `warning`; the others fill `primary`. The numbers
  stay the cue; the colour points at the weak domain.
- Navigator placement (#525): `.quiz-body` and `.quiz-main` are plain `space-6` columns and the `.quiz-nav` follows
  the question card at every width (A525-6, D10). The #517 rail layout (`.quiz[data-layout="rail"]`, `.quiz-rail`,
  `--quiz-rail-width`, `--quiz-main-max`, `--lesson-column-max`) is retired: the right column of a step page is the
  step rail. DOM order stays question first, navigator second.
- Loading `.quiz-skeleton`: `aria-hidden`, in place of the strip and the question card: a label (30 %) and a
  `space-2` bar, then a `.question-card` with the eyebrow (25 %), two `text-lg` prompt lines (the second 70 %),
  four option-card blocks (`space-4` padding twice plus one `text-base` line, `radius-lg`, `space-3` apart) and the
  `.quiz-footer` with two `--control-height` blocks. The quiz load status container keeps the words.
- Review options: the option card frame on `li.review-option`. `data-verdict="correct"` (the option marked
  "Верный ответ"): 2px `success` edge (5.640:1 / 9.503:1 on `background`) and a 6 % tint; `data-verdict="wrong"`
  (chosen, not correct): 2px `destructive` edge and a 6 % tint. The words and icons of the marks stay the cue;
  `foreground` on the tints 18.254:1 / 17.958:1 (success), 18.211:1 / 18.136:1 (destructive).
- Pre-send summary lists: `.quiz-summary` (an `h4` `text-sm` 600 "Без ответа: U" / "Отмечены: F", then
  `ul.quiz-summary-list` `role="list"`, entries as link Buttons "Вопрос I из Q", wrapping, `space-1` / `space-4`).
  The summary view (moved from the lesson page's `<style>`): `.quiz-summary-head` puts the `h3` (`text-lg`) and
  "Предыдущий вопрос" on one wrapping row (`space-2` / `space-4`); `.quiz-summary-send` is a start-aligned column
  `space-3` apart; a shown send error Alert stretches it while its button keeps its own width. From #525 the
  summary has no `.quiz-summary-retry`: the line "Измените ответы перед новой отправкой: те же ответы потратят
  ещё одну попытку." and "Пройти заново" are in the result block in both modes (A525-7, E8; "Ordinary mode"
  below), "Пройти заново" the default Button while shown and "Отправить ответы" secondary meanwhile. In the navigator "К отправке" takes `aria-current="step"` and `tabindex="0"` while the
  summary is shown and draws the current square's ring (2px `foreground` 2px outside, weight 600).
- Reading view: `.tabs-list[data-variant="line"]` for "Разделы урока" (shadcn line variant: no track, a 1px
  `border` rule, a 2px `foreground` bar under the selected trigger, triggers `space-6` apart and `space-6` above
  the panel); `.lesson-header` items `space-3` apart, `space-6` below it; the lesson pane scroll area pads
  `space-6` at the top, `space-4` at the sides below 1024px and `space-8` on every side from 1024px; prose list items `space-2` apart.

### Ordinary mode of the quiz step (#525)

`frame-and-steps.md` A525-6 and A525-7: a quiz of at most 12 questions, one question per screen, the exam
screen's card and footer without the exam's tools (no strip, no navigator, no flag, no pre-send summary, no
clock).

```html
<div class="question-card">
  <div class="question" data-anchor-block>
    <div class="question-progress">
      <h3 id="q-heading" tabindex="-1">Вопрос 2 из 6</h3>
      <div class="progress" data-size="thin" aria-hidden="true" style="--progress-value: 33.33%"><span class="progress-indicator"></span></div>
    </div>
    <div class="prose" id="q-prompt">...</div>
    <div class="choice-group" role="radiogroup" aria-labelledby="q-heading" aria-describedby="q-prompt">...</div>
  </div>
  <div class="quiz-footer">
    <div class="quiz-footer-nav">
      <button class="button" type="button" data-variant="secondary">Предыдущий вопрос</button> <!-- not on question 1 -->
      <button class="button" type="button">Следующий вопрос</button>                            <!-- "Отправить ответы" on question Q -->
    </div>
  </div>
</div>
```

- `.question-progress`: the heading "Вопрос I из Q" (`text-sm` 600, tabular figures, `tabindex="-1"`: "Следующий
  вопрос" and "Предыдущий вопрос" move focus to it) above the thin bar, `space-2` apart. The thin bar
  (`.progress[data-size="thin"]`) is `space-1` tall with no border on the `muted` track and the `primary`
  indicator; it is `aria-hidden`, because the heading says both numbers. It is the accent's progress use on the
  quiz step; the default Button is its primary-action use.
- The footer holds `.quiz-footer-nav` only: "Предыдущий вопрос" secondary, then the one default Button
  ("Следующий вопрос", or "Отправить ответы" on question Q). On question 1 "Предыдущий вопрос" is not rendered.
- Result block (both modes, A525-7, E8): after a failed send that does not close the quiz the failed Alert
  (`role="group"`, `tabindex="-1"`, the focus target) shows above the card with the retry line "Измените ответы
  перед новой отправкой: те же ответы потратят ещё одну попытку." as a second `.alert-description` (in its
  `aria-describedby`) and `.alert-actions` holding "Пройти заново", the default Button: it shows question 1
  with the answers kept. While it shows, "Отправить ответы" on question Q is secondary, so one default Button
  is in view. Markup: gallery "Composition: quiz result block" and "Composition: ordinary quiz, question view".

### Scrollable code

The one statement of the rule for a code block that is wider than its box (WCAG 2.1.1, #136; #70 had it
for the quiz prompt only). The flows point here: `design/flows/lesson-environment.md` "Code blocks that
scroll" and `design/flows/quiz.md` "Question block".

- Applies to every `.code-block` `pre`: in lesson prose (Теория and Задание) with a header holding
  "Копировать"; in a quiz prompt and a quiz explanation without one.
- The block keeps its lines and scrolls sideways inside itself; the page never scrolls sideways.
- Only while `scrollWidth > clientWidth` the `pre` has `tabindex="0"`, `role="group"` and `aria-label` with
  its name; otherwise none of them, because a block that fits has nothing to scroll. A focused `pre` that
  stops overflowing keeps them until it loses focus, so focus never falls to `body`.
- Names (`design/flows/ia.md` page copy): "Блок кода" (Теория, Задание, quiz explanations), "Код к вопросу"
  (quiz prompt). Several blocks may share the name.
- The attributes are not redundant in any browser; do not remove them. The reasons (role, name, Safari):
  `design/flows/lesson-environment.md` "Code blocks that scroll".
- Focus ring: on the `pre`, inset (`outline-offset: calc(var(--focus-offset) * -1)`), so it stays inside
  the block and never crosses the header's bottom border. The `pre`'s corners take the block's inner radius
  where they meet the block's corners and are square under the header ("Radius"). Contrast: on `muted`
  ("Focus ring").
- Over a classic (non-overlay) scrollbar the ring's bottom edge is drawn on top of the track (measured
  2026-12-01 in headless Chromium 156 with classic scrollbars, Playwright 1.64 with `--hide-scrollbars`
  dropped and `--disable-features=OverlayScrollbar,OverlayScrollbars`: `components.html` "Composition:
  prose" and the quiz demo in both columns at 320 and 1280 px, the lesson's `#code-ollama` and quiz prompt
  at 320 px, light and dark). The track follows the theme ("Dark-mode rules", "UA colour scheme"): light
  track `#fafafa`, thumb `#c1c1c1`; dark track `#2b2b2b` to `#2c2c2c`, thumb `#6b6b6b`. The thumb ends
  1px above the ring, so the ring's inner side borders the track along the whole edge: light 4.543:1,
  dark 5.405:1 to 5.480:1; against the thumb one pixel further, light 2.634:1, dark 2.063:1. Outer side,
  on the block's border: light 3.764:1 (`#e5e5e5`), dark 4.270:1 (`#3c3c3c`). So every segment keeps 3:1
  against both its neighbours (track and border) in both themes. The other three sides keep 4.349:1 /
  5.857:1 on `muted`. WebKit (Playwright's WebKit 27.2) draws overlay scrollbars there, so no track lies
  under the ring; its knob does not show in headless screenshots and is not measured.
- Decided on load, on showing again and on every width change: in the prototype by proto.js ("Scrollable
  code (proto.js)" below), in the app by FU17 (`design/flows/ia.md`).

## proto.js API

All behaviour is delegated on `document`; no per-page script is needed.

- **Theme.** `<button data-theme-toggle aria-pressed="false">` toggles `.dark` on `<html>` and sets
  `aria-pressed` on every theme toggle of the page to match (the header's "Тёмное оформление"). `<html
  data-theme-fixed>` (the gallery) disables the automatic theme; there each toggle starts pressed inside the dark
  column and a press flips only its own `aria-pressed`, so both columns keep their theme.
- **States.** Any element with `data-state="<name> [<name>...]"` is shown only in those states. The
  state comes from `#state-<name>` in the URL, else `<html data-default-state="<name>">`, else the first
  name found. `<html data-active-state>` holds the current one. Any other hash (`#main`, `#sec-axes`,
  `#<moduleId>`, e.g. `#introduction`) is an anchor, not a state: the state shown stays. `data-state-label="..."` on any element of
  a state names it in `<nav class="proto-chrome" data-state-index>`, which proto.js fills with
  `#state-` links. Do not put `data-state` on `.pane` elements (the one-pane switch owns their
  `hidden`); put it on their children.
- **Live containers (R2).** Put each container in the page once, empty, with `data-live-key="<key>"`,
  its `role` and an explicit `aria-live` matching it (`polite` with `role="status"`, `assertive` with
  `role="alert"`), because a modal menu or dialog's `hideOthers` spares only `[aria-live]` nodes (`ia.md`
  R2); content placed in it carries no live role of its own (an Alert there has no `role`). Its content per state comes from `<template data-live-source="<key>"
  data-state="<names>">`; the container is never removed, only its children are replaced. Initial content:
  a container may hold children with `data-state` in the page markup (the nothing-to-run states of the check
  status line, A69-6); on the first render the children whose `data-state` lists the loaded state stay and no
  template is applied, so the text is there before any script runs and is not announced; the other children
  are removed. Every later state takes the container's content from its templates, so such a state also needs
  a template for arrival by a transition. Notifications
  wrapper: `<div class="notifications" data-notifications data-region>` holding `<h2 class="sr-only"
  id="..." data-notifications-heading>Уведомления</h2>` and its containers (F2.1 `page-alert`, F10.1
  `page-status`, and on a lesson with a quiz the quiz notice's, in that order); proto.js gives it
  `role="region"` and `aria-labelledby` only while a container has content.
- **Status-text gap (check status line only).** Every content change of the container
  `data-live-key="check-status"` goes through one queue (`PROTO_STATUS_TEXT_GAP_MS` = 150, the prototype's
  value of `CHECK_STATUS_TEXT_GAP_MS`, `checks.md` "Live regions"): two consecutive texts, the empty one of a
  re-set included, are at least the gap apart, and the gap also counts from the last dialog close, so a text
  due to a dialog button or to a state change that closes a dialog lands after the modal has gone and focus has
  moved (B6, B23). A text due sooner waits; only the newest waiting text is set. A text equal to the one shown
  sets nothing (B11) and drops a text still waiting (a waiting text that came back to the shown one), except a
  `window.proto.setState` to another state while nothing waits, which stands for B9: the container is
  emptied, then the text is set again a gap later.
  Controls follow the state at once; only this text waits. Other containers and pages keep the immediate
  replacement. `window.proto.statusTextGapMs` is the gap's value, for a page script that writes its own
  container after this line (the lesson's history status container, "Attempt row" above, and the quiz load
  status container, "Quiz panel" above).
- **State-driven openings.** `data-open-in-states="<names>"` on a menu trigger, a `<dialog>`, a tooltip
  trigger or a collapsible trigger opens it in those states; `data-select-in-states="<names>"` on a tab
  (or a one-pane switch tab) selects it. Focus is not moved. Tab selection follows decision A17:
  `data-select-in-states` applies on a hash load, a typed `#state-`, Back and `window.proto.setState`;
  a `data-goto-state` transition keeps the selected tab of every tab list while the new state still shows
  that tab (the tab has no `data-state`, or lists the state), so a simulated action never switches the
  learner's tab. A tab the new state hides gives way to its list's `data-select-in-states` tab for that
  state, else to the list's first shown tab. Only a control that names a tab switches it:
  `data-select-tab="<tab id>"` on a `data-goto-state` or `data-show-pane` control ("Открыть результаты"
  -> Проверки).
- **In-page anchors.** Any `a[href="#<id>"]` that is not `#state-` (the skip link, the lesson's
  "Содержание", catalog module links) moves focus to its target and scrolls it to the top, without
  changing the URL, so a reload keeps the `#state-` hash. The focus lands on the target when it is
  focusable or has `tabindex`, else on its first `h1`-`h4` with `tabindex="-1"` (a `section` whose
  heading is the landing point), else on the target made `tabindex="-1"`. A target inside a
  `[data-anchor-block]` (the quiz question block) scrolls that block's top into view instead, then the target
  if it is still out of view, so an error summary link shows the question's heading above the focused option;
  focusing selects nothing. Arrival with an anchor hash
  (`catalog#<moduleId>`, e.g. `catalog#introduction`, from the dashboard) does the same once the page has loaded (after `load`, one
  task later, so the browser's own fragment navigation cannot leave focus on `body`); a typed or
  history-restored anchor hash does it on the history move ("History moves" below). No page script is
  needed; a missing or hidden target leaves the link to the browser.
- **Tabs.** `role="tablist"` / `role="tab"` with `aria-controls` and `aria-selected`, panels
  `role="tabpanel"`; roving tabindex, arrows, Home, End.
- **Lesson layout.** `<main class="lesson-layout" data-active-pane="lesson">` with children in DOM order
  `.pane[data-pane="lesson"]`, `.check-bar`, `.resizable-handle`, `.pane[data-pane="environment"]`.
  Below 1024px proto.js adds `.is-one-pane` and hides the inactive pane; `data-environment="none"` gives
  the full-width lesson (M0, no `workspace`): `proto.css` does not draw the environment pane and the
  split handle (`display: none`, so no Tab or `F6` stop), the markup stays; `data-force-layout="one-pane|two-pane"` is for the gallery.
  The environment pane scrolls as a whole (`overflow-y: auto`) and its tabs keep the environment frames' 12rem
  minimum, so in a cell shorter than its content (one-pane mode at 375x667 or 320x500) it scrolls and
  never paints over the check bar row. Verified over http with `elementFromPoint` at the centre of every
  focused, rendered "Проверить" in all 44 lesson states, both panes shown in one-pane mode: 0 covered at
  375x667, 320x500, 320x200 and 1280x800 (27 covered at 375x667 with the pane's overflow forced back to
  visible).
  One-pane switch: a `.pane-switch` at the top of each pane with `<div class="tabs-list" role="tablist"
  data-pane-switch>` and tabs `data-show-pane="lesson|environment"` (no `aria-controls`). Any control
  with `data-show-pane="<pane>"` switches the area first, then selects the tab named by
  `data-select-tab="<tab id>"` and focuses `data-focus="<selector>"` ("К окружению", "Открыть
  результаты").
- **Simulated outcome ("go to state and focus").** The one API for a control that fakes its result
  ("Повторить", "Проверить", "Продолжить работу", "Запустить снова", a menu item, a dialog button):
  `data-goto-state="<name>"` plus `data-focus="<selector>"`. On click proto.js pushes `#state-<name>` as a
  new history entry (`proto.js:844`; Back returns to the previous state as a history move, "History
  moves" below), shows the state, then
  focuses `data-focus` (a target that cannot take focus gets `tabindex="-1"`). It runs after the menu or
  dialog has closed, and a dialog does not return focus to its opener over it. `aria-disabled` controls
  do nothing (R1). `data-goto-focus` and `data-focus-after` are not read by proto.js: pages use
  `data-focus` and drop their own `[data-goto-state]` click handlers.
- **State hook.** Every state change (hash, Back, `setState`, `data-goto-state`) dispatches
  `proto:statechange` on `document` with `event.detail.state`, before `data-focus` is applied. A page's
  per-state setup (the lesson page's `data-environment`, shown pane, split value) listens to it instead
  of its own `hashchange` / `popstate` / click handlers, so the focus target is rendered when it moves.
- **Split handle.** `<div class="resizable-handle" role="separator" tabindex="0" aria-orientation="vertical"
  aria-label="Граница панелей" aria-valuemin="25" aria-valuemax="75" aria-valuenow="50"
  data-presets="50 35 65">`; a press that moves less than 4px cycles the presets, a longer one drags;
  Left/Right 5 %, Home/End to min/max, Enter cycles. After a free drag the next click goes to the first
  preset (50 %). It sets `--split-left` on the layout.
- **Region cycle (R3).** Mark every region root `data-region` in `F6` order (top bar `header`,
  notifications wrapper, the two panes, the check bar; on other pages `main`). `F6` / Shift+`F6` and
  Ctrl+Shift+. / Ctrl+Shift+, (`KeyboardEvent.code` `Period` / `Comma`) are caught in the capture phase;
  focus goes to the next region's first focusable element; a hidden pane is shown first; the
  notifications wrapper counts only while it is a region; from the split handle (no region) the next
  region in DOM order is taken. Disabled while a dialog is open.
- **DropdownMenu.** Trigger `data-menu-trigger aria-haspopup="menu" aria-expanded="false"
  aria-controls="<menu id>"`; menu `.dropdown-menu role="menu"` (a label: the group pattern in the
  inventory); items `role="menuitem"` or
  `role="menuitemcheckbox" aria-checked`; an item with `data-dialog-open="<id>"` opens that dialog and
  returns focus to the trigger on close.
- **Sheet (#525).** `<dialog class="sheet" id aria-labelledby="<title id>">` (`data-side="right"` for the right
  side); its trigger carries `data-dialog-open="<id>"`, `aria-haspopup="dialog"`, `aria-expanded="false"` and
  `aria-controls="<id>"`. It opens modal as an AlertDialog does (initial focus on `[autofocus]`, else the first
  focusable element, which is the first link: the close button is last in DOM); the trigger's `aria-expanded`
  turns `true` while it is open and back to `false` on close; Esc, `data-dialog-close` ("Закрыть") and a press on
  the scrim (a click on the `dialog` element outside its box) close it, and focus returns to the trigger. A press
  of any link inside it closes it at the press and the link proceeds (`frame-and-steps.md` "The two Sheets"); in
  the app the link's navigation closes it. F6 is off while it is open (the region cycle is off under any dialog).
- **AlertDialog.** `<dialog class="alert-dialog" role="alertdialog" id>`; open with
  `data-dialog-open="<id>"`, close with `data-dialog-close`; initial focus on `[autofocus]`. On close focus
  returns to the opener while it is rendered; else, when focus was left on nothing, it goes to the first
  rendered match of the dialog's own `data-focus-fallback="<selector>"`. A dialog opened by
  `data-open-in-states` has no opener and sits outside the region it returns to, so it needs that attribute
  (the budget confirmation: the shown "Проверить" variant) for Esc, "Отмена" and a state change that closes
  it.
- **Background focus repair.** A state change the learner did not activate here (`window.proto.setState`, a
  hash, Back or Forward) that leaves focus on nothing (`body`, or a hidden or removed element) moves it to the
  first rendered match of `data-focus-fallback="<selector>"` on the nearest ancestor of the element that had
  focus (the check bar: the shown "Проверить" variant; `.check-row-panel`: its row button; a dialog: its own
  attribute), else the next ancestor's, else `main`. A dialog's opener, while rendered, wins over the
  fallback. Focus a page moved itself in `proto:statechange`, or focus still on a rendered control, stays.
  `data-goto-state` does not repair: its `data-focus` names the target (A69-19, `ia.md` R2).
- **History moves.** Back, Forward and a typed hash are handled on `popstate` and on `hashchange`
  (`proto.js:1058-1086`): Back or Forward between two entries whose query differs as well as the hash (the
  lesson writes `?tab=` with `replaceState`) fires `popstate` and no `hashchange`. A move that fires both is
  handled once, by `popstate`, which comes first: the following `hashchange` is skipped when the hash and
  `history.state.protoEntry` are still the ones `popstate` saw. A `#state-` hash or no hash shows that
  state (focus return below, else the background focus repair); any other hash is an in-page anchor and
  leaves the state as it is.
- **Back focus.** `data-goto-state` remembers, for the history entry it leaves, the control that was
  activated (`proto.js:325-347`, `:843`); Back (or Forward) to that entry focuses it while it is rendered,
  else the background focus repair applies (`proto.js:250-252`). A remembered control inside a dialog is
  not the target: the dialog's initial control is (`[autofocus]`, else its first focusable). A remembered
  control that is no longer in the document (a clone of a live container's template, as "Открыть квиз" in
  the quiz notice, which the next state change replaced) is found again by its `id`, so the template the
  returned-to state renders repeats that `id` (the quiz notice's templates all use `open-quiz`); a control
  without an `id` gets the background focus repair (`proto.js:255-268`). Prototype only: the app pushes
  no history entry per action. Entries are marked in `history.state.protoEntry`; a page that calls
  `history.replaceState` passes `history.state` on to keep it, or Back focus loses the entry.
- **Collapsible.** `data-collapsible aria-expanded aria-controls`, optional `data-label-collapsed` /
  `data-label-expanded` (text goes into `[data-collapsible-label]` or the button).
- **Tooltip.** Wrap in `.tooltip-anchor`; trigger `data-tooltip="<tip id>" aria-describedby="<tip id>"`;
  `<span class="tooltip" role="tooltip" id>`; the anchor may itself be the trigger. Hover and keyboard
  focus (`:focus-visible`) open it, it stays while hovered, a press on the trigger closes it, Esc closes; leaving the anchor with the pointer
  closes it unless the trigger has keyboard focus (a click's focus does not pin it). A transparent
  `.tooltip::before` bridge covers the `space-2` gap on the tip's side, so the pointer can travel from the
  trigger onto the tip without the tip closing (WCAG 1.4.13; traced on the split handle).
- **R1.** Any click on `[aria-disabled="true"]` is swallowed in the capture phase. For a radio or checkbox
  inside `[aria-disabled="true"]` (itself or its group: the quiz answers while sending) Space and the arrow
  keys are cancelled too, in the capture phase: the click capture alone keeps the checked state (a
  cancelled click restores it), but an arrow key would still move focus to an unchecked radio; with the keys
  cancelled nothing changes and focus stays on the option (Chromium and WebKit, headless; Firefox not run).
- **Scrollable code (proto.js).** `data-scroll-label="<name>"` on a `pre` (every `.code-block` `pre`; the
  rule and the names: "Scrollable code"): while its lines overflow it has `tabindex="0"`, `role="group"` and
  `aria-label="<name>"`, otherwise none of them, decided by a `ResizeObserver` (load, state changes, the
  one-pane switch, the window width); a focused one that stops overflowing keeps them until it loses focus.
  Only elements present at start are observed.
- **Editor frame focus.** `proto.js` sets `data-focus-inside` on an `.editor-frame` on the window's `blur`
  when `document.activeElement` is its `iframe`, and removes it from every editor frame on the window's
  `focus` ("Environment frames"). A state that shows focus inside the editor without a real focus carries
  the attribute in its markup; the next window `focus` removes it.
- **Toggle, ToggleGroup, navigator (#517).** A click on a `.toggle[aria-pressed]` flips `aria-pressed`; a click
  on a `.toggle-group > .toggle` sets `aria-checked="true"` on it and `"false"` on its siblings. In a
  `.toggle-group` and a `.quiz-nav-grid` the arrow keys, Home and End move focus between the direct child
  buttons and move `tabindex="0"` with it (one Tab stop); in a ToggleGroup the move also selects. Page
  scripts own what a navigator button shows (the view and `aria-current`).
- **Copy.** `data-copy="<selector>"` copies that element's text; on denial the label becomes
  `data-copy-denied`.
- **Step title (#525).** On a page with an `h1.step-title`, `<title>` follows the shown one (the app's `<title>`
  equals the step h1; a state may show another h1, as lesson-theory `#state-last-lesson`): set after the first state and
  one frame after every `proto:statechange`. A page opened with `?arrive=step` (a step link) focuses the shown h1
  after load, the step change's arrival move. A primary click (no modifier key, no `target`) on an `a[href]`
  with `?arrive=step` whose URL equals the current one except the hash (the rail's or the "Уроки модуля" Sheet's
  current step, the lesson crumb, pointing at a `#state-` of this page) would only move the fragment, so
  proto.js does the arrival in place: it cancels the navigation, pushes the link's URL as a new history entry
  when it differs from the current one (Back returns through popstate), shows the state the hash names (no hash:
  the default state), sets `<title>`, scrolls the window to the top and focuses the shown `h1.step-title`. From
  inside an open Sheet the click dispatcher closes it first; the Sheet's button gets `aria-expanded="false"` and
  is not the focus return target, so focus ends on the h1. Prototype only: in the app every step is its own
  route, so a step link always arrives. No page script is needed; pages without an `h1.step-title` are
  untouched.
- `window.proto` exposes `setState(name)` (a change the learner did not make here: focus repair and the B9
  re-set above), `showPane(name)`, `syncNotifications()`, `setTheme(isDark)`,
  `focusAnchor(id)` (the in-page anchor behaviour above; returns false when the target is missing or
  hidden), and `statusTextGapMs` (a number, the status-text gap in ms above, for a page script that writes a
  container of its own after the check status line).

## Contrast runs

Pairs the validator does not cover, run with `python3 -I scripts/design_tokens.py pair <fg> <bg>` on the
values of `tokens.css`. Thresholds: status colours as icons 3:1 and as text 4.5:1 (all are used as text
somewhere: field errors, the fail badge, the destructive Alert title, so all are held to 4.5:1); ANSI
colours, `terminal-foreground` on `terminal-ansi-black` and on `terminal-selection`, and
`terminal-cursor-accent` on `terminal-cursor` 4.5:1; `terminal-cursor` and `ring` on `terminal`, `input`
on `card` 3:1. Every run passes; none needed a threshold change.

```
## :root
--success on --background: oklch(0.5 0.13 150) on oklch(1 0 0): 5.640:1
--success on --card: oklch(0.5 0.13 150) on oklch(1 0 0): 5.640:1
--warning on --background: oklch(0.5 0.11 60) on oklch(1 0 0): 6.175:1
--warning on --card: oklch(0.5 0.11 60) on oklch(1 0 0): 6.175:1
--info on --background: oklch(0.5 0.15 255) on oklch(1 0 0): 6.071:1
--info on --card: oklch(0.5 0.15 255) on oklch(1 0 0): 6.071:1
--destructive on --background: oklch(0.55 0.2 27.325) on oklch(1 0 0): 5.386:1
--destructive on --card: oklch(0.55 0.2 27.325) on oklch(1 0 0): 5.386:1
--ring on --terminal: oklch(0.556 0 0) on oklch(0.18 0 0): 3.951:1
--input on --card: oklch(0.62 0 0) on oklch(1 0 0): 3.641:1
--muted-foreground on --card: oklch(0.53 0 0) on oklch(1 0 0): 5.251:1
--background on --foreground: oklch(1 0 0) on oklch(0.145 0 0): 19.798:1
--terminal-ansi-red on --terminal: #e05252 on oklch(0.18 0 0): 4.905:1
--terminal-ansi-green on --terminal: #0dbc79 on oklch(0.18 0 0): 7.571:1
--terminal-ansi-yellow on --terminal: #e5e510 on oklch(0.18 0 0): 13.869:1
--terminal-ansi-blue on --terminal: #3b8eea on oklch(0.18 0 0): 5.569:1
--terminal-ansi-magenta on --terminal: #c84fc8 on oklch(0.18 0 0): 4.825:1
--terminal-ansi-cyan on --terminal: #11a8cd on oklch(0.18 0 0): 6.696:1
--terminal-ansi-white on --terminal: #e5e5e5 on oklch(0.18 0 0): 14.872:1
--terminal-ansi-bright-black on --terminal: #8c8c8c on oklch(0.18 0 0): 5.571:1
--terminal-ansi-bright-red on --terminal: #f14c4c on oklch(0.18 0 0): 5.244:1
--terminal-ansi-bright-green on --terminal: #23d18b on oklch(0.18 0 0): 9.424:1
--terminal-ansi-bright-yellow on --terminal: #f5f543 on oklch(0.18 0 0): 16.079:1
--terminal-ansi-bright-blue on --terminal: #6cb0f5 on oklch(0.18 0 0): 8.177:1
--terminal-ansi-bright-magenta on --terminal: #d670d6 on oklch(0.18 0 0): 6.376:1
--terminal-ansi-bright-cyan on --terminal: #29b8db on oklch(0.18 0 0): 8.005:1
--terminal-ansi-bright-white on --terminal: #ffffff on oklch(0.18 0 0): 18.734:1
--terminal-foreground on --terminal-ansi-black: oklch(0.92 0 0) on #2e3436: 9.946:1
--terminal-cursor on --terminal: #e5e5e5 on oklch(0.18 0 0): 14.872:1
--terminal-cursor-accent on --terminal-cursor: oklch(0.18 0 0) on #e5e5e5: 14.872:1
--terminal-foreground on --terminal-selection: oklch(0.92 0 0) on #264f78: 6.681:1
## .dark
--success on --background: oklch(0.75 0.17 150) on oklch(0.145 0 0): 9.503:1
--success on --card: oklch(0.75 0.17 150) on oklch(0.205 0 0): 8.605:1
--warning on --background: oklch(0.8 0.15 80) on oklch(0.145 0 0): 10.413:1
--warning on --card: oklch(0.8 0.15 80) on oklch(0.205 0 0): 9.429:1
--info on --background: oklch(0.75 0.12 240) on oklch(0.145 0 0): 9.074:1
--info on --card: oklch(0.75 0.12 240) on oklch(0.205 0 0): 8.217:1
--destructive on --background: oklch(0.704 0.182 22.216) on oklch(0.145 0 0): 6.943:1
--destructive on --card: oklch(0.704 0.182 22.216) on oklch(0.205 0 0): 6.287:1
--ring on --terminal: oklch(0.708 0 0) on oklch(0.18 0 0): 7.251:1
--input on --card: oklch(0.52 0 0) on oklch(0.205 0 0): 3.266:1
--muted-foreground on --card: oklch(0.708 0 0) on oklch(0.205 0 0): 6.939:1
--background on --foreground: oklch(0.145 0 0) on oklch(0.985 0 0): 18.968:1
--terminal-ansi-red on --terminal: #e05252 on oklch(0.18 0 0): 4.905:1
--terminal-ansi-green on --terminal: #0dbc79 on oklch(0.18 0 0): 7.571:1
--terminal-ansi-yellow on --terminal: #e5e510 on oklch(0.18 0 0): 13.869:1
--terminal-ansi-blue on --terminal: #3b8eea on oklch(0.18 0 0): 5.569:1
--terminal-ansi-magenta on --terminal: #c84fc8 on oklch(0.18 0 0): 4.825:1
--terminal-ansi-cyan on --terminal: #11a8cd on oklch(0.18 0 0): 6.696:1
--terminal-ansi-white on --terminal: #e5e5e5 on oklch(0.18 0 0): 14.872:1
--terminal-ansi-bright-black on --terminal: #8c8c8c on oklch(0.18 0 0): 5.571:1
--terminal-ansi-bright-red on --terminal: #f14c4c on oklch(0.18 0 0): 5.244:1
--terminal-ansi-bright-green on --terminal: #23d18b on oklch(0.18 0 0): 9.424:1
--terminal-ansi-bright-yellow on --terminal: #f5f543 on oklch(0.18 0 0): 16.079:1
--terminal-ansi-bright-blue on --terminal: #6cb0f5 on oklch(0.18 0 0): 8.177:1
--terminal-ansi-bright-magenta on --terminal: #d670d6 on oklch(0.18 0 0): 6.376:1
--terminal-ansi-bright-cyan on --terminal: #29b8db on oklch(0.18 0 0): 8.005:1
--terminal-ansi-bright-white on --terminal: #ffffff on oklch(0.18 0 0): 18.734:1
--terminal-foreground on --terminal-ansi-black: oklch(0.92 0 0) on #2e3436: 9.946:1
--terminal-cursor on --terminal: #e5e5e5 on oklch(0.18 0 0): 14.872:1
--terminal-cursor-accent on --terminal-cursor: oklch(0.18 0 0) on #e5e5e5: 14.872:1
--terminal-foreground on --terminal-selection: oklch(0.92 0 0) on #264f78: 6.681:1
```

Extra runs behind the decisions above, in order: white on solid dark `destructive` (why
`destructive-foreground` exists); shadcn's dark `destructive/60` fill against `background` and white on
that composite (`#9c4244`, computed by compositing in sRGB); light destructive hover as a 90 % mix with
`background` (rejected) and with `foreground` (used); dark destructive hover with `foreground`; primary
hover (90 % with `background`) light and dark (every mix computed in OKLab, as CSS `color-mix(in oklab, ...)` does); the shadcn light `ring` and `input` defaults on white.

```
#ffffff on oklch(0.704 0.182 22.216): 2.851:1
oklch(0.704 0.182 22.216 / 60%) on oklch(0.145 0 0): 3.089:1
#ffffff on #9c4244: 6.410:1
oklch(0.985 0 0) on oklch(0.5950 0.1800 27.325): 4.214:1
oklch(0.985 0 0) on oklch(0.5095 0.1800 27.325): 6.043:1
oklch(0.145 0 0) on oklch(0.7321 0.1638 22.216): 7.786:1
oklch(0.985 0 0) on oklch(0.5500 0.1710 272.0): 4.834:1
oklch(0.145 0 0) on oklch(0.6445 0.1170 272.0): 5.882:1
oklch(0.708 0 0) on oklch(1 0 0): 2.584:1
oklch(0.922 0 0) on oklch(1 0 0): 1.260:1
```

Menu item focus and the selected tab (judge_ux round 1, A1 and the tab advisory), light then dark:
`ring` on `popover`, `ring` on `accent` (= `muted`, the focused and the disabled item), `accent` on
`popover` (the rejected background-only indicator), `background` on `muted` (selected tab surface
alone), `input` on `muted` (shadcn's dark active border, rejected), `muted-foreground` on `muted` and on
`background` (the selected-tab border). Thresholds 3:1 (WCAG 2.4.7 / 1.4.11); the background-only and
`input` pairs are the reason for the choice, not a pass.

```
## :root
--ring on --popover: oklch(0.556 0 0) on oklch(1 0 0): 4.742:1
--ring on --accent: oklch(0.556 0 0) on oklch(0.97 0 0): 4.349:1
--accent on --popover: oklch(0.97 0 0) on oklch(1 0 0): 1.090:1
--background on --muted: oklch(1 0 0) on oklch(0.97 0 0): 1.090:1
--input on --muted: oklch(0.62 0 0) on oklch(0.97 0 0): 3.339:1
--muted-foreground on --muted: oklch(0.53 0 0) on oklch(0.97 0 0): 4.816:1
--muted-foreground on --background: oklch(0.53 0 0) on oklch(1 0 0): 5.251:1
## .dark
--ring on --popover: oklch(0.708 0 0) on oklch(0.205 0 0): 6.939:1
--ring on --accent: oklch(0.708 0 0) on oklch(0.269 0 0): 5.857:1
--accent on --popover: oklch(0.269 0 0) on oklch(0.205 0 0): 1.185:1
--background on --muted: oklch(0.145 0 0) on oklch(0.269 0 0): 1.308:1
--input on --muted: oklch(0.52 0 0) on oklch(0.269 0 0): 2.757:1
--muted-foreground on --muted: oklch(0.708 0 0) on oklch(0.269 0 0): 5.857:1
--muted-foreground on --background: oklch(0.708 0 0) on oklch(0.145 0 0): 7.663:1
```

Check row and budget confirmation (#69), light then dark: every status icon colour on `accent`, the check
row trigger's hover surface (icons 3:1), `muted-foreground` on `accent` (the meta items on hover),
`accent-foreground` on `accent` (the warning words on hover), `foreground` on `background` (the warning
words at rest), `foreground` on `muted` (`.error-details`, `.check-row-message`), `muted-foreground` on
`background` (the dialog list on the dialog). No token changed.

```
## :root
--destructive on --accent: oklch(0.55 0.2 27.325) on oklch(0.97 0 0): 4.940:1
--warning on --accent: oklch(0.5 0.11 60) on oklch(0.97 0 0): 5.664:1
--success on --accent: oklch(0.5 0.13 150) on oklch(0.97 0 0): 5.173:1
--info on --accent: oklch(0.5 0.15 255) on oklch(0.97 0 0): 5.569:1
--muted-foreground on --accent: oklch(0.53 0 0) on oklch(0.97 0 0): 4.816:1
--accent-foreground on --accent: oklch(0.205 0 0) on oklch(0.97 0 0): 16.444:1
--foreground on --background: oklch(0.145 0 0) on oklch(1 0 0): 19.798:1
--foreground on --muted: oklch(0.145 0 0) on oklch(0.97 0 0): 18.160:1
--muted-foreground on --background: oklch(0.53 0 0) on oklch(1 0 0): 5.251:1
## .dark
--destructive on --accent: oklch(0.704 0.182 22.216) on oklch(0.269 0 0): 5.307:1
--warning on --accent: oklch(0.8 0.15 80) on oklch(0.269 0 0): 7.960:1
--success on --accent: oklch(0.75 0.17 150) on oklch(0.269 0 0): 7.264:1
--info on --accent: oklch(0.75 0.12 240) on oklch(0.269 0 0): 6.936:1
--muted-foreground on --accent: oklch(0.708 0 0) on oklch(0.269 0 0): 5.857:1
--accent-foreground on --accent: oklch(0.985 0 0) on oklch(0.269 0 0): 14.499:1
--foreground on --background: oklch(0.985 0 0) on oklch(0.145 0 0): 18.968:1
--foreground on --muted: oklch(0.985 0 0) on oklch(0.269 0 0): 14.499:1
--muted-foreground on --background: oklch(0.708 0 0) on oklch(0.145 0 0): 7.663:1
```

Quiz controls and review (#70), light then dark: `primary` on `background` (the checked radio border and
dot, the checked checkbox fill: 3:1 as a control state, WCAG 1.4.11), `primary-foreground` on `primary` (the
check mark), `foreground` on `background` (the `chosen` mark, the verdict and mark words) and on `card` (the
error summary links), `input` on `muted` in dark (why option hover uses a 60 % tint, not the full `accent` fill: below 3:1, a
reason, not a pass). Pairs the validator already measures are not repeated: `input` and `ring` on `background` (the
unchecked boundary and the focus ring), `muted-foreground` on `background` (the quiz header, the exact-set
note), `destructive` on `background` (the per-question error). The locked options keep every value above.
No token changed.

```
## :root
--primary on --background: oklch(0.5 0.19 272) on oklch(1 0 0): 6.325:1
--primary-foreground on --primary: oklch(0.985 0 0) on oklch(0.5 0.19 272): 6.060:1
--foreground on --background: oklch(0.145 0 0) on oklch(1 0 0): 19.798:1
--foreground on --card: oklch(0.145 0 0) on oklch(1 0 0): 19.798:1
## .dark
--primary on --background: oklch(0.7 0.13 272) on oklch(0.145 0 0): 7.247:1
--primary-foreground on --primary: oklch(0.145 0 0) on oklch(0.7 0.13 272): 7.247:1
--foreground on --background: oklch(0.985 0 0) on oklch(0.145 0 0): 18.968:1
--foreground on --card: oklch(0.985 0 0) on oklch(0.205 0 0): 17.176:1
--input on --muted: oklch(0.52 0 0) on oklch(0.269 0 0): 2.757:1
```

Exam screen (#517), light then dark: `input` on the 60 % `muted` hover tint (option card, Toggle, navigator
square; the tint computed as `oklch(0.982 0 0)` / `oklch(0.219 0 0)`), `input` on `card` (an unanswered square's
edge against the navigator block), `foreground` on `primary` 10 % (checked option text; re-run for the #517 accent), `warning` on `muted`
(pressed flag) and on `card` (flag badge), `foreground` on the 10 % `warning` tint and `warning` on it (clock),
`foreground` on `background` and `card` (the line-tab bar, the current ring), `success` on `background`
(correct edge, the score bar halo), `foreground` on the 6 % `success` and `destructive` tints. Each mix is the
oklab mix written as its oklch value. No token changed.

```
## :root
--input on muted-60%: oklch(0.62 0 0) on oklch(0.982 0 0): 3.458:1
--input on --card: oklch(0.62 0 0) on oklch(1 0 0): 3.641:1
--foreground on primary-10%: oklch(0.145 0 0) on oklch(0.9500 0.0190 272.0): 17.096:1
--warning on --muted: oklch(0.5 0.11 60) on oklch(0.97 0 0): 5.664:1
--warning on --card: oklch(0.5 0.11 60) on oklch(1 0 0): 6.175:1
--foreground on warning-10%: oklch(0.145 0 0) on oklch(0.95 0.011 60): 17.078:1
--warning on warning-10%: oklch(0.5 0.11 60) on oklch(0.95 0.011 60): 5.326:1
--foreground on --background: oklch(0.145 0 0) on oklch(1 0 0): 19.798:1
--ring on --card: oklch(0.556 0 0) on oklch(1 0 0): 4.742:1
--success on --background: oklch(0.5 0.13 150) on oklch(1 0 0): 5.640:1
--foreground on success-6%: oklch(0.145 0 0) on oklch(0.97 0.0078 150): 18.254:1
--foreground on destructive-6%: oklch(0.145 0 0) on oklch(0.973 0.012 27): 18.211:1
## .dark
--input on muted-60%: oklch(0.52 0 0) on oklch(0.219 0 0): 3.170:1
--input on --card: oklch(0.52 0 0) on oklch(0.205 0 0): 3.266:1
--foreground on primary-10%: oklch(0.985 0 0) on oklch(0.2005 0.0130 272.0): 17.325:1
--warning on --muted: oklch(0.8 0.15 80) on oklch(0.269 0 0): 7.960:1
--warning on --card: oklch(0.8 0.15 80) on oklch(0.205 0 0): 9.429:1
--foreground on warning-10%: oklch(0.985 0 0) on oklch(0.2105 0.015 80): 16.934:1
--warning on warning-10%: oklch(0.8 0.15 80) on oklch(0.2105 0.015 80): 9.296:1
--foreground on --card: oklch(0.985 0 0) on oklch(0.205 0 0): 17.176:1
--ring on --card: oklch(0.708 0 0) on oklch(0.205 0 0): 6.939:1
--success on --background: oklch(0.75 0.17 150) on oklch(0.145 0 0): 9.503:1
--foreground on success-6%: oklch(0.985 0 0) on oklch(0.1813 0.0102 150): 17.958:1
--foreground on destructive-6%: oklch(0.985 0 0) on oklch(0.1785 0.0109 22): 18.136:1
```

Accent and exam screen round 2 (#517), light then dark: `primary-foreground` on `primary` (Button, Badge, an
answered square's number), `primary` on `background` (checked radio and checkbox, 3:1), on `card` (an answered
square against the navigator block) and on `muted` (the pressed Toggle edge; `muted` is also the `secondary`
Progress track under the strip and the domain bars), `foreground` and `primary` on the 10 % tint (the selected
option card), `primary-foreground` on the 90 % hover mix, `muted-foreground` on `secondary` (a failed score
fill against its track), `warning` on `secondary` (a weak domain's fill). Fills are drawn inside a 1px `input`
track border, so the fill pairs are extra cues, all above 3:1.

```
## :root
--primary-foreground on --primary: oklch(0.985 0 0) on oklch(0.5 0.19 272): 6.060:1
--primary on --background: oklch(0.5 0.19 272) on oklch(1 0 0): 6.325:1
--primary on --card: oklch(0.5 0.19 272) on oklch(1 0 0): 6.325:1
--primary on --muted: oklch(0.5 0.19 272) on oklch(0.97 0 0): 5.802:1
--foreground on primary-10%: oklch(0.145 0 0) on oklch(0.9500 0.0190 272.0): 17.096:1
--primary on primary-10%: oklch(0.5 0.19 272) on oklch(0.9500 0.0190 272.0): 5.462:1
--primary-foreground on primary-90%: oklch(0.985 0 0) on oklch(0.5500 0.1710 272.0): 4.834:1
--muted-foreground on --secondary: oklch(0.53 0 0) on oklch(0.97 0 0): 4.816:1
--warning on --secondary: oklch(0.5 0.11 60) on oklch(0.97 0 0): 5.664:1
## .dark
--primary-foreground on --primary: oklch(0.145 0 0) on oklch(0.7 0.13 272): 7.247:1
--primary on --background: oklch(0.7 0.13 272) on oklch(0.145 0 0): 7.247:1
--primary on --card: oklch(0.7 0.13 272) on oklch(0.205 0 0): 6.562:1
--primary on --muted: oklch(0.7 0.13 272) on oklch(0.269 0 0): 5.539:1
--foreground on primary-10%: oklch(0.985 0 0) on oklch(0.2005 0.0130 272.0): 17.325:1
--primary on primary-10%: oklch(0.7 0.13 272) on oklch(0.2005 0.0130 272.0): 6.619:1
--primary-foreground on primary-90%: oklch(0.145 0 0) on oklch(0.6445 0.1170 272.0): 5.882:1
--muted-foreground on --secondary: oklch(0.708 0 0) on oklch(0.269 0 0): 5.857:1
--warning on --secondary: oklch(0.8 0.15 80) on oklch(0.269 0 0): 7.960:1
```

Frame, step pages and the header (#525), light then dark: the current nav row's text and its 2px start bar
(`foreground` on `accent`, `sidebar-foreground` on `sidebar-accent`; 4.5:1 for the text, 3:1 for the bar), the
sidebar rows on the `sidebar` surface, the global focus ring on the sidebar and on a current row (the custom
sidebar uses `ring`, not `sidebar-ring`, as every other control does; 3:1), the `partial` status icon on
`background` and on a hovered or current row (`accent`; 3:1 as an icon, its label carries the words), the thin
quiz bar's indicator on its `muted` track (decorative and `aria-hidden`, recorded for the 3:1 of a bar), and the
pressed header toggle's `input` edge: against the `background` outside it (3:1, the edge that marks the control)
and against its own `muted` fill. The dark `input` on `muted`, 2.757:1, is the inner side only; the outer side
passes and the toggle's state is also its name and the page's own theme, so it is not the only cue.

```
## :root
--foreground on --accent: oklch(0.145 0 0) on oklch(0.97 0 0): 18.160:1
--sidebar-foreground on --sidebar-accent: oklch(0.145 0 0) on oklch(0.97 0 0): 18.160:1
--sidebar-foreground on --sidebar: oklch(0.145 0 0) on oklch(0.985 0 0): 18.968:1
--ring on --sidebar: oklch(0.556 0 0) on oklch(0.985 0 0): 4.543:1
--ring on --sidebar-accent: oklch(0.556 0 0) on oklch(0.97 0 0): 4.349:1
--primary on --background: oklch(0.5 0.19 272) on oklch(1 0 0): 6.325:1
--primary on --accent: oklch(0.5 0.19 272) on oklch(0.97 0 0): 5.802:1
--primary on --muted: oklch(0.5 0.19 272) on oklch(0.97 0 0): 5.802:1
--input on --background: oklch(0.62 0 0) on oklch(1 0 0): 3.641:1
--input on --muted: oklch(0.62 0 0) on oklch(0.97 0 0): 3.339:1
## .dark
--foreground on --accent: oklch(0.985 0 0) on oklch(0.269 0 0): 14.499:1
--sidebar-foreground on --sidebar-accent: oklch(0.985 0 0) on oklch(0.269 0 0): 14.499:1
--sidebar-foreground on --sidebar: oklch(0.985 0 0) on oklch(0.205 0 0): 17.176:1
--ring on --sidebar: oklch(0.708 0 0) on oklch(0.205 0 0): 6.939:1
--ring on --sidebar-accent: oklch(0.708 0 0) on oklch(0.269 0 0): 5.857:1
--primary on --background: oklch(0.7 0.13 272) on oklch(0.145 0 0): 7.247:1
--primary on --accent: oklch(0.7 0.13 272) on oklch(0.269 0 0): 5.539:1
--primary on --muted: oklch(0.7 0.13 272) on oklch(0.269 0 0): 5.539:1
--input on --background: oklch(0.52 0 0) on oklch(0.145 0 0): 3.606:1
--input on --muted: oklch(0.52 0 0) on oklch(0.269 0 0): 2.757:1
```

## Validator output

`python3 -I scripts/design_tokens.py check design`, exit 0:

```
contrast ok :root --accent-foreground on --accent: 16.444:1 (min 4.5:1)
contrast ok :root --card-foreground on --card: 19.798:1 (min 4.5:1)
contrast ok :root --destructive-foreground on --destructive: 5.160:1 (min 4.5:1)
contrast ok :root --info-foreground on --info: 5.817:1 (min 4.5:1)
contrast ok :root --muted-foreground on --muted: 4.816:1 (min 4.5:1)
contrast ok :root --popover-foreground on --popover: 19.798:1 (min 4.5:1)
contrast ok :root --primary-foreground on --primary: 6.060:1 (min 4.5:1)
contrast ok :root --secondary-foreground on --secondary: 16.444:1 (min 4.5:1)
contrast ok :root --sidebar-accent-foreground on --sidebar-accent: 16.444:1 (min 4.5:1)
contrast ok :root --sidebar-foreground on --sidebar: 18.968:1 (min 4.5:1)
contrast ok :root --sidebar-primary-foreground on --sidebar-primary: 6.060:1 (min 4.5:1)
contrast ok :root --success-foreground on --success: 5.403:1 (min 4.5:1)
contrast ok :root --terminal-foreground on --terminal: 14.734:1 (min 4.5:1)
contrast ok :root --warning-foreground on --warning: 5.916:1 (min 4.5:1)
contrast ok :root --muted-foreground on --background: 5.251:1 (min 4.5:1)
contrast ok :root --destructive on --background: 5.386:1 (min 4.5:1)
contrast ok :root --ring on --background: 4.742:1 (min 3.0:1)
contrast ok :root --input on --background: 3.641:1 (min 3.0:1)
contrast ok :root --sidebar-ring on --sidebar: 4.543:1 (min 3.0:1)
INFO :root --border on --background: 1.260:1
contrast ok .dark --accent-foreground on --accent: 14.499:1 (min 4.5:1)
contrast ok .dark --card-foreground on --card: 17.176:1 (min 4.5:1)
contrast ok .dark --destructive-foreground on --destructive: 6.943:1 (min 4.5:1)
contrast ok .dark --info-foreground on --info: 9.074:1 (min 4.5:1)
contrast ok .dark --muted-foreground on --muted: 5.857:1 (min 4.5:1)
contrast ok .dark --popover-foreground on --popover: 17.176:1 (min 4.5:1)
contrast ok .dark --primary-foreground on --primary: 7.247:1 (min 4.5:1)
contrast ok .dark --secondary-foreground on --secondary: 14.499:1 (min 4.5:1)
contrast ok .dark --sidebar-accent-foreground on --sidebar-accent: 14.499:1 (min 4.5:1)
contrast ok .dark --sidebar-foreground on --sidebar: 17.176:1 (min 4.5:1)
contrast ok .dark --sidebar-primary-foreground on --sidebar-primary: 7.247:1 (min 4.5:1)
contrast ok .dark --success-foreground on --success: 9.503:1 (min 4.5:1)
contrast ok .dark --terminal-foreground on --terminal: 14.734:1 (min 4.5:1)
contrast ok .dark --warning-foreground on --warning: 10.413:1 (min 4.5:1)
contrast ok .dark --muted-foreground on --background: 7.663:1 (min 4.5:1)
contrast ok .dark --destructive on --background: 6.943:1 (min 4.5:1)
contrast ok .dark --ring on --background: 7.663:1 (min 3.0:1)
contrast ok .dark --input on --background: 3.606:1 (min 3.0:1)
contrast ok .dark --sidebar-ring on --sidebar: 3.781:1 (min 3.0:1)
INFO .dark --border on --background: 1.260:1
```
