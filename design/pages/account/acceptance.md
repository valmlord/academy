# Account: acceptance notes

## Route

`/account`, signed in only, as every `(app)` page. The email-change link returns to `/account?email=changed`
(F27.5); on a bad link Better Auth adds its `error` query.

## Prototype

`design/pages/account/prototype.html`. States by `#state-<name>`; the "Prototype states" bar and "Dark theme"
are prototype chrome (English). Submits are faked: a form with an empty field opens `field-error`, otherwise
`saving`, then `saved`. The prototype shows every form's error or result at once; in the app each form shows
only its own. "Удалить" with a password ends on `../sign-in/prototype.html?deleted=1#state-notice` (F29.4).
Sample data: the dashboard's two courses and `learner@example.com`.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F2.1 | the "Уведомления" container (the alert itself is not drawn here) |
| F3.1, F3.2 | the user menu button; its item "Выйти" |
| F26.1 | the user menu item "Аккаунт" (`aria-current="page"` here) |
| F26.2, F26.3 | the page column; the "Мои курсы" section |
| F27.1-F27.4 | "Имя"; "Имя сохранено"; "Новая почта"; "Мы отправили ссылку..." |
| F27.5 | the current address, which shows the new one after the link |
| F28.1-F28.3 | "Текущий пароль"; "Сменить пароль"; "Пароль изменён..." |
| F29.1-F29.3 | "Удалить аккаунт"; the AlertDialog; its "Пароль" field |

## Status

Status: ready

## Purpose

One page where a learner keeps their profile right, sees their courses with progress, changes the password,
signs out and deletes the account (`accounts.md` F26-F29).

## Layout and breakpoints

The top bar of every `(app)` page (A218-3), then `main.page > .column`: h1 "Аккаунт" and four Cards in order:
"Профиль" (name form, then email form, divided by a border), "Мои курсы", "Пароль", "Выход и удаление". One
column at every width (A8).

## Components

| Component | Use |
|-----------|-----|
| Card | the four sections, each a `section` labelled by its h2 |
| Field, Label, Input | the five fields; `.field-error` under its field |
| Button, Spinner | "Сохранить", "Сменить пароль" (default); "Изменить почту", "Выйти", "Отмена" (outline); "Удалить аккаунт", "Удалить" (destructive); "Повторить" (secondary, sm); busy per R1 |
| Alert | the message place after each form's button (`role="group"`, `tabindex="-1"`, R2) |
| Item, Progress | "Мои курсы": one static Item per course: h3 course name linking to its catalog, the course line, the Progress (as dashboard F18.1) |
| AlertDialog | "Удалить аккаунт?" with a password Field |
| DropdownMenu | user menu: email label, "Аккаунт", "Выйти" |

## States

| State | What shows |
|-------|------------|
| `default` | the four sections, both courses with course line and Progress |
| `saving` | "Сохраняем..." on "Сохранить" (every form the same: "Отправляем..." for the email, "Сохраняем..." for the password) |
| `saved` | "Имя сохранено"; "Мы отправили ссылку на <new email>..." (current address unchanged); "Пароль изменён...", both password fields cleared |
| `field-error` | one error under each field: "Введите имя", "Введите почту в виде name@example.com", "Неверный текущий пароль" (field cleared), "Пароль короче 8 символов" |
| `server-error` | F1's server message with "Повторить" in the name form's message place |
| `delete-confirm` | the AlertDialog open, focus in "Пароль" |

Not drawn, same places:
- "Слишком много попыток. Подождите и попробуйте снова." and the email link error "Ссылка устарела или
  недействительна. Измените почту снова." use a form's message place, like `server-error`.
- Other field errors: "Введите почту", "Это ваша текущая почта", "Введите пароль", "Пароль длиннее 128
  символов"; in the dialog "Введите пароль" and "Неверный пароль" (field cleared and focused).
- F27.5 arrival: the notice "Почта изменена" in the email form's message place, shown, not focused; the new
  address in the section and the top bar.
- Courses: the dashboard's empty texts for a course with no counted lesson ("Платформа пока не проверяет ни
  один урок курса", "В курсе пока нет готовых уроков"); "Не удалось загрузить курсы" in place of the list when
  the root cannot be read, no retry.
- Session expired: F2.1's alert in "Уведомления" (`ia.md` R2); "Войти снова" returns to `/account`; password
  fields are emptied, other fields keep what was typed.
- User menu open: as on the dashboard.

## Interactions and keyboard

- Enter in a field or the button submits its form; a busy button ignores a second press (R1).
- Focus carries every error and result (R2): a field error focuses its field (`aria-invalid`,
  `aria-describedby`); a message focuses its message place.
- "Изменить почту" does not change the shown address; opening the link does (F27.5). A taken address answers
  as F27.4.
- A course name opens `/courses/[courseId]`, as the dashboard block heading.
- "Выйти" signs out to `/sign-in` with "Вы вышли" (F3.3).
- "Удалить аккаунт" opens the dialog; "Удалить" with the right password deletes and lands on `/sign-in` with
  "Аккаунт удалён" (F29.4); Esc or "Отмена" closes and focus returns to "Удалить аккаунт".
- `F6` cycles "Верхняя панель", "Уведомления" (while it holds an alert), `main`; `main` lands on "Имя".

## Copy

| Element | Copy |
|---------|------|
| `<title>`, h1 | Аккаунт |
| section headings | Профиль; Мои курсы; Пароль; Выход и удаление |
| labels | Имя; Почта; Новая почта; Текущий пароль; Новый пароль; Пароль |
| buttons | Сохранить; Изменить почту; Сменить пароль; Выйти; Удалить аккаунт; Удалить; Отмена; Повторить |
| busy labels | Сохраняем...; Отправляем...; Удаляем... |
| results | Имя сохранено; Мы отправили ссылку на <new email>. Почта сменится, когда вы её откроете. Ссылка действует 1 час.; Пароль изменён. На других устройствах выполнен выход.; Почта изменена |
| field errors | Введите имя; Введите почту в виде name@example.com; Неверный текущий пароль; Пароль короче 8 символов; Это ваша текущая почта; Введите пароль; Неверный пароль |
| server error | Не удалось связаться с сервером. Проверьте, что платформа запущена (docker compose up), и попробуйте снова. |
| courses | the course name (data); Пройдено уроков: N из M; Пока нет пройденных уроков |
| dialog | Удалить аккаунт?; Удалятся прогресс, попытки, рабочие папки и разборы ментора. Восстановить их нельзя. |
| user menu items | Аккаунт; Выйти |
| notifications heading (hidden) | Уведомления |

The strings under "Not drawn" above are copy too, quoted from `accounts.md`.

## Accessibility notes

- One h1; each section named by its h2; course names are h3.
- Autocomplete: `name`, `email` (new email), `current-password` (current and the dialog), `new-password`.
- Each Progress is `role="progressbar"` named by its course line, `aria-valuetext` "N из M", as F18.1.
- The dialog is `role="alertdialog"`, named by its title, described by its text; the page behind is inert.

## Acceptance checks

- AC1: "Аккаунт" in the user menu of every page with the top bar opens `/account`, `aria-current` there.
- AC2: the sections are "Профиль", "Мои курсы", "Пароль", "Выход и удаление", in that order.
- AC3: "Мои курсы" lists every course with the dashboard's course line and Progress, each name linking to its
  catalog; empty and error texts as in "Not drawn".
- AC4: a learner can save a new name and sees "Имя сохранено".
- AC5: a learner can request an email change; the address changes only after the link, then "Почта изменена".
- AC6: a learner can change the password with the current one; other sessions end.
- AC7: "Выйти" signs out to `/sign-in` with "Вы вышли".
- AC8: a learner can delete the account only with the password; sign-in then shows "Аккаунт удалён" and the
  old password no longer signs in. Esc and "Отмена" keep the account.
- AC9: every error and result takes focus (R2); busy buttons ignore a second press (R1); server and rate errors
  show in the form's message place.

## Open questions

None.
