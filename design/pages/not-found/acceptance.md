# Not-found: acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-8, F30): the page takes the frame. From #764 (`reference-structure.md`
A764-16) the header is "Академия", "Моё обучение", the menu "Все курсы" (below 1024px "Меню" in their place), the user
menu, "Тёмное оформление", with no `aria-current`; the sidebar `nav` "Моё обучение" ("Главная", "Мои курсы") comes before
`main`, with no current item. `main`, the states and the ways in
are unchanged (A525-8, the last row of "Superseded statements").

## Route

No route of its own: the not-found page is what the app renders for the ways into it listed in the `ia.md`
page inventory (not-found Route, the only statement of the set), each answered with HTTP 404. The ways
are numbered (1)-(4) there; this note uses those numbers and never restates their conditions.

- From #220 (#218): the page inventory's "From #220" ways. `#state-default` draws way (4), with
  "Открыть курс"; `#state-no-course` draws ways (1)-(3), with no action ([A218-12](../../flows/ia.md#A218-12)).
  The ways that need a read, and what shows instead: the page inventory's not-found Route
  ([ES7](../../flows/ia.md#ES7), [ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9)).
- Until #220 (the one-course app): the inventory's first list. `#state-no-course` stood for "course id
  unknown" and `#state-default` for "course id known" (`ia.md` R6, "Course id unknown"); from #220
  A218-12 replaces that rule on this page (`ia.md` "Several courses (#218)", intro).

`<title>` and h1: "Страница не найдена" in every state. The URL stays as the learner typed or followed it.

App file: `apps/web/app/(app)/not-found.tsx` (dev changes: `ia.md` "Open follow-ups", FU1).

## Prototype

`design/pages/not-found/prototype.html`. States by `#state-<name>`; every state is the #220 form (labels
start with "#220"). The "Prototype states" bar and "Dark theme" are prototype chrome, not product UI. The
header, sidebar and Sheet "Меню" are the frame of A764-16 and "Уведомления" the shared shell. `main` uses only system classes (`main.page` > `div.column`
> `div.stack`); the page has no `<style>` of its own.

Prototype limits (the static file cannot follow the URL):
- "Академия", "Моё обучение" and the sidebar's "Главная" link `../dashboard/prototype.html` (its default state); the app links `/`;
  focus on arrival: none. "Мои курсы" links `../my-courses/prototype.html`, both course names
  `../catalog/prototype.html`.
- "Открыть курс" links `../catalog/prototype.html` (its default state, course 1); the app links the URL's
  course, `/courses/[courseId]` (`ia.md` "Rules (#218)" row "course of each control"); the sample way (4)
  URL is a course-1 lesson URL. Focus on arrival: none (page load).
- "Войти снова" carries the sample way (4) URL `/courses/ai-for-developers/lessons/no-such-lesson` as
  `next`. The sign-in prototype maps every lesson path to the lesson prototype, so it lands there; the app
  returns to the same URL, which is this page again (F2.4).

## Flows

The page has no flow step of its own: it is an error state of F5 and F7 (`catalog.md` F5 error states,
`lesson-environment.md` F7 error states). It carries the shared steps of every page with the header.

| Step | Element (`data-step`) |
|------|-----------------------|
| F2.1 | the session Alert inside the `role="alert"` container of "Уведомления" |
| F3.1 | the user menu button (shows the email) |
| F3.2 | the menu item "Выйти" |
| F26.1 | the menu item "Аккаунт" (from #223) |
| F30.1-F30.5 | the header; the sidebar; "Меню"; "Главная" in the Sheet; "Тёмное оформление" |

## Status

Status: ready

## Purpose

Say in one sentence that the address leads nowhere, without blaming the learner and without revealing
whether a hidden lesson exists. In way (4) lead back to the URL's course in one step ("Открыть курс"); in
ways (1)-(3) show only the sentence, and the way on is "Академия" in the header or "Главная" in the sidebar or the
Sheet "Меню" (A525-8).

## Layout and breakpoints

One column at every width, the composition of the app's `not-found.tsx` inside the frame: header, "Уведомления"
(only with an alert), the sidebar from 1024px, then `main.page` (`--page-max` 72rem, the app's `max-w-6xl`, gutter `space-4`) > `div.column`
(`--column-max` 48rem, `max-w-3xl`) > one `div.stack` (gap `space-4`, `gap-4`) holding the h1, the
sentence and, in way (4), "Открыть курс" wrapped in a plain `div`.
- The wrapper keeps the button at its intrinsic width, left-aligned (the app's `items-start`): `.stack` is a
  flex column that stretches its children, so a bare button link would fill the column.
- 1280: the sidebar (17rem with its gutter) at the left; the column starts beside it with `space-8` gutters.
- 375 and 320: the same column at full width minus the gutter; the sentence wraps; the header keeps
  one row.
- Checked in every state at 320, 375 and 1280, light and dark: h1 to sentence 16px, sentence to button
  16px, the button narrower than the sentence, no horizontal scroll.

## Components

| shadcn | Usage |
|--------|-------|
| Button | "Открыть курс" (`outline`, default size, as a link); "Войти снова" (sm, link) |
| Alert | session expired in "Уведомления" (destructive) |
| DropdownMenu | user menu: label with the email, "Аккаунт" (from #223) and "Выйти" (link items) inside one `role="group"` named by the label (`aria-labelledby`, label `role="presentation"`), as in `components.html` |

Compositions: the header, the sidebar `nav` and the Sheet "Меню", the Toggle "Тёмное оформление" (README "Header
rules", "Frame, steps and workspace"), "Уведомления" (R2). Nothing else: no Alert in `main`, no Empty, no icon, no
breadcrumb, no search, no "404", no destructive colour, because nothing failed (`catalog.md` F5 error
states).

## States

| State | Anchor | What shows |
|-------|--------|------------|
| #220, default (course id known) | `#state-default` | the header and the sidebar; `main`: h1, the sentence, "Открыть курс" (A218-12) |
| #220, course id unknown | `#state-no-course` | the same frame; `main`: h1 and the sentence only, nothing focusable (A218-12) |
| #220, session expired (F2.1) | `#state-session-expired` | default content plus the Alert in "Уведомления" with "Войти снова" |
| #220, user menu open (F3.1) | `#state-user-menu` | default content with the menu open |

No state has `aria-current` in the header or the sidebar (A525-8). Not drawn: the Sheet "Меню" open and the dark
scheme, as on every frame page.

## Interactions and keyboard

- Tab order. Way (4): "К содержимому", "Академия", "Моё обучение", "Все курсы" (below 1024px "Меню"), user menu, "Тёмное оформление",
  "Войти снова" (only with the alert), the sidebar links (from 1024px), "Открыть курс". Ways (1)-(3): the same
  without "Открыть курс"; nothing focusable in `main`.
- `F6` / Shift+`F6` and Ctrl+Shift+. / Ctrl+Shift+, cycle "Верхняя панель", "Уведомления" (only while it
  holds the alert), "Моё обучение" (the sidebar, from 1024px), `main` (R3 "From #525"). Landings from a fresh load:

  | State | Верхняя панель | Уведомления | Моё обучение (from 1024px) | `main` |
  |-------|----------------|-------------|----------------------------|--------|
  | default: way (4) | "Академия" | no stop | "Главная" | "Открыть курс" |
  | ways (1)-(3) | "Академия" | no stop | "Главная" | `main` itself (`tabindex="-1"`) |
  | session expired | "Академия" | "Войти снова" | "Главная" | "Открыть курс" |
  | user menu open | "Академия" | no stop | "Главная" | "Открыть курс" |

- Focus on arrival: none. An ordinary arrival leaves focus where the browser puts it on a new page. The
  exception, until #220 and from #220: a catalog or lesson "Повторить" whose result is a way into this page
  puts focus on the h1 (`id="not-found-title"`, `tabindex="-1"`; `ia.md` R2, page-level retry table, its
  not-found column, which keeps its catalog and lesson rows from #220). The h1 is no Tab stop and no `F6`
  target.
- "Открыть курс": link to the URL's course catalog, `/courses/[courseId]` (F5; row "course of each
  control"). The prototype link: Prototype limits.
- "Академия", "Моё обучение" (header, Sheet) and "Главная" (sidebar, Sheet): `/`. "Мои курсы": `/courses`. A course name:
  `/courses/<courseId>`. "Меню" opens the Sheet "Меню" (focus on "Моё обучение", Esc returns to "Меню", a link press
  closes it). "Тёмное оформление" switches the scheme (A525-9).
- User menu: Enter or Space opens it, focus on the first item; arrows, Home, End; Esc closes and returns
  focus to the button; "Аккаунт" opens `/account` (F26.1, from #223); "Выйти" goes to sign-in with "Вы вышли" (F3.3).
- "Войти снова": `/sign-in?next=<current path, URL-encoded>` (F2.2); after sign-in the app returns to the
  same URL, which is this page again (F2.4). The prototype links
  `../sign-in/prototype.html?next=%2Fcourses%2Fai-for-developers%2Flessons%2Fno-such-lesson#state-with-next`
  (Prototype limits).

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | Страница не найдена |
| sentence | Возможно, в адресе опечатка или ссылка устарела. |
| open catalog | Открыть курс (way (4) only, A218-12) |
| skip link | К содержимому |
| header brand | Академия |
| header | Моё обучение; Все курсы; course names (data); Мои курсы; Меню; Тёмное оформление |
| sidebar and Sheet | Моё обучение; Главная; Мои курсы; Все курсы and course names (Sheet); Закрыть (Sheet) |
| user menu item (from #223) | Аккаунт |
| user menu item | Выйти |
| notifications heading (visually hidden) | Уведомления |
| session alert | Сессия закончилась. Файлы в рабочей папке сохранены. |
| session action | Войти снова |

Every string is in the `ia.md` register: the not-found page copy row, the action labels, the "page alert"
set. Sample data (not copy): `learner@example.com`.

## Accessibility notes

- Landmarks: `banner` (no `aria-label`; R3 calls it "Верхняя панель"), "Уведомления" as a `region` named by
  its hidden h2 only while it holds an alert (R2), `nav` "Моё обучение" (the sidebar, from 1024px; no `nav` in
  the banner), one `main` (`tabindex="-1"`, skip-link target, no name). One h1.
- Live containers: only the two in "Уведомления" (`role="alert"` and `role="status"`), present and empty
  from load; text inserted, never the container (R2). The sentence is static.
- The h1 has `tabindex="-1"` for the retry focus only (R2, page-level retry table, in both releases); it is not a Tab stop and
  not an `F6` target (R3 excludes `tabindex="-1"`).
- The sentence names both real causes (a typed address, an old link) and is true for a hidden lesson too,
  so the page never reveals that a non-`ready` lesson exists.
- "Открыть курс" is the outline Button as a link (`a href`), so it is announced as a link and opens with
  Enter.

## Acceptance checks

All checks apply from #220; the "until #220" lines above are the one-course form the app ships before it. AC12
(#335): the paragraph before it.

- AC1: `<title>` and the one h1 read "Страница не найдена"; the h1 has `tabindex="-1"`.
- AC2: `main` holds the h1, the sentence "Возможно, в адресе опечатка или ссылка устарела." and nothing else
  but "Открыть курс": no Alert, icon, "404", breadcrumb or search.
- AC3: in way (4) "Открыть курс" opens the URL's course catalog (`/courses/[courseId]`) and keeps its
  intrinsic width, 16px under the sentence (A218-12).
- AC4: in ways (1)-(3) (`#state-no-course`) there is no "Открыть курс"; `F6` to `main` focuses `main`
  (A218-12).
- AC5: the header is "Академия", "Моё обучение", "Все курсы" (below 1024px "Меню"), user menu, "Тёмное оформление" in
  every state, with no `aria-current`; the sidebar (from 1024px) holds the title "Моё обучение", "Главная" and "Мои
  курсы", none current (A764-16).
- AC6: `F6` and Ctrl+Shift+. land as the table in Interactions and keyboard, in each of its four states;
  the user menu state's keyboard is AC8.
- AC7: session expiry fills the existing `role="alert"` container without moving focus; the wrapper
  becomes the "Уведомления" region; "Войти снова" goes to `/sign-in?next=<current path>`.
- AC8: the user menu works as on every frame page (`design/system/README.md` "Header rules"): Enter or Space opens it, Esc returns
  focus to the button, "Выйти" signs out to `/sign-in` with "Вы вышли".
- AC9: focus does not move on arrival, except after a catalog or lesson "Повторить" that ends here, which
  focuses the h1 (`ia.md` R2, page-level retry table, not-found column; catalog AC7, lesson AC19).
- AC10: the response is HTTP 404 for each way in (Route).
- AC11: no horizontal scroll at 320, 375 and 1280, light and dark, in every state.

Navigation check (#335), AC12, for [Between a navigation and its response (#335)](../../flows/ia.md#nav-335): FU34 adds
its e2e (`ia.md` "Open follow-ups"). It runs in the app (production build) in the `chromium` Playwright project, the
only one CI runs; NV6's Tab start in WebKit and Firefox is FU34's. Every press, the first included, comes after the page
shown has hydrated: a `Link` pressed before it is a document load, and [NV9](../../flows/ia.md#NV9) binds only after it.
A held read is the target page's read held 3 s after its request reaches the server. The sampler: an init script records
`document.activeElement` in every animation frame, with no input but the presses the check names, from the start (a
capture-phase `popstate` listener) until 2 s after the arrival frame, and the check fails on a focus change that no rule
of [NV6](../../flows/ia.md#NV6) names; the 2 s sample NV6's window, they do not bound it. Every control a check presses
during an interval is rendered by the page shown at that moment. Back is `page.goBack()` and Forward `page.goForward()`,
called where the check's previous step left focus, never with focus inside the terminal or editor (Alt+Left and
Alt+Right are browser shortcuts Playwright cannot send to the page).

- AC12: (#335, [NV1](../../flows/ia.md#NV1), [NV2](../../flows/ia.md#NV2), [NV3](../../flows/ia.md#NV3),
  [NV7](../../flows/ia.md#NV7)) a traversal to a URL that has become a way into this page: a lesson opened from the
  catalog by a lesson row (the catalog opened by the document load that opened the check), its course crumb, the fixture
  makes that lesson not `ready` (way (4)), Back from the course crumb's entry to the lesson row's; with the read held
  and with none, 10 repetitions each. Sampled as above, with the h1 and `<title>` of the arrival frame. Passes
  when NV1, NV2, NV3 and NV7 hold and the sampler passes: the arrival frame shows "Страница не найдена", never the
  lesson.

## Open questions

None.
