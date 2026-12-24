import type { Lesson } from "@academy/lesson-schema/schema";

// Every Russian UI string of apps/web lives here, except the two mail texts in lib/mail/texts.ts (#223
// decision a); nowhere else.
// The copy is closed: each string is quoted from design/flows/ia.md or from the Copy table of a ready
// page's acceptance notes, never invented. Tests import these constants instead of repeating the text.

// design/flows/ia.md, navigation model: the product name in the top bar.
export const brandName = "Академия";

// design/flows/ia.md, page inventory: the dashboard's title and h1.
export const homeTitle = "Главная";

// design/flows/ia.md, table "Action labels", R4: the skip link.
export const skipLinkLabel = "К содержимому";

// design/flows/ia.md, copy register "frame (F30)": the header button and Sheet name, the theme toggle, the
// my-courses links (also that page's <title> and h1, F31) and the close button of the Sheet
// (design/system/README.md inventory row Sheet).
export const menuLabel = "Меню";
// design/flows/reference-structure.md A764-16: the header's link to the dashboard, which also names the sidebar, and
// the header's courses menu, which also labels the courses in the Sheet.
export const learningTitle = "Моё обучение";
export const allCoursesLabel = "Все курсы";
export const darkSchemeLabel = "Тёмное оформление";
export const myCoursesTitle = "Мои курсы";
export const closeLabel = "Закрыть";

// design/flows/ia.md, copy register "sign-in (F1, F3)"; design/pages/sign-in/acceptance.md, Copy.
export const signInTitle = "Вход";
export const emailLabel = "Почта";
export const passwordLabel = "Пароль";
export const signInBusyLabel = "Входим...";
export const emptyEmailError = "Введите почту";
export const emptyPasswordError = "Введите пароль";
export const wrongCredentialsMessage = "Неверная почта или пароль";
export const serverUnreachableMessage =
  "Не удалось связаться с сервером. Проверьте, что платформа запущена (docker compose up), и попробуйте снова.";
// Sign-in only (AC7), its resend included; the other account forms use accountTooManyAttemptsMessage.
export const tooManyAttemptsMessage = "Слишком много попыток входа. Подождите и попробуйте снова.";
export const signedOutNote = "Вы вышли";

// design/pages/sign-in/acceptance.md, Copy (#223): the links under the form, the arrival notices, the
// not-confirmed message and the resend. The link errors are design/flows/accounts.md F24.
export const forgotPasswordLabel = "Забыли пароль?";
export const verifiedNotice = "Почта подтверждена. Войдите.";
export const passwordResetNotice = "Пароль изменён. Войдите с новым паролем.";
export const accountDeletedNotice = "Аккаунт удалён";
export const notConfirmedMessage =
  "Почта не подтверждена. Откройте ссылку из письма или отправьте письмо снова.";
export const resendLabel = "Отправить письмо снова";
export const resentMessage = "Письмо отправлено снова";
export const linkExpiredMessage = "Ссылка устарела.";
export const linkInvalidMessage = "Ссылка недействительна.";
export const linkResendHint = "Введите почту и отправьте письмо снова.";

// design/flows/accounts.md "Common to every form" and F23: the account forms' rate-limit message, the
// password length errors and the malformed address.
export const accountTooManyAttemptsMessage = "Слишком много попыток. Подождите и попробуйте снова.";
export const passwordTooShortError = "Пароль короче 8 символов";
export const passwordTooLongError = "Пароль длиннее 128 символов";
export const malformedEmailError = "Введите почту в виде name@example.com";

// design/pages/sign-up/acceptance.md, Copy (F23). signUpLabel is also sign-in's link to this page.
export const signUpTitle = "Регистрация";
export const nameLabel = "Имя";
export const signUpLabel = "Зарегистрироваться";
export const signUpBusyLabel = "Регистрируем...";
export const emptyNameError = "Введите имя";
export const checkEmailTitle = "Проверьте почту";
export function signUpSentText(email: string): string {
  return `Откройте ссылку из письма, отправленного на ${email}. Ссылка действует 1 час. Если письма нет, а адрес уже зарегистрирован, войдите или восстановите пароль.`;
}
export const toSignInLabel = "Ко входу";

// design/pages/reset-password/acceptance.md, Copy (F25). sendingBusyLabel and savingBusyLabel are also the
// account page's busy labels.
export const resetPasswordTitle = "Восстановление пароля";
export const sendLinkLabel = "Отправить ссылку";
export const sendingBusyLabel = "Отправляем...";
export function resetSentText(email: string): string {
  return `Если адрес ${email} зарегистрирован, мы отправили на него ссылку. Она действует 1 час.`;
}
export const newPasswordLabel = "Новый пароль";
export const savePasswordLabel = "Сохранить пароль";
export const savingBusyLabel = "Сохраняем...";
export const resetLinkInvalidMessage = "Ссылка устарела или недействительна. Запросите новую.";

// design/pages/account/acceptance.md, Copy (F26-F29), and its "Not drawn" strings from accounts.md.
// accountTitle is also the user menu item.
export const accountTitle = "Аккаунт";
export const profileHeading = "Профиль";
export const passwordSectionHeading = "Пароль";
export const exitSectionHeading = "Выход и удаление";
export const newEmailLabel = "Новая почта";
export const currentPasswordLabel = "Текущий пароль";
export const saveLabel = "Сохранить";
export const changeEmailLabel = "Изменить почту";
export const changePasswordLabel = "Сменить пароль";
export const deleteAccountLabel = "Удалить аккаунт";
export const deleteLabel = "Удалить";
export const deleteBusyLabel = "Удаляем...";
export const nameSavedMessage = "Имя сохранено";
export function emailChangeSentMessage(newEmail: string): string {
  return `Мы отправили ссылку на ${newEmail}. Почта сменится, когда вы её откроете. Ссылка действует 1 час.`;
}
export const passwordChangedMessage = "Пароль изменён. На других устройствах выполнен выход.";
export const emailChangedMessage = "Почта изменена";
export const emailLinkInvalidMessage = "Ссылка устарела или недействительна. Измените почту снова.";
export const sameEmailError = "Это ваша текущая почта";
export const wrongCurrentPasswordError = "Неверный текущий пароль";
export const wrongPasswordError = "Неверный пароль";
export const deleteDialogTitle = "Удалить аккаунт?";
export const deleteDialogDescription =
  "Удалятся прогресс, попытки, рабочие папки и разборы ментора. Восстановить их нельзя.";

// design/flows/ia.md, table "Action labels": "sign in", "retry a failed load or start".
export const signInLabel = "Войти";
export const retryLabel = "Повторить";

// design/flows/ia.md, table "Action labels": "sign out", "sign in again after expiry".
export const signOutLabel = "Выйти";
export const signInAgainLabel = "Войти снова";

// design/flows/ia.md, "page region" and R2: the visually hidden heading of the notifications region.
export const notificationsHeading = "Уведомления";

// design/flows/ia.md, copy register "page alert (region Уведомления)", F2.1.
export const sessionExpiredMessage = "Сессия закончилась. Файлы в рабочей папке сохранены.";

// design/pages/lesson/acceptance.md, Copy "idle alert" and "idle action" (F10.1, F10.2); `minutes` is the
// service's ENVIRONMENT_IDLE_WARNING_MINUTES.
export function idleWarningMessage(minutes: number): string {
  return `Окружение остановится через ${minutes} мин без активности. Файлы сохранятся.`;
}
export const continueWorkLabel = "Продолжить работу";

// design/pages/lesson-theory/acceptance.md, Copy "idle stop line" and "idle stop link" (F36 time limits): the
// theory and quiz steps draw no status bar, so the stop shows here.
export const idleStopMessage = "Окружение остановлено. Файлы в рабочей папке сохранены.";
export const openPracticeLabel = "Открыть практику";

// design/flows/ia.md, copy register "dashboard (F4, F18)": the empty state (dashboard AC7).
export const noReadyLessonsMessage = "В курсе пока нет готовых уроков";

// design/flows/ia.md, table "Action labels": "copy a code block"; design/pages/lesson/acceptance.md, Copy
// ("copy denied", AC14).
export const copyLabel = "Копировать";
export const copyDeniedLabel = "Не скопировано, выделите текст вручную";

// design/flows/ia.md page copy, row "lesson (F6-F13, F19)"; design/pages/lesson/acceptance.md, Copy "code block
// name" (#136): the name of a theory or task code block, set while it overflows and kept while it holds focus
// after it fits.
export const codeBlockLabel = "Блок кода";

// design/flows/ia.md, table "Action labels": "Открыть курс" on the dashboard and the not-found page.
export const openCourseLabel = "Открыть курс";

// design/flows/ia.md, copy register "catalog (F5, F6)" and "dashboard (F4, F18)": the course read error
// (catalog AC8, dashboard AC8).
export const courseErrorTitle = "Не удалось загрузить курс";

// design/flows/ia.md ES2; design/pages/dashboard/acceptance.md, Copy "root error".
export const rootErrorTitle = "Не удалось загрузить курсы";

// design/flows/ia.md, copy register "not-found (F5, F7)": the title and h1, and the one sentence under the h1 in
// every state.
export const notFoundTitle = "Страница не найдена";
export const notFoundSentence = "Возможно, в адресе опечатка или ссылка устарела.";

// design/flows/ia.md, vocabulary "outcomes"; design/pages/catalog/acceptance.md, Copy "outcomes heading".
export const outcomesHeading = "Чему научитесь";

// design/flows/ia.md, copy register "dashboard (F4, F18)" and "lesson (F6-F13, F19)": "около N мин".
export function durationLabel(minutes: number): string {
  return `около ${minutes} мин`;
}

// design/flows/ia.md, closed set "lesson type": the schema `type` values, in schema order.
export const lessonTypeLabels: Record<Lesson["type"], string> = {
  theory: "теория",
  quiz: "квиз",
  artifact: "артефакт",
  "agent-eval": "оценка агента",
  "bug-hunt": "поиск багов",
  project: "проект",
};

// design/flows/ia.md, copy register "catalog (F5, F6)": a module without ready lessons (catalog AC4).
export const noModuleLessonsMessage = "Уроки модуля готовятся";

// design/flows/ia.md, closed set "lesson status" (masculine, agrees with "урок"); catalog Copy
// "lesson status".
export const lessonNotStartedLabel = "Не начат";
export const lessonInProgressLabel = "В процессе";
export const lessonPassedLabel = "Пройден";
export const lessonNotPassedLabel = "Не пройден";

// design/pages/catalog/acceptance.md, Copy "prerequisite note": the prefix before the lesson links.
export const prerequisiteNotePrefix = "Сначала пройдите: ";

// design/flows/ia.md, vocabulary "page region": the visually hidden heading of the lesson region.
export const lessonRegionHeading = "Урок";

// design/pages/lesson/acceptance.md, Copy: the breadcrumb's and the tab list's accessible names.
export const breadcrumbLabel = "Навигация";
export const lessonTabsLabel = "Разделы урока";

// design/flows/ia.md, vocabulary "task"; design/pages/lesson/acceptance.md, Copy "left tabs".
export const taskTabLabel = "Задание";

// design/pages/lesson/acceptance.md, Copy "left tabs", "running tab name (hidden part)" and
// "checks heading": the checks tab, the hidden words its name gains while a run is going (AC6),
// and its panel's heading.
export const checksTabLabel = "Проверки";
export const checksRunningTabSuffix = ", идёт проверка";
export const checksHeading = "Проверки";
// design/flows/quiz.md F15 and "Quiz panel, in DOM order": the quiz header, results and errors. Every number
// follows "из", a colon or a word that takes no plural form.
export function quizRequiredLine(required: number, total: number): string {
  return `Нужно ${required} из ${total}`;
}
export function quizAttemptLine(attempt: number, limit: number | null): string {
  return limit === null ? `Попытка ${attempt}` : `Попытка ${attempt} из ${limit}`;
}
// The score line "Верно C из Q. Нужно K." in every result (#517 decision 6); the result block draws its two
// parts apart, so the line breaks only before "Нужно K.".
export function quizScoreCorrectPart(correct: number, total: number): string {
  return `Верно ${correct} из ${total}.`;
}
export function quizScoreNeedPart(required: number): string {
  return `Нужно ${required}.`;
}
export function quizScoreLine(correct: number, total: number, required: number): string {
  return `${quizScoreCorrectPart(correct, total)} ${quizScoreNeedPart(required)}`;
}
export const quizKeptAnswersLine =
  "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения или после последней попытки.";
export const quizKeptAnswersNoLimitLine =
  "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения.";
export const quizPassedTitle = "Квиз пройден";
export const quizClosedTitle = "Квиз не пройден: попытки исчерпаны";
export const quizReviewBelowLine = "Ниже верные ответы и пояснения.";
export const quizRefusedTitle = "Ответы не приняты: квиз изменился в другой вкладке.";
export function quizLastResultLine(scoreLine: string): string {
  return `Последний результат: ${scoreLine}`;
}
export function quizUnansweredTitle(count: number): string {
  return `Ответьте на все вопросы: осталось ${count}`;
}
export const quizSendErrorTitle = "Ответы не отправлены. Попробуйте снова.";
export const quizLoadErrorTitle = "Не удалось загрузить квиз";
export const quizSendLabel = "Отправить ответы";
export const quizSendingLabel = "Отправляем...";
export function quizQuestionHeading(index: number, total: number): string {
  return `Вопрос ${index} из ${total}`;
}
export const quizExactSetNote = "Засчитывается только точный набор ответов";
export const quizVerdictWords = { correct: "Верно", wrong: "Неверно" } as const;
export const quizYourAnswerMark = "Ваш ответ";
export const quizCorrectAnswerMark = "Верный ответ";
export const quizExplanationHeading = "Пояснение";
export const quizPromptCodeLabel = "Код к вопросу";
// design/flows/quiz.md "Quiz rules note", row V2 (ADR-0015 item 9): an exam only.
export const quizRulesLessonSentence = "Если квиз закроется, урок уже не будет пройден.";
// design/flows/quiz.md "Views and navigation (#517)", design/pages/lesson-quiz/acceptance.md Copy: the exam
// screen's strip, navigator and pre-send summary, and its move buttons, renamed by A525-7 so that "Далее" names
// only the step walk.
export function quizAnsweredLine(answered: number, total: number): string {
  return `Отвечено ${answered} из ${total}`;
}
export const quizFlagLabel = "Отметить вопрос";
export const quizPreviousLabel = "Предыдущий вопрос";
export const quizNextLabel = "Следующий вопрос";
export const quizToSummaryLabel = "К отправке";
export const quizNavigatorTitle = "Вопросы";
export function quizNavItemLabel(index: number, isAnswered: boolean, isFlagged: boolean): string {
  const state = isAnswered ? "отвечен" : "без ответа";
  return `Вопрос ${index}, ${state}${isFlagged ? ", отмечен" : ""}`;
}
export const quizNavLegend = {
  answered: "Отвечен",
  unanswered: "Без ответа",
  flagged: "Отмечен",
} as const;
export const quizSummaryHeading = "Перед отправкой";
export const quizRetryLine =
  "Измените ответы перед новой отправкой: те же ответы потратят ещё одну попытку.";
// "Пройти заново" of both modes stands in the rail and the step header (A764-2, A764-17); an exam says why it
// does not act.
export const quizRetryLabel = "Пройти заново";
export const quizRestartAfterSendReason = "Доступно после отправки ответов";
export const quizRestartClosedReason = "Квиз закрыт: попытки исчерпаны";
export const quizRestartErrorText = "Квиз не начат заново. Попробуйте снова.";
export function quizUnansweredListTitle(count: number): string {
  return `Без ответа: ${count}`;
}
export function quizFlaggedListTitle(count: number): string {
  return `Отмечены: ${count}`;
}
export const quizAllAnsweredNote = "Все вопросы отвечены.";
export const quizQuestionMessages = {
  single: "Выберите ответ",
  multiple: "Выберите хотя бы один вариант",
} as const;
const quizErrorEntryTails = {
  single: "выберите ответ",
  multiple: "выберите хотя бы один вариант",
} as const;
export function quizErrorEntry(index: number, total: number, type: "single" | "multiple"): string {
  return `Вопрос ${index} из ${total}: ${quizErrorEntryTails[type]}`;
}
export function quizPickLine(picked: number): string {
  return `Выберите все верные. Выбрано ${picked}`;
}
// design/flows/quiz.md "Ordinary mode (#525)", design/pages/lesson-quiz/acceptance.md Copy: a quiz whose answers
// are checked one question at a time.
export const quizQuestionHints = {
  single: "Вопрос с одним верным ответом",
  multiple: "Вопрос с несколькими верными ответами, засчитывается точный набор",
} as const;
export const quizCheckingLabel = "Проверяем...";
export function quizVerdictLabel(isCorrect: boolean, isResultNext: boolean): string {
  const verdict = isCorrect ? quizVerdictWords.correct : quizVerdictWords.wrong;
  return `${verdict}. ${isResultNext ? "Показать результат" : quizNextLabel}`;
}
export const quizOptionMarks = { right: ", верно", wrong: ", неверно" } as const;
export const quizCheckErrorText = "Ответ не отправлен. Попробуйте снова.";
export const quizCheckRefusals = {
  "quiz-changed": "Ответ не принят: квиз изменился.",
  "other-tab": "Ответ не принят: квиз изменился в другой вкладке.",
} as const;
export function quizPassedResultLine(correct: number, total: number, required: number): string {
  return `${quizPassedTitle}. ${quizScoreLine(correct, total, required)}`;
}
export const quizNewAttemptLine = "В новой попытке будут все вопросы.";
// design/flows/quiz.md "Review list (#517)".
export const quizReviewSwitchLabel = "Показать";
export function quizReviewWrongLabel(wrong: number): string {
  return `Неверные: ${wrong}`;
}
export function quizReviewAllLabel(total: number): string {
  return `Все вопросы: ${total}`;
}
export const quizAnswerAndExplanationLabel = "Ответ и пояснение";
// design/flows/quiz.md "Quiz check row in Проверки".
export const quizNotSentWord = "Ответы не отправлялись";
export const takeQuizLabel = "Пройти квиз";

// design/pages/lesson/acceptance.md, Copy "check-state error (Проверки; #406)": the title of the
// checks panel's Alert after a load that could not read the check state (B28).
export const checkStateErrorTitle = "Не удалось загрузить результаты проверок";

// design/pages/lesson/acceptance.md, Copy "one-pane switch label", "one-pane switch tabs" and "switch suffix
// (hidden)": the switch shown in each pane below 64rem, and the hidden word after "Окружение".
export const paneSwitchLabel = "Область";
export const lessonPaneTabLabel = "Урок";
export const environmentPaneTabLabel = "Окружение";
export const environmentStoppedSuffix = "остановлено";
export const environmentErrorSuffix = "ошибка";

// design/pages/lesson/acceptance.md, Copy "split handle name" and "split handle tooltip".
export const splitHandleLabel = "Граница панелей";
export const splitHandleTooltip = "Перетащите или щёлкните, чтобы сменить ширину";

// design/flows/ia.md, copy register "lesson (F6-F13, F19)": table of contents and sources.
export const tableOfContentsHeading = "Содержание";
export const sourcesHeading = "Источники";
export function sourceCheckedLabel(date: string): string {
  return `проверено ${date}`;
}

// design/flows/ia.md, copy register "lesson (F6-F13, F19)": a tab whose text cannot be read.
export const lessonTextErrorTitle = "Не удалось загрузить текст урока";

// design/flows/ia.md, copy register "dashboard (F4, F18)": the Card, its button and the first-run course
// line; the passed-of-total count for a module line and as the course bar's value text.
export const nextLessonHeading = "Следующий урок";
export const startLessonLabel = "Начать";
export const noPassedLessonsMessage = "Пока нет пройденных уроков";
export function moduleProgressLabel(passed: number, total: number): string {
  return `${passed} из ${total} уроков`;
}
export function progressValueText(passed: number, total: number): string {
  return `${passed} из ${total}`;
}
// design/pages/dashboard/acceptance.md, Copy "program heading" and "course line"; design/pages/my-courses Copy
// "table headers" (F31, F32, from #525).
export const programHeading = "Программа обучения";
// design/pages/dashboard/acceptance.md, Copy rows "mentor remarks heading", "mentor remarks empty text" and
// "mentor remarks error text" (F39, #741), as design/flows/ia.md row "dashboard, mentor remarks" quotes them.
export const mentorRemarksHeading = "Замечания ментора";
export const mentorRemarksEmptyText =
  "Замечаний ментора пока нет. Они появятся после проверок с оценкой ментора.";
export const mentorRemarksErrorText =
  "Не удалось загрузить замечания ментора. Обновите страницу, чтобы попробовать ещё раз.";
export const courseColumnHeading = "Курс";
export const progressColumnHeading = "Прогресс";
export const noCountedLessonsInCourseMessage = "Платформа пока не проверяет ни один урок курса";

export class InvalidLessonCountError extends Error {
  readonly count: number;

  constructor(count: number) {
    super(`the module line caption needs at least one uncounted lesson, got ${count}`);
    this.name = "InvalidLessonCountError";
    this.count = count;
  }
}

const RU_PLURAL = new Intl.PluralRules("ru");
const LESSON_NOUN: Record<"one" | "few" | "many", string> = {
  one: "урок",
  few: "урока",
  many: "уроков",
};

// design/flows/ia.md, copy register "dashboard (F4, F18, F20, F21)", the module line caption (#308, #351 item 2):
// the noun by the CLDR plural category of the count, the pronoun and verb singular only for exactly one lesson
// (21 lessons take the singular noun but keep the plural pronoun and verb).
export function moduleUncountedLessonsNote(count: number): string {
  if (!Number.isInteger(count) || count < 1) throw new InvalidLessonCountError(count);
  if (count === 1)
    return "Платформа пока не проверяет 1 урок, поэтому он не входит в прогресс модуля";
  const category = RU_PLURAL.select(count);
  const noun = category === "one" || category === "few" ? LESSON_NOUN[category] : LESSON_NOUN.many;
  return `Платформа пока не проверяет ${count} ${noun}, поэтому они не входят в прогресс модуля`;
}

// design/pages/dashboard/acceptance.md, Copy "continue" (F4.3, R5): the Card's button for a started lesson.
export const continueLessonLabel = "Продолжить";
// Copy "course line": N completed counted lessons of M (ADR-0007 rule 8); N >= 1, else noPassedLessonsMessage.
export function passedLessonsLine(passed: number, total: number): string {
  return `Пройдено уроков: ${passed} из ${total}`;
}
// Copy "progress unavailable, card" and "progress error h2" (ES3); the h2's text is also AN1's status text.
// The title is also catalog Copy "progress unavailable" (catalog AC9).
export const progressUnavailableCardNote = "Прогресс недоступен, показан первый урок";
export const progressUnavailableTitle = "Прогресс недоступен";
// Copy "end Card" (#147, A218-2): every counted lesson completed, or every one finished with one not passed.
export const allLessonsPassedTitle = "Все уроки, которые проверяет платформа, пройдены";
export const allLessonsFinishedTitle = "Все уроки, которые проверяет платформа, завершены";

// design/pages/lesson/acceptance.md, Copy: the environment region's hidden heading, its tab list label, the
// tab and the terminal's accessible name.
export const environmentRegionHeading = "Окружение";
export const environmentTabsLabel = "Окружение";
export const terminalTabLabel = "Терминал";
export const terminalName = "Терминал";

// design/pages/lesson/acceptance.md, Copy "key hint" and "key hint, macOS".
export const regionKeyHint = "F6 или Ctrl+Shift+. (клавиша Ю): следующая область";
export const regionKeyHintMac = "F6 (Fn+F6) или Ctrl+Shift+. (клавиша Ю): следующая область";

/** A piece of a key hint: a key name, drawn as a Kbd, or the text between keys. */
export interface KeyHintPart {
  kind: "key" | "text";
  text: string;
}

// The same two hints split into keys and text, as the prototype marks them up (`<kbd>` per key,
// prototype.html F9.4). Joined, each equals its string above (copy.test.ts).
export const regionKeyHintParts: readonly KeyHintPart[] = [
  { kind: "key", text: "F6" },
  { kind: "text", text: " или " },
  { kind: "key", text: "Ctrl" },
  { kind: "text", text: "+" },
  { kind: "key", text: "Shift" },
  { kind: "text", text: "+" },
  { kind: "key", text: "." },
  { kind: "text", text: " (клавиша Ю): следующая область" },
];
export const regionKeyHintMacParts: readonly KeyHintPart[] = [
  { kind: "key", text: "F6" },
  { kind: "text", text: " (" },
  { kind: "key", text: "Fn" },
  { kind: "text", text: "+" },
  { kind: "key", text: "F6" },
  { kind: "text", text: ") или " },
  { kind: "key", text: "Ctrl" },
  { kind: "text", text: "+" },
  { kind: "key", text: "Shift" },
  { kind: "text", text: "+" },
  { kind: "key", text: "." },
  { kind: "text", text: " (клавиша Ю): следующая область" },
];

// Practice workspace: design/pages/lesson-practice/acceptance.md, Copy.
export const filesHeading = "Файлы";
export const newFileLabel = "Новый файл";
export const newFolderLabel = "Новая папка";
export const searchFilesLabel = "Поиск файлов";
export const searchInFilesLabel = "Поиск в файлах";
export const refreshFilesLabel = "Обновить";
export const filesNotReadyText = "Файлы появятся, когда окружение запустится";
export const pageGuideHeading = "Как устроена страница";
export const pageGuideItems: readonly string[] = [
  "Слева дерево файлов рабочей папки.",
  "В центре задание, вывод проверки и открытые файлы.",
  "Внизу два терминала, задание и эта инструкция.",
  'Справа панель "Инструменты": проверка, показ дерева и нижней панели, клавиши, действия с окружением.',
];
export const regionKeysText =
  "F6 переходит к следующей области, Shift+F6 к предыдущей. То же делают Ctrl+Shift+. (клавиша Ю) и Ctrl+Shift+, (клавиша Б), в том числе внутри терминала и редактора.";
export const regionKeysLabel = "Клавиши";
export const regionKeyList: ReadonlyArray<{ keys: readonly string[]; action: string }> = [
  { keys: ["F6"], action: "следующая область" },
  { keys: ["Shift", "F6"], action: "предыдущая область" },
  { keys: ["Ctrl", "Shift", "."], action: "следующая область, если F6 занята" },
  { keys: ["Ctrl", "Shift", ","], action: "предыдущая область, если F6 занята" },
];

// design/pages/lesson/acceptance.md, Copy "environment status", "environment notes" (the slow start) and
// "environment errors".
export const environmentCreatingStatus = "Создаём окружение";
export const environmentStartingStatus = "Запускаем окружение";
export const environmentSlowNote = "Запуск идёт дольше обычного";
export const environmentRunningStatus = "Окружение работает";
export const environmentStoppedStatus =
  "Окружение остановлено. Файлы в рабочей папке сохранены. Запущенные процессы завершены.";
export const environmentMemoryLimitStatus =
  "Окружение остановлено: превышен лимит памяти. Файлы сохранены.";
export const dockerDownStatus =
  'Docker не запущен. Запустите Docker Desktop и нажмите "Повторить".';
export function imageMissingStatus(image: string): string {
  return `Нет образа окружения ${image}. Соберите его (см. README) и нажмите "Повторить".`;
}
export const environmentRejectedStatus = "Нет доступа к этому окружению.";

// design/pages/lesson/acceptance.md, Copy "environment notes": the note after a reset (F11.4).
export const workspaceResetNote = "Рабочая папка сброшена";
// design/pages/lesson/acceptance.md, Copy "environment notes": the note after a start found the working folder
// gone (F10 error states).
export const volumeRecreatedNote =
  "Рабочая папка не найдена, создано новое окружение из исходных файлов урока.";
// design/pages/lesson/acceptance.md, Copy "environment notes": the agent API key note (F8.3).
export const agentApiKeyNote =
  "Ключ API для агента не задан: агент в терминале работает после входа командой /login, в каждом уроке отдельно. Чтобы не входить, добавьте ключ в .env и перезапустите платформу.";

// design/pages/lesson/acceptance.md, Copy "status actions": the disclosure of the error code (D3).
export const detailsLabel = "Подробности";

// design/pages/lesson/acceptance.md, Copy "actions menu" and "disabled reasons" (F11.1, F11.2).
export const actionsMenuLabel = "Действия";
export const restartEnvironmentLabel = "Перезапустить окружение";
export const resetWorkspaceLabel = "Сбросить рабочую папку";
export const screenReaderModeLabel = "Режим для экранного диктора";
export const environmentNotRunningReason = "Доступно, когда окружение работает";

// design/pages/lesson/acceptance.md, Copy "reset dialog" (F11.3).
export const resetDialogTitle = "Сбросить рабочую папку?";
export const resetDialogDescription =
  "Файлы урока вернутся к исходным, ваши изменения пропадут. Счётчики попыток не обнулятся.";
export const cancelLabel = "Отмена";
export const resetConfirmLabel = "Сбросить";

// design/pages/lesson/acceptance.md, Copy "terminal connection" and "status actions".
// reconnectLabel is also the check bar's: Copy "check bar"; design/flows/ia.md, table "Action
// labels": "reconnect to the check result stream".
export const connectionLostStatus = "Соединение с терминалом потеряно. Переподключаемся...";
export const reconnectFailedStatus = "Не удалось переподключиться";
export const shellExitedStatus = "Сеанс терминала завершён";
export const reconnectLabel = "Переподключиться";
export const openNewSessionLabel = "Открыть новый сеанс";
export const startAgainLabel = "Запустить снова";

// design/flows/ia.md, vocabulary "page region" and page copy "lesson, accessible names (#69)";
// design/pages/lesson/acceptance.md, Copy "region headings (hidden)": the check bar's hidden
// heading.
export const checkRegionHeading = "Проверка";

// design/flows/ia.md, table "Action labels": "run the checks", "open the results", "move focus to
// the environment"; design/pages/lesson/acceptance.md, Copy "check bar".
export const runChecksLabel = "Проверить";
export const openResultsLabel = "Открыть результаты";
export const toEnvironmentLabel = "К окружению";

// design/flows/ia.md, closed set "disabled reason"; design/pages/lesson/acceptance.md, Copy
// "disabled reasons" (the eighth is environmentNotRunningReason above).
export const environmentStartingReason =
  "Окружение запускается, проверка станет доступна после запуска";
export const startEnvironmentFirstReason = "Сначала запустите окружение";
export const waitForCheckReason = "Дождитесь окончания проверки";
export const checkResultPendingReason = "Результат проверки ещё не получен";
export const checksFinishedReason = "Проверки завершены";
export const quizOpenChecksFinishedReason = "Все проверки, кроме квиза, завершены";
export const signInAgainFirstReason = "Сначала войдите снова";

// design/flows/ia.md, closed set "check bar status line", summaries;
// design/pages/lesson/acceptance.md, Copy "check bar status (summaries)". Every number follows a
// colon, so no plural form is needed.
export const checkRunningStatus = "Идёт проверка";
export const checkStreamLostStatus = "Соединение с проверкой потеряно. Переподключаемся...";
export const checkStreamFailedStatus = "Не удалось получить результат проверки";
export const checkRunnerErrorStatus = "Сбой проверки, попытка не засчитана";
export const checkMaintenanceStatus = "Проверка не началась: окружение перезапускается";
export const lessonPassedStatus = "Урок пройден";
export function checksPassedStatus(passed: number, counted: number): string {
  return `Пройдено: ${passed} из ${counted}`;
}
export function lessonPassedCountStatus(passed: number, counted: number): string {
  return `${lessonPassedStatus}. ${checksPassedStatus(passed, counted)}`;
}
export function lessonNotPassedStatus(passed: number, counted: number): string {
  return `Урок завершён: не пройден. ${checksPassedStatus(passed, counted)}`;
}

// design/pages/lesson-practice/acceptance.md, state `quiz-left`. The link beside it is openQuizLabel.
export const quizLeftStatus = "Проверки пройдены. Чтобы завершить урок, пройдите квиз";

// design/flows/ia.md, closed set "check bar status line", notes; design/pages/lesson/acceptance.md,
// Copy "check bar status (notes ...)". The ". " that joins them to a summary is the status line's,
// not copy.
export function closedChecksNote(count: number): string {
  return `Закрытых проверок: ${count}`;
}
// Also a check row's meta item (checks.md "Attempt limits"): one string for one fact.
export const lastAttemptNote = "Осталась 1 попытка";
export function lastAttemptChecksNote(count: number): string {
  return `Проверок на последней попытке: ${count}`;
}
export function runnerErrorChecksNote(count: number): string {
  return `Проверок со сбоем: ${count}`;
}

// design/flows/ia.md, closed set "check status"; design/pages/lesson/acceptance.md, Copy "check
// statuses". `runnerError` has the words of checkRunnerErrorStatus but is an entry of its own,
// because the register keeps two sets: this one is about one check, that one about a whole run.
export const checkStatusWords = {
  notRun: "Не запускалась",
  queued: "В очереди",
  running: "Идёт",
  passed: "Пройдено",
  failed: "Не пройдено",
  timedOut: "Время вышло",
  timedOutNotCounted: "Время вышло, попытка не засчитана",
  formatError: "Ошибка формата, попытка не засчитана",
  runnerError: "Сбой проверки, попытка не засчитана",
  closed: "Закрыта: не пройдено",
} as const;

// design/pages/lesson/acceptance.md, Copy "row meta": both times are M:SS. The row's third meta
// item is lastAttemptNote above.
export function checkRunningTime(elapsed: string, limit: string): string {
  return `${elapsed} из ${limit}`;
}
export function checkTimeoutLimit(limit: string): string {
  return `лимит ${limit}`;
}

// design/pages/lesson/acceptance.md, Copy "row notes". Every number follows a colon or "из", so no
// plural form is needed.
export const checkClosedNote =
  "Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют.";
export const passedThenFailedNote = "Проверка уже засчитана. Последний результат: не пройдено";
export const passedThenRunnerErrorNote =
  "Проверка уже засчитана. Последний результат: сбой проверки";
export function failedAttemptsCounter(failedCount: number, attemptLimit: number | null): string {
  const counter = `Неудачных попыток: ${failedCount}`;
  return attemptLimit === null ? counter : `${counter} из ${attemptLimit}`;
}

// design/pages/lesson/acceptance.md, Copy "checks empty": the attempt history's first empty form.
export const checksEmptyText = 'Попыток пока нет. Нажмите "Проверить", когда будете готовы.';

// design/pages/lesson/acceptance.md, Copy rows "history heading" to "removed check" (#713).
export const historyHeading = "История попыток";
export const historyErrorHeading = "История попыток недоступна";
export const historyEmptyText = "Попыток пока нет";
export const historyRemovedCheckNote = "Этой проверки больше нет в уроке";

export function attemptNumberLabel(attemptNumber: number): string {
  return `№ ${attemptNumber}`;
}

export function attemptSummaryPassed(passedCount: number, resultCount: number): string {
  return `Пройдено проверок: ${passedCount} из ${resultCount}`;
}

export function attemptSummaryNotCountedNote(notCountedCount: number): string {
  return `Проверок с незасчитанной попыткой: ${notCountedCount}`;
}

// Stepan's copy for #32 (D8), not yet in the design flows or the lesson Copy table: follow-up 7.4 adds it
// there. The taken-over state and its action, and the generic start failure (its action is retryLabel).
export const takenOverStatus = "Терминал открыт в другой вкладке.";
export const openHereLabel = "Открыть здесь";
export const startFailedStatus = "Не удалось запустить окружение.";

// #531, the lesson step pages: design/pages/lesson-theory/acceptance.md Copy and design/flows/frame-and-steps.md
// A525-10 to A525-16. The h1 and the `<title>` of a step page name the step and the lesson.
const STEP_TITLE_PREFIXES = { theory: "Теория", quiz: "Квиз", practice: "Практика" } as const;
export function stepTitle(step: keyof typeof STEP_TITLE_PREFIXES, lessonTitle: string): string {
  return `${STEP_TITLE_PREFIXES[step]}: ${lessonTitle}`;
}
// The step links of the current lesson in "Уроки модуля".
export const stepLinkLabels = STEP_TITLE_PREFIXES;
export const stepNextLabel = "Далее";
// The link from the practice step to the quiz step (design/pages/lesson-practice Copy).
export const openQuizLabel = "Открыть квиз";
// The trigger of the task text block on the quiz step of a lesson with no practice step (A525-17).
export const taskBlockLabel = "Задание";
export const moduleLessonsHeading = "Уроки модуля";
export const moduleNavigationLabel = "Навигация по модулю";
// Hidden text after a rail row (A525-12): the lesson status after the title, a step mark after the step name.
export function railLessonStatusText(statusLabel: string): string {
  return `. ${statusLabel}`;
}
export const quizPassedMark = ", пройден";
export const quizNotPassedMark = ", не пройден";
export const practicePassedMark = ", пройдена";
export const practiceNotPassedMark = ", не пройдена";

// design/pages/dashboard/acceptance.md, Copy rows "program", "dialog" and "step dots": hidden text beside a dot, the
// arrow, the project icon and the check icon of a passed module, and the lesson table's caption and columns.
export const moduleNotStartedMark = ", не начат";
export const moduleInProgressMark = ", в процессе";
export const modulePassedMark = ", пройден";
export const projectPrefix = "Проект ";
export const nextLessonMark = `. ${nextLessonHeading}`;
export const lessonsCaption = "Уроки";
export const lessonNumberColumn = "#";
export const lessonTitleColumn = "Название";
