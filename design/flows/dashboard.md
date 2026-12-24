# Journey: dashboard, "what next"

Page: dashboard (`/`). Sources: `docs/learning-process.md` §4 and §6 ("you open the next lesson on the
dashboard"), #29 (dashboard "with courses and progress (empty for now)"), the learner profile, "Known
weak spots" (freezing on "build the whole thing": the dashboard names one next step), research §1 G1, G7.
Progress sections of the dashboard are F18 in `progress.md`. From #220: `courses.md` F20 and `ia.md`
"Several courses (#218)" (A218-1 to A218-7, A218-13). From #525 the dashboard is `frame-and-steps.md`
F32 (A525-14): one Card course, its progress and "Программа обучения", no course blocks; the Card button
opens the bare lesson URL, which picks the step (A525-3), so F4.3's tab choice and the "Why Задание"
paragraph below no longer apply. The "Rule for next lesson" holds unchanged. From #764: see
reference-structure.md A764-11 for the two cards and A764-12 for the program; F32 holds the states.

## F4: Pick the next lesson on the dashboard

**Goal:** know in one look what to study next and open it. Source: learning-process §6 item 1; profile
"Known weak spots"; G1, G7.

**Entry:** after sign-in (F1.4) with no `next`; "Главная" or "Академия" in the top bar (from #525
"Академия" in the header, "Главная" in the sidebar or the Sheet "Меню", `frame-and-steps.md` A525-8).

**Steps (3):**

1. F4.1 Learner sees the "Следующий урок" card: lesson title, module title, lesson type, estimated time
   ("около 60 мин"), and one button: "Продолжить" when the lesson is started, "Начать" otherwise (rule R5
   in `ia.md`: an attempt exists or terminal input was recorded; opening the lesson or the automatic
   environment start does not count). From #220: `ia.md` A218-2, A218-7.
2. F4.2 Learner presses the button. From #764: see reference-structure.md A764-11 (the card itself).
3. F4.3 Learner lands on the lesson page: "Начать" opens tab Теория (Задание when the lesson has no
   theory), "Продолжить" opens tab Задание.

**Rule for "next lesson"** (ADR-0007 "Amended by #101", rule 8; #101 D6; #147): the first **counted
lesson** of the course in catalog order that is not finished; from #220 a block's by `ia.md` A218-4, the
Card's by A218-2. A counted lesson is a visible lesson (it and its module `ready`) with at least one
counted check, a check whose kind the platform runs (`SHIPPED_CHECK_KINDS`, ADR-0007 rule 1; in v1
`command` only). Finished means the lesson status the server stores is "Пройден" or "Не пройден" (`ia.md`
R5); the page never derives it from the checks, because the dashboard, the catalog and the check bar must
show one status. A lesson with no counted check is skipped, whatever its status, because while it has none
it cannot become finished and would hold the Card for ever (#101 D6); the catalog still lists it, its
lesson page says why it does not count (`checks.md`, "A lesson with no counted check"), and from #34 its
module row on this page says how many of the module's lessons do not count and why (`progress.md` F18.2,
"Module row caption (#308)"). A "Не пройден"
lesson does not block the queue (assumption A9 in the #50 design notes). Before #35 no page reads
progress, so nothing is finished and the Card shows the first counted lesson (`apps/web/lib/course/view.ts`,
`toDashboardView`). Prerequisites do not change the order, because the catalog order already respects
them in module 00 (`course/ai-for-developers/00-introduction/*/lesson.yaml`).

Counted lessons of `ai-for-developers`: since #75 shipped `bug-hunt`, all 37 visible lessons count (before it
34: 01/06 `sdd-pipeline-bug-hunt`, 02/05 `patterns-anti-patterns` and 05/01 `legacy-analysis` had no shipped
kind, `plans/147-uncounted-lessons-research.md` §6). Per module: 00 6 of 6, 01 7 of 7, 02 5 of 5, 03 6 of 6,
04 8 of 8, 05 5 of 5. The module rows count the first number (F18.2); with no uncounted lesson in today's
course, no module row carries the module row caption (dashboard acceptance Copy row "module row caption (#34,
#308)"). The set changes only with a new web process (ADR-0007 rule 7), so no state below changes while a page
is open.

Why Задание for "Продолжить" (assumption A18 in the #50 design notes): the button reads "Продолжить" only for
a started lesson (R5: an attempt or terminal input), so the learner has practised, not only opened the
page; the last open tab lives only in the lesson URL's query and the dashboard cannot know it. Until #31
or #34 ships no lesson can be started, so the card always reads "Начать" (R5).

**Success:** the lesson page opens.

**Error states:**
- Until #220, course data cannot be read (course files invalid or missing in the container): the card is
  replaced by an alert "Не удалось загрузить курс" with "Повторить"; the top bar stays usable (without "Курс" while
  the course id is unknown, `ia.md` R6 "Course id unknown"). The alert's title is an h2 (`tabindex="-1"`)
  in the Card's place, under the h1 "Главная", because it is what a retry that fails again focuses.
  "Повторить" reloads: the Card opens with focus on its heading; a second failure focuses the error h2, so
  a screen reader reads "Не удалось загрузить курс" and its heading level again; `<title>` "Главная" in both
  outcomes (`ia.md` R2, page-level retry table). Either move happens only while focus is still on
  "Повторить", on `body` or in the alert; a learner who moved on (Shift+Tab to the top bar) keeps focus there
  and is told nothing, because the alert stays unchanged while the retry runs and a loaded Card is page
  content (R2, retry focus guard).
- Until #220, progress cannot be read (database down) but the course can: the card shows the first counted
  lesson with "Начать" and a muted line "Прогресс недоступен, показан первый урок", because the learner can
  still study, and without progress nothing is known to be finished.
- From #220: `ia.md` "Rules (#218)" row "root error" and [Error and focus states (#222)](ia.md#errors-222);
  `courses.md` F21.

**Empty states:**
- First run (no progress, #29 "empty for now"): the card shows the first counted lesson in catalog order
  (00/01 of `ai-for-developers`) with "Начать"; the progress section shows "Пока нет пройденных уроков"
  (F18). From #220: the Card by `ia.md` A218-2, the blocks by `courses.md` F20 Empty states.
- Until #220, every `ready` lesson passed: the card reads "Все доступные уроки пройдены" and "Новые модули
  появятся в каталоге" with a link "Открыть курс"; from #220 the end Card: `ia.md` A218-2, whose titles
  are over counted lessons (#147): "Все уроки, которые проверяет платформа, пройдены" when every counted
  lesson of the Card course is "Пройден", "Все уроки, которые проверяет платформа, завершены" when one is
  "Не пройден" (state 5 of #147). Because "доступные" would claim the visible lessons with no counted check,
  which cannot be passed while their kinds are unshipped (three in `ai-for-developers` in v1). The end Card
  offers no lesson link: a not-passed lesson cannot be reopened from the page (a closed check is final, S2),
  and the catalog shows each one's "Не пройден".
- No `ready` lesson at all: until #220 "В курсе пока нет готовых уроков" with no button; from #220 the Card
  by `ia.md` A218-2, the blocks by "Rules (#218)" row "course block".
- Visible lessons and no counted lesson (state 1 of #147; no course reaches it today, only a content change or a
  fixture): from #220 the course's block in the empty form, with "Платформа пока не проверяет ни один урок
  курса" in place of "В курсе пока нет готовых уроков" ("Rules (#218)" row "course block"). Because "В курсе
  пока нет готовых уроков" would be false (the lessons are `ready` and listed in the catalog), and ADR-0007
  rule 8 forbids a course line or a module count over 0 counted lessons; the block's heading link opens the
  catalog that lists them. Data: today the app shows "В курсе пока нет готовых уроков" in both cases; the
  block needs to tell them apart (`ia.md` FU27), accepted until then because no course reaches the state.

**Loading:** from #220 `ia.md` "Rules (#218)" row "loading"; [LD1](ia.md#LD1)-[LD5](ia.md#LD5); Back or Forward
to `/`: [NV4](ia.md#NV4); a press of NV5 and an in-page traversal: [NV5](ia.md#NV5); a document load:
[NV8](ia.md#NV8).

**Exit:** F4.3; or the catalog via the top bar (F5, from #30).

**Keyboard path:** from #30, the skip link moves focus to `main` (R4); the next Tab, or `F6` to `main`
(R3), reaches the card's button (or "Повторить" / "Открыть курс" in those states) until #220, and from #220:
`ia.md` "Rules (#218)" row "Tab order in `main`, `F6`"; Enter opens the lesson.
Before #30 (see "Dashboard by release"), the skip link and `F6` to `main` focus `main` itself
(`tabindex="-1"`); `main` holds nothing focusable, so the next Tab leaves the page content.

**Time limits:** none.

## Dashboard by release

Each release state is one named state (rule R6 in `ia.md`, "Before the catalog ships").

- **Before #30** (#29 shipped, the catalog and lesson routes not yet): h1 "Главная" and the empty state
  "В курсе пока нет готовых уроков", whatever the course holds, because the Card button and the module
  rows open `/courses/...` routes that do not exist yet. With module 00 `ready` the sentence is not literally
  true; this is an accepted, temporary inaccuracy, because the string is already shipped by #29 and in the
  copy register, new copy would need an app change for a state that #30 removes, and the learner loses no
  action (no lesson can be opened before #30 either way). #29 reads neither the course nor progress, so the
  loading, course error and progress unavailable states do not occur before #30 either. Top bar
  "Академия", "Главная", user menu, no "Курс". Tab order: "К содержимому", "Академия", "Главная", user
  menu, "Войти снова" (only with the F2.1 alert); nothing focusable in `main`. `F6`: "Верхняя панель" ("Академия"), "Уведомления" ("Войти снова", only with the
  alert), `main` itself (`tabindex="-1"`). The session alert (F2.1) and the user menu (F3) work as in every
  release. No exit to the catalog; F4.1-F4.3 and F18 are not shown. Prototype state
  `#state-before-catalog`.
- **From #30**: F4 and F18.1-F18.2 as designed above, with "Курс" in the top bar (left out while the
  course id is unknown, `ia.md` R6 "Course id unknown"). No element of F18.3-F18.5: no section, no
  heading, no placeholder, no cost.
- **From #35**: as from #30, plus F18.3 "Последние попытки" and F18.4 "Где трудно" (`progress.md`), with
  their empty texts, and no cost element anywhere: no attempt cost in the rows and no total, because before
  #37 nothing writes a cost (Stepan, #72 architect brief, O3). Tab order after the module rows: the
  "Последние попытки" rows, then the "Где трудно" rows; `F6` to `main` still lands on the Card's button.
- **From #37**: as from #35, plus the attempt cost in each "Последние попытки" row that can spend and the
  total F18.5 "Потрачено на проверки и разборы: $N" with its note (ADR-0007 item 11, Proposed). Every
  member each release renders: `ia.md` R6, "Progress by release (#72)".
- **From #220**: the page of `ia.md` "Several courses (#218)". From #34 its module rows add the module row
  caption where F18.2 shows it (`progress.md` "Module row caption (#308)"), and no Tab stop. It is named
  in this item only, because #220 has shipped before #34, so the caption only ever meets the from-#220
  page (the until-#220 form never meets #34); the #35 and #37 items add F18.3-F18.5 and leave the module
  rows as they are.
- **From the F39 dev issue** (#102, `ia.md` FU46): on the #525 dashboard (`frame-and-steps.md` F32), section
  "Замечания ментора" after "Программа обучения" (`progress.md` F39), with its rows, empty text or error text,
  in the content form only (not in the course or root error, the no-lessons Empty or loading). Tab reaches its
  rows after the program's lesson links; `F6` to `main` is unchanged. F18.3-F18.5, when built, follow it.
