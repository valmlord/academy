# Reset password: acceptance notes

## Route

`/reset-password`, public: the request form. Better Auth's mail link returns here with `?token=<token>`
(the new-password form) or `?error=INVALID_TOKEN` (the server-error state). Success lands on
`/sign-in?reset=1` (F25.6, sign-in notes).

## Prototype

`design/pages/reset-password/prototype.html`, states by `#state-<name>`; the bottom bar is prototype chrome.
Layout, message place, busy and focus rules are the sign-in page's.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F25.1 | the request form ("Почта", "Отправить ссылку") under h1 "Восстановление пароля" |
| F25.2 | the "Отправить ссылку" submit |
| F25.3 | the sent Alert |
| F25.4 | the new-password form with h2 "Новый пароль" |
| F25.5 | the "Сохранить пароль" submit |
| F25.6 | on sign-in: the "Пароль изменён" notice |

## Status

Status: ready

## Purpose

Get back in without the password (`accounts.md` F25): one page for the request and, with a token, the new
password.

## Layout and breakpoints

As sign-in at 375, 768 and 1280: one centred Card, `max-width: 24rem`; "Ко входу" under the form in every
state.

## Components

| shadcn | Usage |
|--------|-------|
| Card | the container; `CardTitle` is the h1 |
| Field, Label, Input | "Почта" (`type="email"`, `autocomplete="username"`); "Новый пароль" (`type="password"`, `autocomplete="new-password"`) plus a hidden `autocomplete="username"` input holding the address when the app knows it, so a password manager saves the new password to the right entry |
| Alert | message place: destructive (link), warning (server unreachable, too many attempts, not drawn), default with a success icon (sent) |
| Button, Spinner | "Отправить ссылку", "Сохранить пароль" (full width, Spinner while busy); "Повторить" (secondary, sm, with the server message, not drawn) |

## States

| State | Anchor | What shows |
|-------|--------|------------|
| request | `#state-default` | request form, focus in "Почта" |
| field error | `#state-field-error` | "Введите почту в виде name@example.com" (empty: "Введите почту"), focus in "Почта" |
| requesting | `#state-requesting` | "Отправляем...", `aria-disabled="true"` |
| sent (F25.3) | `#state-sent` | the sent text with the typed address, no form |
| server error | `#state-server-error` | the example is the expired or used link: destructive Alert "Ссылка устарела или недействительна. Запросите новую." above the request form, focused. Server unreachable (F1's message with "Повторить") and "Слишком много попыток. Подождите и попробуйте снова." use the same place on both forms |
| new password (F25.4) | `#state-new-password` | h2 "Новый пароль", the field, "Сохранить пароль"; focus in the field. On submit, without a state of its own: "Введите пароль", "Пароль короче 8 символов" or "Пароль длиннее 128 символов" under the field; busy "Сохраняем..."; success opens sign-in `?reset=1#state-notice` |

## Interactions and keyboard

- Tab: skip link, the field, the submit, "Ко входу". Enter submits.
- Field errors as sign-in; every result and server error is set in the message place and focused.
- The sent text reads the same for any address. A token that is expired or used, on arrival or on save,
  shows the server-error state.
- A successful save ends every session of the account.

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | Восстановление пароля |
| label email, request, busy | Почта; Отправить ссылку; Отправляем... |
| sent | Если адрес <email> зарегистрирован, мы отправили на него ссылку. Она действует 1 час. |
| h2, label new password | Новый пароль |
| save, busy | Сохранить пароль; Сохраняем... |
| field errors | Введите почту; Введите почту в виде name@example.com; Введите пароль; Пароль короче 8 символов; Пароль длиннее 128 символов |
| invalid link | Ссылка устарела или недействительна. Запросите новую. |
| back link | Ко входу |

## Accessibility notes

As sign-in: message Alerts are `role="group"`, `tabindex="-1"`, `aria-labelledby`, no `role="alert"`. One
h1 for both modes; the new-password form has the h2.

## Acceptance checks

- AC1: a learner can request a link by email and sees the same sent text for a known and an unknown address.
- AC2: opening the mail link shows the new-password form; a valid 8-128 character password is saved and the learner lands on sign-in with "Пароль изменён. Войдите с новым паролем."; other sessions of the account end.
- AC3: an expired or used link, on arrival or on save, shows "Ссылка устарела или недействительна. Запросите новую." above the request form.
- AC4: empty, malformed or out-of-range input sends nothing and names the field; server unreachable and rate limit show their messages.
- AC5: a password manager offers to save the new password (hidden username field).
- AC6: no horizontal scroll at 375, 768, 1280; light and dark match the prototype.

## Open questions

None.
