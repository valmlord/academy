# ADR-0012: Editor in the workspace

- Status: Accepted (2026-12-24, Stepan, in #40; his answer also decides the two #764 "Proposed" items: the light tree and editor, and the second terminal)
- Date: 2026-12-01, reworked 2026-12-24
- Issue: #73 (first design), #764 (practice page), built by #40

The 2026-12-01 version chose code-server in a frame on a second origin; it, its #293 and #331 amendments and its
"MVP cut (#40)" are replaced by this text (git history keeps them). The reasons are in "Rejected alternative".

## Context
- The practice page of #764 (`design/pages/lesson-practice/`, `design/flows/reference-structure.md` A764-14) draws
  its own file tree ("Файлы"), file tabs in the "Урок" tab list, one editor per tab, and two terminals ("Терминал 1",
  "Терминал 2"). Its "Proposed" items 1 and 2 recommend a light tree and editor over the workspace API and a second
  terminal session, and say dev starts neither before Stepan's decision.
- The platform has one learner, on his own machine or a private server. The first version is sized for that, not for
  many concurrent pages.
- A workspace runs `sleep infinity` as uid 1000 on a read-only root file system; every process is an exec; nothing
  listens; the service reaches it only through the Docker Engine API (ADR-0002 items 5, 6). The work folder is
  `/workspace/home/work` on the volume; checks read it in place as other uids, and hidden checks live in
  `/workspace/.academy-grader/<uid>/checks`, 0700 for the slot uid (ADR-0002 item 4, `spec.ts` CHECK_SCRIPT).
- The Docker archive API runs as root and follows symlinks in parent path components: #40's research read a
  root-owned file and wrote into the root-owned volume root through a link the learner can create
  (`plans/40-inpage-research.md` finding 2). It also holds the container's lock while a GET streams (ADR-0013 item 10).
- The real image (Ubuntu, dash, GNU tools) and the e2e stand-in (`node:22.23.4-alpine`, busybox) share the tools a
  confined file operation needs: `cd -P`, `stat -c`, `head -c`, `dd`, `mv -T`, `ln -T`, `mktemp`, `sha256sum`,
  `timeout`, and the shell's own glob and tests; `inotifywait` is in neither (#40 design appendices A and B).
- Docker keeps a record of every finished exec, about 2.6 KB each, until the container is removed or dockerd restarts;
  a stop, or a stop and start, keeps them (judge probes on Docker 29.9.2, #40 rounds 1 and 2).
- Next runs server actions one at a time per client and caps their body at 1 MB by default; route handlers run in
  parallel. The terminal relay's ticket payload is an exact key list, and ADR-0011 items 4, 5, 10 allow one session
  per workspace.
- The largest starter file is 320,099 bytes; starters hold no binaries and no symlinks (research finding 5).

## Decision
1. **Editor in the page.** The practice page's "Файлы" region, file tabs and editor are page components of
   `apps/web`. The editor is CodeMirror 6 (MIT), loaded only by the practice step's client component, languages on
   demand (Python, Markdown, JSON, JavaScript/TypeScript; others plain text), Tab indenting, the region keys leaving
   it, Russian phrases, and a line separator chosen per file so every save is byte-exact. No frame, no second origin,
   no new listener, no process in the workspace. "Поиск файлов" and "Поиск в файлах" stay drawn and disabled with a
   reason until a later issue builds them.
2. **File operations are execs, never the archive API.** Each file request becomes one short non-TTY exec of a fixed
   `/bin/sh` script, `User 1000:1000`, `WorkingDir /`, no `Env`, `Cmd` exactly `["/bin/sh", "-c", <script>,
   "academy-file-<op>"]` with no learner data in it, each script at most 2,048 bytes; the version, the path and the
   op's parameters come on stdin in a fixed 1,100-byte header block read by a timed `dd`, the payload after it. Four
   ops: list (one folder), read, write, create (file or folder). Delete, rename, search and change notification are
   not part of this decision.
3. **Confinement.** The service refuses a path before any exec unless it is relative, at most 1,024 bytes, 1-32
   components of 1-255 bytes, none `.` or `..` or empty, with no NUL, LF or CR. Inside the exec the script resolves
   the folder with `cd -P` and requires `$PWD` to equal the written path under `/workspace/home/work` exactly, so a
   symlink anywhere in the path is refused; a last component that is a link, or not a regular file, is refused for
   read and write. Every command that opens a learner file or reads stdin runs under `timeout 2`, and no script
   redirects from or onto a learner path. The exec runs as uid 1000 inside the work folder, so it can reach only what
   the learner's own terminal can, and never the hidden checks.
4. **Write.** Into a temp file `.academy-save.XXXXXX` in the target folder, length checked, mode copied from the old
   file (`0644` for a new one), then `mv -f -T` over an existing file or `ln -T` for a new one (plain `ln` onto a
   directory or a link to one creates the link inside it; `ln -T` refuses both). Leftover temps of the folder are
   removed first and never listed. The write carries the sha256 the page last read (or `absent`); the script
   compares it with the disk at the start and again just before the rename; for a new file `ln -T` itself refuses a
   name that appeared, and the script then checks the name again. **Output**: nothing is printed before any of the
   three checks. On success exactly one line, the temp's hash, printed immediately before `mv` for an existing file
   and only after `ln -T` succeeded for a new one; on a mismatch at any of the three checks (exit 13, answered as
   `file-changed`) exactly one line, `absent` or the disk's hash computed at that check, as `current`. Any other
   stdout on exit 0 or 13 (no line, two lines, a malformed hash) is `file-op-failed`. The page
   treats a `current`, or a refresh read, equal to the hash of a text it sent itself as its own text (saved, or
   adopted as the new base and saved again, also when the buffer was clean), never as a change in the terminal; it
   keeps the hashes of its saves with an unknown outcome until the file tab closes. Writes are allowed while a check runs; web refuses them while a restart or
   reset of the lesson holds its maintenance mark, as a best-effort check before the call, not a lock.
5. **Limits.** A file is opened only if it is at most 524,288 bytes, has no NUL in its first 8 KiB and is valid UTF-8
   (an empty file is text). A folder listing returns at most 1,000 entries with the exact total, which the script
   counts. Per workspace at most 4 file calls in progress and one write or create; over either: 429 `file-ops-busy`,
   no Docker call, no queue. One deadline, 12 s, for every op, above every script's own bound (at most 10 s); at the
   deadline the call answers `file-op-failed` and frees its place, even though the exec may still run (closing the
   attach stream does not end it); a late rename is then refused by the compare-and-swap. Web's call timeout is 15 s,
   the page's 20 s. No path or content is logged.
6. **Web transport.** Route handlers under `/api/courses/<course>/lessons/<lesson>/files/<op>`, `POST` with JSON
   bodies; each requires `Origin` equal to the request's own origin (the terminal relay's `expectedOrigin` rule, one
   shared function) and `Sec-Fetch-Site`, when present, `same-origin`; enforces its own body cap; reads the session
   and the workspace key through the data access layer; applies the gate `openTerminal` applies. The page sends file
   calls with `redirect: "manual"`, because `proxy.ts` answers a cookieless request with a redirect to sign-in; that
   redirect and a 401 both mean the session expired. The page sends at most one write and one refresh call at a time.
   No path in a URL on either hop.
7. **Refresh, activity and lesson started.** The page re-lists the expanded folders and re-reads the open files, one
   call at a time, when the browser tab regains focus, after a check run, on "Обновить", when the environment becomes
   running, and re-lists a folder after a create. There is no polling. A successful write or create moves the idle
   window in the service; list and read never do. The first edit on a page calls `recordLessonStarted`.
8. **Two terminal sessions per workspace.** Session index 1 or 2; session 2 is created when its tab is first
   selected. Takeover, renewal, reconnect, the startup sweep and the stop hooks work per index; the ticket carries
   the index and the relay builds the upstream path from it.

### Amendments to other ADRs (Accepted with this ADR, 2026-12-24)
- **ADR-0002** item 9: `WorkspaceRuntime` gains `runFileOp`. Item 13: four more exact exec allowlists (the file-op
  bodies of item 2). Item 14, "Entry": the file-op execs join the list that never carries the agent key. Item 10: no
  change to the image.
- **ADR-0010** item 3: routes `POST W/files/list`, `W/files/read`, `W/files/write`, `W/files/create`, and `GET
  W/terminal/2`. Item 6: codes `invalid-file-path` (400), `file-not-found` (404), `file-changed` and `file-exists`
  (409), `file-too-large`, `file-not-text`, `file-path-refused`, `file-not-writable` (422), `file-ops-busy` (429),
  `file-op-failed` (502). Item 8: file operations take no workspace lock (a check start or an ensure would otherwise
  hold autosaves). Item 9: successful writes and creates are activity. Item 13 (#32): the route also exists as
  `W/terminal/2`.
- **ADR-0011** item 1: the ticket names the session; the relay derives the upstream path from it. Item 3: ticket
  payload v2, exact keys `c, dl, exp, l, n, s, u, v`. Item 4: at most one session per workspace and index. Item 5:
  takeover and renewal per index. Item 10: two sessions per workspace.
- **ADR-0007** item 5: "lesson started" also comes from the first edit in the editor.

### Amended by #782 (Accepted, Stepan 2026-12-24)
Item 6, "applies the gate `openTerminal` applies": that gate was the quiz gate of ADR-0015, which #782 removes. A file route
refuses nothing because of a quiz. Its other checks stay: origin, session, workspace key, body cap, maintenance mark.

## Rejected alternative: code-server
code-server in a frame on a second origin, reached through bridge execs (this ADR's 2026-12-01 version, #40 design
rev 2). Rejected because:
- **Image.** +223,948,752 B (amd64) and 224,300,164 B (arm64) tarballs for v4.151.0; the layer was estimated at
  550-700 MB, above the CI layer budget of 1.3 GB (`images/workspace/test/scan_layers.py`, about 1.15 GB used); glibc
  only, so the alpine e2e stack could not run it.
- **Memory.** An estimated 150-200 MB idle, 350-450 MB with a connected workbench, 500-750 MB with tsserver
  (unverified figures) inside the 2 GB limit; the in-page editor adds nothing resident.
- **Attack surface.** A second origin that Better Auth trusts on loopback (its `allowedHosts` take every loopback
  port), so web needed a write guard before Next; a cookie credential with header allowlists both ways; one bridge
  exec per WebSocket and per pooled HTTP connection, with live and rate caps that two review rounds found
  incomplete (both 0/3, `plans/40-judge-design-r1.md`, `-r2.md`); an injected script in the workbench; workspace
  trust and `.vsix` residuals.
- **Structure.** The workbench brings its own tree, tabs and side bar, which double regions 1 and 2 of the #764 page.
- **Mobile.** VS Code's workbench is built on Monaco, whose FAQ says mobile browsers are not supported; the page must
  work at 375 and 320 px.
- **Effort.** About 2,600 prod and 2,300 test LOC, an image rebuild, a compose overlay, a three-engine editor e2e step
  and 16 checks before merge. The in-page first version is about 1,600 prod and 1,250 test LOC with no image change
  and one e2e test (#40 design rev 3); an earlier in-page draft sized for many pages came to about 2,900 and 3,600.
- What code-server would have given that this ADR does not: language intelligence, file search, rename and delete, a
  git UI, files over 512 KiB.

## Other alternatives considered
- **Monaco in the page**: no mobile support (its FAQ), about 743 KB gzip for the editor core plus required workers.
- **The archive API with a path pre-check**: racy, and the race's outcome is a root write (Context).
- **Paths as positional `Cmd` arguments**: no injection, but exec inspect shows them; stdin carries them instead.
- **Server actions for file operations**: one at a time per client, 1 MB cap.
- **mtime for conflicts**: whole seconds in both images; two writes in a second look equal.
- **A long-lived helper process per workspace**: fewer execs, but a resident process with its own protocol and
  lifecycle.
- **Holding a call's place until exec inspect says the process ended**, with a page queue and per-minute caps: sized
  for many pages; for one learner the compare-and-swap gives the same protection against a late rename.
- **A watcher or polling for change notification**: no `inotifywait` in the image; polling costs an exec record per
  call; the refresh triggers of item 7 replace both.
- **Removing a workspace's container at idle stop** to free exec records: changes every stop and start path for a
  cost a monthly check covers.

## Consequences
- No image change; existing workspaces need no re-create.
- Web gains CodeMirror packages (about 160 KB gzip core plus the languages, an upper bound), loaded on the practice
  step only.
- A terminal change to an open file is seen when the browser tab regains focus, after a check run or on "Обновить";
  before that a save into the stale buffer shows "Файл изменился в терминале", never a silent overwrite. A failed
  save waits for "Повторить" or the next edit. A save sends the whole file (at most 512 KiB) and costs four Docker
  calls; exec latency on the VPS is not measured.
- Residuals: the compare-and-swap window between the script's last hash check and the rename, including two such
  windows of a timed-out and a new write overlapping (the page's next refresh saves again unless the page was closed);
  a link swapped in between a check and an open inside one exec (uid 1000 only); a process that outlives its call's
  deadline is not counted by the per-workspace cap; a terminal change whose bytes equal one of the page's own
  failed saves is taken as the page's own text; a write killed by a container stop leaves one hidden temp file
  until the next save in that folder; a saved file's hard links are broken by the rename; a restart or reset that
  begins during a save is not refused.
- **dockerd exec records.** One record per file call, at most about 2.6 KB (scripts are capped at 2,048 B), kept
  until the container is removed (reset, delete) or dockerd restarts; idle stop does not free them. About 400-450
  file calls per working hour, about 1.1-1.2 MB; idle or hidden pages make none. Against the 512 MiB host headroom of
  `docs/deploy-vps.md` K4 that is about 440 working hours with no reset and no dockerd restart. Handled by an ops
  check in `docs/deploy-vps.md`: a baseline of dockerd's RSS (`ps -o rss= -C dockerd`, KiB) taken once after a Docker
  restart or host boot, at a quiet time (no build in the last hour), stored with `systemctl show docker -p
  ActiveEnterTimestamp`; monthly, both are read again at a quiet time; a new timestamp means a fresh baseline;
  otherwise Docker is restarted at a quiet time when RSS is 131072 KiB (128 MiB) above the baseline. A deploy does
  not reset the baseline, because it frees no exec records (it only stops workspaces, and recreates a container only
  when its image or spec changed) and its builds would inflate a reading taken right after it.
- **Before #40 builds**: #764 on `main` with the practice page `Status: ready` (ADR-0006), Stepan's acceptance of
  this ADR and of the two #764 "Proposed" items (given 2026-12-24), and the practice page regions in `apps/web`.
- **Checks #40 must pass before it merges**, each automated unless marked: confinement through links inside and
  outside the work folder and to the hidden checks; the compare-and-swap at each of its three refusal points,
  including a terminal change during the payload copy; size and binary refusal; mode kept and a new file readable by
  a slot uid; byte-exact round trip of BOM, CRLF and lone CR; the per-workspace cap, the one-write lane and the
  deadline; the page's own-text rule; one end-to-end path through the tree, the editor, autosave, "Обновить",
  "Новый файл" and "Терминал 2" without cross-talk. By hand, recorded as run or not run: a screen reader reads the
  editor's name and key hint; Safari and the Russian layout for the region keys from inside the editor; 375 and
  320 px.
