# ADR-0011: Browser terminal

- Status: Proposed
- Date: 2026-11-04
- Issue: #32

## Context
The lesson page needs a terminal in the lesson's workspace container (ADR-0002: `docker exec` with a TTY over a
WebSocket). Facts, with sources:
- The browser reaches only web's published port; the workspace service has no host port and sits on the internal
  network `workspace-api` (ADR-0002 item 6, ADR-0010 item 1). ADR-0007 item 8 requires that the stream the browser
  sees ends in, or is relayed by, `apps/web`.
- Next.js 16.4.3 route handlers cannot accept a WebSocket upgrade; its router ends the socket of any upgrade that
  matches an app route, and the app has a catch-all route. A custom server that hands Next its own listening server
  gets the same socket ending, because Next attaches its upgrade listener to that server on the first request.
- In production Next's upgrade handler leaves the socket of an upgrade with no matched output untouched, by design:
  that includes every path with `//` or a backslash and every path ending in `/` other than `/`, and such a socket
  stays open with no answer (still open after 130 s in the #32 test run). Node's `shouldUpgradeCallback` (an
  `http.createServer` option) decides which upgrade requests fire `upgrade`; the others are handled as requests,
  which Node may answer 400 itself first.
- The custom server runs outside the bundle: only packages Next's tracing copies into the standalone tree exist
  there (`next` does, `zod` does not), and `next` is CommonJS whose export is the factory function. Node removes its
  socket error handler before emitting `upgrade`, and Next's own server wraps upgrades in try/catch.
- Docker cannot re-attach to a running exec (409 "already running"), and closing the attach connection of a TTY exec
  does not stop its process (observed on Docker Desktop 29.9.2, linux/arm64).
- Every runc exec is a session leader (runc calls `setsid` for each process it starts), so a TTY shell's pid is its
  process-group and session id; a job-control shell puts each job in its own process group; `setsid` in a session
  leader forks and exits 0 (#110).
- xterm's `reset()` neither clears queued writes nor resets the parser; RIS written in band does both, in order.
- One terminal session per lesson; a new browser tab takes it over (Stepan, 2026-11-04).
- ADR-0008 items 5 and 10 and ADR-0007 item 6 promise that sign-out, a password re-key and account deletion revoke
  sessions; a connection authorized once would outlive them.
- `fastify@5.12.7` with GHSA-3qgw-9275-xf8w (ADR-0003 amendment #31), the state when this ADR was written, until
  #107 (2026-11-16) moved the service to 5.12.8.

## Decision
1. **Path.** The browser opens `ws://<host>/api/terminal/socket?ticket=<ticket>` on web's port. Web's custom server
   (`apps/web/server/main.ts`) relays that upgrade byte for byte to `GET W/terminal` of the workspace service
   (ADR-0010 item 13) with the Bearer secret. Next never sees it.
2. **Custom server.** `next({ dev: false, dir, hostname, port, httpServer })` where `httpServer` is a second,
   never-listening `http.Server`. Only an upgrade request whose parsed pathname is exactly `/api/terminal/socket` is
   accepted as an upgrade (`shouldUpgradeCallback`). Every other upgrade request is handled as a request: Node answers
   400 to an HTTP/1.1 one without a `Host` header, Next's request handler answers the rest, and one that still
   reaches the upgrade listener is answered 404. A request Node cannot parse is answered 400 by Node. Next's own
   upgrade listener is attached to the never-listening server, which nothing emits on. The Next configuration comes from `.next/required-server-files.json`
   through `__NEXT_PRIVATE_STANDALONE_CONFIG`, as Next's generated standalone `server.js` does; `output: "standalone"`
   stays. Its modules import only `node:*` and, through `createRequire(import.meta.url)("next")` narrowed at runtime,
   `next`. It is compiled with `tsc` to `apps/web/dist/server`; the image runs `node apps/web/server/main.js`. It
   handles SIGTERM and SIGINT with an 8 s hard limit and exits 1 on a server error. `pnpm dev` stays `next dev` and has
   no terminal. Every Next upgrade re-runs the e2e terminal tests and the standalone import check before it merges.
3. **Ticket, deadline, containment.** Minted by the server action `openTerminal` after the session read (ADR-0008
   item 8), the lesson check and a running workspace: `base64url(payload) "." base64url(HMAC-SHA256)`, payload
   `{ v: 1, u, c, l, exp, dl, n }` (user from the session, course, lesson, expiry 30 s, the connection deadline
   `dl = min(session expiry, mint + TERMINAL_RELAY_MAX_SECONDS)`, a 128-bit nonce), key
   `HKDF-SHA256(BETTER_AUTH_SECRET, salt "", info "academy terminal ticket v1", 32 bytes)`; the action also returns
   `renewInMs`, the delay after which the browser renews, or null when the deadline is within the renewal margin.
   The relay checks the token against a fixed ASCII pattern with an exact 43-character MAC before any decode or
   compare, accepts a ticket once per process, only with a loopback `Host` (`localhost`, `127.0.0.1`, `[::1]`, any
   port; a missing `Host` is refused like any other) and an `Origin` of exactly `http://<Host>`, builds the upstream
   path from the payload alone, sends the service exactly `Upgrade`, `Connection` and `Sec-WebSocket-Version` with
   fixed values, the browser's `Sec-WebSocket-Key` (the only value taken from the browser), `Host` set to the host of
   `WORKSPACE_SERVICE_URL`, its own `Authorization` and a random connection id, and cuts the connection at
   `min(dl, connect + TERMINAL_RELAY_MAX_SECONDS)` (default 900 s, 120-3600). Every raw socket gets an error listener before anything else and keeps one until it is gone, and every
   upgrade path runs inside a catch, so no malformed request or reset can stop the server; refusal and containment
   logs are rate-limited per reason and never carry an error object.
4. **Session.** The workspace service holds at most one session per workspace: a TTY exec (`Cmd ["/bin/sh", "-c",
   <wrapper>, TERMINAL_SHELL, <tag>]`: the wrapper writes its pid, which is the exec's session id, to
   `/tmp/.terminal-<tag>.pid` and `exec`s `TERMINAL_SHELL -l`; `<tag>` is random per shell; `User 1000:1000`,
   `WorkingDir /workspace/home/work`, `Env TERM=xterm-256color, LANG=C.UTF-8`) and a headless xterm
   (`allowProposedApi`) with `TERMINAL_SCROLLBACK_LINES` of scrollback, never reset, at most one attached and one
   attaching socket. It outlives the browser and ends on shell exit, container stop and service shutdown, always
   through one idempotent teardown. Every promise or callback started from a socket, stream or timer listener has a
   stated failure action; a failed resize or kill is logged and otherwise ignored. Every end except 4002 (the
   container is stopping) starts a detached exec (`/bin/sh -c`, uid 1000, `WorkingDir /`, no TTY) that reads the pid
   file, refuses anything but an integer above 1, sends HUP to every process of that session (`pkill -s`), waits 2 s,
   sends KILL and removes the file; the service does not wait for it (#110). A service restart ends every session and
   the processes of its shell; files stay.
5. **Reconnect, renewal and takeover.** A connection attaches to the live session or creates one; the newest
   connection wins and every older attached or attaching socket is closed with 4001; only the current sockets'
   events change the session. An attach flushes the headless parser and sends the serialized screen before live
   output; the browser clears its screen with an in-band RIS (never a synchronous reset), writes the snapshot, and
   answers with its terminal size. The browser renews its connection `renewInMs` after the ticket with a fresh
   `openTerminal`, switches to the new socket at its `attached` and ignores the old socket's 4001; acknowledgements
   count only binary bytes and belong to the socket whose bytes they count; results of requests that a newer state or
   an unmount has superseded are dropped; a renewal answered `unauthenticated` ends in the session-expired state;
   renewal timers end with the running state. After a drop it retries `TERMINAL_RECONNECT_ATTEMPTS` times with
   backoff, never after 4000, 4001 or 4002 on the current socket, and drops input typed while disconnected.
6. **Protocol** (inside `/v1`, additive changes only). Client to service, JSON text frames of at most 64 KiB:
   `{"t":"input","d":<string, 1..8192 UTF-16 units>}`, `{"t":"resize","cols":<2..500>,"rows":<1..200>}`,
   `{"t":"ack","n":<1..16777216, binary bytes processed since the previous ack on this socket>}`. Service to client: the
   first frame is `{"t":"attached","resumed":<boolean>}`; a resumed attach then sends `{"t":"snapshot","d":<string>}`;
   output is binary frames of raw terminal bytes. Close codes and reasons: 4000 `exit <n>` or `exit unknown` (shell
   exited), 4001 `taken over`, 4002 `environment stopped`, 1001 `service shutting down`, 1003 (binary frame from the
   client), 1008 `invalid message` or `ack exceeds sent`, 1009 (message too big), 1011 `terminal error`.
7. **Flow control.** The service pauses the exec stream during an attach flush and while more than 1 MiB of sent
   output is unacknowledged, more than 1 MiB is buffered on the socket, or more than 1 MiB waits for the headless
   parser, and resumes when all are clear (at or below 256 KiB); the acknowledgement and buffer gates reset when the
   client leaves. Input pauses the WebSocket while the exec stream does not drain.
8. **Activity.** The service moves the idle window on input and resize, and on output only while a browser is
   attached (ADR-0010 item 9 amended).
9. **Lesson started.** The first key or paste the learner makes in the terminal on a page makes the browser call
   the server action `recordLessonStarted`, which upserts `enrollments` and an `in-progress` `lesson_progress` row
   (ADR-0007 item 5 amended).
10. **Limits.** One session per workspace, no other cap; scrollback 100-10000 lines (default 1000); heartbeat ping
    every 30 s, a client that misses one is terminated.
11. **Logging.** Never terminal bytes, the ticket, request URLs with a ticket, headers, error objects or the secret;
    the relay logs a reason code and the connection id, the service the workspace id, close code and connection id.
12. **Independence.** Web does not wait for the workspace service at startup and serves every page without it; an
    unreachable service is the Terminal tab's "start failed" state (ADR-0010 item 10 amended).

## Alternatives considered
- Next rewrites to the service: no header, no session check, exposes the service, 30 s proxy timeout.
- A timeout for upgrades Next leaves open: Next's "not handled" result is silence, which cannot be told apart from
  "not answered yet", so any timeout is a guess.
- A relay process or container: a second DB client (ADR-0007 item 8) or a second auth path, one more process.
- Dropping standalone output for a classic custom server: loses the traced image and its course-leak checks.
- Session in web: dies with every web restart; the web-to-service link would need its own reconnect.
- tmux/dtach in the container: a session would survive a service restart, but the lesson image (#33) installs
  neither; #110 rejected it again: it duplicates the headless screen of item 7 and still loses processes that leave
  the session.
- Killing the shell's process group: job-control shells put each job in its own group. Killing by `inspectExec`'s
  `Pid`: that pid is in the daemon's namespace and the Engine API has no exec kill. Killing every TTY session but
  PID 1's: would hit a session opened right after, checks and a `docker exec`. Waiting out the HUP-to-KILL grace in
  the service: counts against Docker's 10 s stop grace. An environment marker with a `/proc/*/environ` scan: depends
  on dumpability and misses `env -i` (#110).
- Raw byte replay: breaks full-screen programs. Session cookie on the upgrade: the custom server would need its own
  Better Auth and pool. A dedicated ticket secret: one more required secret.
- Keeping a connection until the session's expiry: a revoked session's terminal would live up to 7 days.
- A periodic DB check in the relay: a second auth path; the renewal reuses the DAL.
- Web `depends_on` the service being healthy: a broken service would take the whole site down (Stepan, D5).

## Consequences
- The lesson page starts the environment on open (F8, decision A10) and every lesson e2e test creates a workspace;
  specs that type into a terminal run only with `E2E_TERMINAL=1`, in a Playwright project scheduled after all others.
- Revocation reaches an open terminal within `TERMINAL_RELAY_MAX_SECONDS` (15 minutes by default); the learner sees
  nothing of the renewal but a redraw of the same screen.
- If another tab connects within the second a renewal takes, the newer tab can end up taken over; one click on
  "Открыть здесь" recovers.
- The used-ticket set lives in one web process: after a web restart a ticket minted in the last 30 s can be used once
  more by whoever holds it.
- A Next upgrade must re-verify the custom server (required-server-files.json, the `httpServer` option and that Next
  still attaches its upgrade listener there, else Next would see terminal upgrades, that a request carrying upgrade
  headers is answered by Next like any other request, the `next` export, and `__NEXT_PRIVATE_ORIGIN`, which Next
  marks for removal; without it a server-action redirect fetches through `0.0.0.0` and the sign-in page fails to read
  the session). A Node upgrade (the image tag in `apps/web/Dockerfile`) must re-verify that `shouldUpgradeCallback` is
  honoured. The e2e job fails when web logs a server error during the suite.
- The `ws` override in `pnpm-workspace.yaml` was removed with the fastify 5.12.8 bump (#107).
- Accepted residuals (Stepan, 2026-11-10, #110): processes that left the shell's session (`setsid`, daemons) keep
  running until the container stops; so do the shells of a service that crashed (SIGKILL, out of memory, a stop slower
  than Docker's 10 s grace) until the next start of the service sweeps them (#125); a sweep that cannot start or end
  (Docker unreachable, pids limit reached, no exit within 6 s) may leave them until a later start or the container stop,
  and files beyond 32 wait for the next start; a sweep whose wait ended before its script listed the pid files (the 6 s
  cap fired, for example with the container stalled at its memory or CPU limit, or Docker rejected the exec's start or
  an inspect of it while the exec ran) can kill a session created after the service released the lock; a kill that
  cannot start (Docker unreachable, pids limit reached) is logged and the processes stay; a learner who writes or edits
  a pid file can make the kill or the sweep miss or hit another of their own uid-1000 sessions, never PID 1's; a kill or
  sweep that runs after the session's last process is gone can only hit a new session reusing its number: for the kill
  exec the container's pid counter must wrap within 2 s, for the startup sweep within the time from the earliest event
  that leaves a file naming a dead session (a session that ended while the service was down, or a kill that never ran
  while it was up) to the next start, which can span the container's whole run; the sweep skips the live session by its
  tag, not by its number, so the live shell can be that new session. An `exit` in the terminal also ends the jobs
  started in it (`npm run dev &`). Two service processes with the same `WORKSPACE_INSTANCE` on one Docker daemon are not
  supported: each start's sweep would kill the other's live shells (#125), as each process's idle stop already acts on
  its own activity view.

## Amendments
- #115 (Proposed), 2026-11-16. Item 4: the session exec's `Env` is `TERM=xterm-256color, LANG=C.UTF-8` and, when the
  service has an agent API key, `ANTHROPIC_API_KEY` (ADR-0002 item 14). Item 4, last sentence, "A service restart
  ends every session and the processes of its shell; files stay." now reads "A graceful stop of the service ends
  every session and the processes of its shell; after the service is killed (SIGKILL, out of memory) no kill exec
  runs, and its shells stay until their container stops (Consequences, the #110 residuals); files stay."
- #125 (Proposed), 2026-12-01. Item 4, as amended by #115: "after the service is killed (SIGKILL, out of memory) no kill
  exec runs, and its shells stay until their container stops (Consequences, the #110 residuals); files stay." now reads
  "after the service is killed (SIGKILL, out of memory) no kill exec runs, and its shells stay until the next start of
  the service sweeps them (#125) or their container stops (Consequences, the #110 residuals)." At startup, after the
  reconcile pass, the service sweeps every running container of its instance that reconcile adopts, one at a time,
  holding the workspace's lock. Per container it starts one detached exec (`/bin/sh -c`, uid 1000, `WorkingDir /`, no
  TTY) with the tag of the workspace's live session, if any, as its argument. For each other `/tmp/.terminal-*.pid`, at
  most 32 per start, it sends HUP to the session a regular file names when its content is an integer above 1, waits 2 s
  once when it sent a HUP, sends KILL to those sessions and removes every file it looked at, valid or not. The service
  releases the lock when the exec ended, 6 s after its start, or when Docker rejects the exec's start or an inspect of
  it.
- #199 (Proposed), 2026-12-01. Consequences gain a bullet after the "Accepted residuals" bullet: "Lesson checks run
  in the same container as slot uids 2000 to 2003 (ADR-0002 item 12 as amended by #199). The terminal's execs
  (uid 1000) cannot signal them, and a check's setup and cleanup (`kill -9 -1` as the slot uid) cannot signal the
  terminal's processes. They share the container's pids limit: a check that fills it makes the terminal's execs
  fail to start until the check's processes end or the container stops. A check whose cleanup does not resolve
  `clean` makes the service stop the container, which ends the terminal session too (ADR-0002 item 12,
  Slot trust). After every restart of the workspace service, a check request in a container started before
  the restart stops that container as well (ADR-0010 item 14), which ends the terminal session the learner
  opened after the restart."
- #284 (Proposed), 2026-12-04. The #199 Consequences bullet gains after "(ADR-0002 item 12, Slot trust).": "The
  observer that confirms each cleanup runs as uid 1999, which neither the terminal nor a check can signal (ADR-0002
  item 5); work in the terminal that keeps starting processes through all of its windows makes the result
  `unsettled`, or `timed-out` when the service's 30 s wait for the observer ends first, which stops the container
  the same way (ADR-0002 item 12, residual 8 as amended by #284)." Proposed until Stepan accepts it in
  the #284 PR.
- #331 (Proposed), 2026-12-04. Item 1: on a page served over https the browser opens `wss://<host>/...` (the client
  picks the scheme from the page). Item 3: the relay accepts a ticket with a loopback `Host` and an `Origin` of
  exactly `http://<Host>`, as before, or, when `ACADEMY_PUBLIC_ORIGIN` is set (ADR-0008 item 6 as amended by #331),
  with a `Host` equal, ignoring case, to that origin's host and an `Origin` equal to that origin exactly. The `Host`
  is checked first: any other `Host` is refused `forbidden-host`; with an accepted `Host`, any other `Origin`
  (including `https://` for a loopback `Host`) is refused `forbidden-origin`. The value is read once when the relay is
  created; an invalid one stops web at startup (ADR-0008 item 6 as amended by #331).
- #542 (Proposed), 2026-12-22. Item 4: the kill exec "reads the pid file" now reads "waits up to 5 s (five
  rounds of `sleep 1`) for the pid file to be non-empty, refuses anything but a regular file, reads it". A terminal
  ended right after it opened, before its shell wrote the file, is ended once the file appears within those 5 s,
  unless a service start's sweep removed it while it was still empty.
  Consequences, the #110 residuals, gain: a shell whose pid file is absent or empty 5 s after the kill started, or is
  not a regular file, is not ended by that kill: if the wrapper writes it later (the container stalled, e.g. at its
  CPU limit), it keeps running until the next service start's sweep (#125) ends it or the container stops; if it is
  never written (e.g. `/tmp` full), or the learner removed, emptied or replaced it with something that is not a
  regular file, it keeps running until the container stops, because the sweep then finds no file or removes the empty
  or non-regular one without killing.
- #40 (Accepted with ADR-0012), 2026-12-24. Items 1, 3, 4, 5 and 10: the ticket names the session (payload v2, key `s`), one session per workspace and index, takeover and renewal per index, two sessions per workspace ("Терминал 2"). The exact wording is in ADR-0012, "Amendments to other ADRs".
