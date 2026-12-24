# Lesson practice step: acceptance notes

From #764 the practice step is one workspace: files, lesson, environment, tool strip, rail. Structure, order and
decisions: [reference-structure.md](../../flows/reference-structure.md) (A764-n below), normative. What a check row, a
history row, an environment text or a refusal says stays in `checks.md`, `progress.md`, `lesson-environment.md` and
`design/pages/lesson`; only its place is new.

## Route

`/courses/<course>/lessons/<lesson>/practice`, optional `?tab=checks&attempt=` (opens "Вывод"), signed in only.
`<title>` equals the h1 "Практика: <lesson title>". When the bare lesson URL opens this step: `frame-and-steps.md`
"Which step the bare URL opens".

## Prototype

`design/pages/lesson-practice/prototype.html`; states by `#state-<name>`, the "Prototype states" bar is prototype chrome.
Sample: `ai-for-developers` module 00, lesson 02. Task, theory and files are the lesson's own; `harness.py` holds a
learner's half-done solution, and the grader message is the real check's answer to it.

Prototype limits (`harness.py` is an open tab from the start, as if opened before):
- The working folder's tree and files are static. "Новый файл" and "Новая папка" add a tree row only; "Поиск в файлах" matches
  names; "Обновить" does nothing; what is typed is not kept; after "Сбросить" a reopened `harness.py` still holds the solution.
- "Проверить" opens `result` at once, with no running phase; in `quiz-left` it stays there. `quiz-left` still shows the half-done `harness.py`. "Повторить" opens `starting`, which does not end by
  itself. "Перезапустить окружение" and "Сбросить" open `default`.
- The terminals and "Режим для экранного диктора" do not react. Toggles, splitters and tabs are not kept after a reload.
- The tree search result is shown but not announced; the app announces it (A764-14).
- A file tab closes with Delete or the pointer only: "Закрыть <file>" is `aria-hidden` here, so a touch screen reader user cannot
  close a tab. In the app the close button must be exposed with the accessible name "Закрыть <file>".
- `task.md` is drawn without its two quiz paragraphs (one step per page). The theory dialog holds an excerpt.
- The step pages draw lesson 02 only, so links to other lessons, "Далее" included, land on lesson 02's pages.

## Flows

F36.1 and F7.4 "Задание" and its panel; F36.2 the hidden status element; F8.1, F8.2, F8.4 the terminal and region 3's line;
F36.3 the keys text; F12.5 "Клавиши"; F36.4 "Проверить"; F13.3 to F13.5 and F19.1, F19.2 the parts of "Вывод"; F36.5
"Далее"; F9.1 to F9.3 the terminal, its output, the splitter "Высота нижней панели"; F11.1 to F11.4 "Действия", restart, the
reset dialog, its "Сбросить"; F12.1 to F12.4 `harness.py` in the tree, its tab, the editor, the unsaved mark; F30.1, F30.3 to
F30.5 the header. The elements carry `data-step`.
Not drawn: F40 (no bug hunt in this lesson; the key block comes after the history, A764-8), F10 (idle warning).
F12.6 has no `data-step`: it is a key press with no control of its own; it lands on the file's tab (F12.2), and Tab goes on to the editor (F12.3).

## Status

Status: ready

**Proposed, waiting for Stepan** ([Proposed](../../flows/reference-structure.md#proposed)): how the editor is built (item 1) and
"Терминал 2" (item 2, amends ADR-0011), the line of `quiz-left` (item 3b). All are drawn as recommended; dev starts none before its decision.

## Purpose

Do the task and check it without leaving the page (F36).

## Layout and breakpoints

- From 1024 px: one window high under the header, no page scroll, no cards, no margins, 1px separators; each region
  scrolls by itself. Left to right: "Файлы" (19%), the centre, "Инструменты" (38px), the rail (196px, from 1280 px). The
  centre: "Урок" on top (65%), "Окружение" below (35%).
- 1024 to 1279 px: the rail's controls are one row above the workspace (A764-2 order). Below 1024 px (375, 768): "Narrow
  widths" of A764.

## Components

`design/system/README.md` "Frame, steps and workspace (#764)". shadcn: Tabs (two strips), Tooltip, Popover ("Клавиши"),
DropdownMenu ("Все курсы", "Действия"), Dialog (module, theory), AlertDialog (reset), Sheet ("Меню", "Файлы"), Resizable
(two), Collapsible (check and history rows), Progress, Table, Button. Own: toolbar, tree, file tab, editor, terminal.

## States

| State | What shows |
|---|---|
| `default` | "Задание" above "Инструкция"; tree shown; "Вывод" has the one row "Не запускалась" and no history |
| `file-open` | `harness.py` with the unsaved mark, selected in the tree; "Терминал 1" below |
| `result` | "Вывод": "Пройдено: 0 из 1", the failed row open, one attempt in the history |
| `quiz-left` | every check green, the quiz not passed: "Вывод" starts with "Проверки пройдены. Чтобы завершить урок, пройдите квиз" and the link "Открыть квиз" in place of the count; the row "Пройдено", two attempts; the rail keeps "Завершено" with "1 / 6", not raised by this lesson, and the rail row has no check icon |
| `starting` | line "Создаём окружение" with the timer; no tree; A764 "Unusual states"; what needs the environment is disabled |
| `env-error` | the same with the Docker text, "Повторить" and "Подробности" |
| `theory-open` | the theory dialog over `default` (A764-5) |
| `dialog` | the module dialog over `default` (A764-4): lesson 04 has no quiz (empty cell), lesson 03 has its practice closed (crossed practice dot) and its quiz not passed (empty dot) |

Notes only:
- A run is going: F13.2, F13.3 in "Вывод"; "Проверить", "Сбросить" and "Перезапустить окружение" disabled, "Дождитесь окончания проверки".
- Save failed, file changed in the terminal, too large or not text, search results, no files: A764-14.
- Other environment and terminal texts: A764-9, F8 to F10. Idle warning: "Уведомления", or the open theory dialog (A764-5).
- Theory text not loaded: A764-5. Progress not read: no "Завершено" (A764-2). Marks not read: empty dots (A764-4).
- Lesson passed: check icon and ", пройден" on the rail row (A764-2). Last step of the course: "Открыть курс" (F38.3).
- Check state not read: the workspace opens, "Вывод" shows `checks.md` B28; a retry that succeeds focuses
  the hidden heading "Проверки" (`#checks-heading`, `tabindex="-1"`).

## Interactions and keyboard

- "Проверить" saves open changes, starts the run and selects "Вывод"; focus stays on it (A764-7, A764-8, A764-14).
- Toolbar, tabs, splitters, tree, editor and file tabs: A764-6, A764-10, A764-14; a focused tab is scrolled whole into the strip, a focused file's panel into the window. `F6` order and landings: A764-10.
- After "Повторить" focus is on the selected tab of region 3; after a restart on "Действия"; after a reset on "Сбросить".
- "Навигация по модулю" and "Теория" open dialogs, no navigation; Esc returns focus to the row.
- "Открыть квиз" (`quiz-left`) is a link: it opens the quiz step, "Далее" the next lesson's first step. Arrival by a step change focuses the h1.

## Copy

| Element | Text |
|---|---|
| h1 | Практика: <lesson title> |
| region 1 | Файлы; Новый файл; Новая папка; Поиск файлов; Поиск в файлах; Обновить; Файлы появятся, когда окружение запустится |
| tabs | Задание; Вывод; Инструкция; Терминал 1; Терминал 2; Закрыть <file>; , не сохранён |
| Инструкция | Как устроена страница; Слева дерево файлов рабочей папки.; В центре задание, вывод проверки и открытые файлы. Файлы сохраняются сами.; Внизу два терминала, задание и эта инструкция.; Справа панель "Инструменты": проверка, показ дерева и нижней панели, клавиши, действия с окружением. |
| keys text | F6 переходит к следующей области, Shift+F6 к предыдущей. То же делают Ctrl+Shift+. (клавиша Ю) и Ctrl+Shift+, (клавиша Б), в том числе внутри терминала и редактора. |
| splitters | Ширина дерева файлов; Высота нижней панели |
| strip | Инструменты; Проверить; Дерево файлов; Нижняя панель; Клавиши; Действия |
| Клавиши | следующая область; предыдущая область; следующая область, если F6 занята; предыдущая область, если F6 занята |
| Действия | Перезапустить окружение; Режим для экранного диктора |
| reasons | Окружение запускается, проверка станет доступна после запуска; Сначала запустите окружение; Доступно, когда окружение работает |
| status | Окружение работает; Создаём окружение; Docker не запущен. Запустите Docker Desktop и нажмите "Повторить".; Повторить; Подробности |
| Вывод | Проверки (hidden heading, names the check list); Пройдено: 0 из 1; Не запускалась; Не пройдено; Неудачных попыток: 0; Неудачных попыток: 1; История попыток; Попыток пока нет. Нажмите "Проверить", когда будете готовы.; Пройдено проверок: 0 из 1; Пройдено проверок: 1 из 1 |
| Вывод, `quiz-left` | Проверки пройдены. Чтобы завершить урок, пройдите квиз (a full stop before the link, none in the announcement); Открыть квиз; Пройдено |
| rail | Далее; Навигация по модулю; Практика; Завершено; Теория; Освежить, если забылось; Сбросить |
| reset dialog | Сбросить рабочую папку?; Файлы урока вернутся к исходным, ваши изменения пропадут. Счётчики попыток не обнулятся.; Отмена; Сбросить |
| module dialog | Уроки; #; Название; Квиз; Практика; , пройден; , пройдена; , не пройдена; Закрыть |
| theory dialog | Теория: <lesson title>; Открыть страницу теории; Закрыть |

## Accessibility notes

- One h1, first in `main`, visually hidden; regions 1 to 3 carry hidden h2s.
- Three hidden `role="status"` elements outside the regions speak; the visible lines are not live (A764-8, A764-9, A764-14).
- `aria-describedby` names only the reason of the current state: a hidden description is read too.
- Terminal and editor are described by the keys text (WCAG 2.1.2).

## Acceptance checks

- AC1 From 1280 px the regions stand left to right: "Файлы", centre, "Инструменты", rail; in the centre "Урок" is above "Окружение". The page does not scroll.
- AC2 "Проверить" is the first control of the strip; "Далее" is the first control of the rail and the only filled button of a running workspace.
- AC3 A first visit shows "Задание" above "Инструкция" with the tree shown. Tab order of the lists: "Задание", "Вывод", files; "Инструкция", "Терминал 1", "Терминал 2", "Задание".
- AC4 The rail reads "Далее", "Навигация по модулю", "Завершено", "Теория", "Сбросить", in this order at every width.
- AC5 "Проверить" from any tab selects "Вывод" and keeps focus; another tab opened during the run stays selected at its end; the end is announced once.
- AC6 Practice is always open: with the quiz not started, not passed or passed, the page shows the workspace and starts the environment, and no text says that the quiz locks it.
- AC7 `starting` and `env-error`: "Проверить" is `aria-disabled` with its reason in the tooltip and as the first line of "Вывод"; "Задание" can be read.
- AC8 Check state not read: the workspace opens and "Вывод" shows `checks.md` B28, on a lesson with a quiz too.
- AC9 Replaced: it described the practice lock (`practice-locked`). Practice is always open, so no check start or terminal ticket is refused because of the quiz. The number stays because `apps/web/e2e/practice-locked.spec.ts` cites it; that test goes with the lock.
- AC10 After a run and after a reload a failed row is open with no press and a passed row is closed. "Вывод" has no quiz row in any state, and its status line counts only the checks it lists.
- AC16 Every check green and the quiz not passed: "Вывод" shows the line and the link of `quiz-left`, the line is announced once at the end of the run and is there on arrival at such a lesson too, not announced then; "Открыть квиз" opens the quiz step, and the lesson is not "Пройден" until the quiz is passed: "Завершено" keeps its count and the row "Навигация по модулю" has no check icon.
- AC11 Enter on a file in the tree opens its tab and focuses the editor; `F6` leaves the editor and the terminal; Delete on the tab closes it and focuses the tab on its left.
- AC12 An edit shows the mark until the save; "Проверить" with an unsaved edit grades the edited text.
- AC13 "Теория" and "Навигация по модулю" open over the page with the terminal still attached; Esc returns focus to the row.
- AC14 Below 1024 px the order is rail controls, strip, "Урок", "Окружение"; "Дерево файлов" opens the Sheet, and choosing a file closes it and focuses the editor.
- AC15 No horizontal page scroll at 320, 375, 768, 1024, 1280 and 1440 px, both themes.

## Open questions

- What the page needs from the API (files, a session per terminal, marks for the dialog):
  [What the pages need from the API and data](../../flows/reference-structure.md#what-the-pages-need-from-the-api-and-data).
- The deviations row on "Теория" (in place or a link back) waits for Stepan; drawn in place (A764-5).
