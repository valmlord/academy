# ADR-0013: Transcript store

- Status: Proposed (Stepan accepts it in the #38 A1 PR)
- Date: 2026-12-04
- Issue: #38 (store and delete); #327 (capture); #324 (reading); #466 (a stopped reader during a shutdown)

## Context
The mentor (#37) and the transcript panel (#74) read how the learner drove the agent CLI in a workspace. The CLI
writes its sessions as JSONL files under `~/.claude/projects/` on the workspace volume (`HOME=/workspace/home`,
ADR-0002 item 4). That volume is removed by a reset (`DELETE W`, ADR-0010 item 3), while attempts outlive resets
(ADR-0007 item 5 as amended by #32), and the CLI deletes sessions older than its retention period. ADR-0007 item 7
stores a transcript as `attempts.transcript_path`, relative to a transcript store root it does not define, and item 6
needs a delete operation for account deletion (#78). Web has no Docker access and no volume
(`docs/architecture.md`); the workspace service is the only process that can read a workspace's files.

This ADR is shipped in several PRs. An item or residual marked "implemented by #<n>" describes a decision taken here
whose code is not on main until the PR of #<n> merges; that PR removes its mark. A mark that names two issues waits
for both: the first of them to merge removes its own number, the second removes the mark. The store and its delete
shipped with #38; the capture (#327) shipped as its archive read and redactor (#366), the capture itself (#438, for
#367), its route (#432) and web's call after an attempt's finish (#344); reading shipped with #324.

## Decision
1. **Owner and place.** The workspace service owns the store: the compose named volume `transcripts`, mounted
   writable at `/transcripts` (`TRANSCRIPT_STORE_ROOT`) in the `workspace` service and in no other service
   (ADR-0002 item 1 as amended by #38). Directories are created `0700` and files `0600`, owned by the service's
   user. Every store operation, after its route validated the request parameters and before
   any other file system call, checks that the root is a directory and answers `transcript-store-failed`
   otherwise, never "not found" or "nothing to delete".
2. **Layout and path.** `user-<userId>/attempt-<attemptId>/<sessionId>.jsonl`; the attempt directories and session
   files are written by captures. The stored path (`attempts.transcript_path`, ADR-0007 item 7
   as amended by #38) is `user-<userId>/attempt-<attemptId>`, a directory; `userId` follows ADR-0010 item 3,
   `attemptId` is the attempt's lowercase UUID. Names starting with `.` in a user directory are staging (item 4) and
   match no stored path.
3. **Capture** (`POST W/transcripts/:attemptId?since=<instant>`; the route checks the key, then `attemptId`, the
   attempt's lowercase UUID, then `since`, an ISO 8601 UTC instant that is a real date and time, before any store
   call). The service reads the archive of `/workspace/home/.claude/projects` from the workspace's container by
   Docker's `GET /archive`, after the label-checked inspect of the key, also from a stopped container, and keeps
   an entry when all hold: its name is `projects/<project>/<uuid>.jsonl`, it is a regular file, its owner uid is
   1000, its mtime is at or after `since` (whole seconds), and no entry kept earlier in this capture had the same
   `<uuid>`. Docker's archive can carry a hard link as a regular file with the linked file's owner and bytes, so
   a link the learner makes there to another file of uid 1000 can be kept (residual 1). It keeps whole files and
   names each copy by its UUID only. It writes no other entry: it reads past their bytes, which leaves out the
   CLI's credentials file, `history.jsonl`, `paste-cache/`, `file-history/`, each project's `memory/` and each
   session's `subagents/` and `tool-results/`. Bounds, per capture: 64 MiB per kept file, 128 MiB kept in all
   (both counted on the entry sizes and again on the bytes written after redaction), 20,000 entries and 1 GiB of
   entry sizes in the archive; past any of them the capture keeps nothing and answers `transcript-too-large`. The
   first capture of an attempt that kept a file is final: a later capture of that attempt answers `existing` with
   the same path and reads nothing from Docker. Whatever ends a capture, the archive response is destroyed, not
   left open.
4. **Atomic writes.** A capture writes into `user-<userId>/.staging-<attemptId>-<random>/`, syncs every kept file
   and the staging directory, renames it to `attempt-<attemptId>`, then syncs the user directory and the store
   root, so the attempt directory is absent or complete. A capture removes its attempt's staging directories left
   by an earlier capture that the process did not finish, and tries to remove its own on any failure (a removal
   that fails is logged, item 8). A sync that fails after the rename answers `transcript-store-failed` and leaves
   the complete attempt in place, so a retry answers `existing` (residual 13).
5. **Secrets.** The store is secret-bearing. Capture replaces occurrences of the configured
   agent API key (`WORKSPACE_AGENT_API_KEY`, ADR-0002 item 14) and of its JSON string form with
   `[redacted:agent-api-key]` by one rule: the bytes are scanned from the start; where either form begins, the longer
   form that matches there is replaced and the scan resumes after it; elsewhere the scan moves on one byte. The rule
   holds across the chunk boundaries of one session file; each kept file is scanned on its own, so no occurrence
   spans two files. Residual 1 lists what it does not catch.
6. **Delete** (`DELETE /v1/users/:userId/transcripts`, ADR-0010 item 15): removes the user's directory with
   everything in it, staging included, and answers 204 also when nothing existed, so a caller retries until 204.
7. **Concurrency.** The delete and the captures of one user run one after another under a lock of the store, keyed
   by user id; a read takes no lock (item 9); no holder of that lock waits for the workspace lock of ADR-0010 item 8.
   A capture holds that lock and runs to its end when its caller goes away.
   A capture also takes its workspace's capture helper lock (item 10): from its label-checked inspect until Docker
   has begun to send the archive, and again while it removes the helper. It reads the archive outside that lock,
   and Docker then holds the helper's own lock, not the workspace container's, so no Docker call on the workspace's
   container waits for a capture's read. The capture's label-checked inspect of that container still takes the
   container's lock briefly and can wait behind a call that holds it, such as a stop with its 10 s grace, as before
   #462; in the helper lock it can wait for another holder's Docker calls (item 10). (Proposed, #462.)
8. **Logging.** A delete logs its outcome (the user directory removed or absent). A capture that answers 200 logs
   its outcome with its counts, the bytes it wrote, the workspace id and the attempt id. A capture that fails
   while it reads the archive, for a reason other than a bound or a store call, logs a warning with the workspace
   id, the attempt id and an error code or the error's kind; so does a capture that cannot remove its staging. No
   line the store's operations write holds a name or byte read from an archive, a store path or the key. Fastify's
   own request lines hold the URL of the request at `info`, and a read's URL is a store path, so the read route logs
   at `warn`: a `GET` that reaches it leaves no line with its URL. Such a read writes a line only when it fails with
   a 500, or when a read error of its body can no longer be answered (ADR-0010 item 6). A request for such a URL that
   does not reach the route is still logged with it at `info`: another method, `HEAD` included, or a URL the router
   refuses (a bad escape, a user id over 100 characters). For the URL of a stored file that line holds the user id
   and the UUIDs of the attempt and the session, and no byte of the file. Web, the route's one client, is to send
   only `GET` (#37).
9. **Reading** (`GET /v1/users/:userId/transcripts/<path>`, ADR-0010 item 15). This route meets the obligation of
   ADR-0007 item 7 (resolve `realpath(root + path)` and refuse anything outside the root). The path is a stored path,
   which answers the attempt's list of session files, or a stored path and one `<uuid>.jsonl` name, which answers that
   file's bytes. The reader refuses a path of any other shape before any file system call and answers a path of another
   user as not found. A symbolic link it meets on a segment below the root is not read through. The request answers not
   found when a name is missing behind the link (a dangling link, a directory without the rest of the path), and
   `transcript-store-failed` otherwise: a link to a place below the root, to a place that is not, to a file where the
   path needs a directory, or in a loop. A link among an attempt's entries is left out of the list. The file is opened
   without following a link in its last segment and refused unless it is the regular file the reader walked to. Until
   the body starts, a path that does not exist is the only file system failure that answers not found, and only when
   the root, checked again, is there (item 1). A read takes no lock: during a delete of the user it can list fewer files
   than the attempt had, or none, or answer not found, and a file it opened before the delete is sent to its end, also
   after the delete answered 204. The service sets no timeout on a read: a client that stops reading can keep the file
   open, memory of the service in use and a shutdown of the service waiting until it disconnects or the process is
   killed. A shutdown sets no bound of its own on such a client (#466): a bound would have to tell it from a client that
   reads slowly and from a request whose handler still works, and the container's stop timeout ends it in any case.
   After the last byte of a body a shutdown also waits, again without a bound of its own, until the client has closed
   its side of the connection or, if the client sends nothing more on it, Node's keep-alive timeout closes the
   connection, because what the client has not received is lost when the container stops. A client that asked for
   `Connection: close`, or whose body was already handed to the system when the shutdown began, gets no such wait and
   can lose the end of the body. The reader's checks are separate calls on path names, so whoever can write in the store
   could swap a directory between them; that is the service, which changes a stored attempt only by renaming it into
   place and by deleting it, and the holders of the Docker socket or the volume (residual 9), who can read the store
   without this route.

10. **Capture helper.** A capture reads the archive of item 3 from a helper container,
    `wks-<instance>-<id>-capture`, instead of from the workspace's container. The helper is created from the
    workspace container's image Id and never started by the service: `Entrypoint` empty, `Cmd` `true`, user
    `1000:1000`, no environment of the service's own, networking disabled, the workspace's CPU, memory, swap and
    process limits and OOM score, a read-only root file system, no capability, `no-new-privileges`, and the
    workspace volume mounted read-only at `/workspace` with no copy. It carries the labels `managed`, `schema`,
    `instance`, `role=capture` and `id`. Because the archive comes from the same image and the same volume, item 3's
    rules see the same entries (measured: every header identical; links into `/proc`, `/sys`, `/dev`, `/etc`, `/tmp`
    and back into the volume answered alike) and residual 11 applies unchanged. Residual 12 no longer applies: the
    helper mounts the volume by name, and nothing of the service can remove it between its create and the start of
    its read.
    One lock per helper name orders every create and removal of a helper by this process. A capture holds it from
    its label-checked inspect until Docker has begun to send the archive, and again while it removes the helper;
    `DELETE W` holds it from its first inspect until its volume is removed (ADR-0010 item 14, Lock protocol (c), as
    amended by #462); reconcile holds it while it removes a helper. Its holders make only Docker calls and wait for
    no other lock. So a capture that takes the lock after a `DELETE W` of its workspace finds neither object and
    answers 404 `workspace-not-found`, as after a reset before #462. A `DELETE W` that finds the helper's archive
    streaming waits until that read has ended, because Docker answers its inspect of the helper only then, and
    removes nothing before; a read that stalls 30 s makes that inspect answer 503 and the reset removes nothing.
    Reconcile's inspect of a helper, made outside the lock, waits for the read the same way; when that inspect
    answered before the read began, reconcile's forced removal is sent during the read and waits inside the lock
    until the read has ended, so a `DELETE W` then waits in the lock instead. If that removal fails after 30 s
    without a byte, Docker may still perform it when the read ends, and a `DELETE W` that meets it then can answer
    an error after it removed the container; web's retry completes the reset. No removal cuts a read.
    Every removal of a helper is forced and also removes the anonymous volumes Docker made for the image's `VOLUME`
    paths (Docker's `v`), never a named volume: without it an image with a `VOLUME` would leave one set per capture.
    A capture removes its helper, or tries to, before it answers when Docker sent the whole archive or none of it
    (the read answered 404 or its request failed). When the capture ends the read earlier (a bound refuses it, a
    store call fails, the stream breaks), it answers without waiting, and the removal goes on: Docker answers it only
    when it has stopped sending (ADR-0010 item 8 as amended by #462: up to 19.0 s measured), and the next capture,
    the `DELETE W` and reconcile's removal of that workspace's helper wait for it. A helper left behind (a removal
    that failed, a killed service) is removed by the next capture or `DELETE W` of its workspace after a label check
    of a fresh inspect, or by reconcile, running or not, unless its pass could not read the course root. The label
    schema stays 1; a service before #462 parses a helper as invalid and removes it when it is not running. In the two
    runs measured, Docker finished a removal whose client had exited.
    Known limit, accepted: a shutdown waits for work that still talks to Docker (the header of the service's
    main.ts, #466), so a helper removal still running in the background at SIGTERM or a capture queued in the helper
    lock behind it can keep the process past Docker's 10 s stop timeout; SIGKILL then ends it with exit 137 instead
    of 0. A reconcile pass no longer does (#481): the shutdown cuts its inspect or removal in flight, and a removal it
    still has queued in the helper lock is not sent. Like a removal that failed after 30 s, a cut one may still be
    performed by Docker when the read ends. The queued capture is lost, as before #462, when its inspect
    of the container waited for the same release of the container's lock. A capture that reads to the end also
    spends the helper's inspect, create and removal inside the shutdown's wait (the create and removal under 0.7 s
    measured; the inspect, of a name that usually does not exist, not measured), so one that ends within that much
    of the kill is lost where it was answered before. No other request is lost, and a helper left behind is
    collected as above.
    Cost per capture: a create (0.02-0.7 s measured) and a removal.

## Alternatives considered
- Web owns the store: web has no Docker access, so the bytes travel through the service anyway, and the store gets
  two writers.
- The store on the workspace volume: a reset removes it while the attempt stays.
- Copying `~/.claude` wholesale or with `subagents/` and `tool-results/`: it copies the `/login` token
  (ADR-0002 item 10) and the parts most likely to hold secrets and the most bytes.
- Truncating past a bound: a reader of a partial transcript takes missing work for absent work; a refusal shows as
  "no transcript", which the UI already handles.
- A later capture replacing an earlier one: needs a window in which readers see no directory.
- A flat `attempt-<id>` layout: account deletion would need every path collected before the user's rows go, and a
  capture whose path web never stored would have no owner.
- A startup check of the root: a root lost after startup is still only seen per call.

## Consequences
- The workspace service has durable state: this store (ADR-0010 Context and Consequences as amended by #38).
- The store volume is not in a backup of the database volume (#313); restoring one without the other leaves paths
  without directories or directories without rows.
- Rollback: the volume `transcripts` stays as an orphan of the compose project, removed by hand.

## Residual risks
1. Secrets other than the occurrences item 5 replaces stay: the learner's own secrets, the `/login` token if a tool
   printed it or if the learner hard-links the CLI's credentials file under a session name (it is then a regular
   uid-1000 file and is kept whole), other services' keys, the agent key encoded, partial, split by a line wrap or
   an escape sequence, truncated by the CLI's display, or overlapping an occurrence already replaced, a key
   configured before the current one, and a key that re-forms from the marker's bytes: one found inside
   `[redacted:agent-api-key]`, or one holding `[` or `]` that meets a marker's edge.
2. `since` compares an mtime that uid 1000 can set, and the Docker VM's clock with the database server's: web sends
   the `started_at` of an earlier attempt of the lesson, which the database set, or 1970-01-01T00:00:00Z when there is
   none.
3. A resumed session is copied whole into each attempt whose `since` it passes.
4. Sessions removed before a capture (a reset, the CLI's retention sweep, the learner) are not
   captured.
5. A session the CLI is still writing can be captured without its last lines.
6. No quota and no retention: the store grows until an account is deleted, on the disk that holds the database.
   There is no free-space floor: a check before the write would be advisory while captures of different users run
   in parallel under their own user locks, a capture that meets ENOSPC tries to remove what it staged (item 4), and
   one capture writes at most 128 MiB of session files (item 3).
7. Account deletion leaves a gap that this store does not close. A capture that obtains the workspace's archive
   creates the user's directory, also after that user's store delete: web sends it after an attempt's finish, it runs
   to its end when its caller goes away, and web sends a second one after a 5xx or when the first request ended
   without a complete answer (ADR-0007 item 7 says exactly when). If such a capture lands after the last store delete
   of the account-deletion flow (#78), or if that flow stops after the database delete and before a store delete
   answered 204, the user's directory and any files the capture kept remain and no row names their user. Nothing in
   the store or in this ADR records that a delete is still owed; that record is #78's design. Web must send no
   capture, neither the first nor the second, for a user whose account deletion has started. No such start is recorded
   yet, so web makes no such check; it is #78's, and its place is where web sends captures
   (apps/web/lib/check-run/transcript-capture.ts).
   Amended by #223: the account-deletion flow (ADR-0008 item 12 as amended by #223) deletes the store before and
   after the database delete and records no deletion start, so the gap above stays as stated.
   Amended by #78 (accepted by Stepan on 2026-12-23 in the #749 PR): web records the start of an account deletion
   (ADR-0007 item 6 as amended by #78) before it removes any file, and sends no capture try, the first or the second,
   while that record exists or cannot be read. Web drops a deleted user's record only after a store delete for that
   user answered 204 at least 180 s after the record's `started_at`, and tries that delete at its start and 5 minutes
   after the end of each pass until then. A try whose check ran before the record existed has reached the store's
   user lock by then, and so runs before that delete, unless its request took longer than web's 120 s bound to reach
   the service; such a late capture can still leave files that no row names. That is the gap of this residual that stays;
   ADR-0008 item 12 as amended by #78 lists the other gaps of the account deletion.
8. A change of the CLI's file layout makes captures keep nothing, without an alert.
9. Readers: the service; every holder of the Docker socket; anyone with the Docker VM's volume directory or a copy;
   and web and every holder of the service secret through the read route.
10. Staging left by a killed service holds redacted bytes until that attempt's next capture or
    the user's delete.
11. The learner can replace `~/.claude` or `~/.claude/projects` with a symbolic link. For `~/.claude/projects`
    Docker sends the link alone, one symbolic-link entry, which the name rule skips (measured on Docker Desktop
    29.9.2; pinned by I-tr-symlinked-projects). A link at `~/.claude` is a parent of the archived path, and Docker
    follows it as root. By the link's target (measured on Docker Desktop 29.9.2, a running and a stopped container):
    - a directory holding `projects`: Docker sends that tree with its owners, and the capture applies item 3 to it;
    - a directory without `projects`, or a dangling link: Docker answers 404 and the capture answers `no-sessions`;
    - a file: Docker answers 500 (not a directory) and the capture answers 502 `docker-error`, with nothing staged
      and no Docker text in the answer or the log.
    The name, type and uid rules of item 3 keep only regular files owned by uid 1000 under a session file's name, so
    such a tree yields at most files owned by the learner's uid.
12. A container re-created (a recreate keeps the volume) between the capture's label-checked
    inspect and its archive read answers 404 for the old container id; the capture then answers `no-sessions`
    without inspecting again, so a workspace that holds sessions is recorded as having none.
13. Kept files are synced through a read-only reopen after their write handle closed, which may not report a
    write-back error from before the reopen (unmeasured), so a crash after `captured` can leave a short file. After
    a sync that fails behind the rename (item 4), the attempt's directory entry is not proven durable, and a retry
    answering `existing` does not prove it either.
14. An archive that Docker ends without an error on an entry boundary, short of the whole tree, is read as
    complete: the capture keeps what it got, and that capture is final (item 3).
15. Redaction can make a session file larger: the marker is 24 bytes and the shortest agent key the service accepts is
    16 (ADR-0002 item 14), so a file's output is at most 1.5 times its input. A capture redacts one chunk, then
    refuses or writes that chunk's output, so the output bounds of item 3 limit what is written, not what redacting a
    chunk allocates. Peak resident memory, measured for #439 on session files that repeat a 16-byte key, read in
    64 KiB chunks, grew for one capture by 15-17 MiB on macOS (4 runs) and by 11-12 MiB in a linux/arm64 container
    limited to 384 MiB (4 runs), and for four at once in that container by 30-43 MiB (3 runs). The container runs were
    noisy: read them as an order of magnitude. Captures of different users run in parallel and the service does not
    limit how many, so their memory adds up against its limit (384 MiB on the VPS, `compose.vps.yaml`), with or
    without a key. Not measured: the VPS itself, and the chunk sizes of a real Docker archive.
