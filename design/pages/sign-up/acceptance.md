# Sign-up: acceptance notes

## Route

`/sign-up`, public. The verification mail's link returns to `/sign-in?verified=1` (F24.2; errors: sign-in
notes, Route).

## Prototype

`design/pages/sign-up/prototype.html`, states by `#state-<name>`; the bottom bar is prototype chrome. Layout,
message place, busy and focus rules are the sign-in page's.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F23.1 | the Card with h1 "Регистрация" |
| F23.2 | the group of fields "Имя", "Почта", "Пароль" |
| F23.3 | the "Зарегистрироваться" submit |
| F23.4 | the sent Alert "Проверьте почту" with "Отправить письмо снова" |

## Status

Status: ready

## Purpose

A new account (`accounts.md` F23). No session until the email is confirmed (F24).

## Layout and breakpoints

As sign-in at 375, 768 and 1280: one centred Card, `max-width: 24rem`; "Ко входу" under the form in every
state. The sent state replaces the form with the Alert.

## Components

| shadcn | Usage |
|--------|-------|
| Card | the container; `CardTitle` is the h1 |
| Field, Label, Input | "Имя" (`autocomplete="name"`), "Почта" (`type="email"`, `autocomplete="email"`), "Пароль" (`type="password"`, `autocomplete="new-password"`) |
| Alert | message place: warning (server error); default with a success icon (sent) |
| Button, Spinner | "Зарегистрироваться" (full width, Spinner while busy); "Повторить", "Отправить письмо снова" (secondary, sm) |

## States

| State | Anchor | What shows |
|-------|--------|------------|
| default | `#state-default` | empty form, focus in "Имя" |
| field error | `#state-field-error` | the error under each invalid field, focus on the first; the example shows all three kinds: "Введите имя" (empty), "Введите почту в виде name@example.com" (malformed), "Пароль короче 8 символов" (also "Введите почту", "Введите пароль", "Пароль длиннее 128 символов") |
| submitting | `#state-submitting` | "Регистрируем...", `aria-disabled="true"` |
| server error | `#state-server-error` | F1's server message with "Повторить"; too many attempts uses the same place with "Слишком много попыток. Подождите и попробуйте снова." and no button |
| sent (F23.4) | `#state-sent` | "Проверьте почту" and the mail text with the typed address; "Отправить письмо снова" changes the title to "Письмо отправлено снова" |

## Interactions and keyboard

- Tab: skip link, "Имя", "Почта", "Пароль", "Зарегистрироваться", "Ко входу". Enter submits.
- Field errors as sign-in: no request, `aria-invalid` and `aria-describedby`, focus to the first invalid field.
- Every result and server error is set in the message place and focused; "Повторить" re-sends.
- A taken email ends on the sent state too, and "Отправить письмо снова" answers the same for any address.

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | Регистрация |
| labels | Имя; Почта; Пароль |
| submit, busy | Зарегистрироваться; Регистрируем... |
| field errors | Введите имя; Введите почту; Введите пароль; Введите почту в виде name@example.com; Пароль короче 8 символов; Пароль длиннее 128 символов |
| server, retry | Не удалось связаться с сервером. Проверьте, что платформа запущена (docker compose up), и попробуйте снова.; Повторить |
| sent title | Проверьте почту |
| sent text | Откройте ссылку из письма, отправленного на <email>. Ссылка действует 1 час. Если письма нет, а адрес уже зарегистрирован, войдите или восстановите пароль. |
| resend, its result | Отправить письмо снова; Письмо отправлено снова |
| back link | Ко входу |

Sample data (not copy): "Анна", `learner@example.com`.

## Accessibility notes

As sign-in: the message place is an Alert with `role="group"`, `tabindex="-1"`, `aria-labelledby` and,
for the sent Alert, `aria-describedby`; no `role="alert"`. The sent-again text replaces the title of the
focused Alert, so focus is set to it again and it is read.

## Acceptance checks

- AC1: a learner can create an account with name, email and an 8-128 character password and sees "Проверьте почту" with their address.
- AC2: an empty or malformed field, or a password outside 8-128, sends nothing and names the field.
- AC3: a taken email shows the same sent state; "Отправить письмо снова" shows "Письмо отправлено снова" for any address.
- AC4: server unreachable and rate limit show their messages; "Повторить" re-sends.
- AC5: "Ко входу" opens `/sign-in`; no session exists before the email is confirmed.
- AC6: no horizontal scroll at 375, 768, 1280; light and dark match the prototype.

## Open questions

None.
