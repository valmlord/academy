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
