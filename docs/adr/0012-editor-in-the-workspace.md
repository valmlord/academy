# ADR-0012: Editor in the workspace

- Status: Proposed
- Date: 2026-12-01
- Issue: #73 (design), built by #40

## Context
The lesson page gets a Редактор tab next to Терминал: code-server (VS Code in the browser) in the lesson's
workspace, in a frame (`design/flows/lesson-environment.md` F12, decisions A73-1 to A73-10). Facts, with
sources in the #73 research (`plans/73-research.md`, a working note):
- The workspace image has no code-server (`images/workspace/`). The container runs `sleep infinity` with `Env`
  exactly `HOME` (ADR-0002 item 5); nothing listens in a workspace.
- Workspaces sit only on `wks-<instance>-net`; neither web nor the service can open a connection to one. The
  service reaches a workspace only through the Docker Engine API (ADR-0002 item 6, probe rows S1-S4).
- Web's custom server accepts exactly one upgrade path, `/api/terminal/socket`, authorized by a one-time ticket in
  the URL (ADR-0011 items 1-3). A workbench loads many subresources and keeps a WebSocket; a subresource cannot
  carry a ticket.
- Keys typed inside a frame are dispatched in the frame's document, so the page's capture listener
  (`apps/web/components/region-cycle.tsx`) is not expected to see them (DOM event dispatch; not yet observed
  with code-server, check 1); a cross-origin frame can reach the page only by `postMessage`.
- code-server can listen on a Unix socket (`--socket`), run without its own login (`--auth none`), and has flags
  for telemetry, the update check, its port proxy, file upload and download, and workspace trust
  (`src/node/cli.ts`). It serves the webviews it renders (the Markdown preview) from its own origin, so whatever
  origin serves code-server also runs that content. It touches a heartbeat file while any browser is connected,
  which is a connection signal, not input.
- Activity today is terminal traffic the service sees, a check run and "Продолжить работу" (ADR-0010 item 9 as
  amended by #32, #101, #106); "lesson started" is the first terminal key or paste (ADR-0011 item 9, ADR-0007
  item 5).
- Release v4.146.0 (2026-11-20) is 266.5 MB per architecture as a tarball; the image is about 1 GB today
  (ADR-0002 Consequences). code-server's memory use inside the 2 GB limit is not measured.

## Decision
What the editor tab requires from the contract (items 1-2, the page's needs), and how the contract provides
it (items 3-7). Item 5 and the trust setting of item 3 are recommendations: #40's security review proposes
the final choice and Stepan accepts it with this ADR.

1. **Behaviour the contract must allow**: F12 of `design/flows/lesson-environment.md` (steps, "States of the
   Редактор panel", error states, keyboard path, time limits). This ADR states the contract only and points to
   F12 for behaviour; it does not restate it.
2. **Signals from the frame to the page.** (a) The region keys (F12 keyboard path, "Inside"), matched by
   `KeyboardEvent.code`, are consumed before code-server sees them and run the page's region cycle. (b) The
   input F12 time limits counts is reported to the page (item 7). (c) A ready signal once the workbench has
   rendered, which ends a load and lets the page detect an editor that does not respond (F12 error states,
   `EDITOR_READY_TIMEOUT_SECONDS`). The frame's `load` event is not enough: it also fires for an error page.
3. **code-server in the image and as a service-held exec.** The image ships code-server at a pinned version and
   sha256 in its own directory under `/opt`, with user settings that: open no welcome page; save changes by
   themselves after VS Code's default delay (`files.autoSave` `afterDelay`, 1000 ms); hide the integrated
   terminal and its key; use a dark theme; keep the English interface; turn off telemetry and the update check;
   configure no extension gallery. code-server runs as a service-held exec per running workspace, started on
   the first editor request and ended with the container: `User 1000:1000`, `WorkingDir /workspace/home/work`,
   `Env` the container's `HOME` and `LANG=C.UTF-8`, never the agent API key; arguments `--auth none`, `--socket`
   on a path under `/tmp`, `--disable-telemetry`, `--disable-update-check`, `--disable-proxy`,
   `--disable-file-downloads`, `--disable-file-uploads`, and the folder `/workspace/home/work`. A code-server
   left running by an earlier service process is reused when its socket answers, else ended and started again.
   Workspace trust (recommended, A73-10): stays on, so the folder opens in restricted mode; the alternative
   `--disable-workspace-trust` lets task and debug settings in files the agent wrote run without a prompt.
4. **Reaching code-server: a bridge exec** (recommended). For each upstream connection the service opens a
   non-TTY exec (uid 1000, `WorkingDir /`) running a fixed Node script from the image (Node 22 at `/opt/node`)
   that pipes its stdin and stdout to code-server's socket. HTTP requests share a small pool of kept-alive
   bridge connections; each WebSocket takes its own. Item 6's network zones and probe rows stay as they are.
5. **Origin and credential** (recommended, A73-2; for the security review). The editor is served from a second
   loopback origin: web's custom server listens on a second port that carries only the editor relay, and the
   relay injects into code-server's workbench page one small script, registered before VS Code's, that sends
   item 2's signals to the parent with `postMessage`; the page accepts a message only when its `source` is the
   frame's window and its `origin` the editor origin. Every request through the relay carries a credential: an
   HMAC cookie minted by a server action after the session read (ADR-0008 item 8), bound to user, course and
   lesson, with the connection deadline and renewal of ADR-0011 item 3, so revocation reaches an open editor
   within `TERMINAL_RELAY_MAX_SECONDS`, as for the terminal. The relay keeps ADR-0011 item 3's loopback `Host`
   and `Origin` checks, builds the upstream path from the credential alone, and sets `Content-Security-Policy:
   frame-ancestors` to the platform's origin. Cookies do not isolate by port (RFC 6265 section 8.5), so the
   cookie's scope and the platform's own cookies on the editor origin are part of that review.
6. **Service API.** New routes under `W/editor`: an idempotent `PUT W/editor` (start code-server when it is not
   running, answer when its socket answers) and a pass-through of every HTTP method and the WebSocket upgrade
   under `W/editor/proxy/*`. Starting code-server takes the workspace's lock (as creating a terminal session
   does); a pass-through takes none. A stop, remove or idle stop of the workspace closes its editor connections.
   New error code: 502 `editor-unavailable` (code-server did not start, or did not answer on its socket within
   the bridge's timeout).
7. **Activity and lesson started.** On item 2's input signal the page calls a server action that sends
   `POST W/activity`, at the cadence F12 time limits states; the first such input on a page also calls
   `recordLessonStarted`.

### Amendments to other ADRs (Proposed with this ADR)
- **ADR-0002** item 9: `WorkspaceRuntime` gains the operations to start code-server and to open a bridge
  connection. Item 10: code-server's location, pinned version and sha256, its download host (GitHub releases)
  and the shipped settings join the image contract. Item 13: two more exact exec allowlists, the code-server
  exec and the bridge exec (item 3, item 4). Item 14, "Entry": the code-server and bridge execs join the list
  that never carries the key. Items 5 and 6 are unchanged.
- **ADR-0010** item 3: the routes of item 6 above. Item 6: the code `editor-unavailable`; a request to an editor
  route for a workspace that is not running answers 409 `workspace-not-running`, whose "When" text is widened
  to name these routes (if #40 judges that a change of meaning under item 2, a new code instead). Item 8: the
  lock rule of item 6 above. Item 9 as amended by #32, #101 and #106: web also calls `POST W/activity` for input
  in the editor (item 7).
- **ADR-0011** item 1: a second path family, the editor relay, on the origin of item 5. Item 2: the custom
  server accepts the editor's upgrades and handles its HTTP requests before Next, on the editor origin only.
  Item 3: the editor credential of item 5 beside the terminal ticket. Item 9: the `recordLessonStarted` call of
  item 7. Item 12 holds for the editor: an unreachable service is the editor's "does not respond" state, and
  every other page works.
- **ADR-0007** item 5: "lesson started" also comes from the first input in the editor.

## Alternatives considered
- Leave key L2, VS Code's own way out (F12 keyboard path, "Out") with no interception: two keys and a mode
  that stays on, Tab past the frame leaves the page, and the region keys would mean one thing in the terminal
  and another in the editor. Kept only as the per-browser fallback (check 1). L3, the chord only: two meanings of `F6` on one page, same
  plumbing as L1.
- Same origin, a path prefix on web's own origin: no injected script (the page adds capture listeners to the
  frame's window after each load), but code-server, the webviews it renders and the files the agent wrote run
  with the learner's session on the platform's origin and can call every server action. Open to the security
  review as the alternative to item 5.
- Attaching web or the service to `wks-<instance>-net` and binding code-server on TCP: breaks probe rows S1-S4,
  and every workspace on that network would reach every other workspace's code-server, which has no login.
- The ticket of ADR-0011 in the URL path: it would leak through history and `Referer`. Better Auth's session
  cookie on the relay: the custom server would need its own Better Auth, rejected in ADR-0011.
- The heartbeat file, or bytes through the relay, as activity: an open page would keep the environment alive
  forever. Watching saved files in the volume: a new mechanism, blind to editing before a save.
- Saving open files when "Проверить" is pressed instead of autosave: the page would need the editor to answer
  at that moment.
- Starting code-server with every workspace: memory for a learner who never opens the editor.

## Consequences
- The workspace image grows by about a quarter (compressed); a rebuilt image reaches existing workspaces only
  when they are re-created (ADR-0002 item 10).
- Every code-server version bump re-runs the checks below, because item 5 rewrites its workbench page.
- #40 is larger than its `tier:task` label: image, service, relay, web and e2e.
- **Checks #40 must pass before it merges**, each with the fallback if it fails. They are the behaviours the #73
  research could not verify; this list is their one statement.
  1. From focus inside the editor, the region keys (F12 keyboard path) move focus to the next or previous
     region in the latest Chrome, Firefox and Safari on macOS and Chrome and Firefox on Linux or Windows,
     with the Russian layout active, as the F9 matrix. Fallback: in a failing browser the key hint adds VS
     Code's own way out (F12 keyboard path, A73-1), and check 3 must pass there.
  2. Those keys are consumed before code-server: no breadcrumb picker opens and no workbench part moves. Fallback:
     none; a key code-server still handles is a failed check 1.
  3. VS Code's own way out (F12 keyboard path, "Out"), with Tab and with Shift+Tab, leaves the editor frame. Fallback: needed only where check 1 fails; if both
     fail in a browser, #40 stops and returns to this ADR.
  4. Tab from the Редактор tab enters the editor, and focus returns to its last place inside the editor when the
     learner comes back. Fallback: accepted as VS Code places it; F12 promises no inner place.
  5. A screen reader (VoiceOver, NVDA) reads the frame's name "Редактор" and its `aria-describedby` hint.
     Fallback: the visible hint in the status bar stays the advice WCAG 2.1.2 asks for; no copy changes.
  6. The focus ring of the frame shows while focus is inside the editor and goes when focus leaves it, by a
     click, by Tab or Shift+Tab, or by the region keys, in the browsers of check 1. The page sets it as
     `design/system/README.md` "Environment frames" and "Editor frame focus" say. Fallback: none; a missing
     ring fails WCAG 2.4.7, so #40 stops and returns to this ADR.
  7. code-server works through the relay with `--auth none` and its own origin check; the frame loads under the
     relay's `frame-ancestors`; the Markdown preview works on `http://localhost` and `http://127.0.0.1`.
     Fallback: none; this is the feature.
  8. The ready signal arrives and a stopped code-server produces "Редактор не отвечает" within
     `EDITOR_READY_TIMEOUT_SECONDS`, also after VS Code's own "Reload Window". Fallback: none.
  9. Editor input moves the idle window; an open, untouched editor does not, and the environment stops on time.
     Fallback: none.
  10. code-server and the agent together stay inside the 2 GB memory limit in a normal lesson. Fallback: #40
      measures and proposes a limit for code-server or a change of ADR-0002 item 5 to Stepan.
  11. The workbench is usable at 375 and 320 px (one pane), at 1280 px and 200 % zoom, and at the narrowest
      two-pane split (`20rem`). Fallback: settings that open with the side bar closed; crowding inside the frame
      is accepted, the page itself never scrolls sideways.
  12. Switching between Терминал and Редактор keeps the terminal's size: no resize to 0 x 0 is sent and the shell
      keeps its rows. Fallback: none.
  13. The integrated terminal cannot be opened by its key or menu. Fallback: it stays reachable inside the
      editor, never gets the agent API key (item 3), and its input counts as editor input; F12 is unchanged.
  14. No extension can be installed from the editor. Fallback: the security review decides whether installs
      stay possible.
  15. Two browser tabs on one lesson each show a working editor on the same files. Fallback: #40 lists the
      observed behaviour as a residual in its PR, and a follow-up DESIGN issue gives the editor a takeover
      state like the terminal's (F9).
  16. A first workbench load through the bridge completes within `EDITOR_READY_TIMEOUT_SECONDS`. Fallback: #40
      returns to this ADR with the measurement before choosing another transport.

## Amendments
- #293 (Proposed), 2026-12-04. Context: since #293 a workspace's `Env` holds the constants of ADR-0002 item 5 as
  amended by #293 (`HOME` and the egress proxy variables), and workspaces sit on `wks-<instance>-internal`, whose
  only other member is the egress proxy (ADR-0002 item 6 as amended by #293). Neither web nor the service is on it,
  so the decision stands. Of the probe rows S1-S4 it cites, S1, S3 and S4 still hold; S2 (the gateway on the
  service port) is gone, replaced by row G1, which opens sockets on the same ports at the first host address
  of the workspace network's IPv4 subnet and at its reported gateway, if any (ADR-0002 item 6 as amended by #293). code-server reaches no host outside ADR-0002 item 15's
  allowlist.
- #331 (Proposed), 2026-12-04. Item 5 is unchanged for a stack without `ACADEMY_PUBLIC_ORIGIN`. On a stack with it
  (ADR-0008 item 6 as amended by #331), the editor's second origin cannot be a loopback port behind the TLS proxy:
  #40 gives it its own public origin (a second name under the same wildcard certificate and a second proxy site
  block) with the exact `Host`/`Origin` rule of ADR-0011 item 3 as amended by #331. Until #40 does, the editor is not
  offered on such a stack.

## MVP cut (#40)
Proposed with this ADR, 2026-12-23, by #40's design (`plans/40-editor-design.md`, a working note). Items 1-7 stand
except where a point below narrows or replaces them; each point says which.

1. **Origin (item 5, the security review's choice): the second origin stays.** The same-origin alternative would run
   code-server, its webviews and every file the agent writes as script on the platform's origin, able to read every
   answer and call everything the learner can. On a second origin that script cannot read platform answers (the
   platform sends no CORS headers) and Next's server actions refuse its `Origin`. Better Auth does not: its
   `allowedHosts` trust every loopback port (`apps/web/lib/auth/options.ts:19,75`), and a body-less cross-origin
   POST such as `/api/auth/sign-out` passes its origin check with the same-site session cookie. So web's public
   listener refuses, before Next and Better Auth, every request other than GET and HEAD whose `Origin` is present and
   is not the request's own origin (the terminal relay's `expectedOrigin` rule), or whose `Sec-Fetch-Site` is
   present and is neither `same-origin` nor `none`.
   - Loopback stacks: web's custom server opens a second listener, `EDITOR_PORT` (3001 in the container), only when
     `EDITOR_PUBLIC_PORT` is set. A new overlay `compose.editor.yaml` sets it and publishes the port on
     `127.0.0.1:${EDITOR_WEB_PORT:-3081}`; Compose concatenates `ports` across files, so no override tag is needed.
     The browser reaches it as `http://<the page's loopback host>:<EDITOR_PUBLIC_PORT>`. Only the editor relay
     answers there; Next never sees that listener's requests, and the public listener never serves an editor path.
     Without the overlay no editor is offered and nothing listens.
   - Stacks with `ACADEMY_PUBLIC_ORIGIN` (#331): a new optional `ACADEMY_EDITOR_ORIGIN` names the editor origin. It
     passes the rules of `ACADEMY_PUBLIC_ORIGIN`, differs from it, and has the same labels after its first one, so
     one wildcard certificate covers both and the two stay same-site. Unset, the Редактор tab is not offered there
     (as #331 already says). Publishing it on the VPS (compose, host tool allowlist, a second Caddy site block, a DNS
     record: an amendment of ADR-0014 item 1) is a follow-up issue, not #40; until then the VPS, which never names
     `compose.editor.yaml`, publishes no editor port and `compose.vps.yaml` is unchanged.
2. **Paths and credential (item 5).** The relay serves one lesson's editor under `/e/<courseId>/<lessonId>/`, so two
   lessons can be open at once. The frame first loads `<prefix>__academy/open?ticket=<t>`: an editor ticket (the
   ticket format of ADR-0011 item 3, its own HKDF info string, 30 s, single use) that also carries the page's origin.
   The relay exchanges it for the credential cookie `academy_editor` (`HttpOnly`, `SameSite=Strict`, `Path=<prefix>`,
   `Max-Age` up to the deadline, `Secure` on https; payload user, course, lesson, deadline and page origin, its own
   HKDF info string), then redirects to `<prefix>`. Renewal: before the deadline the page mints a new ticket and posts
   it to the frame, whose script exchanges it at `POST <prefix>__academy/renew`. A WebSocket is cut at its own
   deadline and code-server reconnects with the renewed cookie (F12: its own reconnect, the page adds nothing).
   - Every request needs a valid cookie whose course and lesson equal the prefix's; the upstream path is built from
     the cookie alone. The relay forwards no `Cookie` header upstream, drops `Set-Cookie` and `X-Frame-Options` from
     every upstream answer, rewrites an absolute-path `Location` under the prefix, and adds
     `Content-Security-Policy: frame-ancestors 'self' <page origin>` to every answer (`'self'` because code-server's
     webviews are frames inside the editor frame). `Host`/`Origin`: ADR-0011 item 3's loopback rule, or exactly
     `ACADEMY_EDITOR_ORIGIN`; `Origin`, when present, must be the editor origin, and an upgrade or a method other than
     GET and HEAD must carry it. The relay passes the checked host and scheme as `X-Forwarded-Host` and
     `X-Forwarded-Proto`, so code-server's own origin check (check 7) runs on what the browser sent.
   - Headers pass by allowlist both ways (listed in #40's design). Toward code-server never the browser's `Cookie`,
     `Authorization`, `Forwarded` or `X-Forwarded-*`; toward the browser never `Set-Cookie`, `X-Frame-Options` or
     `Access-Control-*`, and code-server's own `Content-Security-Policy` only with its `frame-ancestors` removed.
   - At most 8 live upgrades per credential. Sign-out does not clear the cookie: it stays valid until its deadline,
     at most `TERMINAL_RELAY_MAX_SECONDS` after its last renewal (residual).
3. **Who starts code-server (item 6).** The relay calls `PUT W/editor` when it serves `__academy/open`, not a server
   action, because Next runs server actions one at a time and a cold start would hold the terminal's ticket renewal,
   the idle reads and every press behind it. The server action `openEditor` only reads the session and mints the
   ticket. A failed `PUT W/editor` answers a small page whose script posts "unavailable" to the page, so "Редактор не
   отвечает" shows at once instead of after `EDITOR_READY_TIMEOUT_SECONDS`.
4. **Bridge program (item 4): `socat`, not a Node script.** Exact command `socat STDIO UNIX-CONNECT:/tmp/academy-editor.sock`,
   from the image's dated apt snapshot. A Node process holds about 40 MB of resident memory per connection and the
   workbench keeps about six (a pool of six kept-alive HTTP bridges per workspace, one per WebSocket), all inside the
   2 GB limit; `socat` holds about 1-2 MB. The bridge stays a non-TTY exec; the service strips Docker's stream frames
   and wraps each bridge in a socket-shaped object, because Node's HTTP client and Agent call socket methods on it.
   Every browser request that turns into an exec is capped per workspace: at most 6 pooled HTTP bridges (closed
   after 4 s idle), at most 8 live upgrade bridges and at most 30 upgrade opens in a rolling minute; over a cap the
   upgrade is answered 429 and no exec is created. So one workspace holds at most 14 bridge processes.
5. **Service upgrades (item 6).** `@fastify/websocket` closes every upgrade whose route has no `wsHandler`, and its
   64 KiB message limit is the terminal's contract (ADR-0011 item 6). The editor's upgrades are therefore taken by a
   dispatcher in front of the plugin's `upgrade` listener, which checks the bearer and the key itself and pipes bytes;
   every other upgrade reaches the plugin unchanged. The dispatcher wraps every `upgrade` listener present when the
   service is ready and is removed when its close begins. HTTP under `W/editor/proxy/*` is a Fastify route that reads
   no body and logs no URL. `PUT W/editor` answers 204 once code-server's `/healthz` answers through a bridge; the
   workspace lock (item 6) is held only around starting code-server, not while waiting for it. The editor's
   connections join the service's existing stop notification, so every kind of stop closes them.
6. **Workspace trust (item 3, the security review's choice): stays on, as A73-10.** The settings add
   `security.workspace.trust.startupPrompt: "never"` (no modal at every load; the restricted-mode banner stays) and
   `task.allowAutomaticTasks: "off"`. Because a `.vscode/tasks.json` with a folder-open task, written by the agent in a
   mode that auto-approves edits, would otherwise run a command the learner never approved in the agent's own prompt.
   The shipped settings and key bindings are copied over the user's at every code-server start, so a learner's own
   editor settings do not persist (F12 offers none).
7. **Pin.** code-server 4.151.0 (`code-server-4.151.0-linux-{amd64,arm64}.tar.gz`, 223,948,752 and 224,300,164 bytes),
   under `/opt/code-server`, sha256 pinned per architecture as GitHub reports the release asset digest. code-server
   publishes no signature, so a bump is checked against GitHub's digest and an independent download, a weaker check
   than Node's and Claude Code's signed lists (residual). The image's layer-size budget
   (`images/workspace/test/scan_layers.py`, 1.3 GB) is raised by #40 to the measured layer bytes of its build plus
   150 MB, the headroom #33 left.
8. **Memory (check 10).** Lazy start stays (item 3, A73-6). #40 measures the container's `memory.peak` and the
   code-server process tree in its editor e2e; the cut holds while the editor scenario stays at or below 1024 MiB for
   the code-server tree and 1280 MiB for the container, leaving at least 768 MiB of the 2 GB for the agent and builds,
   and the container's peak pid count stays at or below 256 of its 512 (the limit counts threads). Above any of them,
   #40 stops and the fallback of check 10 applies.
9. **Checks before merge.** Automated in #40's e2e: 2, 4, 6, 7 (the Markdown preview on `127.0.0.1` only), 8, 10, 12,
   16, and 1 in Playwright's Chromium, WebKit and Firefox (isolated stack) and Chromium (CI), the four keys sent by
   `KeyboardEvent.code`. Unit or integration only: 9 (the idle stop is the existing sweep). Run once by hand and
   recorded in the PR, each with its fallback above if it fails: 1 in real Safari and on Linux or Windows with the
   Russian layout, 3 (only where 1 fails), 5, 7 on `localhost`, 11, 13, 14, 15. A check not run is reported as not run,
   never as passed.
10. **Residuals.** Cookies do not isolate by port, and a sibling name can set a cookie for the parent domain: script
    on the editor origin (code-server, a webview) could set a cookie the platform reads (cookie tossing). Script in a
    same-origin webview can call the workbench window's `postMessage`, so it could send fake input (keeping an
    environment alive) or fake region keys. An extension can still be installed from a `.vsix` file in the working
    folder (check 14: it runs as the learner, like the terminal). The integrated terminal stays reachable from menus
    (check 13's fallback).
