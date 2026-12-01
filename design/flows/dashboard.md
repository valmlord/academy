# Journey: dashboard, "what next"

Page: dashboard (`/`). Sources: `docs/learning-process.md` §4 and §6 ("you open the next lesson on the
dashboard"), #29 (dashboard "with courses and progress (empty for now)"), the learner profile, "Known
weak spots" (freezing on "build the whole thing": the dashboard names one next step), research §1 G1, G7.
Progress sections of the dashboard are F18 in `progress.md`.

## F4: Pick the next lesson on the dashboard

**Goal:** know in one look what to study next and open it. Source: learning-process §6 item 1; profile
"Known weak spots"; G1, G7.

**Entry:** after sign-in (F1.4) with no `next`; "Главная" or "Академия" in the top bar.

**Steps (3):**

1. F4.1 Learner sees the "Следующий урок" card: lesson title, module title, lesson type, estimated time
   ("около 60 мин"), and one button: "Продолжить" when the lesson is started, "Начать" otherwise (rule R5
   in `ia.md`: an attempt exists or terminal input was recorded; opening the lesson or the automatic
   environment start does not count).
2. F4.2 Learner presses the button.
3. F4.3 Learner lands on the lesson page: "Начать" opens tab Теория (Задание when the lesson has no
   theory), "Продолжить" opens tab Задание.

**Rule for "next lesson"** (ADR-0007 "Amended by #101", rule 8; #101 decision D6; #147): the first
**counted lesson** in catalog order that is not finished. A counted lesson is a visible lesson (it and its
module `ready`) with at least one counted check, a check whose kind the platform runs (`SHIPPED_CHECK_KINDS`,
ADR-0007 rule 1; in v1 `command` only). Finished means the lesson status the server stores is "Пройден" or
"Не пройден" (`ia.md` R5); the page never derives it from the checks itself, because the dashboard, the
catalog and the check bar must show one status. A lesson that is not counted is skipped, whatever its
status, even "В процессе" after terminal input, because while it has no counted check it cannot become
finished and would hold the Card for ever (D6); one that was "Пройден" before a deploy removed its counted
checks keeps "Пройден" (rule 4, `ia.md` R5) and is skipped too. The catalog still lists it, and its lesson
page says why it does not count (`checks.md`, "A lesson with no counted check"). A "Не пройден" lesson does
not block the queue (assumption A9 in the #50 design notes); if a newly shipped kind or an added check makes
one of its checks open again, the server moves it back to "В процессе" and it can be next again, and if its
closed check leaves the lesson while every remaining counted check is passed, the server makes it "Пройден"
(ADR-0007 rule 4). Before #35 no page reads progress,
so nothing is finished and the Card shows the first counted lesson (`apps/web/lib/course/view.ts`,
`toDashboardView`). Prerequisites do not change the order, because the catalog order already respects
them in module 00 (`course/ai-for-developers/00-introduction/*/lesson.yaml`).

Counted lessons with today's course: 34 of the 37 visible lessons count in v1, while only `command` is
shipped; the three that do not are 01/06 `sdd-pipeline-bug-hunt` and 02/05 `patterns-anti-patterns`
(`bug-hunt` only, lessons with no counted check until the bug-hunt runner ships) and 05/01 `legacy-analysis` (`bug-hunt` and
`quiz`, counted once #36 ships `quiz`, then 35 of 37). Per module in v1: 00 6 of 6, 01 6 of 7, 02 4 of 5,
03 6 of 6, 04 8 of 8, 05 4 of 5 (`plans/147-uncounted-lessons-research.md` §6). The set changes only with a
new web process (ADR-0007 rule 7), so no state below changes while a page is open.

Why Задание for "Продолжить" (assumption A18 in the #50 design notes): the button reads "Продолжить" only for
a started lesson (R5: an attempt or terminal input), so the learner has practised, not only opened the
page; the last open tab lives only in the lesson URL's query and the dashboard cannot know it. Until #31
or #34 ships no lesson can be started, so the card always reads "Начать" (R5).

**Success:** the lesson page opens.

**Error states:**
- Course data cannot be read (course files invalid or missing in the container): the card is replaced by
  an alert "Не удалось загрузить курс" with "Повторить"; the top bar stays usable (without "Курс" while
  the course id is unknown, `ia.md` R6 "Course id unknown"). The alert's title is an h2 (`tabindex="-1"`)
  in the Card's place, under the h1 "Главная", because it is what a retry that fails again focuses.
  "Повторить" reloads, and focus goes to the heading of whatever now stands in the Card's place (each is an
  h2 with `tabindex="-1"` under the h1): the Card "Следующий урок"; from #35 the finished Card's title, "Все
  уроки, которые проверяет платформа, пройдены" or "... завершены"; the no-counted-lesson Empty's title
  "Платформа пока не проверяет ни один урок курса"; with no visible lesson, `main` itself, because that
  Empty holds no heading and nothing focusable (as the app does, `apps/web/app/(app)/page.tsx`). The
  no-counted-lesson title is an h2 target rather than `main` because R2 sends focus to the heading of what
  replaced the block when it has one: a focused heading is read with its text and level, focus on `main`
  is read differently by each screen reader (its name only, or all of it), and the next Tab from the heading
  reaches "Открыть курс" either way. Each loaded view therefore holds one taker of the retry flag
  (`FocusOnMount`, `apps/web/components/retry-button.tsx` header comment), so focus never falls to `body`.
  A second failure focuses the error h2, so
  a screen reader reads "Не удалось загрузить курс" and its heading level again; `<title>` "Главная" in both
  outcomes (`ia.md` R2, page-level retry table). Either move happens only while focus is still on
  "Повторить", on `body` or in the alert; a learner who moved on (Shift+Tab to the top bar) keeps focus there
  and is told nothing, because the alert stays unchanged while the retry runs and a loaded Card is page
  content (R2, retry focus guard).
- Progress cannot be read (database down) but the course can: the card shows the first counted lesson
  with "Начать" and a muted line "Прогресс недоступен, показан первый урок", because the learner can still
  study, and without progress nothing is known to be finished. The two course-only empty states below (no
  counted lesson, no visible lesson) need no progress read, so they show as usual.

**Empty states** (the first that matches):
- No visible lesson at all (no `ready` lesson in a `ready` module): "В курсе пока нет готовых уроков" with
  no button and no progress section. The sentence is true here: "готовых" is content readiness (`status:
  ready`), the vocabulary's meaning of the word.
- Visible lessons exist but none is counted (state 1 of #147; not reachable with today's course, only
  through a content change or a fixture): an Empty in the Card's place with the title "Платформа пока не
  проверяет ни один урок курса" (an h2, `tabindex="-1"`, the course error retry's target, Error states), the
  description "Уроки можно открыть в каталоге" and the button "Открыть курс" (outline), and no progress
  section. The sentence calls the page "каталог" and the button names what it opens, the course, as the
  top-bar "Курс" does (`ia.md` vocabulary, "catalog"); the finished Cards below use the same phrasing
  "можно открыть в каталоге". Because: "В курсе пока нет готовых уроков" would be false (the lessons are `ready` and
  listed in the catalog), and the learner would be left with only the top-bar "Курс" as the way to them;
  ADR-0007 rule 8 forbids a percentage over 0 counted lessons, and every module has 0 counted lessons, so no
  module row has a count to show either. Data: the page cannot tell this state from the one above today
  (both give `next` null and `totalLessons` 0); it needs `DashboardView.visibleLessonCount` (`ia.md` FU16).
  Until then the app shows "В курсе пока нет готовых уроков" here, accepted because no lesson of today's
  course reaches the state.
- First run (no progress, #29 "empty for now"): the card shows the first counted lesson in catalog order
  (00/01 with today's course) with "Начать"; the progress section shows "Пока нет пройденных уроков" (F18).
- Every counted lesson finished, from #35 (before #35 nothing is finished): `next` is null while counted
  lessons exist, and the Card is replaced by one of two Cards, each with the button "Открыть курс" and its
  title an h2 with `tabindex="-1"` (the course error retry's target, Error states):
  - every counted lesson "Пройден": title "Все уроки, которые проверяет платформа, пройдены";
  - at least one counted lesson "Не пройден" (state 5 of #147): title "Все уроки, которые проверяет
    платформа, завершены".
  The description is one of four exact texts: passed Card "Новые модули появятся в каталоге" when every
  visible lesson is counted, "Уроки, которые платформа пока не проверяет, можно открыть в каталоге" when one
  or more is not; finished Card "Не пройдено уроков: N. Новые модули появятся в каталоге" or "Не пройдено
  уроков: N. Уроки, которые платформа пока не проверяет, можно открыть в каталоге" by the same condition, N the
  counted lessons stored "Не пройден" (at least 1). Because: "Все доступные уроки пройдены" (#50) is false
  twice over: a "Не пройден" lesson is finished, not passed ("завершён" is the check bar's word for that,
  summary 6 "Урок завершён: не пройден"), and with today's course three visible lessons can never be passed
  while their kinds are unshipped, so "доступные" would claim them. The title names what the count covers;
  the description names what is left and where it is; the count after a colon needs no plural agreement
  (`checks.md`, "Russian plurals"). The learner cannot reopen a not-passed lesson from the page (a closed
  check is final, S2; only a deploy changes it: one that adds a check or ships a kind moves it back to "В
  процессе", one that removes its closed check can make it "Пройден", rule 4 above), so the Card offers no lesson link; the catalog shows each one's "Не пройден". Data: from #35 the page needs
  `DashboardView.notPassedLessonCount` and `visibleLessonCount`, and `next` null no longer implies
  `totalLessons` 0 (`ia.md` FU16).

**Exit:** F4.3; or the catalog via the top bar (F5, from #30).

**Keyboard path:** from #30, the skip link moves focus to `main` (R4); the next Tab, or `F6` to `main`
(R3), reaches the card's button (or "Повторить" / "Открыть курс" in those states: the course error, the
two finished Cards and the no-counted-lesson Empty); Enter opens the lesson or the catalog. Only with no
visible lesson does `main` hold nothing focusable, so `F6` lands on `main` itself.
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
- **From #35**: as from #30, plus the two finished Cards (Empty states above: before #35 no lesson is
  finished, so `next` is never null while counted lessons exist), plus F18.3 "Последние попытки" and F18.4
  "Где трудно" (`progress.md`), with their empty texts, and no cost element anywhere: no attempt cost in the rows and no total, because before
  #37 nothing writes a cost (Stepan, #72 architect brief, O3). Tab order after the module rows: the
  "Последние попытки" rows, then the "Где трудно" rows; `F6` to `main` still lands on the Card's button.
- **From #37**: as from #35, plus the attempt cost in each "Последние попытки" row that can spend and the
  total F18.5 "Потрачено на проверки и разборы: $N" with its note (ADR-0007 item 11, Proposed). Every
  member each release renders: `ia.md` R6, "Progress by release (#72)".
