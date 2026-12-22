# ADR-0010: Workspace service API

- Status: Proposed
- Date: 2026-11-03
- Issue: #31

## Context
ADR-0002 puts every Docker call behind `services/workspace`, the only process with the Docker socket. Web
(#32 terminal, #34 checks, the F8-F11 environment states) needs to start, read, stop and delete a learner's
workspace for a lesson, and to tell the service that the learner is still active. The service runs as the compose
service `workspace` on the internal network `workspace-api`, which only web shares with it (ADR-0002 item 6), and
keeps no state of its own: Docker objects and their labels are the only source of truth (ADR-0002 item 3). The
contract between them is costly to change once #32 builds its client on it, so it is fixed here.

## Decision
1. **Base, transport, auth.** Base URL `http://workspace:4100` on `workspace-api`; JSON over HTTP; the port is
   never published. Every route except `GET /healthz` requires `Authorization: Bearer <WORKSPACE_SERVICE_SECRET>`
   (ADR-0002 item 2), unknown routes included: the auth hook runs before the not-found handler. A missing or
   wrong header answers 401 `unauthorized`. Fastify also answers `HEAD` for every `GET` route.
2. **Versioning.** Every route but `/healthz` is under `/v1`. Within `/v1` changes are additive only: new routes
   and new response fields. Removing or renaming a route, a field or an error code, or changing what one means,
   needs `/v2`. The error codes of item 6 are a closed set: adding one is a change of this ADR.
3. **Routes.** `W = /v1/users/:userId/courses/:courseId/lessons/:lessonId/workspace`. `userId` matches
   `^[A-Za-z0-9_-]{1,64}$`; `courseId` and `lessonId` are lesson-schema slugs. Routes take no request body.

   | Method, path | Success | Errors |
   |---|---|---|
   | `GET /healthz` | 200 `{ "ok": true }`, no auth, no Docker call | - |
   | `GET /v1/settings` | 200 `{ idleStopMinutes, idleWarningMinutes, startSlowSeconds }` | 401 |
   | `PUT W` (ensure running) | 200 `Workspace` with `outcome` | 400 `invalid-workspace-key`, 401, 404 `lesson-not-found`, 409 `image-missing`, 422 `lesson-has-no-workspace`, 500 `starter-invalid` / `course-unreadable` / `workspace-identity-mismatch`, 502 `docker-error` / `docker-response-invalid`, 503 `docker-unavailable` |
   | `GET W` | 200 `Workspace` | 400, 401, 404 `workspace-not-found`, 500 `workspace-identity-mismatch`, 502, 503 |
   | `POST W/stop` | 200 `Workspace` (`state: "stopped"`) | 400, 401, 404 `workspace-not-found`, 500 `workspace-identity-mismatch`, 502, 503 |
   | `POST W/activity` | 204 | 400, 401, 409 `workspace-not-running` |
   | `DELETE W` | 204, also when nothing existed | 400, 401, 409 `workspace-busy`, 500 `workspace-identity-mismatch`, 502, 503 |
   | any unknown route, authorized | - | 404 `route-not-found` |
   | Fastify's own client errors (`FST_ERR_CTP_*`, `FST_ERR_BAD_URL`, ...) | - | their 4xx status, `bad-request` |

   Only `PUT` reads the course: `GET`, `stop`, `DELETE` and `activity` work from Docker objects and the validated
   key alone, so a workspace whose lesson left the course stays stoppable and deletable. Restart is `stop` then
   `PUT`; reset is `DELETE` then `PUT`. Responses are synchronous (a create copies a starter of at most 8 MiB).
4. **`Workspace` body.**
   ```
   {
     "id": string,                          derived workspace id (20 hex), not a Docker Id
     "userId": string, "courseId": string, "lessonId": string,
     "state": "running" | "stopped",
     "image": string | null,                null when only the volume exists
     "outcome": "created" | "started" | "running",   PUT only
     "idle": { "stopAt": string, "warningAt": string } | null,
     "exit": { "code": number, "reason": "memory-limit" | "exited" } | null,
     "limits": { "nanoCpus": number, "memoryBytes": number, "pidsLimit": number }
   }
   ```
   - `state`: a volume without a container is `stopped` with `image: null`; neither container nor volume is 404
     `workspace-not-found`.
   - `outcome`: `created` when this call copied the starter (a new container, or a never-started one whose copy
     had not finished), `started` when it started an existing container, `running` when it found it running.
   - `idle`: ISO 8601 UTC timestamps (`Date.prototype.toISOString`). Set on a running workspace the idle tracker
     knows (every one the process ensured or reconcile adopted); `null` otherwise, and always on a stopped one.
   - `exit`: set on a stopped container that has run; `null` while running, for a never-started container and
     for a volume alone. `reason` is `memory-limit` exactly when the container ended with exit code 137 **and**
     Docker recorded an out-of-memory kill in this run of the container; every other ending is `exited`. It is a
     hint for #32's copy, not proof that memory ended the container: an OOM kill of a child followed by a SIGKILL
     of the keeper also reads `memory-limit`. Docker may set the OOM flag after the OOM killer took a non-init
     process while the container went on running; observed on Docker Desktop 29.9.2 (integration test I-oom) for
     such a container stopped gracefully later: `I-oom OOMKilled=true ExitCode=143`, which reads `exited`.
   - `limits`: the configured limits in the units the Docker Engine API takes (`WORKSPACE_CPU_LIMIT=2` is
     `nanoCpus: 2000000000`, `WORKSPACE_MEMORY_LIMIT=2g` is `memoryBytes: 2147483648`). They are the service's
     configured values, not read from the running container: a container keeps the limits it was created with until
     `DELETE` (ADR-0002 item 5), so #32 does not present them as the container's actual limits.
5. **Settings.** `GET /v1/settings` returns `ENVIRONMENT_IDLE_STOP_MINUTES` (default 30),
   `ENVIRONMENT_IDLE_WARNING_MINUTES` (default 5) and `ENVIRONMENT_START_SLOW_SECONDS` (default 10) as
   `idleStopMinutes`, `idleWarningMinutes`, `startSlowSeconds`, so web shows the same numbers the service enforces.
6. **Errors.** Every non-2xx body is `{ "error": { "code": string, "message": string } }`; `image-missing` adds
   `"image"` inside the error object: `{ "error": { "code", "message", "image" } }`. The codes:

   | Status | Code | When |
   |---|---|---|
   | 400 | `invalid-workspace-key` | a path parameter breaks its rule; the message names it (`invalid workspace key: userId`) |
   | 400 or the framework's 4xx | `bad-request` | Fastify rejected the request before a handler (a bad escape such as `/v1/%zz` is 400, an unsupported media type 415); message `the request could not be processed (<FST code>)`, never Fastify's own message |
   | 401 | `unauthorized` | missing or wrong secret; message `missing or invalid credentials` |
   | 404 | `lesson-not-found` | the course has no such lesson |
   | 404 | `workspace-not-found` | neither container nor volume exists |
   | 404 | `route-not-found` | an authorized request to an unknown route |
   | 409 | `image-missing` | the lesson's image (or `WORKSPACE_IMAGE`) is not on the daemon; the service never pulls; a volume the call created is kept for reuse |
   | 409 | `workspace-not-running` | `activity` for a workspace the idle tracker does not know; no Docker call |
   | 409 | `workspace-busy` | `DELETE` while another container still uses the volume |
   | 422 | `lesson-has-no-workspace` | the lesson exists but has no `workspace` section |
   | 500 | `starter-invalid` | the starter was refused (ADR-0002 item 4) or is too large; nothing was copied |
   | 500 | `course-unreadable` | any course file is missing, a symlink, invalid YAML or schema, or a duplicate id: the whole course is unreadable, as in the web (ADR-0009 item 7) |
   | 500 | `workspace-identity-mismatch` | a container or volume under this key's names whose labels do not parse to this key, or a network named `wks-<instance>-net` without the service's labels; nothing changed |
   | 500 | `internal` | anything else; message `internal error` |
   | 502 | `docker-error` | Docker answered with an error status, or a create answered "name taken" while no container of that name could be found after the bounded re-inspects (item 7) |
   | 502 | `docker-response-invalid` | a Docker response did not have the expected shape |
   | 503 | `docker-unavailable` | the socket is missing or refused, or the connection was cut (also how a 30 s inactivity timeout surfaces) |

   Never in a body or a log: the secret, file contents, request headers, Docker's own messages (Docker echoes
   request content, which can hold an API key once #115 passes one into workspaces), container environment.
   Messages name the entity and a closed reason (a relative course path, a parameter name, a Docker operation and
   status). An unlisted error is logged by constructor name and `code` only.
7. **Retries and idempotence.**
   - `PUT W` is idempotent and converges from every crash point (ADR-0002 item 7). A 502 on `PUT W` may be
     retried, ensure is idempotent. A 503 during a create or a starter copy leaves the outcome unknown; the retry
     of the ensure converges as well.
   - `DELETE W` removes the container, then the volume. A crash between them leaves the volume, which `GET`
     reports as `stopped`. The caller retries `DELETE` on any non-204 answer.
8. **Timeout chain** (for #32's client timeout). One ensure is at most 30 engine calls plus at most 0.75 s of fixed
   backoff. The 30 is the counted worst case, with no margin: 16 calls on the first create path (a "name taken"
   answer and up to 5 inspects by name), then 14 for the start-404 retry, whose create can meet the same answer from
   another process. The 0.75 s is two waits of the re-inspect schedule 25, 50, 100, 200 ms. Each call is bounded
   only by a 30 s socket **inactivity** timeout, not a per-call duration: a response that keeps trickling is not
   cut. Calls on one workspace (ensure, stop, delete, idle stop, reconcile actions) queue on its lock behind earlier
   calls; `GET` and `activity` take no lock.
9. **Activity obligations.** The idle stop ends a running workspace after `idleStopMinutes` without activity;
   every `PUT` and every `activity` call moves the window. #32 calls `POST W/activity` on terminal input and
   output, at most once per 30 s per workspace; #34 calls it at the start and at the end of a check. The service
   itself sees no terminal traffic.
10. **Startup order.** The service listens before it talks to Docker (it answers 503 while Docker is down). #32,
    which adds web's client, adds `web.depends_on.workspace: condition: service_healthy` (healthcheck: `GET
    /healthz` every 5 s, timeout 3 s, 20 retries, start period 5 s).
11. **No database.** The service never connects to Postgres; anything durable about a workspace that web needs
    (ADR-0007) is web's to store.
12. **Label schema rule.** Any change that could make existing labels fail to parse under the current `schema`
    label (the user id rule, lesson-schema's slug schema, the id derivation, a label name or the set of required
    labels) bumps `schema`, because a later service then meets old workspaces as `other-schema` (kept by
    reconcile) instead of `invalid` (stopped mid-run and removed). Objects of another label schema under a key's
    names (after a rollback, or a newer service that ran on this Docker): every keyed route (`PUT`, `GET`,
    `stop`, `DELETE` of W) answers 500 `workspace-identity-mismatch` and changes nothing until the other
    version's objects are gone; #32 shows it as "this workspace belongs to another version of the service" rather
    than a generic error.

## Alternatives considered
- **Opaque stored ids**: need a store mapping id to key; a deterministic id from the key makes ownership
  structural and needs no state.
- **Separate create and start calls**: F8 always wants "running"; two calls double the client's failure states.
- **Asynchronous create with polling**: needs a store for pending operations; a create copies at most 8 MiB, so a
  synchronous answer is fast enough.
- **Raw `node:http`**: routing, the not-found and error contract and in-process request tests would be rebuilt by
  hand; Fastify brings them.
- **A new error code (or 409 `image-missing`) for "name taken, no container"**: changes the closed code set of
  this contract for a transient, or gives it the wrong meaning; 502 `docker-error` with a retry is enough.
- **Rethrowing Docker's 409 for "name taken, no container"**: on Docker Desktop 29.9.2 a concurrent create
  answers 409 before the winner's container is inspectable by name, so two concurrent ensures would fail.

## Consequences
- #32 builds its client on this contract: it sizes its timeout from item 8, retries as item 7 says, calls
  `activity` as item 9 says and adds the `depends_on` of item 10.
- Every response field and code is part of `/v1`; a breaking change needs `/v2` and an update of this ADR.
- The service holds no state, so a restart loses only idle windows; reconcile re-adopts running workspaces at
  startup (ADR-0002 item 8).

## Amendments
- #32 (Proposed), 2026-11-04. The terminal of ADR-0011:
  - Item 1: Fastify answers `HEAD` for every `GET` route except `GET W/terminal`, which sets `exposeHeadRoute: false`;
    a `HEAD` on it answers 404 `route-not-found` like any unknown route.
  - Item 8: creating a terminal session takes the workspace's lock; attaching to a live session does not.
  - Item 9 is replaced: "every `PUT` and every `activity` call moves the window, and so does terminal input, a
    terminal resize and terminal output while a browser is attached to the session; output with no browser
    attached does not. The service sees the terminal traffic itself (ADR-0011), so web does not call `activity`
    for the terminal; #34 calls it at the start and at the end of a check. Terminal activity for a workspace the
    idle tracker does not know (after a restart, before reconcile adopts it) is ignored."
  - Item 10, second sentence, is replaced (Stepan, 2026-11-04): "Web does not `depends_on` the workspace service. The
    site (sign-in, dashboard, catalog, lesson text) needs nothing from the service, and with the dependency a
    service that cannot start (no Docker socket, a broken image) would keep the whole site down. Web calls the
    service only on demand (the environment actions and the terminal relay) and shows an unreachable service as the
    Terminal tab's 'start failed' state; a compose unit test asserts that `web.depends_on` names no `workspace`.
    `docker compose up --wait` still exits non-zero while the service is unhealthy, with web running."
    The first sentence (the service listens before it talks to Docker) and the healthcheck stay.
  - Item 5: web reads `ENVIRONMENT_START_SLOW_SECONDS` from its own environment; compose passes the same variable, with
    the same default 10 and range 1-120, to web and to the service, so the lesson page shows the slow-start note
    without a service call before the start (item 10 as amended). `GET /v1/settings` stays unchanged.
  - Item 13 (new), route `GET W/terminal`: a WebSocket upgrade, behind the same Bearer check (401 before the upgrade)
    and key rule (400 `invalid-workspace-key` before the upgrade). A request without an upgrade answers 404
    `route-not-found` and opens no shell. After the upgrade, errors are close codes, not bodies; the protocol, close
    codes and limits are ADR-0011 items 6, 7 and 10. The optional request header `X-Academy-Conn` (16 lowercase hex)
    is a log correlation id only. No new error code. A stop, remove or idle stop of a workspace with a terminal
    session closes its sockets with 4002. A failed exec resize is ignored and logged.
  - Item 11 unchanged: the terminal writes nothing durable; web records "lesson started" (ADR-0007 item 5).
  - Consequences, first bullet: "adds the `depends_on` of item 10" no longer applies (item 10 as amended).
- #101 (Proposed), 2026-11-09. Item 9, last sentence as amended by #32 is replaced: "#34 calls `POST W/activity` at
  the start of a check run, every 30 s while it runs, and at its end." With `ENVIRONMENT_IDLE_STOP_MINUTES` at its
  minimum of 5 and the warning up to 4 minutes before the stop, the warning can fire after 1 minute without activity
  (`services/workspace/src/config.ts`), and a command check may run up to 1800 s; a fixed 30 s cadence, the
  terminal's own, stays below every legal window and needs no new setting in web.
- #106 (Proposed), 2026-11-10. Web calls `POST W/stop` then `PUT W` for restart (the `PUT` only after a stop answered
  `stopped` or 404 `workspace-not-found`), and `DELETE W` then `PUT W` for reset. Reset calls `DELETE` at most 3 times
  in total (two retries, after 500 ms and after 1000 ms, item 7) and never calls `PUT` after a non-204 answer.
  "Продолжить работу" (F10.2) calls `POST W/activity`; it is not terminal activity, so item 9 as amended by #32 and
  #101 still holds. While the environment runs, the lesson page reads `GET W` for `idle`; `GET` takes no lock and
  does not move the idle window. No route, field or error code changes.
- #115 (Proposed), 2026-11-16. Item 5 and the item 3 row of `GET /v1/settings`: the body also has
  `hasAgentApiKey: boolean`, true exactly when the service's `WORKSPACE_AGENT_API_KEY` is non-empty and accepted
  (ADR-0002 item 14). It never carries the key, its length or any part of it. Additive within `/v1` (item 2). Item 6:
  "which can hold an API key once #115 passes one into workspaces" now reads "and the exec create body of a terminal
  shell carries the agent API key (ADR-0002 item 14)". No route or error code changes.
- #150 (Proposed), 2026-11-17. Web reads `outcome: "created"` of `PUT W` on a start or restart together with
  ADR-0007's "lesson started" row: when both hold, the lesson page reads the working folder as gone and created
  again from the starter and shows the F10 note. That reading includes folders removed on purpose (an interrupted
  reset, a start between another tab's reset `DELETE` and `PUT`); the known cases and misses are listed in
  ADR-0007 item 5 as amended by #150. A change of when `created` is returned therefore changes what the lesson page
  tells the learner. No route, field or error code changes.
- #181 (Proposed), 2026-11-18. Item 8, the first four sentences ("One ensure is at most 30 engine calls" up to
  "25, 50, 100, 200 ms.") are replaced: "One ensure is at most 102 engine calls. The 102 is the counted worst
  case, with no margin: 52 calls on the first create path, then 50 for the start-404 retry, whose create can
  meet a "name taken" answer from another process too. After a "name taken" answer the service inspects the
  name and, while no container is found, waits 25, 50, 100, 200, 400, 800, 1000, 1000, 1000, 1000 ms in turn,
  and after each wait ensures the workspace volume (an inspect, and a create when it is absent) and creates
  the container again before the next inspect: at most 41 calls on each path. The volume is ensured first
  because the container create names it in its mount, and Docker would create an absent volume without the
  workspace labels, which every later ensure of the key refuses. The phase ends at the first inspect that
  finds a container, at a create that succeeds (the first creator failed, or another process removed the
  workspace, and Docker released the name), or once 5 s have passed since the "name taken" answer, with 502
  `docker-error`; the calls started last may end after the 5 s. One ensure therefore waits at most 10 s on a
  name another process holds, in addition to its engine calls." The rest of item 8 is unchanged. Item 6, row
  502 `docker-error`: "after the bounded re-inspects (item 7)" now reads "within the 5 s of item 8 as amended
  by #181". Consequences, first bullet: #32's `ENSURE_TIMEOUT_MS` (120 s) stays; it was sized for a slow
  create, and the added worst case is 10 s of waiting. Consequences gain a last bullet: "Between a volume
  ensure and the container create that follows it (before the first create and before each re-create of
  item 8 as amended by #181) a remove by another service process can still let Docker create the volume
  without the workspace labels; the window runs from the volume ensure until the daemon's create takes its
  reference on the volume, after it has created the container layer, so under load it can last hundreds of
  milliseconds or more."
- #240 (Proposed), 2026-11-25. Several courses (ADR-0009 item 6 as amended by #219). In item 3, the sentence
  "Only `PUT` reads the course: `GET`, `stop`, `DELETE` and `activity` work from Docker objects and the validated
  key alone, so a workspace whose lesson left the course stays stoppable and deletable." reads: "Only `PUT` reads
  course files: the course root's listing and its own course, never another course, so another course failing does
  not affect it. Its course id is untrusted: after the key rule above, the service's one per-course read function
  looks it up among the directory names the root lists and builds every path from the listed name, so an id the
  root does not list opens no file. `GET`, `stop`, `DELETE` and `activity` work from Docker objects and the
  validated key alone, so a workspace whose lesson left its course stays stoppable and deletable." In item 6, the
  `lesson-not-found` row's "the course has no such lesson" reads "the root lists no course of that id (item 3), or
  that course has no such lesson", and the `course-unreadable` row's "any course file is missing, a symlink,
  invalid YAML or schema, or a duplicate id: the whole course is unreadable, as in the web (ADR-0009 item 7)" reads
  "the course root or the request's course fails to read (ADR-0009 item 7 as amended by #219); the message tells a
  root failure from a course failure". No route, field or error code changes.
- #125 (Proposed), 2026-12-01. Item 8: at startup the terminal shell sweep (ADR-0011 amendment #125) is one more call
  on each running workspace's lock: four engine calls and at most 6 s of exec polls; a call on that workspace queues
  behind it. The rest of item 8 is unchanged.
- #199 (Proposed), 2026-12-01. Lesson checks (#34): the route and its runner; how a check runs in the container is
  ADR-0002 item 12 as amended by #199.
  - Item 3, table, new row: `POST W/checks/:checkId/run` | 200, an NDJSON stream (item 14) | 400
    `invalid-workspace-key`, 401, 404 `lesson-not-found` / `check-not-found`, 422 `lesson-has-no-workspace`, 500
    `course-unreadable`.
  - Item 3 as amended by #240: the sentence "Only `PUT` reads course files: the course root's listing and its own
    course, never another course, so another course failing does not affect it." reads: "Only `PUT` and
    `POST W/checks/:checkId/run` read course files: the course root's listing and their own course, never another
    course, so another course failing does not affect them." The sentence "Its course id is untrusted: after the
    key rule above, the service's one per-course read function looks it up among the directory names the root lists
    and builds every path from the listed name, so an id the root does not list opens no file." reads: "Their
    course id is untrusted: after the key rule above, the service's one per-course read function looks it up among
    the directory names the root lists and builds every path from the listed name, so an id the root does not list
    opens no file."
  - Item 6, new row: 404 `check-not-found`, the lesson has no command check with that id; message
    `check not found`, never the requested id.
  - Item 8 gains: a check run takes the workspace lock only for the five Docker calls of its start (container and
    volume inspect, archive put, exec create, exec start), never while it reads the checks, runs or cleans up; how
    the slot-trust stop of item 14 shares the lock is #273's to design (item 14,
    "Obligation for #273: the lock protocol").
  - Item 9: the sentence "#34 calls `POST W/activity` at the start of a check run, every 30 s while it runs, and at
    its end." (#101), which replaced "#34 calls it at the start and at the end of a check." (#32), reads: "A check
    run moves the window itself (item 14); web calls `POST W/activity` for no check."
  - Item 14 (new), **Check run.** Before the response starts the service reads the lesson and answers these errors,
    in this order: the key (400), the course and the lesson (404, 500), the lesson's workspace (422), the check (404
    `check-not-found` when the lesson has no command check of that id). Then it answers 200,
    `Content-Type: application/x-ndjson`, one JSON object per line:
    - `{"t":"keepalive"}`, from a run that took a slot (below): as its first line, then every 15 s until the end;
    - `{"t":"started"}` once, when the check's setup printed its marker (ADR-0002 item 12): the grader has started
      (ADR-0007 rule 3 as amended by #199);
    - `{"t":"end","end":<end>, ...}` at most once, and last; then the response ends. `<end>` is `exit` with
      `exitCode` (integer), `stdout` (the grader's stdout after the marker, at most 64 KiB, decoded as UTF-8 with
      invalid bytes replaced) and `truncated` (boolean); `timeout-kill` (the service's per-check timer fired
      `timeoutSec` after `started`); `no-result` (after `started` the service has no exit code to report);
      `container-ended` (after `started` the service found the container stopped or gone, also when it had read the
      grader's exit code, and the service had not stopped it); `service-stop` (the service itself stopped or removed
      the workspace; ADR-0007 R34-19); or `not-started` with `stage`, only before `started`: `checks-missing` (the
      lesson's `checks/` could not be read or was refused), `container-not-running` (the container is missing or not
      running, or its current start is untrusted or has no entry, below), `exec-start` (a failure once the exec
      start was sent, a setup that ended before its marker, or a failure of the service itself before `started`) or
      `exec-create` (every other failure before `started`).

    Beyond the `stdout` of an `exit` line, no line carries stderr, `checks/` content, the `run` text, Docker's text
    or a path (item 6).

    The service holds these bounds of a check (ADR-0007 R34-4 as amended by #199): the start, 60 s from the moment
    the run takes its slot to `started` (on expiry the end is `not-started` with the stage reached, `exec-create`
    before the exec start was sent and `exec-start` after it); the check, `timeoutSec` from `started` (end
    `timeout-kill`); the decision, at most 5 s from the end of the grader's output to the end line (end
    `no-result`). A run takes the lowest free of the workspace's 4 slots (ADR-0002 item 12) and holds it until its
    cleanup resolved or, for a check with no cleanup, until its read of `checks/` and its start settled; a run that
    finds no free slot ends `not-started` with stage `exec-create` before any Docker call, and that end line is its
    whole response. A run that took a slot moves the idle window (item 9; ignored for a workspace the idle tracker
    does not know) when it takes the slot, at `started`, every 30 s and at the end.

    After every end of a check whose exec start succeeded, the service runs the cleanup of ADR-0002 item 12 once;
    the end line does not wait for it, and a shutdown does not wait for its end. When web closes the response, the
    service ends the check the same way and writes nothing more. A failure that escapes the runner is logged at
    `error`, with `unknown` for a workspace or slot it cannot attribute, and the service destroys the response
    stream; when no end line was written yet, web sees a stream that ended with no end line (ADR-0007 rule 3).

    Slot trust (ADR-0002 item 12): the service keeps in memory one start record per workspace container Id: the
    `State.StartedAt` of the start this process made, and a trust mark. A start this process makes replaces the
    container's entry, and removing the container drops it. When a cleanup resolves anything but `clean`, or a
    start fails after the exec start was sent, the service marks that start untrusted before it releases the slot,
    in the same synchronous step that reads the result, so no run request can take the slot between the result and
    the mark; then it stops the container, with the effects of `POST W/stop`, and a check still running in another
    slot of it ends `service-stop`. A container that was running when this service process started has no entry. A
    run request for a container whose current start is untrusted or has no entry stops the container first and
    ends `not-started` with stage `container-not-running`; later run requests end the same way until the container
    has started again. A stop that fails keeps the mark, so no check runs there until the container has started
    again.

    **Obligation for #273: the lock protocol.** This item does not say how its work shares the workspace lock
    (item 8). #273 designs how run requests and the stop after a cleanup result other than `clean` (or after a
    start that failed once the exec start was sent) share that lock with every other call that takes it (item 8
    and its amendments), under two constraints. (i) No task that holds a workspace's lock waits, directly or
    through a promise, for work that needs the same lock. (ii) Any stop decided before waiting on the lock
    re-reads the start record after taking it, and stops only if the container's current start (the same `Id`
    and `State.StartedAt`) is still the one it judged untrusted.
  - Consequences, the sentence "The service holds no state, so a restart loses only idle windows; reconcile
    re-adopts running workspaces at startup (ADR-0002 item 8)." reads: "The service holds no durable state, so a
    restart loses what it holds in memory; reconcile re-adopts running workspaces at startup (ADR-0002 item 8)."
    Consequences gain a bullet: "A service process that ends without its shutdown sends no end line for a running
    check and leaves its grader as ADR-0002 item 12 residual 3 states; web records the broken stream by ADR-0007
    rule 3. A shutdown ends each running check with `service-stop` and runs the cleanup of each whose exec start
    succeeded, without waiting for its end. Every restart leaves each running workspace with no start record
    (item 14, Slot trust), so a check request in a container started before the restart stops that container, and
    that stop ends the terminal session the learner opened after the restart. That request ends
    `not-started container-not-running`, an uncounted `error` (ADR-0007 rule 3, `pre-start: container-not-running`),
    and later requests end the same way until the workspace has started again. A cleanup result other than `clean`
    stops the container and so ends the learner's terminal session."
  - Item 11 is unchanged: the service records no result; web commits it (ADR-0007 R34-3).
- #92 (Proposed), 2026-12-01. A workspace that is not running is re-created at its next start when its spec or image
  differs (ADR-0002 item 5 as amended by #92). No route, field or error code changes.
  - Item 4, `outcome`: "`created` when this call copied the starter (a new container, or a never-started one whose
    copy had not finished), `started` when it started an existing container" reads "`created` when this call copied
    the starter (a new container, a never-started one whose copy had not finished, or a container re-created because
    its spec or image differed (ADR-0002 item 5 as amended by #92) on a volume without the starter marker), `started`
    when it started an existing container or re-created one for that reason on a volume with the marker". The
    start-404 retry of item 8 reports `started` even when it copied (unchanged).
  - Item 4, `limits`: "a container keeps the limits it was created with until `DELETE` (ADR-0002 item 5)" reads "a
    running container keeps the limits it was created with until its next start (ADR-0002 item 5 as amended by #92)".
  - Item 6, row 409 `image-missing`: after "a volume the call created is kept for reuse" add "; a container that is not
    running is left as it is and not started (ADR-0002 item 5 as amended by #92)".
  - Item 8 as amended by #181: "One ensure is at most 102 engine calls. The 102 is the counted worst case, with no
    margin: 52 calls on the first create path, then 50 for the start-404 retry, whose create can meet a "name taken"
    answer from another process too." reads "One ensure is at most 106 engine calls. The 106 is the counted worst
    case, with no margin: 54 calls when an ensure re-creates a container that is not running (ADR-0002 item 5 as
    amended by #92): an inspect of the container and one of the configured image, a volume ensure of up to two
    calls, an inspect and a remove of the old container, a network ensure of up to three calls, the create and the
    41 calls of the name-taken phase, then the marker check, the copy and the start; then 52 for the start-404 retry,
    which ensures the volume before its create, as that re-create (ADR-0002 item 5 as amended by #92) does, and whose
    create can meet a "name taken" answer from another process too. The first create path stays at 52 calls." The
    rest of item 8 and its other amendments are unchanged: an ensure still has at most two name-taken phases, so it
    still waits at most 10 s on a name another process holds.
  - Item 12 gains: "The container label `academy.workspace.spec` (ADR-0002 item 5 as amended by #92) is not one of the
    required labels: a container without it parses as before, so adding it changed no `schema`."
  - Consequences, the bullet added by #181 ("Between a volume ensure and the container create that follows it"): the
    window also opens before the create of a re-create (ADR-0002 item 5 as amended by #92), where it spans the
    removal of the old container as well, and before the create of the start-404 retry, which now ensures the volume
    first.
- #273 (Proposed), 2026-12-04. Slot trust of item 14: the start record and the lock protocol. Proposed until Stepan
  accepts it in the #273 PR; the text above stays, and the text here wins once accepted. No route, field or error
  code changes.
  - Item 8 as amended by #92: "One ensure is at most 106 engine calls. The 106 is the counted worst case, with no
    margin: 54 calls" reads "One ensure is at most 107 engine calls. The 107 is the counted worst case, with no
    margin: 54 calls", and in the same passage "then 52 for the start-404 retry, which ensures the volume before its
    create, as that re-create (ADR-0002 item 5 as amended by #92) does, and whose create can meet a "name taken"
    answer from another process too. The first create path stays at 52 calls." reads "then 53 for the start-404
    retry, which ensures the volume before its create, as that re-create (ADR-0002 item 5 as amended by #92) does,
    whose create can meet a "name taken" answer from another process too, and which ends with an inspect of the
    container it started (item 14 as amended by #273). Every start that succeeds is followed by that inspect, so the
    first create path is at most 53 calls."
  - Item 8 as amended by #199: "a check run takes the workspace lock only for the five Docker calls of its start
    (container and volume inspect, archive put, exec create, exec start), never while it reads the checks, runs or
    cleans up; how the slot-trust stop of item 14 shares the lock is #273's to design (item 14, "Obligation for
    #273: the lock protocol")." reads "a check run takes the workspace lock only for its start, never while it reads
    the checks, runs or cleans up: the five Docker calls of a start item 14 trusts (container and volume inspect,
    archive put, exec create, exec start), or the two inspects of a start it refuses followed by the four calls of
    its stop (container and volume inspect, stop, inspect, as `POST W/stop`). The stop after a check whose start
    item 14 marks untrusted is one more call on the lock: one container inspect, and the same four calls when it
    stops (item 14, Lock protocol)."
  - Item 14, Slot trust: "the service keeps in memory one start record per workspace container Id: the
    `State.StartedAt` of the start this process made, and a trust mark. A start this process makes replaces the
    container's entry, and removing the container drops it." reads "the service keeps in memory one start record per
    workspace: the container `Id` and the `State.StartedAt` of the last start this process made, read by an inspect
    of that `Id` right after the start, and a trust mark. An ensure that started the container (`outcome` `created`
    or `started`, item 4) replaces the record, unless that inspect fails or finds the container gone, which leaves
    the record as it is; an ensure that found it running leaves it as it is; `DELETE W` drops it. Every rule below
    compares a container's current start with the record as a whole, and a start that matches no record counts as no
    entry: a start by anyone but this process, or a container re-created under the workspace's name, matches none,
    except in the residuals of Lock protocol (e)."
  - Same paragraph: "When a cleanup resolves anything but `clean`, or a start fails after the exec start was sent,
    the service marks that start untrusted before it releases the slot, in the same synchronous step that reads the
    result, so no run request can take the slot between the result and the mark; then it stops the container, with
    the effects of `POST W/stop`, and a check still running in another slot of it ends `service-stop`." reads "When
    a check's exec start was sent and no cleanup of it resolved `clean` (its cleanup resolved anything else, or its
    start failed and left no process to clean up), the service marks that start untrusted in the same synchronous
    step that releases the check's slot, before the release, so no run request can take the slot while that start
    still reads as trusted; then it stops the container, with the effects of `POST W/stop`, as Lock protocol (b)
    says. Every check of that workspace that holds a slot and has not ended when the stop begins ends
    `service-stop`, whether it runs or still waits for its start. Once a shutdown has begun, the service marks and
    asks for no stop (Lock protocol (d)): the next service process has no record of that start, so its first check
    request there stops the container."
  - Same paragraph: "A run request for a container whose current start is untrusted or has no entry stops the
    container first and ends `not-started` with stage `container-not-running`; later run requests end the same way
    until the container has started again." reads "A run request for a container whose current start is untrusted
    or has no entry ends `not-started` with stage `container-not-running`, unless it has already ended, and then, in
    the same hold of the workspace lock, stops the container (Lock protocol (a)); later run requests end the same
    way until `PUT W` has started it again."
  - The paragraph "**Obligation for #273: the lock protocol.** ..." up to "is still the one it judged untrusted." is
    replaced: "**Lock protocol.** Item 8's workspace lock orders the reads of the start record and every stop of
    this item; a mark takes no lock. (a) A run request reads the record only inside its start's hold of the lock,
    after it took its slot and after the container inspect of that start, before the archive put, and judges the
    start that inspect saw. When it refuses the start it writes its end line, unless the request has already ended
    while the start was inspected (its caller closed, a shutdown began, its start bound passed or a failure of the
    run ended it; that end stands, with the end line it wrote, if any), then stops the container in the same hold by
    calling Docker directly, never through a call that takes the lock again, except as (d) says. (b) After a mark,
    the run releases its slot and, holding no lock, asks for the stop, except as (d) says. That stop waits for the
    lock like any other call; after taking it, it stops only if the record still names the start the run judged, a
    fresh inspect shows the container with that same `Id` and `State.StartedAt`, and the container runs. Otherwise it
    stops nothing; an inspect or a stop that fails stops nothing more and keeps the mark, so the next run request
    refuses that start by (a). (c) No task that holds a workspace's lock waits, directly or through a promise, for
    work that needs the same lock: the lock is FIFO and not reentrant, so such a wait would never settle, and that
    workspace and the idle sweep of every workspace would hang until the service restarts. Each holder waits only
    for its own Docker calls and the timed waits between them, local file reads and tar builds that take no lock
    (the course read and starter copy of `PUT W`, the scratch tar of a check start), and the stop hooks, which end
    checks synchronously without waiting for their cleanups; no holder waits for a check run. (d) Once a shutdown
    has begun, the service asks for neither stop; a stop asked for before it began may still run while the process
    exits. (e) The lock orders only this service process's calls. A start by another actor (the host user's
    `docker start` or `docker restart`, another service process on the same instance) between the inspect a decision
    read and the call that follows it in the same hold is not seen, so a check can run in, or a stop can stop, a start
    nobody judged; and an ensure whose start Docker answers 304, because another actor started the container after the
    ensure's inspect, records that start as its own. A container re-created under the workspace's name matches the
    record only if Docker gave it the recorded `Id` and it started at the recorded `State.StartedAt` to the nanosecond:
    Ids are 256 random bits that Docker never checks against past ones, so this is improbable, not excluded."
  - Consequences, the bullet added by #199: "and later requests end the same way until the workspace has started
    again." reads "and later requests end the same way until the workspace has started again. Of the requests that
    hold a slot when that stop begins, one stops the container, once: it ends `not-started container-not-running`
    unless it had already ended, and every other one that has not ended ends `service-stop`." and "A cleanup result
    other than `clean` stops the container and so ends the learner's terminal session." reads "A cleanup result
    other than `clean` stops the container and so ends the learner's terminal session, unless the container has
    started again or stopped meanwhile or a shutdown began before the stop was asked for (item 14, Lock protocol
    (d)); when that stop or the inspect before it fails, the next check request that reaches the container stops it
    (Lock protocol (a), (b))."
- #293 (Proposed), 2026-12-04. Item 6, the `workspace-identity-mismatch` row, "or a network named
  `wks-<instance>-net` without the service's labels" reads "or a network named `wks-<instance>-internal` without the
  service's labels or that is not a bridge, internal, IPv6-less and in gateway mode `isolated` (ADR-0002 item 6 as amended by
  #293)". The service logs the second case as `WorkspaceNetworkNotIsolatedError`; the answer's code is the same, so
  clients need no change. Proposed until Stepan accepts it in the #293 PR.
- #284 (Proposed), 2026-12-04. The cleanup of ADR-0002 item 12 gains its observer (ADR-0002 amendment #284).
  Proposed until Stepan accepts it in the #284 PR; no route, field, error code or call count changes: the observer
  runs inside the cleanup, which takes no lock (item 8 as amended by #199).
  - Consequences, the bullet added by #199 gains at its end: "A cleanup result is `unsettled`, or `timed-out` when
    the service's 30 s wait for the observer ends first, when processes keep starting in the container, the
    terminal's included, through every window of the observer of ADR-0002 item 12 Cleanup, or the container's CPU is
    so busy that none of its windows ends within 0.2 s; either stops the container like any other result other than
    `clean`."
- #38 (Proposed), 2026-12-04. The transcript store (ADR-0013). Proposed until Stepan accepts it in the #38 A1 PR.
  - Context, "keeps no state of its own: Docker objects and their labels are the only source of truth (ADR-0002 item
    3)." reads "keeps no workspace state of its own: Docker objects and their labels are the only source of truth
    about workspaces (ADR-0002 item 3). Its one durable store is the transcript store (ADR-0013)."
  - Item 3, table, new row: `DELETE /v1/users/:userId/transcripts` | 204, also when nothing existed | 400
    `invalid-workspace-key`, 401, 500 `transcript-store-failed`.
  - Item 6, new row: 500 `transcript-store-failed` (the transcript store root is missing or not a directory, or a
    file system call of the store failed; the message names the operation and `root not-a-directory`, `root <errno
    code>` or an errno code, never a path).
  - Item 15 (new), **Transcripts.** The workspace service owns the transcript store (ADR-0013).
    `DELETE /v1/users/:userId/transcripts` removes every transcript of the user (ADR-0013 item 6); `userId` follows
    item 3's rule. The capture route (#327) and the read route (#324) add their rows to items 3 and 6 when they
    ship.
  - Consequences as amended by #199, "The service holds no durable state, so a restart loses what it holds in memory;"
    reads "The service's durable state is the transcript store (ADR-0013); a restart loses what it holds in memory;".

Checked and unchanged: item 6's `invalid-workspace-key` row ("a path parameter breaks its rule") covers the delete
route's `userId`; item 11 (the service never connects to Postgres); item 14's log rules (the delete line holds no
path).

- #327 (Proposed), 2026-12-09. The transcript capture (ADR-0013 items 3-5). Proposed until Stepan accepts it in the
  #432 PR. Additive within `/v1` (item 2): one route and two error codes.
  - Item 3, table, new row: `POST W/transcripts/:attemptId?since=<instant>` | 200 `{ "outcome", "transcriptPath" }`
    (item 15) | 400 `invalid-workspace-key` / `invalid-transcript-request`, 401, 404 `workspace-not-found`, 422
    `transcript-too-large`, 500 `workspace-identity-mismatch` / `transcript-store-failed`, 502 `docker-error` /
    `docker-response-invalid`, 503 `docker-unavailable`.
  - Item 6, the `invalid-workspace-key` row, "a path parameter breaks its rule" reads "a key parameter (`userId`,
    `courseId`, `lessonId`) breaks its rule", so no parameter answers two codes.
  - Item 6, new rows: 400 `invalid-transcript-request` (the capture's `attemptId` or `since` breaks its rule, item 15;
    the message names the parameter, `invalid transcript request: since`); 422 `transcript-too-large` (a capture went
    past one of its bounds and kept nothing, ADR-0013 item 3; the message names the bound and its value,
    `transcript too large: file over 67108864 bytes`).
  - Item 6, the `transcript-store-failed` row added by #38: its reasons also include `not-a-directory` (a store path
    that must be a directory is a link or a file).
  - Item 8 gains at its end: "A capture takes no workspace lock: it makes at most a container inspect, a volume
    inspect and one archive read, under the transcript store's user lock (ADR-0013 item 7). While the archive
    streams, Docker holds the container's lock, so other calls on that container (inspect, exec create, start, stop,
    remove) wait for the read. On Docker Desktop, after a client closed the stream before Docker sent the whole
    archive (as a capture can when a bound refuses it or it fails while the archive still streams), the lock was
    released up to 11 s later (two runs: 0.3-0.4 s and 8-11 s); after a read to the end, an inspect answered within
    0.1 s (two runs: 0.03 s and 0.07 s); native Linux not measured. A routed call that waits 30 s with no byte
    answers 503 `docker-unavailable`; idle stop and reconcile, which have no route, fail and log. The capture's
    archive read has the same 30 s inactivity bound, which counts time in which the socket receives no byte, not the
    capture's progress: a capture whose disk writes leave the socket unread that long answers 503. A capture that
    ends before Docker sent the whole archive destroys the stream, and Docker may log a write error on its side. A
    capture has no overall deadline: after the stream ended, its syncs and its rename run under no timer."
  - Item 15 gains: "`POST W/transcripts/:attemptId?since=<instant>` copies the workspace's agent CLI sessions into
    the store (ADR-0013 items 3-5). `attemptId` is the attempt's lowercase UUID; `since` is
    `YYYY-MM-DDTHH:MM:SS`, an optional fraction of one to three digits, and `Z`, and must be a real date and time
    (`2026-02-30T00:00:00Z` is refused). The key, `attemptId` and `since` are checked in that order before any store
    or Docker call; the first that breaks its rule answers 400. The body is `{ "outcome": "captured" | "existing" |
    "no-sessions" | "no-container", "transcriptPath": string | null }`: `captured` when this call kept at least one
    session file, `existing` when an earlier capture of the attempt did (no Docker call), `no-sessions` when no
    session file passed ADR-0013 item 3 or the workspace has no session tree, `no-container` when only the volume
    exists. `transcriptPath` is the stored path `user-<userId>/attempt-<attemptId>` for `captured` and `existing`,
    `null` otherwise. A bound past which the capture keeps nothing answers 422 and a store failure 500
    `transcript-store-failed`, also when the archive stream failed as well. Any other failure after Docker answered
    the archive request with the archive (its stream, or a tar the service cannot read) answers 503
    `docker-unavailable` when its error carries `ECONNRESET`, `ENOENT`, `ECONNREFUSED` or `EACCES`, 502
    `docker-error` when it carries another system error code, and 502 `docker-response-invalid` otherwise. The
    inspect and the archive request themselves answer as on every route, apart from the 404s above (a missing
    container answers `no-container` when the volume exists and 404 `workspace-not-found` when it does not; a
    missing session tree answers `no-sessions`); as item 6 says, an error status other than those 404s is 502
    `docker-error`, a refused or cut connection 503 `docker-unavailable`, an unexpected shape 502
    `docker-response-invalid`. A capture runs to its end when its caller goes away."

Checked and unchanged: item 3's "Routes take no request body" and "Only `PUT` reads the course" (the capture takes
no body and reads no course); item 11 (no Postgres); item 6's closing rules on bodies and logs (the capture's
answers and log lines hold no file contents, no Docker text and no key).

- #324 (Proposed), 2026-12-14. Reading a stored transcript (ADR-0013 item 9). Proposed until Stepan accepts it in the
  #324 PR. Additive within `/v1` (item 2): one route and one error code.
  - Item 1 as amended by #32: "except `GET W/terminal`, which sets `exposeHeadRoute: false`; a `HEAD` on it answers 404
    `route-not-found` like any unknown route" reads "except `GET W/terminal` and
    `GET /v1/users/:userId/transcripts/<path>`, which set `exposeHeadRoute: false`; a `HEAD` on either answers 404
    `route-not-found` like any unknown route".
  - Item 3, table, new row: `GET /v1/users/:userId/transcripts/<path>` | 200 `{ "files": [{ "name", "bytes" }] }` or
    the file's bytes as `application/x-ndjson` (item 15) | 400 `invalid-workspace-key` / `invalid-transcript-request`,
    401, 404 `transcript-not-found`, 500 `transcript-store-failed`.
  - Item 6, new row: 404 `transcript-not-found` (no such attempt or session file under the route's user, or the path
    names another user; message `transcript not found`, the same for each).
  - Item 6, the `invalid-transcript-request` row added by #327: "the capture's `attemptId` or `since` breaks its rule,
    item 15" reads "the capture's `attemptId` or `since`, or the read's `path`, breaks its rule, item 15".
  - Item 6, the `transcript-store-failed` row added by #38 and extended by #327: for a read below the root its reasons
    are `outside-root` (the path's real location is not below the store root), `symlink`, `not-a-directory`,
    `not-a-regular-file`, `changed-during-read` (the opened file is not the one the reader walked to) and `unreadable
    (<errno code>)`, in place of a bare errno code. A failure while the body of a file is read is not this code: before
    the first byte it answers 500 `internal`, with the JSON body but the file's media type, so a client decides by the
    status; after it the response is cut with no error body.
  - Item 6, closing rules: "file contents" reads "file contents (a transcript file read answers that file's bytes as
    its 200 body, item 15, and logs none of them)". After "An unlisted error is logged by constructor name and `code`
    only." add "One exception: a read error of a transcript's body that can no longer be answered (the response has
    started, or the client has gone) is Fastify's to log, at `warn` and with the whole error, its message and stack
    included; an error from reading an open file names no path." Which request lines hold a read's URL is ADR-0013
    item 8.
  - Item 15 gains: "`GET /v1/users/:userId/transcripts/<path>` reads the store. `<path>` is a `transcriptPath` exactly
    as a capture returned it, or that path, `/` and a `name` from its list. Checked in this order: `userId` (400
    `invalid-workspace-key`), the shape of `<path>` (400 `invalid-transcript-request`), the user it names against
    `userId` (404), the store root (500), then the files. A `transcriptPath` answers `{ "files": [{ "name":
    "<uuid>.jsonl", "bytes": number }] }`, sorted by name; an entry of another name, or that is no regular file, is
    left out. With a name it answers that file's stored bytes, streamed as `application/x-ndjson`; there is no range
    and no paging. The service sets no caching or content-sniffing header: a route of web that passes these bytes to a
    browser sets its own. The service does not know attempts, so web first checks the attempt against the session user
    (ADR-0007 item 8)."

Checked and unchanged: item 3's "Routes take no request body" and the sentence on which routes read course files (the
read reads no course); item 8 (a read takes no lock and makes no Docker call); item 11 (no Postgres).

- #344 (Proposed), 2026-12-14. Web calls the capture of item 15. Proposed until Stepan accepts it in the #344 PR. No
  route, field or code changes.
  - Item 7 gains: "`POST W/transcripts/:attemptId` may be repeated. The call runs after the user's earlier captures
    that have not ended (the user lock); it answers `existing` when the attempt's directory exists and otherwise starts
    a new capture. Web repeats it once, at once, after a 5xx or when its request ended without a complete answer, at
    the latest after 120 s."
  - Item 8 as amended by #327, after "idle stop and reconcile, which have no route, fail and log." gains: "A check (item
    14) ends by its own bounds instead. A decision that waits past them ends `no-result` or `timeout-kill`, which web
    counts (ADR-0007 rule 3). A start ends `not-started` when one call waits 30 s or when its 60 s run out. When a call
    of a cleanup, or the exec start of a check, waits 30 s, the service stops the container as item 14 says. Until
    #462, an archive could stream while a check of that container decided or was cleaned up; #462 closed this."
  - Item 10 as amended by #32, "Web calls the service only on demand (the environment actions and the terminal relay)
    and shows an unreachable service as the Terminal tab's 'start failed' state" reads "Web calls the service for the
    environment actions, the terminal relay, a lesson's check run (item 14) and the transcript capture after a run's
    finish (item 15). An environment start that cannot reach it shows the Terminal tab's 'start failed' state; a check
    that cannot reach it ends as ADR-0007 says; a capture whose last try cannot reach it leaves the attempt's path NULL
    (ADR-0007 item 7)."

Checked and unchanged: items 3, 6, 11, 14 and 15.
- #75 (Proposed), 2026-12-15. A lesson's `bug-hunt` check runs through the check route as a platform command check
  (ADR-0002 item 12 as amended by #75). Proposed until Stepan accepts it in the #75 PR; the text above stays, and the
  text here wins once accepted.
  - Item 6, the row added by #199, "404 `check-not-found`, the lesson has no command check with that id" reads "404
    `check-not-found`, the lesson has no command or bug-hunt check with that id".
  - Item 14 as added by #199: "`check-not-found` when the lesson has no command check of that id" reads
    "`check-not-found` when the lesson has no command or bug-hunt check of that id"; "`checks-missing` (the lesson's
    `checks/` could not be read or was refused)" reads "`checks-missing` (the lesson's `checks/` or, for a bug-hunt
    check, its answer key or the platform grader could not be read or was refused)"; "the check, `timeoutSec` from
    `started`" reads "the check, `timeoutSec` from `started` (30 s for a bug-hunt check, which has no
    `timeoutSec`)".
- #37 (Proposed), 2026-12-15. A rubric check runs the mentor through the check route of item 14; how its exec runs is
  ADR-0002 item 12 as amended by #37, how web maps its end ADR-0007 as amended by #37. Proposed until Stepan accepts it
  in the #37 PR. The contract below is costly to change: web parses the `stdout` of a rubric check's `exit` line, so
  a change to its shape or to the three verdict fields needs a matching change in web and an amendment here.
  - Item 6, the #199 row "404 `check-not-found`, the lesson has no command check with that id", as amended by #75,
    reads "404 `check-not-found`, the lesson has no command, bug-hunt or rubric check with that id".
  - Item 14 as amended by #199, "the check (404 `check-not-found` when the lesson has no command check of that id)",
    as amended by #75, reads "the check (404 `check-not-found` when the lesson has no command, bug-hunt or rubric
    check of that id; a command or bug-hunt check of the id is taken before a rubric check of it)".
  - Item 14 gains, after the list of lines: "A rubric check id (#37) is a valid `:checkId`. Its run is the mentor
    (ADR-0002 item 12, Mentor exec): the same slot, lock, keepalive, `started` line, bounds, cleanup and slot trust as
    a command check, with these differences. Its `timeoutSec` is the service's 600 s, not a lesson value. Its checks
    tar holds only the lesson's rubric file; a rubric path that names no file of `checks/` ends `not-started` with
    stage `checks-missing`. The `stdout` of its `exit` line is the agent CLI's one result JSON (`--output-format
    json`), with every occurrence of the agent key and of the key's JSON-string form replaced by ADR-0013 item 5's
    marker before the line leaves the service. Its `exitCode` is the CLI's and may be non-zero with the full JSON on
    stdout (1 on an API error, measured on CLI 2.1.311), so web reads the JSON, not the code. The CLI puts the verdict
    into the result's `structured_output`, validated against the JSON schema the service passes: an object with
    exactly `passed` (boolean), `score` (number from 0 to 1) and `feedback` (string of 1 to 2000 characters). The
    other ends (`timeout-kill`, `no-result`, `container-ended`, `service-stop`, `not-started`) are the same as for a
    command check."
  - Item 14 as amended by #199, "Beyond the `stdout` of an `exit` line, no line carries stderr, `checks/` content,
    the `run` text, Docker's text or a path (item 6)." stays: for a rubric check that `stdout` is the CLI's result
    JSON as above, whose free text the model writes; the service changes nothing in it but the key.

Checked and unchanged: item 3 (the route and its errors are the same), item 8 (a mentor run takes the lock as a
command check does), item 9 (the run moves the idle window the same way), item 11 (the service records no result).

- #39 (Proposed), 2026-12-23. A hidden-task check runs through the check route of item 14 as two execs (ADR-0002
  item 12 as amended by #39, Hidden-task execs); web maps its end by ADR-0007 as amended by #39. Proposed until Stepan
  accepts it in the #39 PR. Costly to change: web parses the `stdout` of a hidden-task check's `exit` line.
  - Item 6, the row as amended by #37, reads "404 `check-not-found`, the lesson has no command, bug-hunt, rubric or
    hidden-task check with that id".
  - Item 14 as amended by #37, "(404 `check-not-found` when the lesson has no command, bug-hunt or rubric check of
    that id; a command or bug-hunt check of the id is taken before a rubric check of it)" reads "(404
    `check-not-found` when the lesson has no command, bug-hunt, rubric or hidden-task check of that id; a command or
    bug-hunt check of the id is taken before a rubric check of it, and a rubric check before a hidden-task check)".
  - Item 14, the `exit` end, "`stdout` (the grader's stdout after the marker, at most 64 KiB, ...)" gains after the
    parenthesis: "; for a hidden-task check `stdout` is instead the service's object below, whose verify `stdout` is
    at most 64 KiB and the whole object at most 384 KiB plus about 100 bytes".
  - Item 14, "the start, 60 s from the moment the run takes its slot to `started`" gains: "(for a hidden-task check,
    exec A's start; exec B's start comes after `started` and is bounded by the check bound)". "the decision, at most
    5 s from the end of the grader's output to the end line" reads "the decision, at most 5 s from the end of an
    exec's output to the end line or, after exec A of a hidden-task check, to the service's choice between the end
    and the switch to exec B".
  - Item 14, "After every end of a check whose exec start succeeded, the service runs the cleanup of ADR-0002 item 12
    once" reads "After every end of a check whose exec start succeeded, the service runs the cleanup of ADR-0002 item
    12 once for the exec that ran last; a hidden-task check that switched to exec B has run it once more, for exec A,
    between the execs, awaited".
  - Item 14 gains, after the #37 paragraph: "A hidden-task check id (#39) is a valid `:checkId`. Its run is one slot,
    one lock wait per exec, one keepalive stream, one `started` line (after exec A's setup) and one end line, with
    the lesson's `timeoutSec` counted from `started` over both execs and the cleanup between them. Both checks tars
    are read before exec A; a refused read ends `not-started` with stage `checks-missing`. After `started` no
    `not-started` line is sent: a failed start of exec B ends `container-ended` when the container is not running or
    its start is refused, otherwise `no-result`; a cleanup between the execs that is not `clean` ends `no-result`
    and makes the start untrusted. The `stdout` of its `exit` line is one JSON object built by the service: `agent`,
    one of `finished`, `stopped`, `budget-exhausted`, `agent-error`, `copy-failed`; and `verify`, null unless `agent`
    is `finished` or `stopped`, else an object with verify's `exitCode`, its `stdout` kept as a command check's (64
    KiB) and `truncated`. Its `exitCode` is exec B's when exec B ended with an exit, else exec A's, and web reads the
    object, not the code. The service replaces the agent key in verify's stdout before it builds the object, and every
    occurrence of the key and of its JSON-string form in that `stdout` is replaced again as for a rubric check. Exec
    A's stdout is what its run line's filter prints from the CLI's result file plus any bytes learner code of exec A
    writes to it, and both are learner-writable (ADR-0002 item 12 as amended by #39, Hidden-task residual H4); the
    service puts nothing of it into any line but the `agent` token and, in a log line, whether it was cut at 64 KiB.
    Verify's `stdout` is relayed as verify and the learner code it starts print it, so it can carry whatever that
    code read, including what learner code of either exec left in the copy (Hidden-task residuals H2, H3)."
  - Item 14 as amended by #199, "Beyond the `stdout` of an `exit` line, no line carries stderr, ...", stays: for a
    hidden-task check that `stdout` is the object above, whose only free text is verify's stdout.

Checked and unchanged: item 3, item 8 (each exec takes the lock as a command check does), item 9, item 11; item 14's
"`{"t":"started"}` once" and "`{"t":"end",...}` at most once" hold for the two-exec run.

- #462 (Proposed), 2026-12-15. A capture reads through a helper container (ADR-0013 item 10). Proposed until
  Stepan accepts it in the #462 PR. No route, field or error code changes. The last sentence of #344's item 8 text
  is edited in place to say that #462 closed what it named.
  - Item 8 as amended by #327 and #344: the text from "A capture takes no workspace lock" to "run under no timer."
    reads: "A capture takes no workspace lock. Under the transcript store's user lock (ADR-0013 item 7) and its
    workspace's capture helper lock (ADR-0013 item 10) it inspects the workspace's container and volume, creates the
    capture helper and requests the helper's archive; it reads the archive outside the helper lock and then removes
    the helper. While the archive streams, Docker holds the helper's lock, not the container's, so no call of the
    service on the workspace's container waits for a capture (measured on Docker Desktop 29.9.2: a container inspect,
    an exec create, an exec create with a detached start, a put archive, an attached exec start and an exec resize
    answered within 0.05 s during a paused helper read, where the first four waited 8.2-9.4 s on the container's own
    archive; native Linux in CI). An inspect of the helper waits for the read as an inspect of the container did
    (13.81 s during a read of 300 MB paused 6 s, where a container list answered in 0.08 s). `DELETE` inspects the
    helper before it removes anything, so it waits for a capture of its workspace as before, now on the helper, and
    then removes the container, the helper and the volume; the read is not cut. A capture that ends its read before
    Docker sent the whole archive (a bound refuses it, a store call fails, the stream breaks) answers without waiting
    for the helper's removal; Docker answers that removal only when it has stopped sending: 1.1-2.9 s with 100 MiB
    left and 7.5-19.0 s with about 1 GiB left (six runs each, host load 17-28; the container's own lock in the second
    case, before #462: 12.3-16.2 s, three runs; #327 measured 0.3-0.4 s and 8-11 s for the container), and the next
    capture, the `DELETE` and reconcile's removal of that workspace's helper wait for it. After a read to the end the
    removal answered in 14-32 ms and the capture waits for it. A routed call that waits 30 s with no byte answers
    503 `docker-unavailable`: `DELETE` does when a capture's own disk writes stall its read, because its inspect of
    the helper fails, and it then removes nothing, as before #462. Reconcile, which has no route, fails and logs, and
    its pass, which handles one object after another, is late by every such wait. Every Docker call of a capture has
    the same 30 s inactivity bound, which counts time in which the socket receives no byte, not the capture's
    progress: a capture whose disk writes leave the socket unread that long answers 503. A capture has no overall
    deadline: after the stream ended, its syncs and its rename run under no timer. A check (item 14) ends by its own
    bounds; no capture brings a check near them."
  - Item 14's Lock protocol as amended by #273, (c): after "and the stop hooks, which end checks synchronously
    without waiting for their cleanups;" it gains "`DELETE` also waits for its workspace's capture helper lock
    (ADR-0013 item 10), whose holders make only Docker calls and wait for no other lock;".
