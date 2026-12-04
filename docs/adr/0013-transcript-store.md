# ADR-0013: Transcript store

- Status: Proposed (Stepan accepts it in the #38 A1 PR)
- Date: 2026-12-04
- Issue: #38 (store and delete); #327 (capture); #324 (reading)

## Context
The mentor (#37) and the transcript panel (#74) read how the learner drove the agent CLI in a workspace. The CLI
writes its sessions as JSONL files under `~/.claude/projects/` on the workspace volume (`HOME=/workspace/home`,
ADR-0002 item 4). That volume is removed by a reset (`DELETE W`, ADR-0010 item 3), while attempts outlive resets
(ADR-0007 item 5 as amended by #32), and the CLI deletes sessions older than its retention period. ADR-0007 item 7
stores a transcript as `attempts.transcript_path`, relative to a transcript store root it does not define, and item 6
needs a delete operation for account deletion (#78). Web has no Docker access and no volume
(`docs/architecture.md`); the workspace service is the only process that can read a workspace's files.

This ADR is shipped in three PRs. An item or residual marked "implemented by #327" (capture) or "implemented by
#324" (reading) describes a decision taken here whose code is not on main until that PR merges; the PR that ships it
removes its mark. A mark that names two PRs ("implemented by #327 and #165") waits for both: the first of them to
merge removes its own number, the second removes the mark.

## Decision
1. **Owner and place.** The workspace service owns the store: the compose named volume `transcripts`, mounted
   writable at `/transcripts` (`TRANSCRIPT_STORE_ROOT`) in the `workspace` service and in no other service
   (ADR-0002 item 1 as amended by #38). Directories are created `0700` and files `0600`, owned by the service's
   user (implemented by #327). Every store operation, after its route validated the request parameters and before
   any other file system call, checks that the root is a directory and answers `transcript-store-failed`
   otherwise, never "not found" or "nothing to delete".
2. **Layout and path.** `user-<userId>/attempt-<attemptId>/<sessionId>.jsonl`; the attempt directories and session
   files are written by captures (implemented by #327). The stored path (`attempts.transcript_path`, ADR-0007 item 7
   as amended by #38) is `user-<userId>/attempt-<attemptId>`, a directory; `userId` follows ADR-0010 item 3,
   `attemptId` is the attempt's lowercase UUID. Names starting with `.` in a user directory are staging (item 4,
   implemented by #327) and match no stored path.
3. **Capture** (implemented by #327; `POST W/transcripts/:attemptId?since=<instant>`). The service reads the archive
   of `/workspace/home/.claude/projects` from the workspace's container by Docker's `GET /archive`, after the
   label-checked inspect of the key, also from a stopped container, and keeps an entry when all hold: its name is
   `projects/<project>/<uuid>.jsonl`, it is a regular file, its owner uid is 1000, its mtime is at or after `since`
   (whole seconds). It keeps whole files and names each copy by its UUID only. It skips every other entry unread,
   which leaves out the CLI's credentials file, `history.jsonl`, `paste-cache/`, `file-history/`, each project's
   `memory/` and each session's `subagents/` and `tool-results/`. Bounds, per capture: 64 MiB per kept file,
   128 MiB kept in all, 20,000 entries and 1 GiB of entry sizes in the archive; past any of them the capture keeps
   nothing and answers `transcript-too-large`. The first capture of an attempt that kept a file is final: a later
   capture of that attempt answers `existing` with the same path and reads nothing from Docker. Whatever ends a
   capture, the archive response is destroyed, not left open.
4. **Atomic writes** (implemented by #327). A capture writes into `user-<userId>/.staging-<attemptId>-<random>/`,
   syncs every kept file and the staging directory, and renames it to `attempt-<attemptId>`, so the attempt
   directory is absent or complete. A capture removes its attempt's staging directories left by an earlier capture
   that the process did not finish, and removes its own on any failure.
5. **Secrets** (implemented by #327). The store is secret-bearing. Capture replaces occurrences of the configured
   agent API key (`WORKSPACE_AGENT_API_KEY`, ADR-0002 item 14) and of its JSON string form with
   `[redacted:agent-api-key]` by one rule: the bytes are scanned from the start; where either form begins, the longer
   form that matches there is replaced and the scan resumes after it; elsewhere the scan moves on one byte. The rule
   holds across chunk boundaries of the stream. Residual 1 lists what it does not catch.
6. **Delete** (`DELETE /v1/users/:userId/transcripts`, ADR-0010 item 15): removes the user's directory with
   everything in it, staging included, and answers 204 also when nothing existed, so a caller retries until 204.
7. **Concurrency.** Store operations of one user run one after another under a lock of the store, keyed by user id;
   no holder of that lock waits for the workspace lock of ADR-0010 item 8. A capture holds that lock and runs to its
   end when its caller goes away (implemented by #327).
8. **Logging.** A delete logs its outcome (the user directory removed or absent). A capture logs counts, sizes, its
   outcome, the workspace id and the attempt id (implemented by #327). No line holds a name or byte read from an
   archive, a store path or the key.
9. **Reading** (implemented by #324; `GET /v1/users/:userId/transcripts/<path>`). The obligation of ADR-0007 item 7
   (resolve `realpath(root + path)` and refuse anything outside the root) is met by #324. The path is a stored path,
   which answers the attempt's list of session files, or a stored path and one `<uuid>.jsonl` name, which answers
   that file's bytes. The reader refuses a path of any other shape before any file system call and answers a path of
   another user as not found; it refuses a symbolic link on any segment below the root and opens the file without
   following a link, refusing it unless it is the regular file it walked to.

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
1. (implemented by #327) Secrets other than the occurrences item 5 replaces stay: the learner's own secrets, the
   `/login` token if a tool printed it or if the learner hard-links the CLI's credentials file under a session name
   (it is then a regular uid-1000 file and is kept whole), other services' keys, the agent key encoded, partial,
   split by a line wrap or an escape sequence, truncated by the CLI's display, or overlapping an occurrence already
   replaced, a key configured before the current one, and a key whose text contains the marker.
2. (implemented by #327) `since` compares an mtime that uid 1000 can set, and the Docker VM's clock with web's.
3. (implemented by #327) A resumed session is copied whole into each attempt whose `since` it passes.
4. (implemented by #327) Sessions removed before a capture (a reset, the CLI's retention sweep, the learner) are not
   captured.
5. (implemented by #327) A session the CLI is still writing can be captured without its last lines.
6. (implemented by #327: nothing writes to the store before it) No quota and no retention: the store grows until an
   account is deleted, on the disk that holds the database.
7. (implemented by #327 and #165) Account deletion leaves a gap that this store does not close. A capture that
   obtains the workspace's archive creates the user's directory, also after that user's store delete: web sends it
   after an attempt's finish, it runs to its end when its caller goes away, and its caller retries. If such a
   capture lands after the last store delete of the account-deletion flow (#78), or if that flow stops after the
   database delete and before a store delete answered 204, the user's directory and any files the capture kept
   remain and no row names their user. Nothing in the store or in this ADR records
   that a delete is still owed; that record is #78's design.
8. (implemented by #327) A change of the CLI's file layout makes captures keep nothing, without an alert.
9. Readers: the service; every holder of the Docker socket; anyone with the Docker VM's volume directory or a copy;
   and web and every holder of the service secret through the read route (implemented by #324).
10. (implemented by #327) Staging left by a killed service holds redacted bytes until that attempt's next capture or
    the user's delete.
11. (implemented by #327) The learner can replace `~/.claude` or `~/.claude/projects` with a symbolic link; Docker
    follows it inside the container while it builds the archive as root, so the archive can hold another tree of the
    container. The uid rule of item 3 still drops every entry not owned by uid 1000.
12. (implemented by #327) A container re-created (a recreate keeps the volume) between the capture's label-checked
    inspect and its archive read answers 404 for the old container id; the capture then answers `no-sessions`
    without inspecting again, so a workspace that holds sessions is recorded as having none.
