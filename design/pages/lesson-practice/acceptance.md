# Lesson practice step: acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-5, A525-18, F36, F38). The practice step is its own page. Its
internals (environment, status bar, check bar, Проверки, history, actions, reset dialog) are those of
`design/pages/lesson`, which stays normative for them; only the layout is new here.

## Route

`/courses/<course>/lessons/<lesson>/practice`, optional `?tab=checks&attempt=`, signed in only. `<title>` equals the
h1 "Практика: <lesson title>". The bare lesson URL opens this step for a started lesson with a practice step when a
run exists, or no quiz, or the quiz is passed or closed.

## Prototype

`design/pages/lesson-practice/prototype.html`. States by `#state-<name>`; the "Prototype states" bar is prototype
chrome.

Sample data: `ai-for-developers` module 00, lesson 01 "Модель, уровень ризонинга и локальные модели": checks
"Маршрутизация 6 задач: уровень модели, effort, запуск и ограничение" (10 attempts) and the quiz "Квиз: effort,
поверхности и локальные модели" (passed, 0 of 3 failed attempts). `task.md` as in `course/`. Lesson 01 reads "В
процессе" in `default`, `starting`, `result` and `env-error`; in `gated` the quiz is open (no attempt) and lesson 01
reads "Не начат".

Prototype limits:
- `default` is the landing state of the dashboard's and course page's "started lesson" links: the environment is
  already running, Задание selected, no run yet. The app shows `starting` first on a cold entry (A525-5).
- `?arrive=step` focuses the h1 on load (step change stand-in).
- "Проверить" opens `result`; "Перезапустить окружение" and "Сбросить" go back to `default`; "Повторить" in
  `env-error` opens `starting`.
- `gated` drops `data-width="full"` by a page script, since it has no working surface.
- The lesson crumb and lesson 01's row follow frame-and-steps.md "Which step the bare URL opens": in `default`,
  `starting`, `result` and `env-error` lesson 01 is started with the quiz passed (row 3), so they open this page; in
  `gated` it is "Не начат" (row 2), so they open lesson-theory `#state-default`. A link to this page keeps the state
  it is pressed in: the current "Практика" in `gated` carries `#state-gated`; in the four other states the step
  header, the rail and the Sheet are shared, so a page script writes the pressed state into those links
  (`data-keep-state`).
- lesson-quiz draws the same lesson 01: "Квиз, пройден" in the rail and the Sheet opens its `#state-review`; in
  `gated` the rail's "Квиз" and "Открыть квиз" open its `#state-question` (attempt 1, quiz open). "Теория" opens
  lesson-theory `#state-default`; "Далее" opens lesson 02's theory (`#state-prerequisite`).

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F36.1 | `.step-header` in region "Урок" |
| F36.2 | `.env-status` |
| F36.3 | the hint "F6 или Ctrl+Shift+. (клавиша Ю): следующая область" |
| F36.4 | "Проверить" |
| F36.5 | the rail's "Далее" |
| F7.4 | the Задание tab panel |
| F8.1 | the "Создаём окружение" placeholder |
| F8.2 | the Терминал panel |
| F8.4 | the status bar |
| F9.1, F9.2, F9.3 | terminal group, its output, the split handle |
| F11.1 to F11.4 | "Действия", "Перезапустить окружение", the reset dialog, "Сбросить" |
| F13.3, F13.4, F13.5 | the check list after a run, the check bar status, the failed row's message |
| F30.1, F30.3, F30.4, F30.5 | header, "Меню", "Главная", theme toggle |
| F39.1 to F39.3 (from #613) | not drawn here (no bug-hunt lesson in this sample): the key block of a passed or closed bug-hunt check sits in Проверки after the check list and before the history; drawn and specified in `design/pages/lesson` (`#state-key-*`, AC133-AC139) |

## Status

Status: ready

## Purpose

Do the task in the environment and pass the checks; "Проверить" is the one primary action (A525-3).

## Layout and breakpoints

- Frame as `lesson-theory`. `.step-layout[data-width="full"]`: `main` takes the full width beside the rail (from 80rem)
  and holds one bordered `.lesson-layout` (`radius-xl`) that fills the window under the header (`design/system/proto.css`
  "Composition: practice working surface": height `100vh` minus the header and `space-10`, min 34rem).
- From 1024 px two panes: left, region "Урок" (`aria-label`, so no heading precedes the h1): breadcrumb, h1, the step
  nav (below 80rem), then tabs "Задание" and "Проверки"; the check bar under it; the split handle; right, region
  "Окружение": status bar with "Действия" and the F6 hint, tab "Терминал", the terminal.
- Below 1024 px one pane with the switch "Урок" / "Окружение" (`lesson-environment.md` one-pane mode); the check bar
  stays under the lesson pane.
- Rail: "Далее" outline (practice's primary is "Проверить"), "Уроки модуля", the list with "Практика" current.
- No `.step-end-nav` (the step end "Далее" of theory and quiz): the working surface is a box of the window's height,
  so the step header never scrolls away, and the end of a tab panel is not the end of the step
  (`design/system/README.md` "Frame and step layout (#525)").
- `gated`: no lesson layout; the reading column holds the step header and the gate block.

## Components

As `design/pages/lesson` for the internals (Tabs, status bar, Dropdown "Действия", AlertDialog, check rows, check bar,
resizable handle, terminal), plus the frame and rail of #525, Empty (gate block).

## States

| State | What shows | Data |
|---|---|---|
| `default` | environment running, Задание selected, "Проверить" enabled, no run | quiz passed, no run; rows "Не запускалась" and "Пройдено" |
| `starting` | "Создаём окружение" with spinner and timer; "Проверить" `aria-disabled` with the reason "Окружение запускается, проверка станет доступна после запуска"; "Действия" items disabled | first visit |
| `result` | Проверки selected, the routing row failed and open with no press (`checks.md` "When a row is open"; "2 из 6 карточек неверны.", "Неудачных попыток: 1 из 10"), the passed quiz row closed, the check bar "Пройдено: 1 из 2" and "Открыть результаты" | one failed run |
| `env-error` | status "Docker не запущен. Запустите Docker Desktop и нажмите "Повторить"." with "Повторить" and "Подробности" ("docker-unavailable"); "Проверить" disabled, reason "Сначала запустите окружение", and "К окружению" | Docker down |
| `gated` | h1, "Практика откроется, когда квиз будет пройден или закрыт" and "Открыть квиз" (default Button-styled link); no environment starts; rail "Далее" outline. Also reached from an open page: a check start or a terminal ticket refused `practice-locked` re-renders the step as `gated` (notes-only case "practice locked under an open page") | quiz neither passed nor closed, no run |

`gated` is built only after ADR-0015 (PR #356) is accepted. Until then the practice step opens whatever the quiz
state, as today.

Notes-only cases (unchanged from `design/pages/lesson` and the flows): "Запускаем окружение", slow start, start
failed, image missing, limits, no workspace, reconnecting, idle warning (F10) and the stop (F10.3: the status bar
"Окружение остановлено. ..." with "Запустить снова"; focus from the warning to it), the reset dialog open, session
expired, check-state error, closed check, history, from #613 the key block of a bug-hunt check (`checks.md` F39),
one-pane mode, dark scheme, the Sheets open.

Notes-only cases of the quiz gate (`frame-and-steps.md` F36 Error states; `checks.md` F13; `lesson-environment.md` F9):
- Gate unknown: on a lesson with a quiz and a practice step whose check state cannot be read, the step shows only
  the load error: `<title>` and h1 "Не удалось загрузить практику" in a destructive Alert with "Повторить" (the
  course error composition with its own title); no rail, no step header, no task, no check bar, no environment;
  "Меню" in the header stays. "Повторить" reloads the step (`ia.md` R2 page-level retry table): loaded, focus on the
  step h1 ("Практика: <lesson title>", also in `gated`) and `<title>` that h1; failed again, focus on the error h1 and
  `<title>` "Не удалось загрузить практику"; the lesson gone after a deploy, the not-found h1. A lesson with no quiz
  keeps the check-state error in Проверки (B28).
- Practice locked under an open page: a check start ("Проверить") or a terminal ticket (open, renewal, reconnect)
  refused `practice-locked` sets no check bar status line text and no environment status bar text, and the page
  re-renders from the server as `gated` (or as the open step, if the gate opened in between; or as the gate-unknown
  error, if the read fails). While that refresh is pending, further "Проверить" presses are ignored: no second start,
  no text. The terminal does not retry and does not show "Не удалось запустить окружение.". Focus, by where the
  re-render leaves it: on `body`, on `main` or inside `main`, it moves to the step h1 (the pressed "Проверить" is
  gone with the working surface, so this is the usual case); elsewhere (header, rail, an open Sheet) it stays and
  nothing is announced; if an open Sheet's trigger is gone when the Sheet closes, focus goes to the step h1. The
  environment keeps running until the idle stop; the gated page shows none of it, as a reload does.

## Interactions and keyboard

- Arrival by a step change focuses the h1 (inside region "Урок"), also when the link opens the step already shown:
  the lesson crumb and lesson 01's row open this page in `default`, `starting`, `result` and `env-error` and still
  move focus to the h1, in the state they are pressed in; in `gated` they open the theory step (lesson 01 is "Не
  начат"), and the current "Практика" reopens `gated` with focus on the h1. "Открыть практику" from the
  idle stop line of the theory or quiz step lands here, and entering starts the environment ("Запускаем окружение").
- "Проверить" runs the checks; the result selects Проверки and announces "Пройдено: 1 из 2" in the check bar.
- "Открыть результаты" selects Проверки and focuses its h2.
- "К окружению" shows the environment pane and focuses the status action.
- F6 / Ctrl+Shift+. cycles header, "Уведомления", "Урок", "Проверка", "Окружение", rail.
- "Открыть квиз" (`gated`) opens the quiz step, a step change (focus on its h1).

## Copy

| Element | Text |
|---|---|
| h1 | Практика: <lesson title> |
| tabs | Задание; Проверки |
| check bar | Проверить; Открыть результаты; К окружению; Пройдено: 1 из 2 |
| reasons | Окружение запускается, проверка станет доступна после запуска; Сначала запустите окружение |
| status | Окружение работает; Создаём окружение; Docker не запущен. Запустите Docker Desktop и нажмите "Повторить". |
| status actions | Повторить; Подробности; Действия |
| actions menu | Перезапустить окружение; Сбросить рабочую папку; Доступно, когда окружение работает; Режим для экранного диктора |
| reset dialog | Сбросить рабочую папку?; Файлы урока вернутся к исходным, ваши изменения пропадут. Счётчики попыток не обнулятся.; Отмена; Сбросить |
| rows | Не запускалась; Не пройдено; Пройдено; 2 из 6 карточек неверны.; Неудачных попыток: 1 из 10; Неудачных попыток: 0 из 3 |
| hint | F6 или Ctrl+Shift+. (клавиша Ю): следующая область |
| gate | Практика откроется, когда квиз будет пройден или закрыт; Открыть квиз |
| load error (gate unknown, notes only) | Не удалось загрузить практику; Повторить |
| rail | Далее; Уроки модуля; 0 из 6 уроков |
| key block (from #613, F39; notes only) | as `design/pages/lesson` Copy, rows "key heading" to "key unreadable" |

## Accessibility notes

- One h1, in region "Урок"; the regions "Проверка" and "Окружение" carry sr-only h2s after it.
- The split handle is a 24 px wide `separator` (2.5.8); rail links at least 24 px.
- 2.4.11: nothing sticky overlaps the panes; each pane scrolls inside itself.
- Disabled "Проверить" stays focusable with `aria-describedby` on its reason.
- The terminal group has the F6 hint as its description.

## Acceptance checks

- AC1 From 1024 px the page shows the two panes, the check bar and the rail side by side, filling the window.
- AC2 h1 is inside region "Урок" above the tabs "Задание" and "Проверки".
- AC3 "Проверить" is the only default Button in view; the rail's "Далее" is outline.
- AC4 `starting` and `env-error` disable "Проверить" with their reasons.
- AC5 After a run Проверки is selected and the check bar reads "Пройдено: C из N".
- AC6 `gated` (after ADR-0015) shows no environment, the reason and "Открыть квиз", which opens the quiz with focus
  on its h1.
- AC7 In `default`, `starting`, `result` and `env-error` the lesson crumb opens this page in the same state and
  moves focus to the h1; in `gated` the lesson crumb and lesson 01's row open the theory step with focus on its h1,
  and the current "Практика" keeps `gated` and moves focus to the h1.
- AC8 On a lesson with a quiz and a practice step whose check state cannot be read, the practice step's `<title>` and
  h1 are "Не удалось загрузить практику", with "Повторить"; a lesson with no quiz keeps B28 in Проверки.
- AC9 A check start or a terminal ticket refused `practice-locked` shows `gated` with no check bar status line text
  and no environment status bar text; "Проверить" presses while the refresh is pending start nothing; focus follows
  the rule of the notes-only case "practice locked under an open page" (from `main`, the step h1).
- AC10 In `result` the failed routing row is open with no press and the passed quiz row is closed, after the
  run and again after a reload (#609, `design/pages/lesson` AC132).

## Open questions

None for the flows. No system gap: the full-height bordered lesson layout, the tighter
`step-layout[data-width="full"]` padding and the start-aligned `.gated .empty` are in `design/system/proto.css`
("Composition: practice working surface"), and Empty's inventory "Used on" in `design/system/README.md` lists
lesson-practice (the gate block).
