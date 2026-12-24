# Journey: accounts

Pages: sign-in, sign-up, reset-password, account (`ia.md` page inventory). Issue #223: a second learner
signs up, confirms the email, resets the password, sees only their own progress and deletes the account.
Every server step is a Better Auth 1.7 endpoint (`plans/223-research.md` "BA behaviours"); the flows
match what it answers, because a screen that promises more than the server does lies.

Common to every form here, stated once:
- Busy label and no double submit: R1. Focus carries every error and result, as on sign-in: R2. The
  account page has the top bar; the other three pages do not: R3.
- Server unreachable: F1's message and "Повторить". Too many attempts: "Слишком много попыток.
  Подождите и попробуйте снова.", no duration (F1, same reason). A sign-up answered "sign-up off"
  (`ia.md` vocabulary) also shows F1's message: the residual in F23 error states.
- Passwords: 8 to 128 characters (`apps/web/lib/auth/options.ts`): "Пароль короче 8 символов",
  "Пароль длиннее 128 символов"; new-password fields carry `autocomplete="new-password"`.
- Every mail link lives 1 hour, and the copy says so.
- A request on the account page answered 401: F2.1's alert (R2); the form keeps what was typed except
  password fields.
- No empty states, except F26's courses. Keyboard: Tab and Enter, as F1, except where a flow says.

## F23: Sign up

**Goal:** get my own account. Source: #223 goal "a second learner can sign up".

**Entry:** "Зарегистрироваться" on sign-in, or `/sign-up` opened directly; both only while sign-up is on.
With sign-up off (`ia.md` vocabulary) from #712 sign-in shows no "Зарегистрироваться" (F1.1), and since
#574 `/sign-up` redirects to `/sign-in` before it renders, with no notice (ADR-0008 item 8 as amended by
#574). So on such a deploy F23 is reached only from a sign-up page loaded while sign-up was still on.

**Steps (4):**

1. F23.1 Learner sees "Регистрация" and the fields "Имя", "Почта", "Пароль", "Зарегистрироваться" and
   the link "Ко входу".
2. F23.2 Learner fills the fields.
3. F23.3 Learner submits; busy label "Регистрируем...".
4. F23.4 The page shows the sent state: "Проверьте почту" and "Откройте ссылку из письма, отправленного
   на <email>. Ссылка действует 1 час. Если письма нет, а адрес уже зарегистрирован, войдите или
   восстановите пароль." with "Отправить письмо снова" and "Ко входу".

**Success:** F23.4. No session yet: the account works after F24.

**Error states:** an empty field: "Введите имя", "Введите почту", "Введите пароль", as F1; an address
the browser rejects: "Введите почту в виде name@example.com"; the password length; too many attempts.
A taken email is not an error: it ends on F23.4 too, because Better Auth answers it the same way and
naming it would tell anyone which emails exist. "Отправить письмо снова" answers "Письмо отправлено
снова" in the same message place, for any address, for the same reason.

Residual, recorded in #712, at F23.3: a sign-up page loaded under a release with sign-up on and submitted
after sign-up went off (the first deploy of a release with #574, or the end of a rollback window: ADR-0008
residuals as amended by #574, ADR-0014 residual 16). Better Auth answers 400
`EMAIL_PASSWORD_SIGN_UP_DISABLED` (ADR-0008 item 1 as amended by #574). The page names no message for that
answer, so it shows F1's server message with "Повторить": its "docker compose up" hint is false, because the
server did answer, and every "Повторить" gets the same answer until
too many attempts. No design here fixes it, because the page runs the code it loaded: the form maps each
answer to a message in its own code, so a message a later release adds never reaches a page loaded before
it. The deploy of ADR-0014 requires `ACADEMY_PUBLIC_ORIGIN` (item 6 as amended by #574), so there every
release that could carry such a message also has sign-up off, and no page that can still submit has it. It
is rare: only that first deploy or a rollback window, and the one who meets it is the owner (Roles), who has
the account the seed creates, so "Ко входу" below the form is his next step; a reload also leaves the page, because
`/sign-up` then redirects to sign-in (Entry). The false hint is #759, not this flow.

**Exit:** F23.4, "Ко входу".

## F24: Confirm the email

**Goal:** finish sign-up. Source: #223 goal "verify the email".

**Entry:** the link in the mail of F23.4, or of "Отправить письмо снова".

**Steps (3):**

1. F24.1 Learner opens the link; the server marks the email confirmed.
2. F24.2 Learner lands on sign-in with the note "Почта подтверждена. Войдите."
3. F24.3 Learner signs in (F1.2-F1.4).

**Success:** F24.3. The link does not sign in by itself, because a link opened on another device would
open a session there, and one sign-in costs a password manager nothing.

**Error states (on sign-in, in its message place, focus to it):**
- Link expired: "Ссылка устарела." Link invalid or its user gone: "Ссылка недействительна." Both add
  "Введите почту и отправьте письмо снова." with "Отправить письмо снова", which uses the "Почта" field
  ("Введите почту" when empty).
- Sign-in of an unconfirmed account (correct password only): "Почта не подтверждена. Откройте ссылку
  из письма или отправьте письмо снова." with "Отправить письмо снова". No mail goes out by itself.

**Exit:** F24.3.

## F25: Reset a forgotten password

**Goal:** get back in without the password. Source: #223 goal "reset the password".

**Entry:** "Забыли пароль?" on sign-in, or `/reset-password` opened directly.

**Steps (6):**

1. F25.1 Learner sees "Восстановление пароля", the field "Почта", "Отправить ссылку", "Ко входу".
2. F25.2 Learner submits the email; busy label "Отправляем...".
3. F25.3 The page shows: "Если адрес <email> зарегистрирован, мы отправили на него ссылку. Она действует
   1 час." with "Ко входу".
4. F25.4 Learner opens the link; the same page (h1 "Восстановление пароля") shows the sub-heading "Новый пароль", the field "Новый пароль" and
   "Сохранить пароль".
5. F25.5 Learner submits; busy label "Сохраняем...".
6. F25.6 Learner lands on sign-in with the note "Пароль изменён. Войдите с новым паролем."

**Success:** F25.6. Every session of the account ends, because a reset usually follows a lost or
leaked password.

**Error states:** F25.3 reads the same for any address (Better Auth answers alike). Link expired or
used, at F25.4 or F25.5: "Ссылка устарела или недействительна. Запросите новую." above the F25.1 form,
focus to it. The password length; too many attempts.

**Exit:** F25.6, "Ко входу".

## F26: Open the account page

**Goal:** see my profile and my courses in one place. Source: #223 scope "one account page"; Stepan
asked for "Мои курсы" there.

**Entry:** "Аккаунт" in the user menu (any page with the top bar).

**Steps (3):**

1. F26.1 Learner opens the user menu and chooses "Аккаунт".
2. F26.2 Learner sees "Аккаунт" and its sections in order: "Профиль" (name, email), "Мои курсы",
   "Пароль", "Выход и удаление".
3. F26.3 In "Мои курсы" each course of the root is one line: its name, a link to its catalog (the
   dashboard block heading's link, A218-7), and the dashboard's course line with its Progress (F18.1),
   or the empty-form text of the block ("Rules (#218)" row "course block").

From #525 the section "Мои курсы" leaves this page, and F26.2 lists "Профиль", "Пароль", "Выход и
удаление"; the list is the my-courses page (`frame-and-steps.md` A525-13, F31), so F26.3 and the error and
empty texts below apply only until then.

**Success:** F26.2. **Errors:** the root cannot be read: "Не удалось загрузить курсы" in the section,
no retry (a reload retries). **Empty:** a course with no counted lesson shows its block's empty text.
**Exit:** a course link, the top bar, "Выйти" in "Выход и удаление" (F3.3).

## F27: Change the name or the email

**Goal:** keep my profile right. Source: #223 scope "profile name and email".

**Entry:** "Профиль" on the account page.

**Steps (5):**

1. F27.1 Learner edits "Имя" and presses "Сохранить"; busy label "Сохраняем...".
2. F27.2 The section shows "Имя сохранено".
3. F27.3 Learner types "Новая почта" under the current address and presses "Изменить почту"; busy
   label "Отправляем...".
4. F27.4 The section shows "Мы отправили ссылку на <new email>. Почта сменится, когда вы её откроете.
   Ссылка действует 1 час." The current address stays until then.
5. F27.5 Learner opens the link and lands on the account page with "Почта изменена".

**Error states:** empty name "Введите имя"; the same address "Это ваша текущая почта"; a malformed
address as F23. A taken address ends on F27.4 like any other (Better Auth answers alike). Link expired
or invalid at F27.5: "Ссылка устарела или недействительна. Измените почту снова." Too many attempts.

**Exit:** F27.2, F27.5.

## F28: Change the password

**Goal:** replace a password I know. Source: #223 scope "password change".

**Entry:** "Пароль" on the account page.

**Steps (3):**

1. F28.1 Learner fills "Текущий пароль" and "Новый пароль".
2. F28.2 Learner presses "Сменить пароль"; busy label "Сохраняем...".
3. F28.3 The section shows "Пароль изменён. На других устройствах выполнен выход." Both fields clear.

**Success:** F28.3. Other sessions always end, because there is no sessions list to end them later.

**Error states:** wrong current password: "Неверный текущий пароль", the current field clears; empty
fields "Введите пароль"; the new password length; too many attempts.

**Exit:** F28.3.

## F29: Delete the account

**Goal:** remove me and everything I did. Source: #223 goal "delete the account"; #78.

**Entry:** "Удалить аккаунт" in "Выход и удаление".

**Steps (4):**

1. F29.1 Learner presses "Удалить аккаунт".
2. F29.2 An AlertDialog "Удалить аккаунт?" says "Удалятся прогресс, попытки, рабочие папки и разборы
   ментора. Восстановить их нельзя." with the field "Пароль" (focused) and "Удалить" / "Отмена".
3. F29.3 Learner types the password and presses "Удалить"; busy label "Удаляем...".
4. F29.4 Learner lands on sign-in with the note "Аккаунт удалён".

**Success:** F29.4. The password is always asked, because the 7-day session may be on a shared
machine, and it spares the "session too old" error and a mail round trip.

**Error states (inside the dialog):** wrong password "Неверный пароль" under the field (`aria-invalid`, `aria-describedby`), the field cleared and
focused;
empty "Введите пароль"; too many attempts. "Отмена" or Esc closes the dialog and returns focus to
"Удалить аккаунт".

**Exit:** F29.4, "Отмена".

## Roles

Two roles, no admin UI. The owner is the user the seed creates: the one who runs the platform, holds
`.env` and the agent key, and is the recovery path when mail does not work. A learner is anyone who
signed up; with sign-up off (#574) the seed is the only way an account is created, so the owner is meant to
be the one account there. In the app both see the same pages and the same account page; the owner's extra powers live
outside the app, so the role needs no screen. The seed creates the owner with the email already confirmed,
and existing users are marked confirmed when verification is switched on (seed.ts sets `emailVerified: false`
today), otherwise the owner is locked out without mail.

## Per-learner isolation

Every learner sees only their own progress, attempts, working folders, mentor reviews and agent
transcripts; course content is shared. A URL that names another learner's record behaves as an unknown
one (the attempt deep link row 5 in `ia.md` is the model): no page says the record exists.

## Open

Not designed here: public hosting, billing, who pays for agent tokens, an active-sessions list.
