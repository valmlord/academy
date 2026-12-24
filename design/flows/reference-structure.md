# Reference structure: regions, rail and overlays

Issue #764, architect phase. This file says which regions a page has, in which order, and where each control
sits. Source: the learner screens of the reference platform (#525): screenshots of 2026-12-24 and a walk of
2026-12-22. Rule (Stepan, 2026-12-24): build the structure as it is there. A deviation is allowed only when (a)
we have no data for the element or (b) an accepted ADR forbids it, and it stands in "Deviations from the
reference". Colours and fonts may be ours. Goals and steps stay in the flows; this file adds no flow.

"From #764" means once the dev issue that builds the page ships. Until then every earlier statement holds.
**Proposed** marks what waits for Stepan; an item there that starts with "Decided" no longer waits.

## Region maps

Order is reading order and DOM order. The main action is in bold. One step per page: nothing of the quiz or the
practice stands on the theory page, and so on.

| Page | Regions, in order |
|---|---|
| header, every page | "Академия", "Моё обучение", the menu "Все курсы"; at the right end the user menu, then "Тёмное оформление" |
| sidebar, frame pages | the title "Моё обучение", a rule, "Главная", "Мои курсы" |
| dashboard | h1 "Главная"; **Card 1, the lesson**, and beside it Card 2, the project, each with its bar under it (A764-11); "Программа обучения" (A764-12); "Замечания ментора" (F39) |
| course page | h1, description, course line with its bar; "Программа обучения" with this course only (A764-13); main action: **a module** |
| theory | the module title, one line; h1; the prerequisite alert (F6.2), only when it applies; the text with its pictures; "Источники". Rail (A764-2): **"Далее"** |
| quiz | the module title; h1; "Задание" on a quiz-only lesson; "Вопрос I из Q" with a bar; the hint line; the question; plain options; **"Проверить"**. Rail |
| practice | the five regions below |

**Practice**, from 1024 px. The page is one window high; each region scrolls by itself:

| Region | Elements, in order |
|---|---|
| 1 "Файлы" | "Новый файл", "Новая папка", "Поиск файлов", "Поиск в файлах", "Обновить"; the tree, the working folder first |
| 2 "Урок" (centre, top) | tabs "Задание", "Вывод", then one per open file; the selected panel |
| 3 "Окружение" (centre, bottom) | tabs "Инструкция", "Терминал 1", "Терминал 2", "Задание"; the selected panel |
| 4 "Инструменты" (vertical strip) | top: **"Проверить"**, "Дерево файлов", "Нижняя панель", "Клавиши"; foot: "Действия" with the connection icon |
| 5 rail | A764-2 |

The practice h1 is first in `main` and visually hidden: the reference starts the workspace right under the
header, and the h1 still names the page and takes focus on arrival.

## Decisions

### Frame, rail and overlays

- <a id="A764-1"></a>**A764-1. Mapping.** The reference's group of topics is a course, its topic is a module,
  its topic dialog is the module dialog (A764-4). Because our tree has exactly these levels.
- <a id="A764-2"></a>**A764-2. Rail order**, on every step: "Далее"; the row "Навигация по модулю" with the
  current step under it and a check icon, read as ", пройден", when the lesson is "Пройден"; "Завершено" with "N / M" and a bar, over
  the module's counted lessons (absent when there is none or progress is not read); then the step's own controls. Because this is the reference's order.
  - Theory: "Содержание урока", a closed row that opens the list of sections in place; a section moves focus to
    its heading.
  - Quiz: the small outline button "Пройти заново", then the row "Теория" with the second line "Освежить, если забылось".
  - Practice: "Теория", the same row; then "Сбросить".
- <a id="A764-3"></a>**A764-3. "Далее" is the filled button on every step**, first in the rail. Its targets do not
  change, and it is always an open link: practice is never locked (A764-17). Because on the reference the way forward never changes its look or place.
- <a id="A764-4"></a>**A764-4. One module dialog**, opened by the rail row and by a module of "Программа
  обучения" on the dashboard and on the course page. Name and heading: the module title, with a check icon, read as
  ", пройден", when every counted lesson is "Пройден"; "Закрыть"; the caption "Уроки"; the lesson table.
  - Columns: "#", "Название" (a link to the bare lesson URL), "Квиз", "Практика". A step the lesson has shows a
    dot, a missing step an empty cell. An arrow marks one lesson: on a lesson step the lesson of the page,
    whose link has `aria-current="true"`; elsewhere the next lesson of the module's own course
    (A218-4), when it is in this module, read as "Следующий урок".
  - A dot is a link to its step, because the rail's step links are gone and a finished lesson opens on theory.
    Its name is the step word with the suffixes of A525-12; an empty dot has no suffix, so a mark that was not
    read claims nothing. The quiz dot is full once the quiz is passed, else empty. A practice with a closed check
    has a crossed dot with the suffix ", не пройдена", because it will never fill; so does a closed exam quiz,
    with ", не пройден".
  - Focus: on open, the link of the marked lesson, else the first; trapped; Esc and "Закрыть" return it to the
    control that opened the dialog; the `F6` cycle is off. A link closes the dialog at the press; then "Focus
    after a step change" (`frame-and-steps.md`) applies on a lesson step, `ia.md` NV6 elsewhere.
- <a id="A764-5"></a>**A764-5. "Теория" opens over the page**, on quiz and practice: a modal dialog "Теория:
  <lesson title>" with, after its heading, the link "Открыть страницу теории", then the text, and "Закрыть".
  Opening it is no navigation, because leaving practice would cost the learner the open files. The link goes to
  the theory step, because a started, unfinished lesson has no other way back to it: its bare URL opens the quiz or the
  practice. Our two sources disagree on this row ("Deviations").
  - Focus: on open, the dialog's heading, so reading starts at the top; the next Tab reaches the link; the
    scrolling text is a Tab stop; Esc and "Закрыть" return focus to the row. The link closes the dialog at the
    press; focus on arrival: "Focus after a step change". The terminal and a run go on behind the dialog.
  - The text cannot be loaded: "Не удалось загрузить текст урока" with "Повторить", inside the dialog.
  - The idle warning also shows in the open dialog, between the link and the text, as a visible copy with a
    working "Продолжить работу", because reading can outlast the warning time and the controls behind a modal
    cannot be reached. The copy has no live role: "Уведомления" announces the warning, once, also while the
    dialog is open (`ia.md` R2). Focus does not move when the copy appears.
  - An idle stop: over the quiz step the copy shows the stop text, without the link "Открыть практику", and
    "Уведомления" announces it; over the practice step the copy goes and the dialog shows no text of the stop (its
    announcement: A764-9).
  - When the copy goes, or turns into the stop text, with focus inside it, focus moves to the dialog's heading,
    because the target R2 names is behind the modal.
- <a id="A764-16"></a>**A764-16. Header and sidebar.** "Моё обучение" links to the dashboard. "Все курсы" is a
  menu of our courses by name, with "Мои курсы" last, so my-courses and each course page keep two ways (WCAG
  2.4.5). On a course page and on every lesson step, practice included, the item of that course has
  `aria-current="true"` and a check icon (`aria-hidden`, the attribute says it), because no breadcrumb names the course any more (F22). The course links
  nested in the sidebar and the dashboard's link "Мои курсы" go, because the menu holds them. "Меню" shows only
  below the sidebar breakpoint, on lesson steps too; its Sheet holds the header's links, the courses with the
  same mark and the sidebar's items.

### Quiz

- <a id="A764-17"></a>**A764-17. The quiz works as on the reference** (decided by Stepan on 2026-12-24). Behaviour,
  focus and errors of the ordinary mode (up to 12 questions, its only form): `quiz.md` "Ordinary mode (#525)".
  - Each answer is checked right after its question and is final until "Пройти заново".
  - "Далее" is open before any answer, and practice is always open: the gate is gone, with its state `gated`.
  - Attempts are unlimited and an ordinary quiz never closes. "Пройти заново" always acts, also in the middle of
    an attempt and after a pass; a passed quiz stays passed whatever a later attempt gives.
  - No line of rules above the question; the page itself names the threshold K of Q only with the result.
    On a quiz-only lesson "Задание" names it before the first answer, because `task.md` must state it (ADR-0001 item 6).
  - The price: a learner who guesses and repeats the answers marked right always passes in the end. The quiz is
    self-check; the practice check is the measure of skill.
  - Exam mode (above 12 questions) keeps its result at the end, its limit, its closure and its rules text. Its
    "Пройти заново" stands in the rail and acts only after a failed send that does not close the quiz; else it is
    disabled with "Доступно после отправки ответов", "Квиз пройден" or "Квиз закрыт: попытки исчерпаны". Only
    the two mock exams use it, and neither has a practice step, so "Далее" leads to the next lesson or the course
    page; in a later exam lesson with practice it would open practice, like any "Далее".

### Practice

- <a id="A764-6"></a>**A764-6. The strip is one toolbar "Инструменты".** One Tab stop; Up and Down move, Home and
  End go to the ends. Every icon button has its label as accessible name and as a tooltip on hover and focus,
  because an icon alone has no name. "Дерево файлов" and "Нижняя панель" are toggles (`aria-pressed`); the
  choice is kept in this browser; hiding a region leaves focus on its toggle. "Клавиши" opens a small panel with
  the region keys.
- <a id="A764-7"></a>**A764-7. "Проверить" and its reason.** Disabled cases and texts are R1's. The strip has no
  room for a sentence, so the reason is the tooltip (shown on hover, focus and press) and the first line of
  "Вывод".
- <a id="A764-8"></a>**A764-8. "Вывод" is the former tab "Проверки".** In order: the status line with the timer
  and "Переподключиться" when it applies; the check rows; "История попыток"; the key block (F40). The
  rows are the checks of a run only, and "Пройдено: N из M" and its notes count those: no quiz row, because one
  step stands on one page; the quiz's state is on its own step and in the module dialog, except the
  line of item 3b in "Proposed". A press of "Проверить" selects this tab, focus stays on the button; if the learner then opens another tab, the end of
  the run does not pull them back. The live element of the status line stays mounted outside the tab panels, so
  the end is announced on any tab. "Открыть результаты" and "К окружению" go: both targets are on the screen.
- <a id="A764-9"></a>**A764-9. Environment status.** What shows: "Окружение работает" is only the icon of "Действия" and
  its description; every other status text and note, with its status action, is a line at the top of region 3
  while it lasts. What is announced: one visually hidden `role="status"` element, always mounted outside region
  3, takes every status text, "Окружение работает" included; the visible line is not live. Because the learner
  must hear that the environment is ready, also with the bottom panel hidden. The same element speaks,
  once, while the theory dialog is open, because a modal does not silence it (`ia.md` R2); the dialog announces
  nothing of its own. A status with an action opens a hidden bottom panel,
  focus not moved, because a hidden "Повторить" is a dead end. "Действия" keeps "Перезапустить окружение" and "Режим для экранного диктора"; "Сбросить рабочую
  папку" becomes the rail's "Сбросить", with the same dialog, reasons and refusals (F11), and focus returns to
  it.
- <a id="A764-10"></a>**A764-10. Bottom tabs, splitters, regions.**
  - "Инструкция" is a short fixed text: what each region holds, that files are saved by themselves, the region
    keys. It is selected on the first visit; later the tab last chosen in this browser is. The keys are also the
    description of the terminal and the editor, so a learner inside them hears the way out (WCAG 2.1.2).
  - Two splitters, "Ширина дерева файлов" and "Высота нижней панели", follow F9.3's split handle rules, the
    second with Up and Down. They are Tab stops between their regions.
  - `F6` order: "Верхняя панель", "Уведомления", "Файлы" (the tree), "Урок" (the selected tab), "Окружение" (the
    status action, else the selected tab), "Инструменты" (the toolbar's current stop, at first "Проверить"), "Навигация по модулю" ("Далее"). A
    hidden region is no stop.
- <a id="A764-14"></a>**A764-14. Files and editor.** F12's goal and step ids stay; its steps read:

  | Step | Reads |
  |---|---|
  | F12.1, F12.2 | choose a file in the tree; its tab opens in "Урок" with "Загружаем файл" until it is read |
  | F12.3 | focus is in the editor, named by the file |
  | F12.4 | edit; the file is saved about a second after the last key |
  | F12.5, F12.6 | leave with the region keys and come back the same way |

  - Tree: one Tab stop, arrow keys as in the WAI-ARIA tree, Enter opens. A new file or folder asks for its name
    in place: Enter creates, Esc cancels. Both searches open a field above the tree and show their results in
    its place; Esc brings the tree back. No files: "Файлов пока нет".
  - File tabs: in the same tab list as "Задание" and "Вывод". Delete, or the pointer button "Закрыть <file>",
    closes the tab after saving; focus goes to the tab on its left.
  - Tab indents, so it does not leave the editor; `F6`, Shift+`F6` and the chord do, as from the terminal.
  - Not saved yet: the tab has a mark, read as ", не сохранён". Save failed: the mark stays and the line "Не
    удалось сохранить файл" with "Повторить" stands above the editor.
  - "Проверить" grades saved files: it saves open changes first, then starts the run. If a save fails, no run
    starts, and "Вывод" says "Проверка не началась: файл не сохранён".
  - The file changed in the terminal: with no unsaved change the editor shows the new text; otherwise the line
    "Файл изменился в терминале" with "Загрузить новую версию" and "Оставить мою", and saving waits.
  - Announcements: one visually hidden `role="status"` element, always mounted outside the regions, takes the
    save failure, the change in the terminal and the search result ("Найдено: N" or "Ничего не найдено", which
    the results area also shows). Focus does not move, because the learner is typing.
  - Too large or not text: "Этот файл нельзя открыть в редакторе". After a reset the file tabs close.
- **Unusual states.** Starting or an environment error: "Задание" can be read, "Сбросить" is disabled with
  "Доступно, когда окружение работает", "Файлы" reads "Файлы появятся, когда окружение запустится", its five
  tools are disabled with "Доступно, когда окружение работает", an open file is read-only.
- **Narrow widths** (the source shows none). Below the rail breakpoint the rail's controls stand at the top of
  `main` in the same order, the step's own controls on one line where they fit, else wrapped; the step end of A525-10 stays. Practice below 1024
  px has one rule: everything stacks in one column and the page scrolls: the strip as a horizontal row, then
  "Урок", then "Окружение", each with a height of its own. The strip is first in the DOM and in the `F6` order
  there too, so focus follows what is seen; as a row it moves with Left and Right instead of Up and Down. The tree is closed; "Дерево файлов" opens it as a
  Sheet, and choosing a file closes the Sheet and focuses the editor. The switch "Урок / Окружение" goes.

### Dashboard and course page

- <a id="A764-11"></a>**A764-11. Two cards.** Each card is one link that covers it, with an arrow at the end and a
  bar under it. The bars are named "Прогресс курса" and "Прогресс проекта" and say "N из M".
  - Card 1: module title small, "Урок: <lesson title>" as heading and link name, the first outcome. Which
    lesson: A218-2, unchanged (until valmlord/academy#810 the page takes list order, see there).
    All done: the end Card (A218-2) in its place, Card 2 beside it as always.
  - Card 2: "Проект", the module title, and "Не начат", "В процессе" or "Пройден", by the same rule as the
    module's dot (A764-12), so a project with a "Не пройден" lesson reads "В процессе". It opens the module's first
    counted lesson that is not finished (`dashboard.md` "Rule for "next lesson""), because a lesson with nothing to
    check never finishes and would hold the link for ever; with no such lesson, the module's first visible lesson.
    The project is the first module of the Card
    course where more than half of the visible lessons have `type: project`, because this finds the final project
    with no change of the lesson contract. No such module: Card 1 takes the row. While the page
    loads there are always two cards (`ia.md` "Rules (#218)", row "loading").
- <a id="A764-12"></a>**A764-12. "Программа обучения"** is one block with a collapse button in its heading, open on
  every load. One group per course in list order: the course name as heading, then the modules in two columns
  (down the first, then the second; one column when narrow).
  - A module is a button that opens its dialog: title and one dot; the project module has an icon, read
    as "Проект", before the title. Dot and its text: empty "не начат" (no lesson started); half "в процессе"; full "пройден" (every
    counted lesson "Пройден"). A module with a "Не пройден" lesson stays half; the dialog shows which lesson.
  - A module with no visible lesson: plain text with "Уроки модуля готовятся", no button. No counted lesson, or
    progress not read: no dot. A course that cannot be read: its name and "Не удалось загрузить курс".
- <a id="A764-13"></a>**A764-13. The course page uses the same block** without the group heading, because the h1
  already names the course. The anchor `#<module>` scrolls to the module and focuses its button; a module with no
  button: its title, which has `tabindex="-1"`. The module title above a step's h1 links there.

## Deviations from the reference

The only list of structural differences. Reason: a = no data, b = an accepted ADR; "ours" = the reference has no
such element and the row says why we keep it.

| Page | Element | Ours | Reason |
|---|---|---|---|
| header | "О ...", "Подписка", college link, assistant button, bell | left out | a: no such pages, no notifications |
| header | "Все курсы" | the same menu with our courses and "Мои курсы" | its content on the reference was not seen |
| sidebar | Календарь, Каталог, Мои испытания, Мои решения, Лидерборд, Предложения, two contact links | left out | a |
| sidebar | Мои темы, Мои проекты | left out | **neither a nor b**: open question 4 in "Proposed" |
| all | footer, survey bar | left out | a: no site pages behind them |
| dashboard | h1 is the programme name with an edit icon | "Главная", no icon | a: the contract has nothing above a course and nothing to choose |
| dashboard | group headings "Темы модуля № N" | the course name | a: courses have names, not numbers |
| dashboard | recommended cards under the programme | "Замечания ментора" in that place | a for the cards; ours: shipped with F39 |
| course page | (no such page seen) | kept, with the programme block of the dashboard | ours: the shipped page of F5 and F33, and the target of "Все курсы" |
| dialog | tab "Испытания" | left out; "Уроки" stays as the caption | a |
| dialog | column "Решение" | left out | a: no solution is stored |
| dialog | (none) | an arrow at one lesson (A764-4) | ours: it shows which lesson is next, on a lesson step which one is open |
| dialog | dot, two forms | a third, crossed form | b: ADR-0007 rule 6, a closed check is final |
| rail | rating stars | left out | a |
| rail | "Теория" on quiz and practice: a link back (walk of 2026-12-22) or theory in place (Stepan, 2026-12-24) | in place, with a link to the theory page inside | **the sources disagree**: for Stepan to confirm |
| theory | nothing between h1 and text | the prerequisite alert, only when one is not passed | ours: the contract field `prerequisites` (F6) |
| theory | the text starts with a paragraph | the text starts with its own h2 | content, not page structure: our `theory.md` files are written so (ADR-0001) |
| theory | the text ends the page | "Источники" after it | b: ADR-0001 item 6 requires the sources of a ready lesson |
| theory | "Содержание урока" without a chevron | a chevron on the row | ours: it shows that the row opens in place |
| quiz | (none) | "Задание" on a quiz-only lesson | b: ADR-0001 item 2, `task.md` has no other step to stand on |
| quiz | no result screen seen | a result after the last question | b: ADR-0015 item 4, the threshold K of Q |
| quiz | no explanation seen after an answer | "Пояснение" at once after a right answer, after a wrong one only with the pass | b: ADR-0015 item 6 as amended by #782; not seen on the reference |
| quiz | (none) | exam mode above 12 questions, with its rules text, 3 attempts and a "Пройти заново" that can be disabled | ours: the mock exams (A525-6); a: the reference has none |
| practice | "Подсказка" | left out | a: no hints in the contract |
| practice | "Моё решение" | left out | a |
| practice | tabs "REPL", "Лог" | left out | a: the contract names no language; no log exists |
| practice | two icons under "Проверить" | left out | a: their purpose is not visible in the source |
| practice | file tab: only an inactive one seen, a close button not seen | a close button on the tab | a: whether the reference has one is not seen |
| practice | output is plain text | check rows, history, key block in "Вывод" | b: ADR-0007, a run is several checks with counted attempts |
| practice | (none) | a line in "Вывод" with "Открыть квиз" when the practice is done and the quiz is not passed | ours: a lesson is completed only with both (ADR-0015 item 7); decided, item 3b of "Proposed" |
| practice | connection icon | it also opens "Действия" | b: ADR-0010 and ADR-0011, restart and screen reader mode have no place there |
| practice | (none) | a status line in region 3 when the environment is not simply running | b: ADR-0010, the environment stops when idle |

## Proposed

One recommendation each. Stepan decided items 1 to 3 as recommended on 2026-12-24; item 4 waits for him.

1. **How the editor is built.** Decided (ADR-0012): a light tree and editor over the workspace API, not a
   code-server frame, because that frame brings its own tree, tabs and side bar and would
   double regions 1 and 2, and it needs a second origin. The page is drawn the same either way.
2. **"Терминал 2".** Decided (ADR-0011 as amended by #40): two sessions in one workspace. A takeover, a
   lost connection and an ended shell then concern one tab each.
3. **Two quiz details.** Decided with the ADR amendments of valmlord/academy#782.
   - a. The explanation (ADR-0015 item 6): at once after a right answer; after a wrong one only "Неверно", its key
     and explanation only after the pass, because otherwise the next attempt is copying.
   - b. Every check of the practice passed, the quiz not passed. The lesson is not completed, because that needs
     both (ADR-0015 item 7). "Вывод" shows, in place of "Пройдено: N из M", the line "Проверки пройдены. Чтобы
     завершить урок, пройдите квиз", and after it the link "Открыть квиз" (a step change). After a run it is
     announced as any end text; on arrival it is there too, not announced. The rail's row has no ", пройден"
     check; "Завершено" stays visible, not raised by this lesson. Prototype state: `quiz-left`. Because with
     practice always open the learner can get here and would not know what is left.
4. **"Мои темы" and "Мои проекты" in the sidebar.** The data exists: all modules, and the project modules, with
   their progress. Recommendation: leave both out of #764 and decide them with my-courses, because each needs a
   page outside this task.

## What the pages need from the API and data

- Files: list the working folder; find files by name and by text; read a text file up to a size limit; save with
  a check that nobody changed the file since it was read; create a file or folder; refuse any path or link that
  leads out of the folder; tell the page when files change; count editing as activity and as "lesson started";
  refuse all of it while the environment does not run.
- Terminals: a session of its own per tab.
- Dashboard: every course with its modules and lesson statuses (read today); lesson `type` for the project.
- Module dialog: quiz and practice marks for every lesson of a module in one read (DN-2). Without it the dots of
  an unfinished lesson stay empty, so the dialog and this read should ship together.
- Quiz: check one answer on the server; keep the checked answers of an open attempt there, or a reload would
  check a question twice; never send a key or an explanation before its question is checked; an ordinary quiz takes
  any number of attempts and stays passed; nothing refuses practice because of the quiz. The `task.md` of the 50
  ordinary quiz lessons says so too ("число попыток не ограничено").
- Theory: pictures served from the course files (not possible today).

## ADR items the quiz design differs from

The dev task valmlord/academy#782 built the quiz and amended the ADRs; Stepan accepted the amendments on 2026-12-24.
What each item said before, and so what the amendments changed for the ordinary mode:

- ADR-0015 Context: the guess rates, computed for score-only feedback and 3 sends.
- ADR-0015 items 2 and 3: the gate, its refusals (`practice-locked`), one record per answered send.
- ADR-0015 item 5: the limit of 3, the closure, no send after a pass. Item 7: a closed quiz and the lesson outcome.
- ADR-0015 item 6: the total only, no verdict per question. Item 9: what the learner is told before the first send.
- ADR-0001 item 8: a quiz check's limit; its rule on results shown before the first pass, for the verdict of one
  question.
- ADR-0007, the #36 part, item 2: one finished attempt per answered send.

Items 5, 6, 7 and 9 of ADR-0015 still hold in exam mode.

## Replaced statements

How older text reads from #764, wherever it has no pointer of its own:

| Older words | Read |
|---|---|
| check bar, region "Проверка", its status line | "Проверить" in "Инструменты"; the status line of "Вывод" (A764-7, A764-8) |
| tab or panel "Проверки" | "Вывод" (A764-8) |
| the quiz check row of "Проверки", its "Пройти квиз", and the quiz in the counts of the status line | none on practice (A764-8) |
| the quiz gate: `gated`, `practice-locked`, "Практика откроется, когда квиз будет пройден или закрыт", "Далее" waiting for the quiz, "gate unknown" | none: practice is always open (A764-17) |
| a quiz's attempt limit, "Попытка A из M", "Осталась 1 попытка", its closure and closed quiz block, the rules note, no retake after a pass | exam mode only (A764-17); practice checks keep their limits and closure |
| environment status bar | A764-9 |
| left pane, right pane, one-pane mode, the switch | the regions of the practice map; "Narrow widths" |
| the rail's or the Sheet's "Уроки модуля" | the module dialog (A764-4) |
| the breadcrumb of a step page, and `F6` landing on it | the module title above the h1 (A764-13); none on practice; the course: the menu "Все курсы" (A764-16) |
| the module's heading as the focus target of `#<module>` (catalog AC4, F5.2) | A764-13 |
| "Мои курсы" in the dashboard's `main`, as a link, a Tab stop or the `F6` landing | no such link (A764-16); the order and landings of F32's keyboard path |
| "Меню" on lesson steps at every width | only below the sidebar breakpoint (A764-16) |
| a course page reached through the sidebar | through the menu "Все курсы" (A764-16) |
| "Чему научитесь", "около N мин" on a lesson, the dashboard or the course page | not shown: the reference has no place for them |

Earlier statements this file replaces, each with a pointer where it stands:

- `frame-and-steps.md`: A525-6 and A525-7 (ordinary mode), A525-8 (header, sidebar), A525-10, A525-12, A525-14,
  A525-15, A525-16, A525-18, "The two Sheets", "Module and course lines" (places); F30 to F36 edited in place.
- `quiz.md`: "Ordinary mode (#525)" edited in place; every statement about the ordinary mode elsewhere in that
  file, by the "From #764" note at its top.
- `dashboard.md` F4.1 to F4.3; `catalog.md` F5.1 to F5.4 and F6.1; `courses.md` F22 (the course crumb).
- `checks.md` F13: the place of the check bar and "Проверки", and staying on the current tab after a press.
- `lesson-environment.md`: "Layout by width", the status bar, F7.1, the entry of F11, F12.
- `ia.md`: the place of R1's reason (A764-7), R2's list of live containers (A764-9, A764-14), R3 and R4 on lesson steps, and the rows marked "From #764".
