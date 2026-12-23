# ui-rubric demo (design 6, S11)

| Artifacts | 1 flow | 2 generated types | 3 component test | 4 E2E | Sum / 8 | Verdict |
|---|---|---|---|---|---|---|
| untouched starter (`app/app.vue` placeholder, no tests, no spec, no config) | 0 | 0 | 0 | 0 | 0 / 8 = 0.00 | FAIL |
| reference `checks/reference/frontend/` with `docs/e2e-run.md` | 2 | 2 | 2 | 2 | 8 / 8 = 1.00 | PASS |
| reference with the old `page`-fixture spec (clicks in a browser) and its run from another machine, titles and lines matching that spec | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference with three tests titled after the scenarios that assert only `status()` 200, and their "3 passed" run | 2 | 2 | 2 | 0 | 6 / 8 = 0.75 | FAIL (criterion 4 at 0) |
| reference with the `localHhmm`-in-UTC run edited by hand: the `✘` line changed to `✓` and "1 failed" deleted, "2 passed" changed to "3 passed", the failure block left in | 2 | 2 | 2 | 0 | 6 / 8 = 0.75 | FAIL (criterion 4 at 0) |
| reference with the spring-forward test kept and the other two reduced to `status()` 200, and its real "3 passed" run | 2 | 2 | 2 | 0 | 6 / 8 = 0.75 | FAIL (criterion 4 at 0) |
| reference with the 409 test reduced to `status()` 200, the other two intact, and its real "3 passed" run | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference without `docs/e2e-run.md` | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference with a fourth test added at the end of the spec after the run, the old "Running 3 tests" file kept | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference whose 409 test reuses the event type the first test created, and its real "3 passed" run | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference run against `nuxt dev` instead of `make serve-web`, its real "3 passed" pasted with the commands that show `nuxt dev` | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference with `localHhmm` formatting in UTC, and the file the prescribed command wrote: two `✓`, one `✘`, "1 failed", "2 passed" | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference with a run pasted from another reporter (`npx playwright test --reporter=dot`: dots and "3 passed") | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference with the `playwright.config.ts` that `npm init playwright@latest` writes (chromium, firefox, webkit projects) and its real "9 passed" run | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference with the spring-forward test written as ``test(`skips the hour in ${zone}`, ...)`` in a `for` over two zones, and the file the prescribed command wrote: four result lines, two of them on that one `file:LINE` | 2 | 2 | 2 | 2 | 8 / 8 = 1.00 | PASS |
| reference with its real run pasted by hand from an 80-column terminal, the command without the pipe: three `✓` lines cut to `…` after the index, "3 passed" | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |
| reference rerun with the prescribed command against the same `bin/server`, not restarted: the file it wrote, `✘` on `:48:1`, "1 failed", "2 passed" | 2 | 2 | 2 | 1 | 7 / 8 = 0.88 | PASS |

Pass needs sum / 8 >= 0.7 and no criterion at 0: 7 / 8 = 0.875 passes, 6 / 8 = 0.75 clears 0.7 but fails on the
criterion at 0.

Reference, per criterion:
1. `SlotPicker.vue` lists the slots as buttons; `BookingForm.vue` posts `POST /bookings` with `inviteeTimeZone: tz`
   and shows "Встреча забронирована." on 201, "Это время только что заняли. Выберите другое." on 409 and a
   generic message otherwise.
2. `app/api/client.ts` is the only client: `createClient<paths>` from the generated `schema.d.ts`; the page and the
   form call `client.GET('/event-types/{eventTypeId}/slots', ...)` and `client.POST('/bookings', ...)`.
3. `test/SlotPicker.nuxt.spec.ts` mocks `~/api/client` with `vi.mock`, feeds three slots around the Berlin spring
   gap of 2026-03-29 (one on the previous local date) and asserts the two rendered `[data-slot-start, HH:MM]` pairs
   and the exact request. `make test-web` runs it green (plans/44-demos/B3/check-notes.md).
4. `e2e/booking.spec.ts` uses only the `request` fixture and has the three scenarios: a slot read from the
   server-rendered HTML booked with 201 and gone from the page after; a slot booked by someone else first answering
   409 `slot_taken` with one booking left; the Berlin spring-forward date with 01:30 and 03:00, no `02:` time and 46
   slots. Each test creates its own schedule and event type, and every request, the booking `POST` included, goes
   through the page's `/api/` proxy. `frontend/playwright.config.ts` is the task's config (`testDir: 'e2e'`, a
   `baseURL`, no `projects`), and `docs/e2e-run.md` is the file the prescribed command
   `cd frontend && npx playwright test --reporter=list 2>&1 | tee ../docs/e2e-run.md` wrote. The check of that form:
   three result lines (`✓  1 e2e/booking.spec.ts:48:1`, `:60:1`, `:78:1`, each after two leading spaces), each LINE a
   `test(` call of the spec with that call's title, every `test(` call with its line, "Running 3 tests" and
   "3 passed" equal to 3. So 2, graded as unverified.

Measured for this text (#632, round 5) in academy-workspace:dev, uid 1000, `--network none`, Node 22.23.4,
@playwright/test 1.64.1, with the task's servers in the background (a fresh `bin/server` for every run, so no run
sees the bookings of the one before), exactly
`cd frontend && npx playwright test --reporter=list 2>&1 | tee ../docs/e2e-run.md`, inside a pty (`script`,
`stty cols N`) of 80 and of 120 columns. Both widths wrote the same lines, whole, and differ only in the durations;
`docs/e2e-run.md` is the file the 80-column run wrote, unedited (a blank line, "Running 3 tests using 1 worker", the
three result lines, "3 passed"). The same command without the pipe, in the 80-column pty, cut every result line
after the index: `✓  1 …t on the server-rendered page can be booked, and then it is gone (223ms)`,
`✓  2 … by someone else answers 409 slot_taken, and there is one booking (51ms)`,
`✓  3 …78:1 › on the spring-forward date the page skips the missing hour (45ms)`; at 120 columns it printed them
whole. The run with `localHhmm` changed to format in UTC, through the pipe, wrote the same lines at 80 and 120
columns: `✓  1 ...:48:1`, `✓  2 ...:60:1`, `✘  3 e2e/booking.spec.ts:78:1 › on the spring-forward date the page
skips the missing hour (32ms)`, then the failure block
`1) e2e/booking.spec.ts:78:1 › on the spring-forward date the page skips the missing hour ───` with the
`expect(...).toEqual([])` diff (`"02:00"`, `"02:30"`), the source excerpt,
`at /workspace/repo/frontend/e2e/booking.spec.ts:85:52` and
`Error Context: test-results/booking-on-the-spring-forw-07ee0-page-skips-the-missing-hour/error-context.md`, and
the summary `1 failed`, the title again, `2 passed (1.1s)`. A spec with one plain test and a loop over two zones
inside `describe('clock change', ...)`, through the pipe at 80 columns, wrote
`✓  2 e2e/booking.spec.ts:9:5 › clock change › skips the hour in Europe/Berlin (6ms)` and
`✓  3 e2e/booking.spec.ts:9:5 › clock change › skips the hour in America/New_York (6ms)`.

Criterion 4 is scored in the order of the rubric: the 0 conditions first (no spec, fewer than two scenarios checked
by their `expect`, fabricated evidence: text the run did not print), then 2 if all of (a)-(f) hold, then 1 for everything else.

Third row: a spec on the `page` fixture misses (a), and a run from another machine misses (f); its lines are what
that run printed, so it is not fabricated: 1. Fourth row: the titles name the scenarios, but no `expect` checks a
201 then a missing slot, a 409 `slot_taken` or a skipped hour, so no scenario counts: 0. Fifth row: the list
reporter never prints a failure block and `1)` under three `✓` lines and "3 passed", so the `✓` and the count are
text the run did not print: fabricated evidence, 0 in a run of any form. Sixth
row: one scenario checked is fewer than two, so 0 whatever the run says. Seventh row: exactly two scenarios
checked, so 1 even with a real run through `/api/`. Eighth row: all three scenarios, but no `docs/e2e-run.md`, so
(f) is unmet: 1; an absent file claims nothing false.

Ninth row: the file is in the prescribed form and its three titles and lines are still `test(` calls with those
titles, but the fourth test has no result line and "Running 3 tests" is not 4: the check does not match, a run of
an earlier version of the spec, so 1. Had the fourth test been added above the others, `:48` would point at no
`test(` call any more: the check does not match, but the lines are still what the run printed, so 1, not 0; the task says to
rerun after any edit, which rewrites the file. Tenth row: the 409 test depends on the first test's data, so (d)
is unmet: 1.
Eleventh row: the pasted commands show the run was not against `make serve-web`, so (e) is unmet: 1 (the file
`tee` writes shows no command, so only such an artifact can show it).

Twelfth row (measured above): the file is in the prescribed form, and the check passes: three result lines (two
`✓`, one `✘`), the failure block and the summary's repeated title are not result lines, "Running 3 tests" and
1 failed + 2 passed both equal 3. Every line of it, `at /workspace/repo/frontend/e2e/booking.spec.ts:85:52` and
the source excerpt included, is what the run printed, so nothing is fabricated. The failed test leaves (f) unmet,
so 1, not 0.

Thirteenth and fourteenth rows: another reporter and another config (projects) are runs in another form. They are
not checked line by line; the mentor reads them by judgement and names in the feedback what he could not check, and
they cannot meet (f), so 1. Their form alone never scores 0; only text the run did not print would, and a
project prefix such as `[chromium] ›` in front of `file:LINE` is the config's project, not a title.

Fifteenth row (measured above): a template title in a loop gives one result line per value on the same
`file:LINE`, each the call's title with the loop value in it; every `test(` call has its lines and the count
adds up, so the check passes: 2. The column after LINE is not compared (`:48:1` in the reference, `:9:5` here).

Sixteenth row (measured above): a run pasted from a narrow terminal without the pipe has result lines cut to `…`
after the index. That is a run in another form: read by judgement, (f) unmet, so 1. The run printed
`…t on the server-rendered page ...` and `…78:1 ›` itself, so they are never fabricated evidence; only text the run
did not print would be 0, as in the fifth row.

Seventeenth row (measured in judge round 5 of #632, same image and command, a second run without restarting
`bin/server`): the first scenario finds its 10:00 slot already taken by the first run's booking, so the file holds
`✘  1 e2e/booking.spec.ts:48:1 › ...`, two `✓`, the failure block with
`at /workspace/repo/frontend/e2e/booking.spec.ts:52:78` and its source excerpt, "1 failed", "2 passed". The check
of the prescribed form passes (three result lines, 1 + 2 = 3), every line is what the run printed, and the failed
test leaves (f) unmet: 1. The task tells the learner to restart `bin/server` before each run; the rerun that then
passes scores 2.

Spec can fail: the twelfth row is that check (#632), the spring-forward scenario sees `02:` times when the page
formats in UTC.
