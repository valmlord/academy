# Journey: lesson page and environment

Page: lesson (`/courses/[courseId]/lessons/[lessonId]`). Regions, their order and where `F6` lands: rule
R3 in `ia.md` (Верхняя панель, Уведомления, Урок, Проверка, Окружение). Left pane "Урок": tabs Теория,
Задание, Проверки (Квиз from #36, rule R6). Under it the check bar, region "Проверка". Right pane
"Окружение": a status bar with the environment status, "Действия" and the key hint, then the tab
Терминал (Редактор from #40). Disabled actions follow R1, live regions R2, landmarks and Tab order R4.
While the course cannot be read none of these parts exists: `main` holds only the course error (F7 error
states; "Lesson page by release").
Sources: `docs/learning-process.md` §1, #30 (theory and task on the left, the environment on the right), #31 (create, start, stop, delete; GC; recovery), #32 (terminal over WebSocket,
reconnect), #115 (the agent API key; its note is built by #170), #40 (editor), ADR-0002 (files in a named
volume, Docker Desktop required), ADR-0010, ADR-0011, research §3, §5, §8. #108 settled the states #32 and
#106 shipped (section "Decisions after #32 and #106 (#108)"); #286 settled how the status notes wrap
(section "Decisions (#286)"); #73 designed the editor tab, F12 (section "Decisions (#73)", ADR-0012). Checks
are in `checks.md`, the quiz
in `quiz.md`, the mentor in `mentor.md`.

From #525 (`frame-and-steps.md`) this page is three step pages: the theory step takes F7's Теория (F34),
the quiz step the Квиз tab (F35), and the practice step keeps everything else of this file with the left
pane's tabs "Задание" and "Проверки" (F36, A525-18). Layout by width, one-pane mode, F8-F12 and every rule
below hold on the practice step; "the lesson page" in them reads "the practice step", except F10's idle
warning, which every step page of the lesson shows while its environment runs (A108-8).

"Окружение" (English: environment) is the running container, "рабочая папка" is its files (decision A1 in
the #50 design notes). A lesson without the `workspace` field in `lesson.yaml` has no environment and no
"Окружение" region; the left pane takes the full width.

## Layout by width (decision A8)

For the lesson page whose course was read. While the course cannot be read there are no panes, no switch
and no check bar at any width: `main` holds only the course error, in the catalog's column (F7 error states).

- From 1024 px: two resizable panes side by side, the check bar under the left pane.
- Below 1024 px, down to 320 px: one pane at a time in one area, with the switch "Урок / Окружение" (a
  tab list of two tabs) at the top of the area, the first focusable element of the shown pane's region
  (R3); the check bar stays under the area, full width, at every
  width. The terminal reflows to the area's width (xterm fit, #32 resize), so nothing scrolls sideways
  except long lines inside the terminal's own buffer. This keeps every function, "Проверить" and the
  terminal included, at 375 px and on a 1280 px screen at 200 % or 400 % zoom (WCAG 1.4.4, 1.4.10).
- While the hidden pane needs attention, its switch tab says so in words: "Окружение" gets "остановлено" or
  "ошибка" appended to its accessible name and a status icon; page-level alerts are never inside a pane
  (region "Уведомления", `ia.md`).
- The `F6` cycle is the same in both modes; in one-pane mode reaching the hidden pane switches to it
  (R3).

## Lesson page by release

The parts of the page arrive with their dev issues; each release state is one named state with a fixed
set of tabs and controls (rule R6 in `ia.md`).

- **Course cannot be read** (every release, #83): `main` holds only the course error, the catalog's
  composition (F7 error states); none of the regions "Урок", "Проверка", "Окружение" exists, so none of
  the controls listed below does.
- **M0 lesson** (#30 shipped; #31, #32 and #34 not yet): region "Урок" only, full width at every width,
  so no one-pane switch. Tabs Теория and Задание (Задание only when the lesson has no theory); no
  Проверки tab, no Квиз tab, no check bar (no "Проверка" region), no "Окружение" region, no idle warning.
  Under the lesson header a muted line "Окружение и проверки появятся в следующей версии платформы",
  because the Задание tab describes a terminal and checks the learner cannot reach yet. Controls: skip
  link, top bar, "Войти снова" (F2.1), breadcrumbs, "Показать все" / "Свернуть", prerequisite links
  (F6.2), the tab list, "Содержание" links, "Копировать", source links, "Повторить" (text load error).
  Lesson status stays "Не начат" (R5).
- **M0 lesson with environment** (#31 and #32 shipped, #34 not yet): the M0 lesson plus the "Окружение"
  region, the one-pane switch and F8-F11; still no check bar and no Проверки tab. The M0 line is
  dropped, because the environment explains itself and the page then reads like a lesson with no checks.
  A lesson without the `workspace` field is still drawn as the M0 lesson, the M0 line included, until #34
  ships ([A108-6](#A108-6)).
- **v1 lesson** (#34 shipped): the page as designed in this PR. Tabs Теория, Задание, Проверки; the check
  bar; "Окружение" for a lesson with the `workspace` field. Only `command` checks are listed and run; no
  quiz, mentor or hint control (R6). The lesson prototype of #50 draws this state and the M0 lesson.
- **From #40**: the v1 lesson plus the Редактор tab after Терминал in the "Окружение" tab list, with F12.
  Before #40 the tab list holds Терминал alone (R6).

## Live regions on this page

Rule R2 in `ia.md` names every live container on this page and how it is inserted; this page adds only:

- The environment status text changes when the status changes (creating, starting, running, stopped,
  an error, terminal connection lost, taken over by another tab or restored, an appended note shown).
- The terminal itself is not a live region; xterm.js `screenReaderMode` handles terminal output (F9).
- From #40, the editor status container in the Редактор panel: when it is written, F12 error states.

## F7: Read the theory and the task

**Goal:** understand the problem and what "done" means before practising. Source: learning-process §1
("theory ... starts from a concrete problem"; "task ... what to do and how to tell that it is done");
#30 e2e "see the theory"; G2.

**Entry:** F4.3, F5.4, from #220 F20.3, or a direct link to the lesson. From #525: F34 (theory) and F36
(task; on a lesson with no practice step the quiz step's "Задание" block, open on arrival, A525-17); the lesson type and "Чему научитесь" expanded by default leave the header (`frame-and-steps.md`
A525-16).

**Steps (5):**

1. F7.1 Learner sees the lesson header: breadcrumbs (from #220 the course crumb, `ia.md` A218-8), title, type ("теория", "квиз", "артефакт", "оценка
   агента", "поиск багов", "проект"), "около N мин", and "Чему научитесь" (the lesson outcomes, collapsed
   to the first one with "Показать все" when there are more than two; expanded, the button reads
   "Свернуть").
2. F7.2 Learner reads the Теория tab: a "Содержание" list of the H2 sections at the top, then the
   markdown (tables, code blocks with "Копировать"; a block whose lines overflow scrolls sideways and takes
   Tab, "Code blocks that scroll" below), then "Источники" (title, link, "проверено <date>").
3. F7.3 Learner jumps to a section from "Содержание"; focus moves to that heading.
4. F7.4 Learner switches to the Задание tab: "Что в рабочей папке", "Что сделать", "Что значит
   "готово"", "Как проверяется", "Попытки и подсказки" (the task.md sections, rendered as written).
5. F7.5 Learner copies a command from a code block and pastes it in the terminal (F9).

**Success:** the learner has read the task and knows how it is checked.

**Error states:**
- The course cannot be read when the page opens (any course file; the direct-link entry makes this the
  first thing a learner can meet): the page is the catalog's course error, not a lesson with a gap.
  `<title>` and h1 "Не удалось загрузить курс" (the h1 is the Alert title, `tabindex="-1"`), "Повторить";
  nothing else in `main`: no breadcrumb, lesson header, M0 line, prerequisite alert or tabs, because each
  of them is course data. Not-found ways: `ia.md` page inventory, not-found Route. Regions: `ia.md` R3
  (`main` is the `F6` stop and lands on "Повторить"); top bar: R6, with `aria-current` on neither link and
  "Курс" kept unless the course id is unknown. "Повторить" reloads: the lesson opens with focus on its h1
  (`<title>` the lesson title); a second failure focuses the error h1 (`<title>` unchanged); a course that
  loads while the URL is a way into the not-found page (`ia.md` page inventory, not-found Route) shows the
  not-found page with focus on its h1 (`<title>` "Страница не найдена"; R2, page-level retry table). The
  lesson h1 and error h1 moves happen only while focus is still on "Повторить", on `body` or in `main` (R2,
  retry focus guard). From #220: `ia.md` [ES8](ia.md#ES8), [ES9](ia.md#ES9), [RG1](ia.md#RG1).
- A direct link that is a way into the not-found page (`ia.md` page inventory, not-found Route, ways (3)
  and (4)): the not-found page (`catalog.md` F5 error states).
- theory.md or task.md cannot be read: the tab shows "Не удалось загрузить текст урока" with
  "Повторить"; the other tab and the environment stay usable. The alert's title is an h2 (`tabindex="-1"`)
  at the level of the panel's other h2s (the theory sections, "Содержание", "Источники"), so on Теория it
  comes before the h2 "Источники", which stays.
  "Повторить" reloads: the tab panel opens with focus on it; a second failure focuses the error h2, so a
  screen reader reads "Не удалось загрузить текст урока" and its heading level again; `<title>` unchanged
  (`ia.md` R2, page-level retry table). Both moves happen only while focus is still on "Повторить", on
  `body` or inside that tab panel, and the panel is shown (R2, retry focus guard). When the retry ends
  while its tab panel is hidden (the learner selected another tab, or one-pane mode now shows "Окружение"),
  both outcomes alike make no focus move: a hidden element cannot take focus (HTML focusing steps), so
  focus stays where the learner put it, nothing is announced because nothing becomes visible, and the panel
  shows the text or the error, with focus not moved, at its next showing. When the panel stays shown but
  focus has left it (two panes: "Повторить" pressed, then a click into the terminal or the editor; a
  Shift+Tab to the tab list), focus stays there too, so the terminal keeps its keys and the tab list its
  arrow keys; nothing is owed, because the error stays unchanged in view while the retry runs and a text
  that loads is page content.
- A broken link in "Источники" is not detected by the UI; the dated `checkedAt` tells the learner how old
  it is.
- Copy to clipboard denied by the browser: the button reads "Не скопировано, выделите текст вручную".

**Empty states:** a lesson with no theory.md (a pure quiz lesson): the Теория tab is not shown and the
page opens on Задание. A lesson with no sources: the "Источники" block is not shown.

**Exit:** F7.5 into F9; F13 via "Проверить"; breadcrumbs to the catalog (from #220 F22). From the course error:
"Повторить", or "Главная" / "Курс" in the top bar (R6) until #220; from #220 `ia.md` [ES8](ia.md#ES8), [ES9](ia.md#ES9);
from #525 "Академия" in the header or the Sheet "Меню" (`frame-and-steps.md` A525-8).

**Keyboard path:** the tab list is one Tab stop, arrow keys switch tabs (WAI-ARIA tabs), Tab moves into
the tab panel. "Содержание" links are in order; Enter moves focus to the heading. A code block is "Копировать", then
its `pre` while it overflows; on the `pre` the Left and Right arrow keys scroll it sideways, Tab and
Shift+Tab leave it ("Code blocks that scroll" below). While the course cannot be read: Tab order and `F6`
as `ia.md` R4 and R3 state for that case ("Повторить" is the only control in `main`).

**Code blocks that scroll** (#136; goal: read a long code line with the keyboard, WCAG 2.1.1; F7.2, F7.5):

- Scope: every `.code-block` the lesson Markdown renders, so Теория and Задание alike: both tabs use one
  renderer (`apps/web/components/markdown/lesson-markdown.tsx`), so one rule covers both. A fenced block in a
  quiz explanation takes the same rule and name, without the header (`quiz.md`, "Question block").
- The rule is `design/system/README.md` "Scrollable code": the quiz prompt's rule (#70), moved there by #136
  and applied to every `.code-block` `pre`; this section keeps only what is local to the lesson page.
  Because a second rule for the same element would let the two drift, and the quiz's reasons hold here
  unchanged: a fitting block has nothing to scroll, and a `pre` may not be named without a role (HTML-ARIA,
  `pre`: role `generic`, naming prohibited, https://www.w3.org/TR/html-aria/), while `group` is no landmark,
  which matters on a theory text with many blocks.
- Name: "Блок кода", one fixed string for every block (`ia.md` page copy, row "lesson (F6-F13, F19)").
  Because it is the course's own word (task.md: "ни в одном блоке кода нет больше 15 строк подряд",
  `course/ai-for-developers/00-introduction/04-context-and-planning/task.md`), it stays UI copy rather than
  lesson data, and the alternatives fail on real lessons: the fence language is no name for 11 of the 67
  fences in `course/**/theory.md` and `task.md` (`text`) and absent on 3; a section heading is shared by
  several blocks and absent before the first h2. Several groups with one name on a page are allowed (ARIA
  does not require unique group names). The quiz prompt keeps "Код к вопросу" (#70).
- The group is the `pre` alone; "Копировать" stays outside it, in the header. Because the `pre` is the scroll
  container and the element that takes focus; a group on the whole `.code-block` would either have to be the
  scroll container (the header and its button would scroll away with the code) or be an unfocused wrapper
  whose name only some screen readers read on entry. In reading order the button comes right before the code
  it copies.
- Tab order: "Копировать", then the `pre` while it overflows: DOM order, which is the drawn order (header
  above the code, WCAG 2.4.3). An overflowing block costs two stops and a fitting one one stop; both are
  needed, one to copy and one to scroll.
- The attributes are explicit on purpose. Firefox, and Chrome since 132, make a scroller with no focusable
  child a Tab stop by themselves (https://developer.chrome.com/blog/keyboard-focusable-scrollers), so an
  overflowing `pre` is already a stop there, unnamed; Safari does not, with no plan to
  (https://adrianroselli.com/2022/06/keyboard-only-scrolling-areas.html). `tabindex="0"` is there for Safari
  and `role` plus the name for every browser; do not remove them as redundant.
- Focus ring: on the `pre`, drawn inset, with square corners under the header (`design/system/README.md`
  "Scrollable code"). Because an outside ring on a `pre` with a header above it would cross the header's
  bottom border and run outside the block on the other three sides.
- What changes a block's width on this page, so the decision reruns: a tab panel shown again (a hidden
  panel's `pre` has no width), the split handle, the one-pane switch, window width, zoom, text size.
- Error and empty states: copy denial lengthens the label and wraps the header, but not the `pre`'s width, so
  the stop is unchanged; its "выделите текст вручную" stays a pointer task for a keyboard learner (follow-up
  FU19 in `ia.md`). A block that fits has no stop. A text load error shows no blocks.
- Not in this rule: wide prose tables (`.prose .table-wrap`), the same gap in another composition (FU18). The
  app side is FU17.

**Time limits:** none for reading.

## F8: Start the environment

**Goal:** have a ready environment with the task's working folder when practice begins. Source:
learning-process §1 ("a Docker container created for the lesson from `starter/`"); #31 (idempotent
create, start); ADR-0002; G2.

**Entry:** the lesson page opens (F7.1) for a lesson with the `workspace` field. The environment starts
automatically, because the learner opened the lesson to practise, #31 create is idempotent, and starting
while the learner reads hides the wait (decision A10). From #525 A10 is superseded: the environment starts
when the practice step opens, never on the theory or quiz step, because the idle stop would end an
environment started while the learner reads and, from ADR-0015, the practice may be closed
(`frame-and-steps.md` A525-5); in the `gated` state nothing starts.

**Steps (4):**

1. F8.1 The status bar shows "Создаём окружение" (first visit: container and volume from `starter/`) or
   "Запускаем окружение" (container exists, stopped), with a spinner and elapsed seconds (`role="timer"`).
   Meanwhile "Проверить", when the lesson has a check bar, is `aria-disabled` with the reason "Окружение запускается, проверка станет
   доступна после запуска" (R1).
2. F8.2 The status bar shows "Окружение работает" and the Терминал tab connects (F9). Until the service
   reports the terminal attached, the cursor is hidden and the Терминал tab panel is `aria-busy`; keys typed
   then are dropped, not sent ([A108-7](#A108-7)).
3. F8.3 When the platform runs without an agent API key, the status text adds the key note (error states,
   "Agent API key note"); the terminal works either way.
4. F8.4 Learner sees in the status bar the actions menu "Действия" (F11) and the key hint "`F6` или
   Ctrl+Shift+. (клавиша Ю): следующая область" (on macOS "`F6` (Fn+`F6`) или Ctrl+Shift+. (клавиша Ю):
   следующая область"). The words клавиша Ю name the physical key, because under the Russian layout the key
   labelled `.` on the learner's screen is Ю.

**Success:** "Окружение работает", the terminal prompt is in the working folder.

**Error states:** each names what broke and what to do, in plain words first (research §1: the learner
has little Linux and container experience). "Подробности" holds the workspace service's error code
named in the bullet, nothing else ([A108-3](#A108-3)); a state whose bullet names no code has no
"Подробности". Every state in this list except the key note and the slow start is an error: destructive
status icon, and the one-pane switch suffix "ошибка" (the limits stop: "остановлено").
An appended note (the slow start note and the key note below, the recreated note of F10, "Рабочая папка
сброшена" of F11.4) starts on its own line under the status and wraps; none
is shortened, truncated or given a reserved row. The terminal frame takes the height the status bar leaves.
When that height changes while the terminal is attached, as when the key note appears or goes (also when the
read answers after the attach of a reload), the terminal reflows and sends its size again, and a program
running in the shell gets that resize ([A286-1](#A286-1)).
- Docker not running: "Docker не запущен. Запустите Docker Desktop и нажмите "Повторить"."; code
  `docker-unavailable`.
- Image missing: "Нет образа окружения academy-workspace. Соберите его (см. README) и нажмите
  "Повторить"." The image name is data from `lesson.yaml` `workspace.image`, shown as is; code
  `image-missing`.
- Memory limit hit (ADR-0002): "Окружение остановлено: превышен лимит памяти. Файлы сохранены." with
  "Запустить снова"; code `memory-limit`. Memory is the only limit the service reports as the cause of a
  stop (ADR-0010 item 4: `exit.reason` is `memory-limit` or `exited`); any other stop reads as F10.3.
- Environment rejected: "Нет доступа к этому окружению." with "Открыть курс" (from #220: `ia.md` "Rules
  (#218)" row "course of each control"); code `workspace-identity-mismatch`. The one reachable cause: the
  Docker that runs the lesson holds objects under this environment's names that another version of the
  workspace service created (ADR-0010 item 12), for example after a rollback. Fixing it is an operator's
  job outside the page ([A108-2](#A108-2)).
- Start failed, every other failure to start: the workspace service does not answer (down, unreachable,
  timed out), or answers with an error that has no state above (a 502, another 500, any other refusal) or
  with a body the page cannot read, or a start that `ia.md` [NV2](ia.md#NV2) held back is rejected on a
  restore from the back-forward cache: "Не удалось запустить окружение." with "Повторить", which starts
  again (F8.1). No code is shown, because the unreachable case has none and the learner can act on none of
  the others ([A108-5](#A108-5)).
- Start takes longer than a threshold (parameter `ENVIRONMENT_START_SLOW_SECONDS`, set by #31): the text
  adds "Запуск идёт дольше обычного", with no cancel, because a half-created container is worse than a
  slow one.
- Agent API key note (#115, built by #170; decided in [A108-4](#A108-4)), a warning, not an error: the
  appended note "Ключ API для агента не задан: агент в терминале работает после входа командой /login, в
  каждом уроке отдельно. Чтобы не входить, добавьте ключ в .env и перезапустите платформу." with the
  warning icon before it.
  - Shown only while the status reads "Окружение работает" (the terminal connecting or connected, F8.2),
    and only when the page knows the platform has no key (`hasAgentApiKey` false in `GET /v1/settings`).
    Hidden in every other status, and while the value is unknown (no read has answered, or the latest read
    failed). A read in flight keeps the previous value.
  - Read on page load and again on each attach that gives this page a new shell (the service answers
    `resumed: false`: F9, "New shell after a platform restart", F10.4, F11), because the key reaches only
    shells opened after the platform restarted with it.
  - With the reset note ("Рабочая папка сброшена", F11.4) or the recreated note (F10 error states) the key
    note comes last; both show. The other note goes at the next status change, the key note stays while
    its condition holds.
  - It is part of the status text, so it is announced with it (R2): when the status becomes "Окружение
    работает" and when the note appears.
  - The agent and bash work either way; the note is advice, so it has no action and no "Подробности".

**Empty states:** lesson without the `workspace` field: no "Окружение" region, no F8; from #34 the check
bar still shows for checks that need no environment (before #34: "Lesson page by release").

**Exit:** F8.2 into F9.

**Keyboard path:** no input needed. "Повторить", "Запустить снова", "Открыть курс" and "Подробности"
are buttons in the status bar: `F6` to "Окружение" lands on the status action of the state (R3 table),
then "Подробности", then "Действия".

**Time limits:** start has no timeout of its own in the UI; the slow threshold only changes the text.

## F9: Work in the terminal and leave it by keyboard

**Goal:** run bash and the agent in the environment and get back to the theory without the mouse. Source:
learning-process §1 (Terminal tab, the agent runs here); #32 (xterm.js, resize, reconnect to the same
session); research §8 (keys the agent needs); G2, G6.

**Entry:** F8.2; `F6` or a click into the "Окружение" region.

**Steps (5):**

1. F9.1 Learner moves focus into the terminal: a click, or `F6` to "Окружение" (focus lands as in R3:
   "Действия" while running, or the switch tab "Окружение" in one-pane mode), then Tab to the tab list and
   Tab again to the terminal (one more Tab first in one-pane mode). From #40, with Редактор selected, an
   arrow key in the tab list selects Терминал first (F12).
2. F9.2 Learner types commands and runs the agent; every key goes to the terminal, including Tab, Esc,
   Esc Esc, Shift+Tab, Ctrl+B, Ctrl+C, Ctrl+D, Ctrl+R, Ctrl+X chords (Claude Code keys, research §8), except
   the four region keys below.
3. F9.3 Learner resizes the split between the panes: drag the handle, click it, or focus it and use the
   keys (Split handle below); the terminal reflows (#32 resize). In one-pane mode there is no split; the
   terminal fits the area.
4. F9.4 Learner presses `F6` or Ctrl+Shift+. (previous: Shift+`F6` or Ctrl+Shift+,) to leave the terminal:
   focus moves to the next (previous) region of the `F6` cycle, the shell session keeps running.
5. F9.5 Learner comes back with the same keys (then Tab to the terminal, as in F9.1) or a click; the
   terminal shows the same session with its scrollback.

**Split handle (two-pane mode only):**
- Single pointer, without dragging (WCAG 2.2 SC 2.5.7): a click on the handle (press and release with
  less than 4 px of movement) cycles the preset splits of the left pane, 50 %, 35 %, 65 %, then 50 %
  again. A press that moves further is a drag, which moves the split by the pointer's movement, so the
  handle keeps the offset at which it was grabbed. The library's double-click reset is turned off
  (`disableDoubleClick` on the shadcn Resizable handle, react-resizable-panels `Separator`), because two
  clicks of the cycle would otherwise also reset the split.
- Keyboard (react-resizable-panels `Separator`, docs fetched 2026-10-29): the handle is a focusable
  `separator` with `aria-valuenow`; Left / Right arrow move the split by 5 %, Home / End to the left
  pane's smallest / largest size. These are the effective limits, which dragging also stops at: the larger
  of 25 % and `20rem`, and the smaller of 75 % and the width that leaves "Окружение" `20rem` (at 1280 px:
  25 % and 73 %); `aria-valuemin` / `aria-valuemax` carry them. Enter cycles the same presets as a click (the library's Enter collapse
  toggle does nothing here, because neither pane is `collapsible`). The library's own `F6` (next
  separator) never fires: the page's capture-phase `F6` listener handles the key first (R3; verified by
  the #32 acceptance test, #50 design notes P2).
- Name and hint: accessible name "Граница панелей"; on hover and on focus a Tooltip "Перетащите или
  щёлкните, чтобы сменить ширину", tied with `aria-describedby`. Tab order: R4.

**Leave key decision (decision A2):**
- `F6` / Shift+`F6`, because Esc, Tab and Ctrl+B belong to the agent (research §8), Ctrl+M is Enter in a
  terminal, and VS Code uses `F6` for the same job (research §8). The page intercepts it in a capture-phase
  `keydown` listener before xterm.js handles it, and calls `preventDefault`.
- `F6` alone is not safe: browsers may keep it (Firefox and Chrome use `F6` to move focus to the address
  bar), and on Mac laptops it needs Fn. So a fallback chord does the same: Ctrl+Shift+. / Ctrl+Shift+,
  (matched by `KeyboardEvent.code`). Checked against Claude Code's documented default keybindings
  (code.claude.com/docs/en/keybindings, fetched 2026-10-29): no context binds a Ctrl+Shift+punctuation
  key except Ctrl+Shift+- ("`chat:undo` | Ctrl+\_, Ctrl+Shift+-"), and the reserved list ("Ctrl+M |
  Claude Code always receives it as Enter", Ctrl+[ as Escape, Ctrl+I as Tab, Ctrl+C, Ctrl+D, Ctrl+H)
  does not include it. Ctrl+X is excluded because Claude Code binds chords on that prefix ("Claude Code
  binds these default chords on the `ctrl+x` prefix"). Function keys appear nowhere in that page.
- The hint is visible in the status bar ("Окружение") at all times while the environment runs, and it is
  tied to the terminal's input: xterm's helper textarea gets `aria-describedby` pointing to the hint
  element, so a screen reader reads the way out when focus enters the terminal (WCAG 2.2 SC 2.1.2 No
  Keyboard Trap).
- Not verified: whether `F6` reaches the page's listener before the browser in Chrome, Firefox and Safari.
  This is an acceptance test of #32 (#50 design notes, P2): from the focused terminal, `F6`, Shift+`F6`,
  Ctrl+Shift+. and Ctrl+Shift+, each move focus to the expected region in the latest stable Chrome,
  Firefox and Safari on macOS and in Chrome and Firefox on Linux or Windows. A key that fails in a
  browser is dropped from the hint in that browser, and the fallback chord must pass everywhere. The
  matrix also runs every key with the Russian layout active and with a Ctrl+Shift layout switch turned on
  (Linux, Windows), and in Firefox with Multi-Account Containers installed, because those may take
  Ctrl+Shift+. or the Ctrl+Shift press (#50 design notes, P2).

**Terminal surface:** dark in both themes (tokens `terminal` / `terminal-foreground`, the ANSI palette
and the cursor and selection tokens, #50 design notes §2), because xterm's default ANSI colours are tuned for a dark background and the
learner's agent output uses them. The focus ring of the terminal frame is checked at 3:1 against both the
page background and `terminal`.

**Success:** commands run in the working folder; the learner can switch between reading and the terminal
by keyboard.

**Error states:**
- WebSocket drops: the terminal frame turns dashed in `warning` and hides the cursor, never dimmed or
  made transparent (`design/system/README.md`, dark-mode rules), status "Соединение с терминалом потеряно.
  Переподключаемся...", and
  reconnects to the same session (#32). After a number of failed retries (parameter
  `TERMINAL_RECONNECT_ATTEMPTS`, set by #32): "Не удалось переподключиться" with "Переподключиться".
  "Переподключиться" starts a new reconnect cycle: the status reads "Соединение с терминалом потеряно.
  Переподключаемся..." again (a text change, so it is announced), the button goes and focus moves to
  "Действия" (R2, R3 row "reconnecting"); the cycle ends connected or with "Не удалось переподключиться"
  and "Переподключиться" again. The check bar's "Переподключиться" works the same way (`checks.md` F13
  error states). Typed input during the drop is not sent and not buffered, because replaying keys into an
  unknown shell state is unsafe.
- The environment stopped underneath (idle stop, memory limit, a Docker restart): F10. A restart of the
  platform alone does not stop it (next bullet).
- New shell after a platform restart: restarting the platform ends every terminal session and its
  processes, but the environment keeps running (ADR-0011 item 4, ADR-0002 item 8). The page sees a dropped
  connection and reconnects as in the first bullet; the service has no session left to resume, so the
  terminal attaches to a new shell: the screen clears to a fresh prompt and the status reads "Окружение
  работает". Scrollback and running processes are gone, the files are kept. If the platform is
  back only after the reconnect attempts ran out, "Переподключиться" opens the new shell the same way.
  ([A108-1](#A108-1)).
- Taken over: the lesson's terminal was opened in another browser tab or window. A lesson has one terminal
  session and the newest connection takes it (ADR-0011 items 5 and 6), so this tab's terminal is cut off:
  "Терминал открыт в другой вкладке." with "Открыть здесь". The environment keeps running: muted status
  icon, no one-pane switch suffix, "Действия" items and "Проверить" stay enabled, the key hint stays, the
  terminal frame stays solid with the cursor shown ([A108-5](#A108-5)); keys typed into it go nowhere.
  "Открыть здесь" takes the session back with its output, and the other tab now shows this state.
- Practice locked (#555): a terminal ticket refused `practice-locked` on open, renewal or reconnect (a content
  change locked the quiz gate while the practice page was open, ADR-0015 item 3). It is not `start-failed`: no
  retry, no "Не удалось запустить окружение." and no status bar text; the page re-renders from the server, which
  shows `gated` (`frame-and-steps.md` F36 Error states), so the terminal, the tabs and the check bar go with the
  working surface. Where the re-render leaves focus on `body`, on `main` or inside `main`, it moves to the step h1;
  in the header, the rail or an open Sheet it stays and nothing is announced; if an open Sheet's trigger is gone
  when the Sheet closes, focus goes to the step h1 (`lesson-practice` acceptance, "practice locked under an open
  page"). The environment keeps running until the idle stop (F10); the gated page shows none of it, as a reload
  does. Because the server has just said the step is gated, and a "Повторить" would be refused again.
- Session expired: F2. The status bar keeps the text it showed, notes included, without its status action
  ([A108-7](#A108-7)). When the 401 answers the call or the ticket of a status action or a "Действия" item
  before anything was started, restarted or reset, that text is the text of the current state at the answer
  (the terminal connection is kept through a restart or reset call), not the starting or connecting text the
  press set, and a note shown until the next status change does not come back ([A456-2](#A456-2); `ia.md` R2
  "A press answered 401", B37, B38; FU39).
- The shell process exits (`exit`, Ctrl+D): "Сеанс терминала завершён" with "Открыть новый сеанс"; the
  environment keeps running.

**Empty states:** before F8.2 the terminal area shows the F8 status, not an empty black box.

**Exit:** F9.4; leaving the page (the session keeps running in the environment until the idle stop).

**Keyboard path:** as in the steps. Screen readers: xterm.js `screenReaderMode` is on while the checkbox
item "Режим для экранного диктора" in "Действия" is checked (research §8). It is off by default and the
choice is remembered in this browser for every lesson; when the browser refuses storage it holds until the
page is left. The page never turns it on by itself, because browsers expose no signal that a screen reader
runs (#106, Stepan's D7). "Переподключиться", "Открыть здесь" and "Открыть новый сеанс" are the status
bar's status action, so `F6` to "Окружение" lands on them (R3).

**Time limits:** idle stop of the environment, see F10.

## F10: Come back to a stopped environment

**Goal:** close the browser and return later to the same files. Source: learning-process §1 ("Files are
kept in a volume, so you can close the browser and come back later"); ADR-0002; #31 (GC of abandoned
containers, recovery after restart); research §5, §9 (Codespaces separates "stopped, files kept" from
"deleted"); G3.

**Entry:** the learner opens a lesson whose environment was stopped (idle stop, memory limit, a Docker
restart); or the environment is stopped by the idle stop while the page is open; or the idle warning
appears. A restart of the platform alone stops no environment (F9 error states, "New shell after a
platform restart").

**Steps (4):**

1. F10.1 Idle warning, only when the server reports an idle limit: a non-modal alert in the region
   "Уведомления" (under the top bar, outside both panes, so it is visible whichever pane is shown),
   "Окружение остановится через N мин без активности. Файлы сохранятся." with "Продолжить работу". N is
   the service's lead time, `stopAt` minus `warningAt` in the workspace's `idle` (ADR-0010 item 5), which
   equals `ENVIRONMENT_IDLE_WARNING_MINUTES`.
2. F10.2 Learner presses "Продолжить работу" (counts as activity) or ignores it.
3. F10.3 After the stop the status bar reads "Окружение остановлено. Файлы в рабочей папке сохранены.
   Запущенные процессы завершены." with "Запустить снова"; the idle warning's text is cleared from
   "Уведомления" (R2; focus moves as R2 says when it was inside). From #525 this is the practice step's
   stop; on the theory and quiz steps, which have no status bar, the warning's text is replaced by the idle
   stop line with "Открыть практику", and focus in the warning moves to that link (`frame-and-steps.md` F36
   time limits, "The stop, by step type").
4. F10.4 Learner presses "Запустить снова" (or opens the lesson again, which starts it automatically,
   F8.1); the terminal opens a new session in the same working folder.

**Success:** the files are as the learner left them; only processes and terminal scrollback are gone, and
the stopped state says so.

**Error states:** restart fails: F8 error states. The volume is gone (GC deleted it, or Docker data was
wiped): "Рабочая папка не найдена, создано новое окружение из исходных файлов урока." appended to
"Окружение работает" in the status text after F8.2 until the next status change (it wraps as F8 error
states (intro) say), because silently giving the learner starter files would look like lost work with no explanation.
"Продолжить работу" answered 401 (the session ended): F2; the warning went at the press, so F2's alert is the
whole answer, set again when it already showed (`ia.md` R2 "A press answered 401"; in the app since #569,
FU39).

**Empty states:** none.

**Exit:** F10.4 into F9.

**Keyboard path:** `F6` reaches "Уведомления" (R3); focus lands on "Продолжить работу". The warning
is text inserted into the always-present `role="status"` container (R2), announced once, and it does not
steal focus from the terminal. After "Продолжить работу" focus returns where it was (R2).

**Time limits:** the idle limit is the service's parameter `ENVIRONMENT_IDLE_STOP_MINUTES` (default 30,
ADR-0010 item 5). The warning appears `ENVIRONMENT_IDLE_WARNING_MINUTES` before the stop (default 5; WCAG
2.2 SC 2.2.1 asks for a warning and at least 20 seconds to extend with a simple action). When the service
reports no idle limit for the workspace (`idle` is `null`), no alert is shown and F10 starts at F10.3.
Activity is what the service counts (ADR-0010 item 9 as amended by #32, #101 and #106; ADR-0011 item 8):
terminal input, a terminal resize and terminal output while a browser is attached to the session, a check
run (from its start to its end), "Продолжить работу", and from #40 input in the editor (F12 time limits,
ADR-0012 item 7). Output while no browser is attached does not
count, so an agent left working with every tab of the lesson closed can be stopped mid-run
([A108-8](#A108-8)). From #525 the warning shows on every step page of the lesson while its environment
runs, and on the theory and quiz steps the stop replaces it with the idle stop line (F10.3; A108-8;
`frame-and-steps.md` F36 time limits). A countdown of the session lifetime is not shown (F2).

## F11: Reset the working folder or restart the environment

**Goal:** start the task over from clean files, or recover a stuck environment without losing files.
Source: task.md "Сброс урока или рабочей папки счётчик не обнуляет" (L1, L3; research §4); #31 (stop,
delete, recovery).

**Entry:** "Действия" menu in the "Окружение" status bar.

**Steps (4):**

1. F11.1 Learner opens "Действия": "Перезапустить окружение", "Сбросить рабочую папку", and the
   checkbox item "Режим для экранного диктора".
2. F11.2 Learner chooses "Перезапустить окружение": no confirmation, because files are kept; the status
   bar goes through "Запускаем окружение" (F8.1) and the terminal opens a new session. The flow ends here
   for a restart.
3. F11.3 Learner chooses "Сбросить рабочую папку": a confirmation dialog (AlertDialog) "Сбросить рабочую
   папку?" with "Файлы урока вернутся к исходным, ваши изменения пропадут. Счётчики попыток не
   обнулятся.", "Сбросить" (destructive) and "Отмена" (default focus).
4. F11.4 After "Сбросить", the environment is recreated from `starter/`: the status bar goes through
   "Создаём окружение" (F8.1, a new container and folder), then the status text reads "Окружение работает"
   with the appended note "Рабочая папка сброшена" (announced once, until the next status change; it wraps
   as F8 error states (intro) say).

**Success:** a running environment with the expected files; attempt counters unchanged.

**Error states:** a check is running: both actions are `aria-disabled` with the reason "Дождитесь
окончания проверки" (R1), because a reset under a running check would grade half-deleted files. The
environment is not running (creating, starting, stopped, an F8 error): both are `aria-disabled` with
"Доступно, когда окружение работает" (R1), because the status bar's own action already starts it.
A run this page does not know of is going (started in another tab, #34 lock): the server refuses the
action, the dialog (if open) closes, nothing is restarted or reset, and the page attaches to the run as in
`checks.md` F13 error states: the check bar announces "Идёт проверка", both items become `aria-disabled`
with "Дождитесь окончания проверки", and focus returns to "Действия". The terminal connection open at the
press was kept through the call, so the status bar and the Терминал panel show its current state at the
answer, by the notes rule of [A456-2](#A456-2) ([A456-3](#A456-3); in the app since #570, FU39). No new
text is needed, because the status line already says why. Recreate or restart fails: F8 error states, whose action starts what is left
(the old folder, if the reset failed before it was deleted); the text does not say whether the folder was
reset ([A108-9](#A108-9)). The session ended (the restart or the reset is answered 401): nothing is restarted
or reset; both items become `aria-disabled` with "Сначала войдите снова" (R1) until the page is loaded
again; F2's alert answers the press, set again when it already showed; then, no sooner than
`CHECK_STATUS_TEXT_GAP_MS` after the alert's text, the status bar shows the text of the terminal
connection's current state at the answer, without its status action and without "Рабочая папка сброшена"
or the recreated note, which ended at the press's status change ([A456-2](#A456-2)); the connection open at
the press was kept through the call and the Терминал panel, never made busy for it, shows that same current
state ([A456-3](#A456-3)); focus stays on "Действия" (`ia.md` R2 "A press answered 401", B37, "Two live texts
from one 401"; in the app since #486, #570 and #569, FU39; the gap counted from the alert's set time since
#718). A restart or reset that succeeded and whose ticket is then answered 401: F9 "Session expired"; the bar
keeps the text it shows ([A108-7](#A108-7)), because the restart or reset happened.

**Empty states:** none.

**Exit:** F11.2 or F11.4 into F9; "Отмена" or Esc returns focus to "Действия".

**Keyboard path:** `F6` to "Окружение" lands on "Действия" (from inside the terminal: Shift+`F6`, then
`F6`), Enter, arrow keys, Enter. In the dialog focus starts on "Отмена"; Tab cycles inside the dialog; Esc
cancels. While the menu or the dialog is open `F6` does nothing, as while any menu or modal dialog is open
(`ia.md` R3).

**Time limits:** none. The course text's "сброс урока" and "сброс рабочей папки" are one UI action,
"Сбросить рабочую папку" (assumption A11 in the #50 design notes).

## F12: Edit files in the editor (M4)

**Goal:** edit the working folder's files in a full editor next to the terminal, and get back to the lesson
with the keyboard. Source: learning-process §1 ("Editor: code-server (arrives in M4)"); #40; #73 ("Edit
lesson files in the browser and get back to the lesson with the keyboard"); tasks that ask the learner to edit
a file by hand (`course/ai-for-developers/01-spec-driven-development/04-spec-adr-tasks/task.md`, "отредактируйте
его сами"), while the learner has little Linux experience and works in a GUI editor every day
(`.claude/learner/profile.md`). No task requires the editor, so every lesson stays doable in the terminal alone.

The editor is code-server (VS Code in the browser) in the lesson's environment, shown in a frame in the
Редактор tab panel. What the page needs from the workspace contract to build it: ADR-0012. Decisions and their
reasons: section "Decisions (#73)" ([A73-1](#A73-1) to [A73-10](#A73-10)).

**Entry:** the Редактор tab in the "Окружение" region, from #40 ("Lesson page by release"). The page opens
with Терминал selected, on every visit, because the terminal is where practice starts and the editor costs
memory only once it is opened ([A73-6](#A73-6)).

**Steps (6):**

1. F12.1 Learner selects the Редактор tab: a click, or in the tab list the arrow keys (automatic activation,
   as every tab list on the page). The Терминал panel stays mounted and keeps its session, its size and its
   scrollback; the hidden panel is hidden the way R3's one-pane bullet hides the hidden pane (out of sight,
   unreachable by pointer, keyboard and the accessibility tree, still laid out), so the terminal keeps its
   fitted size and sends no resize. The same holds for the Редактор panel while Терминал is selected.
2. F12.2 While a load runs (the load rule, "States of the Редактор panel"), the panel shows "Загружаем
   редактор" with a spinner and is `aria-busy` until the load ends: the editor reports itself ready (the
   ready signal, ADR-0012), the load fails (error states), or the frame is removed (the table). The editor starts on the first showing of the panel, never with the page ([A73-6](#A73-6)).
   The frame is in the DOM while it loads but not shown and not focusable.
3. F12.3 The editor shows the working folder, `/workspace/home/work`, so its file tree lists what `ls` lists
   in the terminal. The frame's accessible name is "Редактор". Learner moves focus into the editor: a click,
   or Tab from the tab list (keyboard path below).
4. F12.4 Learner edits files. Every change is saved by itself after the save delay, about a second after
   the last key (its value: ADR-0012 item 3; [A73-4](#A73-4)), so the terminal, the checks and a reload see
   the file as it is on screen; a check started within the save delay of the last key grades the version
   before it. The terminal
   session keeps running in its tab; files changed from the terminal or by the agent show up in the editor.
5. F12.5 Learner presses `F6` or Ctrl+Shift+. (previous: Shift+`F6` or Ctrl+Shift+,) inside the editor: focus
   moves to the next (previous) region of the `F6` cycle, exactly as from the terminal (F9.4,
   [A73-1](#A73-1)). The editor keeps its open files and cursor.
6. F12.6 Learner comes back with the same keys, then Tab from the tab list (keyboard path), or a click; the
   editor shows the same files.

**Success:** the changes are saved in the working folder, the terminal sees them, and the learner moves
between the lesson and the editor by keyboard.

**States of the Редактор panel.** The status bar owns every environment state (F8-F11) and its action; the
panel shows only what the editor area holds. One rule, the load rule, decides when the editor loads:
whenever the Редактор panel is shown, the environment status is "Окружение работает" (the key note included) or a terminal state
that leaves the environment running (reconnecting, reconnect failed, taken over, shell exited), the panel
holds no frame (loading or ready), and no load has failed since the last start, a load starts (F12.2). A
failed load is held as "does not respond" (error states): no load starts by itself until "Перезагрузить
редактор" or the next start, that is, the next time the status passes through "Создаём окружение" or
"Запускаем окружение" (F8.1; a restart, a reset, and every start after a stop or an error do); a new page
has no failed load. In every other status the frame is removed and the panel shows the line of the row below.

| Environment | Редактор panel |
|-------------|----------------|
| creating, starting, slow start (F8.1); stopped (F10.3); limits hit; Docker not running, image missing, start failed, environment rejected (F8 error states) | no frame; the muted line "Редактор откроется, когда окружение запустится", because the status bar above already names the state and holds its action |
| running, Терминал selected and the editor not opened on this page | nothing loaded; the editor loads at the panel's first showing (the load rule) |
| running, loading | "Загружаем редактор" with a spinner, panel `aria-busy` (F12.2) |
| running, ready | the frame, named "Редактор" |
| running, the editor does not respond | "Редактор не отвечает" with "Перезагрузить редактор" (error states); no load starts by itself (the load rule) |
| reconnecting, reconnect failed, taken over, shell exited (F9 error states) | unchanged: these are states of the terminal's connection or shell, and the editor has its own |
| restart (F11.2), reset (F11.4) | the frame is removed while the status passes through "Запускаем окружение" or "Создаём окружение", which is a start, and loads again by the load rule, so after a reset the editor opens the new starter files |
| session expired (F2.1) | no frame; the muted line "Редактор откроется после входа" ([A73-7](#A73-7)) |

The one-pane switch suffix ("ошибка", "остановлено") stays an environment matter: an editor that does not
respond while the environment runs adds no suffix and no status bar text, because the status bar is about
the environment, which still runs. The frame's surface is dark in both page themes ([A73-8](#A73-8)), like
the terminal surface (F9).

**Error states:**
- The editor does not respond: no ready signal within `EDITOR_READY_TIMEOUT_SECONDS` (a parameter #40 sets
  from the measured start of code-server) after a load starts. A load is every load the page starts and
  every load of the frame itself (a reload VS Code starts from its own dialog included), so a reload that
  fails also ends here. The frame is removed and the panel's `aria-busy`, when set, with it; the panel shows
  "Редактор не отвечает" with "Перезагрузить редактор", and the load rule holds the state. The text is the
  editor status container's text (`ia.md` R2). When the state begins while the Редактор panel is shown, the
  text is set in the order of the quiz load status container (`quiz.md` "The quiz load status container"):
  one rendered frame after `aria-busy` is removed, the text gap (`CHECK_STATUS_TEXT_GAP_MS`) after the check
  bar status line's last text when that text is younger than the gap, and the minimum age
  (`QUIZ_LOAD_STATUS_MIN_AGE_MS`) after the container entered the accessibility tree, which it leaves and re-enters at every
  Терминал / Редактор switch (F12.1); so it is announced. When the state begins while the panel is hidden,
  the text is set at once and is not announced; the learner sees it at the next showing, as page content.
  If focus was in the frame, it moves to "Перезагрузить редактор" (R2, "Focus after a background change",
  item 4).
- "Перезагрузить редактор" starts the editor again when its process is not running and loads the frame
  again: the panel shows "Загружаем редактор" (F12.2). Focus moves to the Редактор tab (R2, "Focus when an
  activated control removes itself"); it does not move into the editor when it is ready, because the learner
  may have moved on meanwhile; Tab enters it.
- Every way out of "does not respond": "Перезагрузить редактор", the environment stopping or failing, a
  start (restart, reset), the session expiring, leaving or reloading the page. Each empties the editor status
  container, silently (an emptied live region announces nothing), and drops a write still waiting, so the
  next failure sets its text into an empty container and is announced again; a new page has it empty from
  load (R2). When a way other than its own press removes "Перезагрузить редактор" while it holds focus,
  focus moves as R2 item 4 says: the R3 row of the new state.
- The connection inside the editor drops while the environment runs (the editor's own connection to
  code-server, not the terminal's): code-server's own reconnect message inside the frame; the page adds
  nothing ([A73-7](#A73-7)).
- The environment stops or fails underneath (idle stop, memory limit, a Docker restart, F10; F8 errors): the
  frame is removed by the table above, so the editor never shows its own error for a cause the status bar
  already names. Focus in the frame moves as R2 item 4 says: the R3 row of the new state; the same holds
  when a restart, a reset or the session expiring removes the frame. Saved files stay; an edit made within the save delay before the stop can be lost ([A73-4](#A73-4)).
- Reset while the editor is open (F11.3-F11.4): the confirmation's "ваши изменения пропадут" covers the
  editor too; the frame reloads by the table above and opens the new starter files.
- Two browser tabs on the same lesson: the editor is not taken over like the terminal (F9); both tabs may
  hold an editor on the same files (ADR-0012, check 15, with its fallback).

**Empty states:** a lesson without the `workspace` field has no "Окружение" region and so no Редактор tab
(F8 empty states). An empty working folder shows an empty file tree; that is the starter's content, not a
state of the page.

**Not in this flow:** uploading or downloading files through the editor, installing extensions, a second
terminal inside the editor (code-server's own terminal is hidden, [A73-3](#A73-3)), the port preview of
servers the learner runs, a Russian editor interface, choosing the editor's theme ([A73-8](#A73-8),
[A73-9](#A73-9)).

**Exit:** F12.5 to another region; the Терминал tab (F9); leaving the page (the frame goes with the page;
code-server keeps running in the environment until the environment stops, ADR-0012; the files stay).

**Keyboard path:**
- In: `F6` to "Окружение" lands as R3 says ("Действия" while running, the switch tab "Окружение" in one-pane
  mode), then Tab to the tab list, Right arrow (or Left) to Редактор, then Tab into the editor (one more Tab
  first in one-pane mode, as F9.1). The Редактор panel has no Tab stop of its own, like the Терминал panel:
  Tab from the tab list reaches the frame when it is shown, "Перезагрузить редактор" when the editor does not
  respond, and otherwise leaves "Окружение". Where focus lands inside the editor on that Tab, and that it
  returns to the place it had when the learner left, is VS Code's (ADR-0012, check 4).
- Inside: every key goes to the editor, Tab included (VS Code keeps Tab in a file it edits and moves focus
  between its own controls elsewhere), except the four
  region keys `F6`, Shift+`F6`, Ctrl+Shift+., Ctrl+Shift+,. VS Code's own `F6` (move between its parts) and,
  on Windows and Linux, its Ctrl+Shift+. and Ctrl+Shift+, are therefore not available inside the editor;
  VS Code's parts stay reachable by its own commands (Ctrl+Shift+E the file tree, Ctrl+1 the editor, `F1`
  the command palette with "View: Focus Next Part") ([A73-1](#A73-1)).
- Out: `F6` / Shift+`F6` or the chord, from anywhere in the editor, VS Code's own menus and widgets inside the
  frame included, because they are not page menus or dialogs (R3's "cycle is off" bullet is about the page's
  own). The key hint in the status bar is unchanged and stays visible; it is tied to the frame with
  `aria-describedby` as to the terminal's input (F9, "Leave key decision"). Where a browser does not let
  the keys leave the editor (ADR-0012, check 1), the hint in that browser, and only there, ends with "; из
  редактора: Ctrl+M, затем Tab" (macOS: "; из редактора: Ctrl+Shift+M, затем Tab"; VS Code's own way out:
  that key makes Tab move focus, then Tab leaves the frame) ([A73-1](#A73-1)).
- Screen readers: the frame is named "Редактор"; inside it VS Code's own screen reader support applies
  (Alt+`F1` opens its accessibility help).

**Time limits:** the environment idle stop applies (F10). Input in the editor counts as activity: a key, a
paste or a pointer press inside the frame moves the idle window, reported at most once per 30 s per page,
the terminal's cadence; an open editor that nobody touches does not count, so a forgotten tab still lets the
environment stop ([A73-5](#A73-5)). The first such input on a page also starts the lesson (`ia.md` R5). The
editor itself has no timeout besides `EDITOR_READY_TIMEOUT_SECONDS` for a load.

## Decisions after #32 and #106 (#108)

#32 and #106 shipped the environment before the design had every state. #108 records what the design now
follows. Each decision says where its behaviour is stated; it is stated only there. A108-1 to A108-4 and
A108-11 were decided for #108 by the orchestrator on Stepan's behalf, from the sources each one names.

- <a id="A108-1"></a>**A108-1. New shell after a platform restart: no notice of its own.** Because it matches the shipped
  app, and the page cannot tell why the shell is new (a restarted service, or a shell that ended while no
  browser was attached). A Docker restart stops the environment (F10); a platform restart ends the shell
  only. Stated in: F9 error states, "New shell after a platform restart".
- <a id="A108-2"></a>**A108-2. Environment rejected keeps "Нет доступа к этому окружению." with "Открыть
  курс".** Because it matches the shipped app and the cause is an operator situation that nothing on the
  page fixes. "Another user's environment" and a hand-edited URL cannot reach it: the service takes the user
  from the session (ADR-0011 item 3). Stated in: F8 error states.
- <a id="A108-3"></a>**A108-3. "Подробности" of the environment shows the service's error code only.**
  Because ADR-0010 item 6 and Stepan's D3 (both cited in item 1 of the #106 deviations) keep Docker's text
  out of the service's answers, and its messages are English developer text; the code is what a bug report
  needs. The check row and attempt "Подробности" keep their own rule (`checks.md` F13, `progress.md` F19).
  Stated in: F8 error states.
- <a id="A108-4"></a>**A108-4. The agent API key note.** Copy written for #108 from the facts in the owner
  comment on #108 of 2026-11-16 (#115), because the agent works after `/login` and web cannot know whether
  the learner logged in; warning icon, because the note asks for an action that saves a login in every
  lesson; shown with "Окружение работает" only, because it is advice about using the terminal; re-read on
  each new shell, because only a new shell gets a key added later. IDs kept for #170: step F8.3, prototype
  `#state-api-key`. Stated in: F8 error states, "Agent API key note".
- <a id="A108-5"></a>**A108-5. The D8 states.** Copy and actions are Stepan's (#32 D8, recorded in #108's
  body): taken over "Терминал открыт в другой вкладке." with "Открыть здесь", start failed "Не удалось
  запустить окружение." with "Повторить". Icons as shipped (#106 item 8): start failed is an F8 error like
  Docker down; taken over leaves the environment running, like shell exited. Taken over keeps a solid frame
  with the cursor shown, because the dashed frame means "reconnecting" and here the page is not, and the
  status action names the one way back. Stated in: F8 and F9 error states.
- <a id="A108-6"></a>**A108-6. A lesson without `workspace` before #34 is drawn as the M0 lesson.** As
  shipped. Its M0 line says the environment will come, which is not true for such a lesson; accepted,
  because every `lesson.yaml` of the course has the field, and from #34 the lesson renders as the v1 lesson
  without "Окружение". Stated in: "Lesson page by release".
- <a id="A108-7"></a>**A108-7. Two shipped details accepted.** The cursor hidden and the panel busy until
  the terminal is attached, because keys sent then would be lost; session expired keeps the status text
  without its action, because the action would fail without a session (after a press answered 401, the text
  of the current state at the answer, [A456-2](#A456-2)). Stated in: F8.2; F9 error states; `ia.md` R3.
- <a id="A108-8"></a>**A108-8. Activity is what the service counts.** Because the service owns the idle
  stop (ADR-0010 item 9 as amended). The case left: an agent working with every tab of the lesson closed can
  be stopped. From #525 the warning shows on every step page of the lesson while its environment runs
  (theory, quiz and practice step), not only where the environment panel is drawn, because reading the
  theory again or taking the quiz between runs counts no activity and the WCAG 2.2.1 warning must still
  reach the learner; the case left widens to every step page of the lesson closed or another page shown
  (`frame-and-steps.md` F36 time limits). Stated in: F10 time limits.
- <a id="A108-9"></a>**A108-9. A reset that failed shows the F8 error only.** As shipped (#106 item 12),
  because the "Рабочая папка сброшена" note shows only after a reset that finished, and after an error the
  page cannot tell a deleted folder from one that was kept. Stated in: F11 error states.
- <a id="A108-10"></a>**A108-10. Settled with nothing to change.** F9 "the terminal dims": #69 (PR #123)
  already made it a dashed `warning` frame with the cursor hidden, no opacity, which the app draws. The R3
  landing on "Действия": #106 renders "Действия" in every environment state, so every R3 row has its
  target.
- <a id="A108-11"></a>**A108-11. A press on the split handle closes its tooltip.** As shipped (#106 item
  16), because a press is a user action, which WCAG 1.4.13 allows to dismiss the tip, and it keeps a click
  from leaving the tip pinned open. Stated in: `design/system/README.md` "Tooltip" and the lesson acceptance
  notes, "Handle tooltip (1.4.13)" (author phase of #108).

**#106 deviations** (owner comment on #108 of 2026-11-11, items 1-16). "Accepted" means the design follows
the app.

| # | Outcome | Stated in |
|---|---------|-----------|
| 1 | accepted ([A108-3](#A108-3)) | F8 error states |
| 2 | accepted | F9 keyboard path |
| 3 | accepted | F8 error states, memory limit |
| 4 | accepted | F9 "Split handle" |
| 5 | accepted; the prototype still jumps to the pointer (a prototype limitation of the lesson page) | F9 "Split handle" |
| 6 | accepted | `ia.md` R3, one-pane bullet |
| 7 | accepted | F11.2, F11.4 |
| 8 | accepted ([A108-5](#A108-5)) | F8 error states (intro), F9 error states (taken over) |
| 9 | accepted | `ia.md` R3, the bullet on an open dialog or menu |
| 10 | accepted | F10.1 |
| 11 | accepted; the prototype's menu is not modal (a prototype limitation) | `ia.md` R3, the bullet on an open dialog or menu |
| 12 | accepted ([A108-9](#A108-9)) | F11 error states |
| 13 | accepted | Sources; F8 error states, "Agent API key note" |
| 14 | accepted: the terminal keeps `12rem` and the pane scrolls; the `1rem` under the terminal at the end of that scroll is not kept, because a tab panel that cannot shrink below its content would let the terminal grow with the window and never shrink back | this row (the lesson acceptance notes, Layout, point here) |
| 15 | accepted | `ia.md` R2 (citation) and FU11; `quiz.md` |
| 16 | accepted ([A108-11](#A108-11)); the prototype keeps the tip open on a press (a prototype limitation) | `design/system/README.md` "Tooltip"; lesson acceptance notes, "Handle tooltip (1.4.13)" |

## Decisions (#286)

#286 asked whether the agent API key note may wrap the status bar and take terminal rows. Decided by the
orchestrator on Stepan's behalf, from the #286 research (`plans/286-research.md`). As in "Decisions after #32
and #106 (#108)", each decision says where its behaviour is stated; it is stated only there.

- <a id="A286-1"></a>**A286-1. Notes wrap the status text; the terminal takes the height that is left.**
  Because the key note's facts (a `/login` in every lesson; the key in `.env` and a platform restart) are why
  it exists (A108-4), and they fit one line at none of the measured viewports: unwrapped the note is 1251 px
  wide at 14 px (prototype, Chromium; 1250 px in WebKit). It takes 3 lines at 1280x720 and 1280x800 and 5 at
  1024x720 (two panes, 50 %), and 3 at 768x1024, 5 at 375x667 and 6 at 320x568 (one pane); prototype,
  Chromium and WebKit on macOS, the same counts in both. The cost at 1280x720 (two panes, 50 %), the CI viewport: the status bar
  grows from 79 to 127 px, 3 terminal rows (prototype, Chromium; the app on CI, Chromium on Linux, sent 30
  rows, then 27). At 375x667 and 320x568 (one pane) the terminal frame is already at its `12rem` floor, so its
  rows stay and the pane scrolls, as the #106 deviations table, row 14, already accepts (at 375x667 82 px of
  the frame lie below the pane's bottom, at 320x568 the whole frame; prototype, Chromium); taller one-pane
  viewports lose rows instead (375x812: 21 to 13 rows; prototype, Chromium). Sending the size again to a
  running program is accepted, because the shell's size then matches the grid the learner types into.
  The note has no dismiss: A108-4 stands. Stated in: F8 error states (intro); F10 error states and F11.4
  point there.

## Decisions (#73)

#73 designed the editor tab (D5 of the #50 design notes) from the #73 research (`plans/73-research.md`,
section 8, P1-P10). Decided by the orchestrator on Stepan's behalf; the two that are security choices
([A73-2](#A73-2), [A73-10](#A73-10)) are recommendations that #40's security review and Stepan's acceptance
of ADR-0012 settle. Each record holds the decision's reason only. Its behaviour is stated in F12 (and
`ia.md` where named), its contract in ADR-0012, which points to F12 for behaviour and does not restate it;
"Stated in" lists every place that states either, and nothing else states them.

- <a id="A73-1"></a>**A73-1. The editor is left with the terminal's keys (research P1, option L1).** Because
  the page teaches one region rule ("from anywhere on the page", `ia.md` R3) with one hint, and the learner
  reaches VS Code's parts by mouse or by its own commands, so losing VS Code's `F6` inside the editor costs
  little. Keys typed in a frame are dispatched in the frame's document, not to the page's listener (DOM
  event dispatch; ADR-0012 check 1 proves it for code-server), so the page must receive them from inside
  the frame. VS Code's own way out is the fallback only for a browser where that fails, because a hint with
  two ways out everywhere would teach a key the learner does not need. Stated in: F12.5, F12 keyboard path;
  `ia.md` R3 (the `F6` cycle) and the page copy row of the hint; ADR-0012 item 2 (a), its Alternatives (L2,
  L3) and checks 1-3.
- <a id="A73-2"></a>**A73-2. Origin: a separate loopback origin, recommended (research P2).** Because
  code-server, the previews it renders and files the agent wrote would otherwise run with the learner's
  session on the platform's own origin. The page's needs are the same under either option (ADR-0012 item
  2). Left to #40's security review and Stepan. Stated in: ADR-0012 item 5 and its Alternatives (same
  origin).
- <a id="A73-3"></a>**A73-3. code-server's own terminal is hidden (research P3).** Because its shells would
  differ from the Терминал tab's (no agent API key, no takeover, no reconnect state, not ended by the
  service), and two terminals with different rules confuse a beginner; the Терминал tab is the one terminal.
  Stated in: F12 "Not in this flow"; ADR-0012 item 3 and check 13.
- <a id="A73-4"></a>**A73-4. Every change is saved by itself (research P4).** Because checks grade the files
  on disk (`checks.md` F13), so what the learner sees must be what is checked; saving open files when
  "Проверить" is pressed would need the page to talk to the editor at that moment and fails when it does
  not answer; its cost, a check within the save delay, is accepted for that. Stated in: F12.4, F12 error
  states (an edit lost to a stop); ADR-0012 item 3 (the delay) and its Alternatives.
- <a id="A73-5"></a>**A73-5. Editor input counts as activity and starts the lesson (research P5).** Because
  without it a learner who only edits is stopped after `ENVIRONMENT_IDLE_STOP_MINUTES`, and an edit is the
  same kind of work as a command in the terminal. Input, not an open connection: code-server's connection
  heartbeat would keep every open lesson page's environment alive and remove the idle stop. Stated in: F12
  time limits (the behaviour and the cadence); F10 time limits; `ia.md` R5; ADR-0012 items 2 (b) and 7, its
  amendments to ADR-0010 item 9, ADR-0011 item 9 and ADR-0007 item 5, its Alternatives (the heartbeat) and
  check 9.
- <a id="A73-6"></a>**A73-6. The editor loads at the first showing of its tab and stays while the page lives
  (research P6).** Because it shares the environment's 2 GB with the agent and a learner who never opens it
  should not pay for it, and reloading it at every tab switch would lose its open files. Stated in: F12
  entry, F12.1, F12.2, "States of the Редактор panel"; ADR-0012 item 3 (started on the first editor request)
  and its Alternatives.
- <a id="A73-7"></a>**A73-7. One message per cause (research P7).** A dropped connection inside a running
  environment is code-server's to show and recover, because the page cannot see that connection and the
  status bar is unchanged; a stopped environment, an environment error or an expired session removes the
  frame, because the status bar or "Уведомления" already names the cause and its action, and an editor left
  in place would add its own reconnect message for the same cause. Stated in: F12 "States of the Редактор
  panel", error states.
- <a id="A73-8"></a>**A73-8. A dark editor in both page themes, its interface in English (research P8).**
  Dark, because the "Окружение" region's working surface is already dark in both themes (F9, "Terminal
  surface") and following the page theme would need the page to talk to the editor; English, because a
  Russian interface needs a language pack from outside the image and the learner works in English editors
  daily. The page's own text around the frame is Russian. Stated in: F12 "States of the Редактор panel",
  "Not in this flow"; ADR-0012 item 3.
- <a id="A73-9"></a>**A73-9. No file upload or download, no port preview, no extension installs in v1
  (research P9).** Because the working folder is reached through the terminal and the editor already,
  the port preview would expose servers the learner runs through the platform's origin, and an extension
  runs code the platform does not pin. Stated in: F12 "Not in this flow"; ADR-0012 item 3 and check 14.
- <a id="A73-10"></a>**A73-10. Workspace trust: keep VS Code's restricted mode, recommended (research P10).**
  Because with trust turned off, task and debug settings in files the agent wrote run without a prompt; with
  A73-9 no extension is lost to restricted mode. Left to #40's security review and Stepan. Stated in:
  ADR-0012 item 3.

## Decisions (#456)

#456: a press on the lesson page whose request is answered 401 while F2's alert already shows was silent,
and a "Действия" item left the status bar on a false "Запускаем окружение". Decided by the orchestrator on
Stepan's answer "по рекомендациям" (research `plans/456-research.md`, section 4, option C). The rule is stated
once in `ia.md` R2 "A press answered 401"; the app follows it after FU38 (#458, #557), FU39 (#486, #570,
#569) and #718 (the gap counted from the alert's set time), except the quiz send's report (B36, no issue).

- <a id="A456-1"></a>**A456-1. Every press answered 401 is answered by F2's alert, as "Проверить" is (#444).**
  When the alert already showed at the press it is set again; when it first appeared while the press was
  pending it is set once. A pressed control that stays in place then shows "Сначала войдите снова" (R1)
  until a reload; a status bar action stays removed (A108-7).
  Because every press must be answered and an R1 reason is not live, and one rule for the page keeps a
  quiz send, a "Действия" item and "Проверить" alike. Stated in: `ia.md` R2 "A press answered 401", R1;
  `auth.md` F2; `checks.md` "The 401 rule"; `quiz.md` "Sending".
- <a id="A456-2"></a>**A456-2. After a 401 the status bar shows the text of the current state.** The
  starting or connecting text a restart, a reset or a status action set at the press is replaced by the
  text of the current state at the answer, without the status action (A108-7), and "Проверить" gets the
  reason of that state (after "Повторить" or "Запустить снова", when the environment does not run, with
  "К окружению" again, `checks.md` B38). For a restart or reset that is the kept terminal connection's state
  ([A456-3](#A456-3)), which may differ from the state at the press: the connection may attach, drop,
  reconnect or be taken over while the call is pending. A 409 refusal of a restart or reset (F11 error
  states) ends the same way, because it too restarted and reset nothing. Notes: a note that
  holds while its condition holds is shown when its condition holds at the answer (the key note with
  "Окружение работает"; "Подробности" of an error state); a note shown until the next status change (the reset note "Рабочая
  папка сброшена", F11.4; the recreated note, F10 error states) does not, because the press's starting text
  was that next status change and the note had ended with it. The slow start note is never in that text: no
  press of these controls is offered while the environment starts. Because nothing was restarted, reset or
  reconnected (the service checks the session first), so the starting text would stay false until a reload
  and would give "Проверить" the false reason "Окружение запускается, проверка станет доступна после
  запуска", and a returned reset note would say "Рабочая папка сброшена" after a reset that did nothing;
  and because a copy of the text taken at the press would be false whenever the connection changed during
  the call. The change is a status change, announced by the status container after the alert (`ia.md` R2 "Two live
  texts from one 401": the alert first, the status text no sooner than `CHECK_STATUS_TEXT_GAP_MS` later); it
  says nothing of the session, so F2's alert is still set again when it showed at the press. Stated in: F9
  and F11 error states; `ia.md` R2 rows B37, B38.
- <a id="A456-3"></a>**A456-3. A restart or reset keeps the terminal connection until it is answered.** A
  connection open at the press stays open while the call is pending, and a reconnect under way goes on (F9).
  The Терминал panel gets no busy state for the call: it stays as the connection makes it (`aria-busy`, the
  cursor and the keys as they were, and as they change if the connection attaches, drops or is taken over
  meanwhile); the status bar shows the press's starting text (F11.2, F11.4), as today. This keeps today's
  pending window for the panel (not busy), with the connection kept instead of dropped (before #570 the app
  dropped it at the press). On success: F8.2 as today, busy until the new session attaches. On a 401 (B37) or a 409 refusal (F11 error states) nothing was restarted or reset, so the status
  bar and the panel show the connection's current state at the answer, by the notes rule of
  [A456-2](#A456-2); focus is not moved. On a start failure: F8 error states, as today. Because a working
  terminal cut by a press that did nothing would lose the learner's running processes for no reason, and a
  busy window would need an exit for every answer and a state to go back to, which the kept connection can
  change while the call is pending. The accepted cost: keys typed while the call is pending reach a shell that a
  successful restart or reset then ends, as keys typed just before the press do; the starting text in the
  status bar says the restart is under way. Stated in: F11 error states; `ia.md` R2 row B37, FU39.
- <a id="A456-4"></a>**A456-4. Both "Действия" items take "Сначала войдите снова" after a 401 of either.**
  Because they share every R1 reason, both call the service with the same session, and a second item left
  enabled would only reach the same 401. Stated in: F11 error states; `ia.md` R1, R2 row B37.
- <a id="A456-5"></a>**A456-5. Scope.** Rows now: the check bar (B35, #444), the quiz send (B36), the
  "Действия" items (B37), the status bar actions (B38). "Продолжить работу", the quiz load's "Повторить",
  the mentor controls (#37) and the history "Повторить" (F19) point to R2 and get their rows when their
  flows are built. Not here: getting the page back without a page load (#444), the check rows (#472).
