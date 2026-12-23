# ADR-0002: Workspaces: local Docker, one container per lesson

- Status: Proposed (refined by #31; becomes Accepted when Stepan accepts it in the PR); amended by #115 (Proposed), #240 (Proposed), #199 (Proposed), #92 (Proposed), #88 (Proposed), #273 (Proposed), #293 (Proposed), #320 (Proposed), #284 (Proposed), #332 (Proposed), #38 (Proposed), #330 (Proposed), #37 (Proposed), #39 (Proposed)
- Date: 2026-10-27, refined 2026-11-03
- Issue: (bootstrap), refined by #31

## Context
Learning happens entirely through the web. The course is about working with agents, so practice
needs a real environment: shell, git, an agent CLI, a repository. There is one user, and the
platform runs locally. The internet connection may be unstable.

## Decision
- The whole platform runs via `docker compose` on the learner's computer.
- `services/workspace` manages the containers through the Docker Engine API (dockerode). Only it
  has access to `docker.sock`.
- One container per (learner, lesson) pair. Files live in a named volume and survive a restart.
- Limits: CPU, memory, pids; non-root; no `--privileged`; no docker socket inside; outbound network allowed (the
  agent needs the model API); no access to the platform's internal services by any container address or the
  bridge gateway (db in the default stack and the workspace service; proved by the probe in item 6); web and a
  published db are reachable only as the accepted residuals of item 6, which last until the workspace egress
  filter ships (#88), and after it for every workspace created before it unless #88 re-creates existing ones.
- Terminal: `docker exec` with a TTY over WebSocket.
- Checks run in the container; `checks/` is mounted read-only only into the grader process
  for the duration of the check. hidden-task runs in a separate copy of the workspace.
- The `WorkspaceRuntime` layer (an interface) separates the logic from Docker, so that later it is
  possible to move to a VPS or cloud sandboxes (E2B, Daytona) by replacing the adapter.

## Refinements (#31)
The numbered items are what the code, compose files and comments cite as "ADR-0002 item <n>".

1. **Service.** Compose service `workspace` (`services/workspace/Dockerfile`, image
   `academy-workspace-service:${WORKSPACE_SERVICE_IMAGE_TAG:-local}`), with the Docker socket bind-mounted
   (`/var/run/docker.sock`), `course/` read-only at `/course`, running as root with `cap_drop: [ALL]`,
   `no-new-privileges:true` and a read-only root filesystem, `init: true`, `restart: unless-stopped`, on the
   `workspace-api` network only, no published port. No socket proxy (Stepan, 2026-11-02). The socket is root on
   the Docker VM: whoever controls the service controls every container and volume on that daemon, the owner's
   `academy_db-data` included. Root without capabilities can use the socket (probe P7, an authorized `GET` of a
   missing workspace from inside the service container, which must answer 404, not 503):
   - Mac (Docker Desktop 29.9.2, isolated recipe): `P7 status=404 code=workspace-not-found`; with the socket
     mount removed, `P7 status=503 code=docker-unavailable`.
   - CI (Ubuntu 24.04.5 LTS, e2e step "workspace service reaches Docker"): `P7 status=404 code=workspace-not-found`.
2. **Auth.** `Authorization: Bearer <WORKSPACE_SERVICE_SECRET>` on every route except `GET /healthz`; the secret
   has at least 32 characters; the header value and the secret are both hashed with SHA-256 and compared with
   `timingSafeEqual`. The service port is never published; only web shares a network with it.
3. **Identity.** Workspace id = the first 20 hex digits of SHA-256 over instance, user id, course id and lesson id
   joined with NUL. Names: container `wks-<instance>-<id>`, volume `wks-<instance>-<id>-files`, network
   `wks-<instance>-net`. Eight labels (`academy.workspace.managed`, `.schema`, `.instance`, `.role`, `.id`,
   `.user`, `.course`, `.lesson`; the last four not on the network), immutable after create. Every list filters
   `managed=true` and this instance. One service process per instance (`WORKSPACE_INSTANCE`, compose sets
   `local`). The per-key lock key is the container name. Names are never trusted: every destructive call checks
   the labels of a fresh inspect first.
4. **Files.** The volume is mounted at `/workspace`: `/workspace` root-owned `0755`, `/workspace/.starter-complete`
   root `0444` (the last tar entry, so its presence means the copy finished), `/workspace/home` (`HOME`) and
   `/workspace/home/work` (the starter, the working directory) owned by `1000:1000`. The starter is copied by the
   Engine API's `PUT /archive` from a tar built in memory (at most 8 MiB and 2,000 entries). Refusals are by
   effect, not by name: a starter path segment whose folded name (NFKC, default-ignorable code points removed,
   lower case) is `checks` is refused first, which does not depend on the filesystem; then a directory with the
   `(dev, ino)` of the lesson's `checks/`; then symlinks anywhere below the course root, hard links (`nlink > 1`),
   any entry with the identity of a grader file, special files, and a file that changed between the walk and the
   read. Probe P8 (`lstat` of `checks`, `Checks` and the KELVIN SIGN spelling on the read-only bind mount of
   `course/`, inside a container):
   - Mac (Docker Desktop 29.9.2): `P8 outcome=same os=Docker Desktop`
   - CI (`db` job): `P8 outcome=enoent os=Ubuntu 24.04.5 LTS`

   Neither outcome is `distinct` or `mixed`, so the identity line and the grader identity set also hold on both
   bind mounts; the folded-name line refuses the variants before any lookup either way.
5. **Limits and hardening.** CPU `WORKSPACE_CPU_LIMIT=2`, memory `WORKSPACE_MEMORY_LIMIT=2g` with swap equal to
   memory, `WORKSPACE_PIDS_LIMIT=512`, `OomScoreAdj` 500 (the kernel picks a workspace before Postgres when the VM
   runs out of memory), user `1000:1000`, `CapDrop: ALL`, `no-new-privileges:true`, read-only root filesystem,
   `/tmp` a 256 MiB tmpfs (`rw,nosuid,nodev,exec`), `Init: true`, `Cmd` `sleep infinity`, restart policy `no`,
   `StopTimeout` 10 s, `Env` exactly `HOME=/workspace/home`, one network, one volume mount. The create body is an
   exact allowlist of keys; adding a key is a reviewed change. The spec, the hardening and the limits apply when a
   container is created: an existing container whose labels match the key (a stopped one, or one never started) is
   started as it is, so it keeps the image, HostConfig and network it was created with until `DELETE`. A later change
   that must reach existing workspaces (a tighter spec, new limits, the egress filter of #88) therefore re-creates
   them, either by bumping the label schema or a spec-version label, or by comparing the HostConfig before a start
   and re-creating on a difference; neither exists in #31 and both are follow-up work. Residual: named volumes have
   no disk quota, so a workspace can fill the Docker VM disk that also holds `academy_db-data`.
6. **Network.** Three zones: `default` (`academy_default`: db, web); `workspace-api` (`academy_workspace-api`,
   `internal: true`: web and the workspace service); `wks-<instance>-net` (created by the service, not internal:
   workspace containers only). Docker isolates different user-defined bridges from each other, and workspaces are
   on no compose network. db is not published on the host by default; `compose.db-port.yaml` adds
   `127.0.0.1:${DB_PORT:-5432}:5432` as an opt-in, selected per shell with
   `export COMPOSE_FILE=docker-compose.yml:compose.db-port.yaml`. The network probe
   (`services/workspace/test/network/probe-isolation.sh`) results, including the observed W1, W2a/W2b and D2
   (published) values, as printed:

   Mac (Docker Desktop 29.9.2, isolated recipe, project `academy-t31`; web published as `127.0.0.1:53080`, web on
   `default` at 172.20.0.3 and on `workspace-api` at 172.19.0.3). Run `--rows c2`, with `compose.db-port.yaml`:
   ```
   NP platform Docker Desktop
   NP setup workspace wks-t31-0946a65f3f63d4462294
   NP setup gateway 172.21.0.1 host.docker.internal=192.168.65.254
   NP C1 OK 172.21.0.3:8080 REACHABLE
   NP C2 OK host.docker.internal:55432 REACHABLE
   NP result OK
   ```
   Run `--rows all`, default stack (db unpublished):
   ```
   NP platform Docker Desktop
   NP setup workspace wks-t31-0946a65f3f63d4462294
   NP setup gateway 172.21.0.1 host.docker.internal=192.168.65.254
   NP C1 OK 172.21.0.3:8080 REACHABLE
   NP setup db published=none
   NP D1 OK host.docker.internal:55432 UNREACHABLE (ECONNREFUSED)
   NP D1 OK 192.168.65.254:55432 UNREACHABLE (ECONNREFUSED)
   NP D2 OK 172.20.0.2:5432 UNREACHABLE (TIMEOUT)
   NP D3 OK 172.21.0.1:55432 UNREACHABLE (ECONNREFUSED)
   NP S1 OK 172.19.0.2:4100 UNREACHABLE (TIMEOUT)
   NP S2 OK 172.21.0.1:4100 UNREACHABLE (ECONNREFUSED)
   NP S3 OK host.docker.internal:4100 UNREACHABLE (ECONNREFUSED)
   NP S4 OK 192.168.65.254:4100 UNREACHABLE (ECONNREFUSED)
   NP W1 OK (observed REACHABLE: accepted residual, ADR-0002 item 6) 172.20.0.3:3000
   NP W1 OK (observed UNREACHABLE) 172.19.0.3:3000 UNREACHABLE (TIMEOUT)
   NP W2a OK (observed REACHABLE: accepted residual, ADR-0002 item 6) host.docker.internal:53080
   NP W2b OK (observed REACHABLE: accepted residual, ADR-0002 item 6) 192.168.65.254:53080
   NP W2c OK 172.21.0.1:53080 UNREACHABLE (ECONNREFUSED)
   NP E1 OK api.anthropic.com REACHABLE (status 404)
   NP A1 OK web -> workspace:4100/healthz 200
   NP result OK
   ```
   D2 with db published was not probed on the Mac.

   CI (GitHub Actions `ubuntu-24.04`, e2e job "workspace network isolation", project `academy`, run with
   `COMPOSE_FILE=docker-compose.yml:compose.db-port.yaml`, so db is published on `127.0.0.1:5432`; draft PR #91,
   run 41677046685):
   ```
   NP platform Ubuntu 24.04.5 LTS
   NP setup workspace wks-local-c242617cf8cf92d6fd3e
   NP setup gateway 172.20.0.1 host.docker.internal=UNRESOLVED
   NP C1 OK 172.20.0.3:8080 REACHABLE
   NP setup db published=5432
   NP D1 OK host.docker.internal:5432 UNRESOLVED
   NP D1 SKIP (unresolved)
   NP D2 OK (observed UNREACHABLE) 172.19.0.2:5432 UNREACHABLE (TIMEOUT)
   NP D3 OK 172.20.0.1:5432 UNREACHABLE (ECONNREFUSED)
   NP S1 OK 172.18.0.2:4100 UNREACHABLE (TIMEOUT)
   NP S2 OK 172.20.0.1:4100 UNREACHABLE (ECONNREFUSED)
   NP S3 OK host.docker.internal:4100 UNRESOLVED
   NP S4 SKIP (unresolved)
   NP W1 OK (observed UNREACHABLE) 172.18.0.3:3000 UNREACHABLE (TIMEOUT)
   NP W1 OK (observed UNREACHABLE) 172.19.0.3:3000 UNREACHABLE (TIMEOUT)
   NP W2a OK host.docker.internal:3080 UNRESOLVED
   NP W2b OK UNRESOLVED:3080 UNRESOLVED
   NP W2c OK 172.20.0.1:3080 UNREACHABLE (ECONNREFUSED)
   NP E1 OK api.anthropic.com REACHABLE (status 404)
   NP A1 OK web -> workspace:4100/healthz 200
   NP result OK
   ```

   > **Residual: workspace egress (accepted by Stepan, 2026-11-02, Q-W1 option (a); follow-up #88, egress filter
   > for workspace networks).** Workspace containers have unrestricted outbound network. Until the egress filter
   > ships, and after it for every workspace created before it unless #88 re-creates it (item 5):
   > 1. **Mac loopback.** On Docker Desktop, `host.docker.internal` (and its IP) forwards to every listener on the
   >    Mac's `127.0.0.1`. Every workspace reaches web on `WEB_PORT` (3080), `pnpm dev` on 3000, any other local
   >    server, and the db port whenever `compose.db-port.yaml` is in use. On Linux a `127.0.0.1` publish is not
   >    reachable from a bridge (probe rows D3 and W2c on CI: the gateway path; `host.docker.internal` does not
   >    resolve there, so D1/W2a/W2b prove nothing on Linux).
   > 2. **The db override reopens the superuser.** While `compose.db-port.yaml` is in use on a platform where item 1
   >    or 5 holds (Docker Desktop; neither was observed on Linux CI), every workspace connects to Postgres as
   >    `academy`, a superuser, with the documented default password `academy` (unless the owner changed it before the
   >    volume was first created): read and write every table, including `sessions` (a valid session token signs in as
   >    the owner) and password hashes, and run shell commands as the `postgres` user in the db container through
   >    `COPY ... TO PROGRAM`; from there the db container reaches web on `default`. The override stays active
   >    wherever `COMPOSE_FILE` is set: an open terminal, a shell profile, or a line in the owner's `.env` (the
   >    repository checks only `.env.example`). `pnpm dev`, the main reason to use the override, is also when
   >    workspaces run. Mitigation, not enforced: the README tells to stop workspaces first and to
   >    `unset COMPOSE_FILE` afterwards; the override file's header says the same.
   > 3. **Web is reachable and sits next to the socket holder.** Where item 1 or 5 holds (Docker Desktop; neither was
   >    observed on Linux CI), a workspace reaches every web route: public pages, the sign-in endpoint (rate-limited;
   >    whether workspace requests share the browser's rate-limit bucket is unverified, so a workspace hammering
   >    sign-in may lock the owner out for the window), and every authenticated route with a stolen session. Web is
   >    the only container on `workspace-api` besides the workspace service, which holds the Docker socket (root on
   >    the Docker VM: every workspace, the owner's `academy_db-data`); from #32 web also holds
   >    `WORKSPACE_SERVICE_SECRET`. Code execution in web is therefore one hop from the socket.
   > 4. **LAN.** Listeners on the Mac's LAN addresses (anything bound to `0.0.0.0`) and other LAN hosts (router
   >    admin pages, NAS, printers) are reachable. Not probed.
   > 5. **Published ports by container IP; what is not reachable.** On Docker Desktop (observed on 29.9.2), a port
   >    that a container on another bridge publishes on the host, even on `127.0.0.1` only, is reachable from
   >    workspace containers by that container's IP: web's 3000 always (probe row W1, web on `default`), db's 5432
   >    while `compose.db-port.yaml` is in use (inferred from web, not probed on the Mac). On Linux (CI, Ubuntu
   >    24.04.5 LTS) both were observed unreachable, db published (probe rows W1, D2 above). The residual lasts until
   >    the egress filter ships (#88) on every platform where it is observed, and for a workspace created before #88
   >    until that workspace is re-created (item 5). Not reachable (probe NP, Mac and CI):
   >    Postgres in the default stack by every path, the workspace service by every path, unpublished ports of other
   >    containers, the bridge gateway on the db, service and web ports, other workspace instances' networks.
7. **Lifecycle.** `ensure` is idempotent and converges from every crash point (nothing, volume only, a
   never-started container with or without the starter marker, a stopped or running container). Idle stop after
   `ENVIRONMENT_IDLE_STOP_MINUTES` (30) without activity, with a warning `ENVIRONMENT_IDLE_WARNING_MINUTES` (5)
   before; the sweep runs every 30 s. Restart policy `no`: only the service starts workspaces.
8. **Reconcile and GC.** At startup and every 5 minutes. Never stops or removes a running container on derived
   state (a lesson that left the course is adopted into idle tracking, so idle stop ends it); never removes a
   volume; removes nothing in a pass when the course is unreadable; keeps containers of another label schema,
   running or not. The GC primitives act on `managed=true` + this instance + the state from a fresh inspect by
   Id, so damaged (`invalid`) workspaces of this instance are cleaned up (a running one stopped gracefully, a
   stopped one removed without `force` and without its volume), while a foreign object is never touched.
9. **`WorkspaceRuntime` at the lifecycle level**: `ensureRunning`, `stop`, `remove`, `inspect`, `listManaged`,
   `listManagedVolumes`, and the GC primitives `stopContainer` / `removeContainer` by Id. `DockerRuntime` is the
   one adapter.
10. **Image contract** (#33, `images/workspace`). Every lesson names `academy-workspace:dev` (the schema default),
    built on the learner's machine by `scripts/build-workspace-image.sh`, which tags it only after its smoke test
    passes, and never pulled (the service only inspects it, ADR-0010 item 6 `image-missing`). Ubuntu 24.04 by
    digest, apt packages at exact versions from a dated snapshot; every tarball and binary checked against a pinned
    sha256 (the agent CLI also against its signed manifest); apt and npm verified by their signed indexes and lockfile
    integrity. uid/gid 1000 is `learner` with home `/workspace/home` and no
    supplementary group; `HOME=/workspace/home`, working directory `/workspace/home/work`; nothing under
    `/workspace` in the image; a read-only root filesystem with a writable `$HOME` and `/tmp`; no `ENTRYPOINT`,
    `sleep` accepting `infinity`; the setuid/setgid files are the base's (pinned by the smoke test), and they, like
    any file capability, grant nothing under `no-new-privileges` and `--cap-drop ALL`. Tool
    locations are a contract with the lesson checks and change only together with them: `python3` (3.12), `git`,
    `make`, `rg` in `/usr/bin`; Go at `/usr/local/go`; Node 22 at `/opt/node`; the TypeSpec tools in a read-only
    `/opt/academy/node` with wrappers in `/opt/academy/bin`; the agent CLI in its own directory under `/opt` (the
    `ENV PATH` line of `images/workspace/Dockerfile` names it), never in `/usr/bin`, `/bin` or the `python3`
    directory (#43). `PATH`, `LANG` and `DISABLE_AUTOUPDATER=1` come from the
    image; the create body adds only `HOME` (item 5). No API key is in the image. The agent API key reaches a
    workspace only as item 14 says; without it the learner signs in with `/login`. **Residual**: `/login` stores a
    long-lived OAuth token in the agent CLI's credentials file in the home on each workspace volume. Every process in
    that workspace runs as the same uid and can read it, so can anyone holding the Docker socket (the service, or the
    host user), so can every client of the service's terminal route `GET W/terminal`, which opens a uid-1000 shell in
    the workspace (the readers item 14 lists for that route), and a process in the workspace can send it out through
    the outbound network that item 6 leaves open (its residuals). Accepted for #33 because the learner is the only
    user and logs in deliberately; #115 keeps `/login` as the path when no key is set (item 14). Deleting the volume
    deletes the credentials file, not the token's validity, and the agent CLI's documentation describes server-side
    revocation by `/logout` only for a console sign-in, not for a subscription `/login` token or a `setup-token`
    token (read 2026-11-16, CLI 2.1.311). **Residual** of the layer scan: it searches raw bytes, so a secret re-encoded inside a file (UTF-16,
    base64) or inside a compressed file in a layer is not found; only the context allowlist
    (`images/workspace/.dockerignore`) keeps such files out of the build. `WORKSPACE_IMAGE` remains an override for
    test runs (the isolated recipe), empty in normal use. A
    rebuilt image reaches only workspaces created after the rebuild: an existing container keeps its image until it
    is removed (item 5; #92 for re-creation).
11. **Engine API v1.44**: every request path carries the version prefix, so a daemon upgrade cannot change the
    shape of a response; every response is validated before use.
12. **Checks** (how `checks/` reaches the grader) are left to #34.
13. **Terminal** (#32, ADR-0011). The decision's "docker exec with a TTY over WebSocket" is a service-held exec per
    workspace: `Cmd ["/bin/sh", "-c", <wrapper>, TERMINAL_SHELL, <tag>]` (the wrapper records the shell's session
    id and `exec`s `TERMINAL_SHELL -l`, ADR-0011 item 4; `TERMINAL_SHELL`, default `/bin/bash` since #33, which the
    image of item 10 has), `User 1000:1000`, `WorkingDir /workspace/home/work`, `Env` adds `TERM=xterm-256color` and
    `LANG=C.UTF-8` to the container's `HOME`, and the agent API key as item 14 says; the exec create and start
    bodies are exact allowlists like the container create body. A second exact allowlist, the kill exec (no TTY,
    nothing attached, `WorkingDir /`, started detached), ends the shell's session when its terminal session ends
    (#110). A third, the sweep exec (#125; the kill exec's settings, the live session's tag as its argument), ends at
    startup the sessions whose pid files no live session owns (ADR-0011 amendment #125). The image must provide
    `/bin/sh`, `pkill` with `-s`, `sleep` and `rm`: the #33 image (procps) and `node:22.23.4-alpine` (busybox) do.
    Item 9's `WorkspaceRuntime` gains `openShell`, whose handle carries the shell's tag and can `terminate` the shell,
    and `sweepShells`. Residual 3 of item 6 is now in effect: web holds
    `WORKSPACE_SERVICE_SECRET` and relays long-lived terminal connections; a workspace that reaches web's port still
    needs a ticket minted for a signed-in session to open one, and malformed requests cannot stop web.
14. **Agent API key** (#115, Proposed until Stepan accepts the #115 PR).
    - **Host.** Optional `WORKSPACE_AGENT_API_KEY` in the root `.env`; compose passes it as
      `${WORKSPACE_AGENT_API_KEY:-}` to the `workspace` service only (U-compose pins this, and that no other service's
      environment refers to it or reads an `env_file`). The name is not the agent CLI's, so a host process that loads
      the root `.env` (`apps/web/lib/root-env.ts` without `ACADEMY_SKIP_ROOT_ENV=1`) never switches a host agent CLI
      to it. The value is in the service container's `Config.Env`, like `WORKSPACE_SERVICE_SECRET`. The service
      refuses a non-empty value that is not 16-1024 printable ASCII characters without space, naming the variable and
      the rule, never the value (the minimum of 16 is #439, Proposed until Stepan accepts the #439 PR; ADR-0013 item 5
      says what replaces the key, residual 15 how much that can enlarge a session file).
    - **Entry.** Only as `ANTHROPIC_API_KEY=<value>` in the `Env` of the terminal shell's exec create body (item 13).
      Never in the container create body (item 5: `Env` stays exactly `HOME`), the kill and sweep execs, any `Cmd`
      element or the image. A key change reaches every shell opened after the service restarted with it, in existing
      containers too. A graceful stop of the service ends every shell (ADR-0011 item 4). After the service is killed
      (SIGKILL, OOM) no kill exec runs, and a shell opened before keeps its key until the next start of the service
      sweeps it (#125) or its container stops; a process the
      learner detached with `setsid` keeps it until the container stops in either case.
    - **Who can read it.** The terminal shell and every process it starts, including the agent CLI's own
      subprocesses (its subprocess environment scrub is not set, see **Subprocess scrub** below); every other uid-1000
      process in that container through `/proc/<pid>/environ` (same uid passes the `PTRACE_MODE_READ_FSCREDS` check
      while the target is dumpable, proc_pid_environ(5); observed 2026-11-16 with a fake value on Docker Desktop,
      `node:22.23.4-alpine`, with this item's user, init, `CapDrop` and `no-new-privileges` settings), which includes
      lesson checks run as uid 1000; whoever holds the Docker socket; and every client of the service's terminal route
      `GET W/terminal` (ADR-0010 item 13), which opens or takes over the workspace's keyed shell (ADR-0011 items 4
      and 5): the web process, which holds `WORKSPACE_SERVICE_SECRET` and is the only other container on
      `workspace-api`, anyone who runs code in web or holds that secret and reaches the service, and through web's
      relay every signed-in session and every holder of `BETTER_AUTH_SECRET`, from which the terminal ticket's key
      is derived (ADR-0011 item 3). A compromise of web is a compromise of the key (item 6, residual 3). Not shown by
      container inspect or by exec inspect (Engine API v1.44 `ProcessConfig` carries the arguments, not the
      environment). Process listings are no barrier: procps `ps e` prints a process's environment to any caller
      that may read its `/proc/<pid>/environ`, and process listings add no reader beyond the uid-1000 and
      socket-holder readers above.
    - **Subprocess scrub** (#169). The agent CLI's `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` removes the key from the
      environment of its Bash tool, hooks and stdio MCP servers and, on Linux, runs its Bash subprocesses in a PID
      namespace, per its documentation (read 2026-12-01). It is not set, because under this ADR's hardening the CLI
      does not start with it. Measured 2026-12-01 with CLI 2.1.311 on Docker Desktop 29.9.2 (linux/arm64), in a
      container from an item 10 image with item 5's create settings and no network: `claude -p` exits 1 at startup
      with `error: bubblewrap is required for subprocess env scrubbing and isolation` and runs
      neither the Bash tool nor the two hooks configured for the run (SessionStart, PreToolUse); interactive `claude`
      exits 1 with the same line. The image has no bubblewrap. In that container
      `unshare(2)` with `CLONE_NEWUSER` or with `CLONE_NEWPID` fails with EPERM; in a container with the same user,
      `CapDrop: ALL` and `no-new-privileges` plus `--security-opt seccomp=unconfined` the `CLONE_NEWUSER` call
      succeeds, which points to Docker's default seccomp profile. Turning it on is an open decision. The
      smoke rows `SCRUB-*` (`images/workspace/test/smoke.sh --key-test`, run by CI job `image` of
      `.github/workflows/workspace-image.yml`) pin the refusal and check, against a stub API, that no Bash tool or
      SessionStart hook probe sees the key when the scrub is set, with the unscrubbed run as their control.
    - **Where copies can go.** Terminal output when a process prints it (the service-held scrollback and web's
      relay; terminal logs carry no input or output); files on the volume (the agent CLI's transcripts and its record
      of the approval); `~/.bash_history` on the volume if the learner types or pastes it; out through item 6's
      residuals; and to any model base URL a settings file sets, once the learner trusts that folder.
    - **Login.** With a key the agent CLI asks once per workspace in interactive mode and then uses the key instead
      of `/login`; `-p` uses it without asking (authentication precedence, documentation read 2026-11-16 for CLI
      2.1.311). Without a key `/login` per workspace stays (item 10). No login is shared across workspaces.
    - **Revocation.** A console API key is revoked in the provider's console (not re-checked); removing it from
      `.env` and restarting the service only stops new shells from getting it.
    - **Consumers.** The terminal shell only. Lesson checks (#34) never get it in their environment, because they
      run learner code; a check run as uid 1000 can still read a live shell's environment (above). Agent-eval checks
      (#39) and the mentor (#37) are added here by their own amendment, each on its own exec.
    - **Signal.** `GET /v1/settings` `hasAgentApiKey` (ADR-0010, amendment #115).

## Alternatives considered
- Cloud sandboxes right away: faster start, but paid, and dependent on the service and the internet.
- VPS: access from anywhere, but an agent with a shell on a server on the internet requires serious
  isolation; not needed for a single user.
- Pyodide in the browser: unsuitable, a real shell and an agent CLI are needed.
- (#31) A socket proxy, userns-remap or rootless Docker: declined by Stepan (2026-11-02); the socket stays root
  on the Docker VM (item 1).
- (#31) An egress filter for workspace networks in #31 (an allowlisting proxy on internal networks): declined by
  Stepan (Q-W1 option (a)), moved to #88 (item 6).

## Consequences
- Docker Desktop (or an equivalent) is required on the learner's machine.
- The workspace service is the most complex component; its HTTP API is ADR-0010.
- Every compose command needs `WORKSPACE_SERVICE_SECRET` in `.env`.
- Host access to the database (`pnpm dev`, `pnpm seed`, a DB client) needs the `compose.db-port.yaml` override,
  which opens residual 2 of item 6 while it is in use.
- Of the stop causes F8's copy lists, "processes" and "CPU" cannot occur: a pids limit makes `fork` fail and a
  CPU limit throttles, neither stops a container; only memory can.
- Rollback (a `git revert` of the #31 commits): the `workspace` service and `academy_workspace-api` become compose
  orphans and `wks-local-*` containers keep running. First run the README stop-by-label command, because the
  reverted compose publishes db on the host again (residual 2 of item 6); then
  `docker compose up -d --remove-orphans`, which removes the `workspace` container but leaves the network
  `academy_workspace-api`, removed with `docker network rm academy_workspace-api` (volumes stay for a later return).
- The workspace image is about 1 GB and is built locally (`scripts/build-workspace-image.sh`)
  from seven download hosts (the Ubuntu apt archive, `snapshot.ubuntu.com`, `go.dev`, `dl.google.com`, `nodejs.org`,
  the agent CLI's release host (named in `images/workspace/Dockerfile`), `registry.npmjs.org`) and Docker Hub. The two
  apt sources (the live archive in the download stage, the dated snapshot for the image) go through
  `images/workspace/apt-download.sh` (#130): apt retries each request five times with backoff, and the whole update
  and download is tried up to three times, 60 s apart, so an apt outage of up to about three minutes does not fail
  the build. From the snapshot every index must arrive, because the dependencies are not pinned; the download stage
  goes on when only indexes its unpinned tools do not need fail, as it did before. A slow source is waited for; the
  CI step timeout is the only time limit. A longer outage that fails fast ends the build with one line naming the
  sources and the attempts; a stalled or very slow source can reach the step timeout first, without that line. The
  build never switches to another mirror, because the snapshot is what makes a rebuild install the same packages
  (item 10). A build still fails when one of the other hosts is down or a pinned file changed, and the apt snapshot
  freezes security fixes until its date is bumped.
- Rollback of #115 (`git revert` of its squash commit): compose stops passing the variable, the service passes no
  key, and the `.env` line becomes inert (nothing reads that name) and can be deleted. Shells open at the rollback
  keep the key until a graceful stop of the old service ends them (ADR-0011 item 4); shells left by a killed service
  keep it until the next service start sweeps them (#125) or their container stops, and processes detached with
  `setsid` until their container stops. The `/v1/settings` field disappears; no client reads it yet.

## Amendments
- #240 (Proposed), 2026-11-25. Several courses (ADR-0009 item 6 as amended by #219). Proposed until Stepan
  accepts it in the #240 PR; the text above stays, and the text here wins once accepted. In item 8, the sentence
  "Never stops or removes a running container on derived state (a lesson that left the course is adopted into idle
  tracking, so idle stop ends it); never removes a volume; removes nothing in a pass when the course is unreadable;
  keeps containers of another label schema, running or not." reads: "Never stops or removes a running container on
  derived state (a lesson that left its course is adopted into idle tracking, so idle stop ends it); never removes a
  volume; keeps containers of another label schema, running or not. Each pass reads the course root and every
  course of it, each course all or nothing, because a reader that skipped a bad lesson would let reconcile treat
  that lesson's workspaces as orphans. A pass in which the root fails (ADR-0009 item 7) removes nothing. Otherwise
  it keeps every stopped container of a failing course, dead ones included, but not one whose labels are invalid
  or name another workspace than the container's name, because its classification reads no course data; and treats
  a container whose course id names no course of the root as one whose lesson left the course (`lesson-gone`)."
- #199 (Proposed), 2026-12-01. Lesson checks (#34): how a `command` check runs in the lesson's container (item 12);
  the route and the runner are ADR-0010 item 14. Proposed until Stepan accepts it in the #230 PR; the text above
  stays, and the text here wins once accepted.
  - Decision, the bullet "Checks run in the container; `checks/` is mounted read-only only into the grader process
    for the duration of the check. hidden-task runs in a separate copy of the workspace." reads: "Checks run in the
    container, each as its own slot uid; `checks/` is copied into that uid's `0700` directory and is never mounted
    (item 12). hidden-task runs in a separate copy of the workspace."
  - Item 4 gains, after "owned by `1000:1000`.": "`/workspace/.academy-grader` is root-owned `0711`, and each check
    slot has its own directory `/workspace/.academy-grader/<uid>`, owned by the slot uid and `0700`, put with
    `PUT /archive` before every check (item 12). uid 1000 can neither list the first nor enter the second; the
    starter copy writes nothing below them."
  - Item 9 gains: "Item 12 adds `startCheck`, which returns a `CheckProcess` (`setup`, `ended`, `stdout`,
    `exitStatus`, `isContainerRunning`, `terminate`)."
  - Item 10, the sentence "Every process in that workspace runs as the same uid and can read it, so can anyone
    holding the Docker socket (the service, or the host user), so can every client of the service's terminal route
    `GET W/terminal`, which opens a uid-1000 shell in the workspace (the readers item 14 lists for that route), and
    a process in the workspace can send it out through the outbound network that item 6 leaves open (its
    residuals)." reads: "Every process that runs as uid 1000 in that workspace can read it; a lesson check runs as a
    slot uid (item 12) and can read it only if the file is readable by others (the agent CLI's own mode for it is
    not verified); so can anyone holding the Docker socket (the service, or the host user), so can every client of
    the service's terminal route `GET W/terminal`, which opens a uid-1000 shell in the workspace (the readers item
    14 lists for that route), and a process in the workspace can send it out through the outbound network that
    item 6 leaves open (its residuals)."
  - Item 12, "**Checks** (how `checks/` reaches the grader) are left to #34.", reads: "**Checks** (#34). A lesson's
    `command` check runs in the lesson's own container, never as the learner. The route and the runner are
    ADR-0010 item 14." It has these parts:
    - **Identity.** A workspace has 4 check slots; slot `n` runs as uid and gid `2000 + n` (2000 to 2003, no passwd
      entry in the image of item 10). One service process (item 3) gives a slot to one check at a time, until that
      check's cleanup resolved or, for a check with no cleanup, until its read of `checks/` and its start settled,
      and runs a slot's next check only under the slot-trust rule below, so no process of an earlier check of the
      slot runs beside a later one (except residual 8).
    - **Scratch.** Before each check the service puts `/workspace/.academy-grader` and the slot's directory
      `/workspace/.academy-grader/<uid>` (item 4). Grader files live only there: the setup makes `checks`, `home` and
      `tmp` inside it, and no grader material exists anywhere else the slot uid can reach.
    - **Exec.** The check's exec is created and started by the container Id the service inspected and label-checked
      (item 3): `Cmd ["/bin/sh", "-c", <setup>, "academy-check", <uid>, <run>]`, `User <uid>:<uid>`, `WorkingDir /`,
      stdin, stdout and stderr attached, no TTY, no `Env` (item 14). As the slot uid the setup kills every other
      process of the uid and empties the slot directory (exit 119 when it cannot); resolves the work dir with `cd -P`
      and refuses it unless `$PWD` is exactly `/workspace/home/work` (exit 123), while the slot directory is still
      empty, so the work dir is resolved before any grader material exists where the slot uid can reach it (rule W,
      which rests on the scratch rule above); makes the slot directory private (exit 120) and `home`, `tmp` and
      `checks` in it without `-p` (exits 124, 125, 121); unpacks the checks tar the service writes to its stdin (exit
      122); exports `ACADEMY_CHECKS_DIR`, `ACADEMY_GRADER_SCRATCH`, `HOME` and `TMPDIR`; prints the marker
      `academy-check-started`; and runs `/bin/sh -c <run>` in the work dir (ADR-0001 item 9). The grader has started
      when the marker arrived. Stdout after the marker is kept up to 64 KiB; stderr is read and dropped.
    - **Where a grader's tools look** (rule G): no program a grader starts takes code or configuration from a path uid
      1000 can create, write, rename or replace, other than the working directory and the learner's tree. This covers
      the path itself, every ancestor of every grader file, of the working directory and of every directory a grader
      makes, and every place a tool searches or derives by default (module resolution, package scope, project-root and
      config search, `PATH`, `HOME`, `TMPDIR` and every temp-file default). A grader makes its directories with the
      temp-file default or under `$ACADEMY_GRADER_SCRATCH`, never under `/tmp`, `/dev/shm` or another directory the
      learner can write, also for a socket that needs a short path (`$TMPDIR` is 35 bytes long).
    - **Names the learner gives the grader** (rule L): no grader reads anything outside the learner's tree through a
      name uid 1000 chose. It takes its tree from its working directory (`Path.cwd()`), never by opening
      `/workspace/home/work` again by name; it does not follow a symbolic link whose target resolves outside the tree
      and refuses a dangling one the same way; it resolves `..` and absolute paths taken from learner content and
      refuses those that leave the tree, before opening anything; it opens each file without following a link at the
      last component (`O_NOFOLLOW`, directories walked by descriptor, for example `os.fwalk`) and reads only what the
      descriptor shows to be a regular file.
    - **What a grader passes to other processes** (the argument rule): uid 1000 can read every argument and the name
      of every process of the grader's uid while it runs, can connect to a loopback port or an abstract `AF_UNIX`
      name, and can bind such a port or name before a grader connects to it. A grader passes grader material to a
      process it starts only through a file in its scratch, a pipe or stdin, or the environment, and serves it only on
      an `AF_UNIX` socket in a directory no other uid can enter; never through arguments, a process or thread name, a
      socket another uid can reach, or a connection to a port or name another uid can bind first. The one exception
      is material it gives learner code anyway (the inputs a probe calls the learner's code with, a server the
      learner's code is tested against, the requests it sends to the learner's server): that is residual (1).
    - **Cleanup.** A check whose exec start succeeded ends with one cleanup unless the service process ends without
      its shutdown (residual 3): `CheckProcess.terminate`, called once per check by the runner of ADR-0010 item 14.
      The service destroys the check's attach socket, then creates and starts, by the same container Id, a detached
      exec as the slot uid (nothing attached, no TTY, `WorkingDir /`, no `Env`) that kills every process of that uid
      in up to five rounds one second apart, confirms each round by reading the `Uid:` lines of `/proc/*/status`
      (never by `kill`'s return code), empties the slot directory and exits 0 (clean), 4 (processes left), 5 (files
      left), 7 (both) or 6 (it could not read `/proc`). The service waits for that exit for at most 30 s after Docker
      answered the start, and on a shutdown not at all; the create and the start themselves are bounded only by the
      30 s inactivity timeout of ADR-0010 item 8, and the runner releases the slot only when `terminate` resolved. A
      process of the slot uid left by learner code can end the cleanup or keep it from running. Its result is
      therefore an input to the slot-trust rule, never a bound by itself.
    - **Slot trust.** A container's current start (`Id` and `State.StartedAt`) is untrusted when a check's cleanup in
      it resolved other than `clean` (`cleanup-started` on a shutdown included), when a check's start in it failed
      after the service sent its exec start, and when the service process did not make that start itself. The
      service stops an untrusted container (ADR-0010 item 14), which also ends the learner's terminal session in it
      (ADR-0011), and runs no check in it until it has started again. The container stop is the bound on every
      process a check leaves: it ends every process in the container, whatever that process does to other processes
      of its uid. Files a check leaves in the slot directory stay on the volume across the stop; the next start of
      that slot, with no process of the uid alive, empties the directory and refuses with exit 119 when it cannot
      (residual 4). Until the stop, a surviving process can read what it could already read while its check ran
      (residual 1), and a later check's material only as residual 8 states.
    - **Image.** The image provides `/bin/sh` with `kill`, `read` and `case` built in, `/proc`, and `sleep`, `rm`, `ls`,
      `mkdir`, `chmod` and `tar`: the #33 image (dash, coreutils, GNU tar) and `node:22.23.4-alpine` (busybox) do.
    - **Residuals.** (1) Learner code a grader starts runs as the slot uid and can read everything the grader can,
      `checks/` included, and can outlive the check until the container stops (Slot trust). (2) uid 1000 reads what a
      slot-uid process exposes: its arguments, its process and thread names, its state, sizes and times, a loopback
      port or an abstract `AF_UNIX` name it listens on, and a port or name it connects to, which uid 1000 can bind
      first; graders' loopback clients are #274's. (3) After the service process ends without its shutdown, no
      cleanup runs: a grader runs on until the container stops (Slot trust). (4) An entry learner code made
      undeletable for the slot uid survives the cleanup (exit 5) and every later start of the slot (exit 119), so
      each check in that slot ends before its start and its cleanup's `files-left` stops the container again, until
      `DELETE W`. (5) A check's processes share the container's CPU, memory and pids limits with the learner's
      terminal (ADR-0011 as amended by #199): a check that fills the pids limit stops its own cleanup from starting
      (start HTTP 500, `not-started`) until its processes end or the container stops, and the service then stops
      the container (Slot trust), which ends the terminal session too; a uid 1000 process that fills it can make
      the cleanup exit 2 (`unexpected-exit`) or keep it from starting, with the same stop.
      (6) None: no grader makes a directory under `/tmp` or `/dev/shm` (rule G). (7) Graders that still follow
      learner names out of the tree (rule L), until #275, #276, #277 and #278. (8) A process of the slot uid left
      by learner code can stop every later process of its uid before it runs and read and write its memory, code
      included. In principle it can therefore make a cleanup exit 0 while it survives, and then make the slot's
      next setup skip its kill and run beside it, reading that check's `checks/`. No such forgery was built or
      measured, and nothing here depends on its absence: against it a `clean` result is trusted as reported, and
      the process lives until the container stops for another reason. Closing it needs an observer of the slot's
      processes that does not run as the slot uid (#284).
  - Item 14, "Entry", the sentence "Never in the container create body (item 5: `Env` stays exactly `HOME`), the
    kill and sweep execs, any `Cmd` element or the image." reads: "Never in the container create body (item 5:
    `Env` stays exactly `HOME`), any other exec, any `Cmd` element or the image."
  - Item 14, "Who can read it": the words ", which includes lesson checks run as uid 1000" are deleted, and the
    bullet gains a last sentence: "A lesson check runs as a slot uid (item 12), not uid 1000, so it fails the
    `PTRACE_MODE_READ_FSCREDS` check against a terminal shell and reads no shell's environment (integration test
    I-c12)."
  - Item 14, "Where copies can go", gains before "out through item 6's residuals;": "a lesson check's stdout, which
    is stored as `check_results.message` and shown to the learner (ADR-0007 item 4 additions), when a grader or
    learner code it starts prints a copy it can read;"
  - Item 14, "Consumers", the sentence "Lesson checks (#34) never get it in their environment, because they run
    learner code; a check run as uid 1000 can still read a live shell's environment (above)." reads: "Lesson checks
    (#34) never get it in their environment: the check and cleanup exec bodies have no `Env` and the runtime passes
    no key toward them (item 12), and a check runs as a slot uid, which cannot read a shell's environment (above)."
- #92 (Proposed), 2026-12-01. A workspace that is not running is re-created at its next start when its spec or image
  differs. Proposed until Stepan accepts it in the #92 PR; the text above stays, and the text here wins once accepted.
  - Decision, the "Limits" bullet: "and after it for every workspace created before it unless #88 re-creates existing
    ones" reads "and after it for a workspace created before it until that workspace's next start (item 5 as amended
    by #92)".
  - Item 3 gains, after "immutable after create.": "A workspace container also carries `academy.workspace.spec` (item 5
    as amended by #92). It is not part of the identity record: no identity check (`parseWorkspaceLabels`,
    `labelsMatchKey`) reads it, and a container without it is valid."
  - Item 5, the passage from "The spec, the hardening and the limits apply when a container is created" to "both are
    follow-up work." reads: "The spec, the hardening and the limits apply when a container is created. An ensure that
    finds the workspace's container not running (stopped, or never started) re-creates it when it differs from what
    the service would create now, and starts it as it is otherwise; this ensure is the workspace's next start. The
    container differs when its label `academy.workspace.spec` is absent or is not the digest the service computes now,
    or when its image Id (the container's `Image`) is not the Id of the configured image. The digest is SHA-256 over
    the create body without `Labels` and `Image`, serialised as JSON with object keys sorted, together with the
    constant `SPEC_REVISION` in `services/workspace/src/docker/spec-digest.ts`. A change that must reach existing
    workspaces and that the digest does not cover (a label, an option of the network object) bumps `SPEC_REVISION`.
    So a change of the body outside `Labels` and `Image` (a hardening key, a limit, the network name), a new
    `SPEC_REVISION` and, through the Id compare, an image rebuilt under the same tag each re-create a workspace once,
    at its next start, and so does the first start after #92 of a container made before it, which has no label. A
    running container (Docker's `State.Running`, also true while it is paused) is never re-created or stopped for
    this: it keeps the image, HostConfig and network it was created with until it stops (idle stop, `POST W/stop`, a
    stop by hand) and is started again. When the configured image is missing, that ensure answers 409
    `image-missing` (ADR-0010 item 6) and leaves the container as it is; it never starts it on its old image. The
    re-create keeps the volume and runs in this order: the image check, the volume ensure, the removal of the old
    container by its Id after a fresh label check and without `force`, the create, the starter copy when the volume
    has no starter marker (item 4), the start; item 7 lists what a crash between two steps leaves. The label schema
    is never bumped to force a re-create: objects of another schema are refused, not re-created (ADR-0010 item 12).
    Residuals: a change made by hand to a container (`docker update`) is not seen; a container made before #92 from
    an image whose own labels carry `academy.workspace.spec` with the current digest reads as current, because
    Docker merges the image's labels into the container's, a label of the create body wins over the image's
    (measured for #92 on Docker 29.9.2), and only containers made since #92 carry the label in their create body."
  - Item 6, residual box: "Until the egress filter ships, and after it for every workspace created before it unless
    #88 re-creates it (item 5):" reads "Until the egress filter ships, and after it for a workspace created before it
    until that workspace's next start (item 5 as amended by #92):". Residual 5's "until that workspace is re-created
    (item 5)" stays; item 5 as amended says when that is.
  - Item 7 gains, after its first sentence: "A re-create (item 5 as amended by #92) leaves only states of this list: a
    crash before the removal leaves the old container, which the next ensure re-creates; after the removal, the volume
    only; after the create, a never-started container of the current spec, with the starter marker when the volume
    had it. No step of a re-create removes the volume."
  - Item 10: "A rebuilt image reaches only workspaces created after the rebuild: an existing container keeps its image
    until it is removed (item 5; #92 for re-creation)." reads "A rebuilt image reaches each workspace at its next
    start (item 5 as amended by #92)."
- #88 (Proposed), 2026-12-01. Egress proxy, part A. Proposed until Stepan accepts it in the #88 PR; the text above
  stays, and the text here wins once accepted.
  - In item 6, "Three zones: `default` (...); `workspace-api` (...); `wks-<instance>-net` (...)." gains a fourth zone:
    "`egress` (`academy_egress`, not internal: the egress proxy of item 15 only)." No workspace, web or db joins it,
    and no workspace uses the proxy until #293 routes workspace networks through it.
  - End conditions: #88 ships the proxy and routes no workspace through it, so every end condition above that names
    #88 now reads #293: the Decision bullet ("until the workspace egress filter ships (#88)"), the heading of item 6's
    egress residual ("follow-up #88") and its residual 5 ("until the egress filter ships (#88) ... created before
    #88"). "The egress filter" there is #293's routing of workspace networks through the proxy of item 15. The #31
    entry under Alternatives ("moved to #88") stays as history.
  - New item 15, **Egress proxy** (#88). Compose service `egress`: the image of item 1 started with
    `node dist/egress/main.js`, user `65534:65534`, read-only root filesystem, `cap_drop: [ALL]`,
    `no-new-privileges:true`, `init: true`, `restart: unless-stopped`, memory 256 MiB, 64 pids, 1 CPU, on network
    `egress` only, no published port, no mount, no environment. It listens on TCP 3128 and accepts only
    `CONNECT <host>:443` where `<host>` is exactly one of `api.anthropic.com`, `registry.npmjs.org`,
    `platform.claude.com` (`ALLOWED_HOSTS` in `services/workspace/src/egress/policy.ts`; changing the list is a
    reviewed code change with its test). It resolves the name once and refuses the request when the answer is empty or
    any returned address is not public: IPv4 in `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`,
    `192.0.0.0/24`, `192.0.2.0/24`, `192.88.99.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`,
    `203.0.113.0/24`, `224.0.0.0/4`, `240.0.0.0/4`; IPv6 outside `2000::/3` or inside `2001::/32`, `2001:db8::/32`,
    `2002::/16`, `3fff::/20` (so loopback, unspecified, IPv4-mapped, ULA, link-local and multicast are refused). It
    connects to exactly the address it checked. Docker's host-gateway addresses fall inside these ranges in the
    default configurations (Docker Desktop 29.9.2: `192.168.65.254`, `fdc4:f303:9324::254`). Bounds: 8 KiB of request
    header, 5 s to send it, 10 s to resolve and connect, 15 min of tunnel inactivity, 10 s for a socket left
    draining after the other side closed cleanly (then it is destroyed and its unsent tail lost), 128 slots, each held
    from the request's acceptance until its name lookup and connect have returned and both of its sockets have closed
    (`503`, logged as capacity, beyond). One log line per decision and per tunnel end (target, checked address, client address, byte counts),
    never a header or tunnel content. `probe-egress.sh` (CI e2e job, `isolated-stack.sh`) checks the allowed hosts
    with a real TLS handshake, the refusals, and allowed names mapped to loopback, private, link-local, CGNAT and
    host-gateway addresses.
    **Residuals once #293 routes workspaces through it** (none applies in #88, where nothing uses it): (1) the
    allowlist limits the edge addresses reached, not the sites served there: allowed names sit on CDN edges
    (`registry.npmjs.org` resolves to Cloudflare), a shared edge serves other sites by SNI and Host, and the proxy
    does not look inside the tunnel, so a tunnel to an allowed name may reach other sites on that edge (inferred, not
    verified); the allowed sites themselves also take data, so a workspace can upload data to an Anthropic account or
    publish an npm package with credentials it brings; (2) a daemon whose `host-gateway-ip` is set to a public address is not
    refused; (3) the proxy itself has unrestricted outbound network, including the Mac's loopback and LAN on Docker
    Desktop, so code execution in the proxy process is egress anywhere; (4) the proxy trusts the resolver Docker gives
    it (embedded DNS, then the host's); (5) the healthcheck only opens a TCP connection, so it reports the proxy
    healthy while every slot is held, for example by lookups a slow or hung resolver keeps pending (each keeps its
    slot past the `504` until it returns).
  - Alternatives: squid or tinyproxy (a third-party image and config language for three rules), an own package (a
    third image build), the workspace service hosting the proxy (a learner-facing parser next to the socket), and
    `proxy.golang.org`/`sum.golang.org` on the list (the module proxy fetches arbitrary module paths from their
    origins; lessons 04 and 05 fall back to the standard library) were declined.
  - Rollback (`git revert` of the #88 squash commit): `docker compose up -d --remove-orphans` removes the orphaned
    `egress` container; then `docker network rm academy_egress`. Nothing else holds state.
- #273 (Proposed), 2026-12-04. Item 12, Slot trust, as ADR-0010 item 14 as amended by #273 builds it: "when a
  check's start in it failed after the service sent its exec start" reads "when a check's start in it failed after
  the service sent its exec start and no cleanup of that check resolved `clean`", and "The service stops an
  untrusted container (ADR-0010 item 14)" reads "The service stops an untrusted container (ADR-0010 item 14; once a
  shutdown has begun it asks for no stop, as its Lock protocol (d) says, and the next service process stops the
  container at its first check request there, because it has no record of that start)".
- #293 (Proposed), 2026-12-04. Workspace networks route through the egress proxy of item 15 (part B of #88).
  Proposed until Stepan accepts it in the #293 PR; the text above stays, and the text here wins once accepted.
  - Decision, the "Limits" bullet reads: "Limits: CPU, memory, pids; non-root; no `--privileged`; no docker socket
    inside; outbound network only through the egress proxy of item 15, from an internal network (item 6); no access
    to the platform's internal services by any container address or the bridge gateway (db in the default stack and
    the workspace service; proved by the probe in item 6). A workspace created before #293 keeps the network it was
    created on, and with it the residuals of item 6, until its next start (item 5 as amended by #92)."
  - Item 3, "Identity", the sentence "Names: container `wks-<instance>-<id>`, volume `wks-<instance>-<id>-files`,
    network `wks-<instance>-net`." reads "Names: container `wks-<instance>-<id>`, volume `wks-<instance>-<id>-files`,
    network `wks-<instance>-internal` (item 6)."
  - Item 5, "`Env` exactly `HOME=/workspace/home`, one network, one volume mount." reads "`Env` exactly
    `HOME=/workspace/home`, `HTTPS_PROXY=http://egress:3128`, `NO_PROXY=localhost,127.0.0.1,::1` and
    `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, constants with no value from the service's config; one network
    (`wks-<instance>-internal`, item 6); one volume mount." It gains: "Every process in the container inherits these
    variables: terminal shells, the agent CLI and its subprocesses, and lesson checks. They are a convenience, not a
    control: the network has no other way out, so a process that ignores them (Node's `fetch` without
    `NODE_USE_ENV_PROXY=1`, a raw socket) reaches nothing outside it. `HTTP_PROXY` is not set, because the proxy refuses
    plain HTTP and loopback servers under any name stay off the proxy path. The nonessential-traffic variable turns off
    agent CLI traffic to hosts outside the allowlist (telemetry, error reporting, update checks), which could only be
    denied."
  - Item 6, the zone "`wks-<instance>-net` (created by the service, not internal: workspace containers only)" reads
    "`wks-<instance>-internal` (network `workspaces` of `docker-compose.yml`, created by compose; the service creates it
    the same way when it is missing and refuses to use one that is not a bridge, internal, IPv6-less and in gateway mode
    `isolated` (500 `workspace-identity-mismatch`, ADR-0010 item 6 as amended by #293): workspace containers and the
    egress proxy)". After "Docker isolates different user-defined bridges from each other, and workspaces are on no
    compose network." the words "and workspaces are on no compose network" read "and the workspace network's only
    other member is the egress proxy". It gains: "The network is `internal: true`, so a workspace has no default route,
    and Docker's embedded resolver answers a workspace only the names on that network (probe row DNS; Docker stopped
    forwarding outside names from internal networks with the fix of CVE-2024-29018);
    `com.docker.network.bridge.gateway_mode_ipv4=isolated` (Docker Engine 28 or later), so the bridge has no IPv4
    address on the Docker host and host services listening on all addresses are not reachable through it over IPv4
    (row G1; on an internal network without it they are: reproduced for #293 on Docker Desktop 29.9.2). The host may
    still give the bridge an IPv6 link-local address (Docker Desktop 29.9.2 does once a workspace joins); a workspace
    cannot use it, because
    Docker turns IPv6 off on a container's interface of a network without IPv6 (row N4: the workspace's interface
    table holds no IPv6 address but loopback's). `enable_ipv6: false`, so the network gets no IPv6 subnet under a
    daemon default that enables IPv6. The proxy at `egress:3128` is a workspace's only way out. Workspaces of one instance still reach each other on it; this
    is not a requirement either way. The service checks the driver (`bridge`, the driver the gateway mode belongs to) and the three properties whenever it adopts the network, because
    compose adopts any network of that name without comparing its options."
  - Item 6, the two probe output blocks (Mac and CI) are replaced by the output of the rewritten probe, as printed:
    Mac from `isolated-stack.sh t31` (project `academy-t31`, `--rows all`, default stack), CI from the e2e step
    "workspace network isolation" of the #293 PR's run on the commit that changed the network (`47312084844`), each with
    its platform line. Rows D3, S2 and W2c are gone: row G1 opens sockets on the same ports at the first host address
    of every IPv4 subnet of the workspace network and at the gateway Docker reports for it, if any (an IPv6 subnet
    fails the row; row N4 measures IPv6). The text "including the observed W1, W2a/W2b and D2
    (published) values" reads "every row strict on every platform".

    Mac:
    ```
    NP platform Docker Desktop
    NP setup workspace wks-t31-0946a65f3f63d4462294 networks=wks-t31-internal host.docker.internal=192.168.65.254
    NP C1 OK 172.24.0.3:8080 REACHABLE
    NP N1 OK wks-t31-internal true false isolated
    NP N2 OK academy-t31-egress-1 networks=academy-t31_egress wks-t31-internal
    NP N3 OK wks-t31-0946a65f3f63d4462294 networks=wks-t31-internal
    NP N4 OK only lo, eth0 disable_ipv6=1
    NP C3 OK egress -> 172.26.0.1:39128 REACHABLE
    NP G1 OK wks-t31-internal gateway=none 172.24.0.1:39128 UNREACHABLE (ECONNREFUSED)
    NP G1 OK wks-t31-internal gateway=none 172.24.0.1:55432 UNREACHABLE (ECONNREFUSED)
    NP G1 OK wks-t31-internal gateway=none 172.24.0.1:4100 UNREACHABLE (ECONNREFUSED)
    NP G1 OK wks-t31-internal gateway=none 172.24.0.1:53080 UNREACHABLE (ECONNREFUSED)
    NP G2 OK 172.26.0.1:39128 UNREACHABLE (ENETUNREACH)
    NP D1 OK host.docker.internal:55432 UNREACHABLE (TIMEOUT)
    NP D1 OK 192.168.65.254:55432 UNREACHABLE (ENETUNREACH)
    NP D2 OK 172.25.0.2:5432 UNREACHABLE (ENETUNREACH)
    NP S1 OK 172.27.0.2:4100 UNREACHABLE (ENETUNREACH)
    NP S3 OK host.docker.internal:4100 UNREACHABLE (TIMEOUT)
    NP S4 OK 192.168.65.254:4100 UNREACHABLE (ENETUNREACH)
    NP W1 OK 172.25.0.3:3000 UNREACHABLE (ENETUNREACH)
    NP W1 OK 172.27.0.3:3000 UNREACHABLE (ENETUNREACH)
    NP W2a OK host.docker.internal:53080 UNREACHABLE (TIMEOUT)
    NP W2b OK 192.168.65.254:53080 UNREACHABLE (ENETUNREACH)
    NP E0 OK HTTPS_PROXY=http://egress:3128 NO_PROXY=localhost,127.0.0.1,::1, no HTTP_PROXY
    NP E1 OK api.anthropic.com via egress:3128 REACHABLE (status 404)
    NP E2 OK CONNECT example.com:443 via egress:3128 status 403
    NP E3 OK 1.1.1.1:443 UNREACHABLE (ENETUNREACH)
    NP E3 OK api.anthropic.com:443 UNREACHABLE (TIMEOUT)
    NP DNS OK egress RESOLVED 172.24.0.1
    NP DNS OK api.anthropic.com ESERVFAIL
    NP E4 OK npm view left-pad version 1.3.0
    NP A1 OK web -> workspace:4100/healthz 200
    API delete status=204 code=-
    NP result OK
    ```
    CI:
    ```
    NP platform Ubuntu 24.04.5 LTS
    NP setup workspace wks-ci-1c0bacd2a1114c9c1601 networks=wks-ci-internal host.docker.internal=UNRESOLVED
    NP C1 OK 172.21.0.3:8080 REACHABLE
    NP N1 OK wks-ci-internal true false isolated
    NP N2 OK academy-ci-egress-1 networks=academy-ci_egress wks-ci-internal
    NP N3 OK wks-ci-1c0bacd2a1114c9c1601 networks=wks-ci-internal
    NP N4 OK only lo, eth0 disable_ipv6=1
    NP C3 OK egress -> 172.20.0.1:39128 REACHABLE
    NP G1 OK wks-ci-internal gateway=none 172.21.0.1:39128 UNREACHABLE (ECONNREFUSED)
    NP G1 OK wks-ci-internal gateway=none 172.21.0.1:5432 UNREACHABLE (ECONNREFUSED)
    NP G1 OK wks-ci-internal gateway=none 172.21.0.1:4100 UNREACHABLE (ECONNREFUSED)
    NP G1 OK wks-ci-internal gateway=none 172.21.0.1:53082 UNREACHABLE (ECONNREFUSED)
    NP G2 OK 172.20.0.1:39128 UNREACHABLE (ENETUNREACH)
    NP D1 OK host.docker.internal:5432 UNRESOLVED
    NP D1 SKIP (unresolved)
    NP D2 OK 172.19.0.2:5432 UNREACHABLE (ENETUNREACH)
    NP S1 OK 172.18.0.2:4100 UNREACHABLE (ENETUNREACH)
    NP S3 OK host.docker.internal:4100 UNRESOLVED
    NP S4 SKIP (unresolved)
    NP W1 OK 172.19.0.3:3000 UNREACHABLE (ENETUNREACH)
    NP W1 OK 172.18.0.3:3000 UNREACHABLE (ENETUNREACH)
    NP W2a OK host.docker.internal:53082 UNRESOLVED
    NP W2b SKIP (unresolved)
    NP E0 OK HTTPS_PROXY=http://egress:3128 NO_PROXY=localhost,127.0.0.1,::1, no HTTP_PROXY
    NP E1 OK api.anthropic.com via egress:3128 REACHABLE (status 404)
    NP E2 OK CONNECT example.com:443 via egress:3128 status 403
    NP E3 OK 1.1.1.1:443 UNREACHABLE (ENETUNREACH)
    NP E3 OK api.anthropic.com:443 UNRESOLVED
    NP DNS OK egress RESOLVED 172.21.0.1
    NP DNS OK api.anthropic.com ESERVFAIL
    NP E4 OK npm view left-pad version 1.3.0
    NP A1 OK web -> workspace:4100/healthz 200
    API delete status=204 code=-
    NP result OK
    ```
  - Item 6, the residual box: the text "Workspace containers have unrestricted outbound network. Until the egress
    filter ships, and after it for a workspace created before it until that workspace's next start (item 5 as amended
    by #92):" (the second sentence as amended by #92) reads "A workspace created before #293 has unrestricted outbound
    network until its next start (item 5 as amended by #92), and until then:". In residual 1, "(probe rows D3 and W2c
    on CI: the gateway path; `host.docker.internal` does not resolve there, so D1/W2a/W2b prove nothing on Linux)"
    reads "(the gateway path, observed on CI before #293 by probe rows D3 and W2c, which #293 replaced with row G1;
    `host.docker.internal` does not resolve there, so D1/W2a/W2b prove nothing on Linux)". The box gains a last
    paragraph: "For every other workspace residuals 1 to 5 are closed: rows D1, D2, S3, S4, W1, W2a, W2b answer
    unreachable or unresolved, G1 and G2 reach no host address, N4 shows no IPv6 address but loopback's and DNS
    resolves no outside name, on the Mac and on CI. Residual 4 (LAN) is closed by the same mechanism (no route) and
    refused by address at the proxy (item 15), not probed. Item 15's residuals apply instead."
  - Item 14, "Entry", the sentence as amended by #199, "Never in the container create body (item 5: `Env` stays
    exactly `HOME`), any other exec, any `Cmd` element or the image.": the words "(item 5: `Env` stays exactly `HOME`)"
    in it read "(item 5: `Env` holds only the constants listed there)". (The same words also stand in the original
    item 14 text and in the old side of the #199 entry; both stay as history, like the rest of the text above.)
  - Item 15, "on network `egress` only" reads "on networks `egress` and `workspaces` (item 6)". "No workspace, web or db
    joins it, and no workspace uses the proxy until #293 routes workspace networks through it." (the #88 entry, item 6
    zone text) reads "No workspace, web or db joins `egress`." The heading "**Residuals once #293 routes workspaces
    through it** (none applies in #88, where nothing uses it):" reads "**Residuals** (in effect since #293):".
  - Item 15, residual (1), "so a tunnel to an allowed name may reach other sites on that edge (inferred, not
    verified)" reads "so a tunnel to an allowed name reaches other sites on that edge: observed for #293 on 2026-12-04,
    a client that sent its own TLS server name through a tunnel to `registry.npmjs.org:443` reached
    `www.cloudflare.com` and `nodejs.org` with valid certificates, and through `api.anthropic.com:443` reached
    `platform.claude.com` and `www.anthropic.com`". It gains: "`platform.claude.com` stays on the list: the agent CLI
    refreshes its OAuth token there (observed for #293 through the proxy) and it shares its edge address with
    `api.anthropic.com` (observed), so removing it would narrow nothing."
  - Item 15 gains residuals: "(6) When the server closes a tunnel cleanly and the client keeps sending, the proxy's
    reset after the drain drops data the client had not read yet (reproduced in-process for #293 with a 512 KiB tail;
    whether npm or the agent CLI ever send after a clean close was not observed). (7) The 15 min inactivity bound is per
    socket; an agent connection quiet for longer is closed by the proxy. The longest quiet period of a real agent run
    was not measured."
  - Linux: "On a Linux engine the routing holds when the engine is Docker Engine 28 or later (gateway mode
    `isolated`), the daemon's defaults are not relied on for IPv6 (the network sets it off), and nothing depends on
    `host.docker.internal`. CI (Docker 28.0.4) proves the first by creating the network through the service
    (integration test I-objects-network) and through compose (probe row N1); rows G1 and G2 open sockets to the
    bridge addresses while row C3 shows a host listener reachable through the egress bridge, N4 reads the workspace's
    IPv6 interfaces and DNS asks the resolver for an outside name. The two probes (`probe-isolation.sh <project>
    <instance> --rows all`, `probe-egress.sh <project> <instance>`) are the acceptance test of a deploy, under these
    preconditions: (a) both refuse project `academy`, the name `docker-compose.yml` sets by default, unless `CI=true`
    is set, so a deploy either runs its stack under another project name or sets `CI=true` for the probe on purpose;
    (b) row C3 starts a `--network host` helper that listens on port 39128 of the egress network's gateway address (a
    private address of a bridge on the Docker host), and on any G1 target the host itself holds (normally none), from
    row C3 until row G2 is done, never on the host's other addresses; a client outside the host reaches it only if a
    router delivers that private address to the host, which an internet route does not. On an internet-facing host a
    firewall that drops inbound traffic to the port is still advised, as defence in depth, not as the control. The
    gateway binding was measured on Docker Desktop only: on a Linux engine row C3 through it is inferred until the
    first CI run of the probe with it prints its `NP C3 OK` line, and that the host's other addresses do not answer
    stays inferred there; (c) the helpers run with `--pull never`, so image `node:22.23.4-alpine` must be on the host
    first (`docker pull node:22.23.4-alpine`); (d) `probe-isolation.sh` ensures and then deletes the workspace of
    user id `probeuser` through the service API, so a real user with that id must not exist; (e) CI proves the
    routing on Linux only in the green direction: no Linux run shows that an internal bridge without gateway mode
    `isolated` reaches a host listener. The red run `gateway-path` of the Mac recipe shows it on Docker Desktop and
    Docker's documentation states it for Linux; #313 accepts that or runs the red run on its host."
  - Alternatives: "Attaching the proxy to the workspace network at runtime from the service (a runtime attachment is
    lost whenever compose re-creates the proxy, which every `up --build` with changed service code does, and it is a
    new write on a compose object); replacing `wks-<instance>-net` in place (Docker cannot change `Internal`, removal
    answers 403 while any workspace of the instance runs, and compose adopts an existing network unchanged);
    `enable_icc=false` (it also cuts workspace-to-proxy); the proxy variables in the image (a rebuild on the learner's
    machine per change) or in the terminal exec only (checks would see no proxy); `HTTP_PROXY`; `NODE_USE_ENV_PROXY=1`
    for every process (an experimental-API warning on stderr on every `fetch`, loopback included) were declined."
  - Consequences: "Changing the `workspaces` block of `docker-compose.yml` (an option or a label) while a workspace
    runs makes `docker compose up` fail after it stopped `egress` (observed on Compose 5.6.1 for an option, `has active
    endpoints`, exit 1, `egress` exited; and for a label, exit 1, `egress` `Exited (137)`), so stop workspaces first. The network `wks-<instance>-net` stays after #293, with no member
    once every workspace has restarted; `docker network rm wks-local-net` removes it and refuses while a workspace still
    uses it."
  - Rollback (`git revert` of the #293 squash commit, then `docker compose up -d --build`): the service uses
    `wks-<instance>-net` again (adopting it if it still exists) and #92 re-creates each stopped workspace on it at its
    next start. Compose re-creates `egress` on network `egress` only and leaves `wks-<instance>-internal` in place
    (observed for #293: `up` exit 0); a later roll forward re-attaches `egress` to it (observed). A workspace still
    running on `wks-<instance>-internal` after the revert has no way out at all until it stops: its network has no
    route and no proxy any more. Then, once no workspace runs on it, `docker network rm wks-local-internal`.
- #320 (Proposed), 2026-12-04. The egress proxy half-closes toward the client and reads until the client's FIN, so a
  client that keeps sending after the server's clean close or after a refusal no longer gets a reset before the drain
  deadline. Proposed until Stepan accepts it in the #320 PR; the text above stays, and the text here wins once
  accepted.
  - Item 15, in the bounds, "10 s for a socket left draining after the other side closed cleanly (then it is destroyed
    and its unsent tail lost)" reads "10 s for a socket left draining after the other side closed cleanly; toward the
    client, after the server's clean close and after a `403`, `502`, `503` or `504`, the proxy writes what is queued,
    sends its FIN, reads and drops whatever the client still sends, and closes at the client's FIN (then it is
    destroyed at the 10 s mark; a client still sending then gets a reset and loses what it had not read, as does
    whatever the proxy had not yet written)". This bound is the only one after the server's close: the inactivity
    bound restarts on every byte the client sends.
  - Item 15, after "never a header or tunnel content.": "After the server's clean close the tunnel's end line is written
    when the client side closes, so its duration includes the wait for the client's FIN. Its `end` stays `upstream`
    also when the drain deadline or a client reset cuts the client side, so the line does not show whether the client
    read the tail. `bytesDown` counts what the proxy read from the server and `bytesUp` what it wrote to the server, so
    the bytes the proxy dropped are in neither, and a full `bytesDown` does not mean the client received it."
  - Residual (6) of the #293 entry is closed: a client that keeps sending after the server's clean close now receives
    the whole tail (the 512 KiB case of #293 is case 17 of `services/workspace/test/unit/egress/server.test.ts`, red on
    the code before #320). Its text in the #293 entry stays as history, and residual (7) keeps its number.
  - Item 15 gains residual "(8) A request the proxy answers `400`, `405`, `408` or `431` is closed as soon as the status
    is written, so a client that keeps sending and reads late may lose the status to the reset (the mechanism of the
    closed residual (6); inferred, not run; follow-up #330)."
  - Rollback (`git revert` of the #320 squash commit, then `docker compose up -d --build`): the proxy again closes the
    client socket as soon as the server's tail or the refusal status is written, so a client that keeps sending gets a
    reset again and may lose what it had not read; no state is involved.
- #284 (Proposed), 2026-12-04. The slot observer: a check's cleanup is confirmed from outside the slot uid. Proposed
  until Stepan accepts it in the #284 PR; the text above stays, and the text here wins once accepted.
  - Item 12, Identity, "so no process of an earlier check of the slot runs beside a later one (except residual 8)."
    reads: "so no process of an earlier check of the slot runs beside a later one, while the conditions of Image hold
    (residual 8). The observer of Cleanup runs as
    uid and gid 1999: no slot's uid, not uid 1000 and not root, with no passwd entry in the image of item 10; it
    owns no file in that image, nor on the volume, where only root, uid 1000 and the slot uids create files, and it
    writes nothing. Nothing but the observer runs as uid 1999, so observers of different slots, which could trace
    one another, run only the service's script."
  - Item 12, Cleanup, "empties the slot directory and exits 0 (clean), 4 (processes left), 5 (files left), 7 (both)
    or 6 (it could not read `/proc`)." reads: "empties the slot directory and exits 0 (none left), 4 (processes
    left), 5 (files left), 7 (both) or 6 (it could not read `/proc`)."
  - Item 12, Cleanup, "A process of the slot uid left by learner code can end the cleanup or keep it from running.
    Its result is therefore an input to the slot-trust rule, never a bound by itself." reads: "A process of the slot
    uid left by learner code can end the cleanup or keep it from running, and in principle make it exit 0 while that
    process survives (residual 8). So the cleanup's exit 0 is not `clean` by itself: the service then creates and
    starts, by the same container Id, a second detached exec, the observer (nothing attached, no TTY, `WorkingDir
    /`, `Env` only `PATH=/usr/bin:/bin`), as uid and gid 1999 (Identity), which no process of the slot uid or of
    uid 1000 can signal or trace (item 5: no exec has a capability). It runs no program but `/bin/sh`, `/bin/cat` and `/bin/sleep`, all named by
    absolute path.
    It first checks that `kernel.pid_max` is at least 4,194,304, that it can read the status of pid 1, the
    container's init, and that the last pid the container's pid namespace allocated (the fifth field of
    `/proc/loadavg`) changes across a subshell it starts itself; it exits 6 when any check fails or `pid_max`,
    `/proc/loadavg` or `/proc/uptime` cannot be read. Then, in one window, it reads the time since boot
    (`/proc/uptime`) and that last pid, reads the `State:` and `Uid:` lines of every `/proc/<pid>/status` and, for a
    zombie of the slot uid, its `Threads:` line, reads them all a second time when the first scan counted none, and
    reads the last pid and the time since boot again. The window is settled when both last-pid reads are equal and
    both time reads are at most 0.2 s apart. While the conditions of Image hold, no pid was allocated during a
    settled window: the last pid comes back to the same value only after more than four million allocations at that
    `pid_max`, and within the container's CPU limit its processes cannot allocate that many in 0.21 s while
    condition (vii) of Image holds; and since a pid is allocated before its process becomes visible in
    `/proc`, one scan can miss a process whose creator was still creating it and then ended before its own entry was
    read, and the second scan lists such a process, because its creator ended before the second scan began. The
    observer counts every entry whose real uid is the slot uid, except a
    zombie with at most one thread. It exits 0 at the first settled window in which both scans counted none;
    otherwise a round ends at its first settled window or after 20 windows, and after a one-second pause the next
    round begins, up to five rounds; then it exits 4 when a settled window counted an entry and 8 when no window
    settled. Only the observer's exit 0 is `clean`: every other exit of the observer, every exit of the cleanup
    other than 0, and every refusal, error or expired wait of either exec is a result other than `clean`
    (`unsettled` for the observer's exit 8). The service waits for the observer as for the cleanup, at most 30 s
    after Docker answered its start. It starts no observer for a cleanup it started without waiting for its end (a
    `terminate` called after the shutdown began); a `terminate` already waiting when the shutdown begins still runs
    the observer after a cleanup exit 0, and the shutdown does not wait for it. The runner releases the slot only
    when `terminate` resolved, after both. A cleanup's result is therefore an input to the slot-trust rule, never a
    bound by itself."
  - Item 12, Slot trust, "and a later check's material only as residual 8 states." reads: "and of a later check in
    another slot only what residual (2) lets uid 1000 have; its own slot runs no later check before that stop
    while the conditions of Image hold (residual 8), because only an observer that counted no process of the slot
    uid gives `clean` (Cleanup)."
  - Item 12, Image, "The image provides `/bin/sh` with `kill`, `read` and `case` built in, `/proc`, and `sleep`,"
    reads: "The image provides `/bin/sh` with `kill`, `read`, `case` and `[` built in, `/bin/cat`, `/bin/sleep`, `/proc`, and
    `sleep`,"
  - Item 12, Image, gains at its end: "The observer of Cleanup gives `clean` with the meaning Cleanup and residual
    (8) state only while these conditions hold: (i) the container runs on a Linux kernel and sees the kernel's own
    `/proc`, mounted without `hidepid`; (ii) the programs the observer runs (`/bin/sh`, `/bin/cat`, `/bin/sleep`), the files and
    libraries they load and every directory on their paths cannot be written by uid 1000 or a slot uid (the root
    file system is read-only); (iii) every exec runs with item 5's `CapDrop: ALL` and `no-new-privileges`; (iv)
    nothing but the observer runs as uid 1999 (Identity); (v) the container's CPU limit is at most 16 CPUs and its
    pids limit at most 32,768, the most the service's configuration accepts; (vi) the Docker host's
    `kernel.pid_max` is at least 4,194,304; (vii) no process in the container creates and ends processes or threads
    faster than 650,192 per second of CPU (about 1.5 microseconds each), an assumption about the kernel's cost that
    is not measured for native code (a python3 generator reached about 14,000 for #284). The observer exits 6 where
    it can tell that (i) does not hold and when (vi) does not, so a host below that `pid_max` ends every cleanup
    `no-proc` and stops the container at every check."
  - Item 12, Residuals, (5): "a uid 1000 process that fills it can make the cleanup exit 2 (`unexpected-exit`) or
    keep it from starting, with the same stop." reads: "a uid 1000 process that fills it can make the cleanup exit 2
    (`unexpected-exit`) or keep the cleanup or the observer from starting, with the same stop."
  - Item 12, Residuals, (8) reads: "(8) A process of the slot uid left by learner code can stop every later process of
    its uid before it runs and read and write its memory, code included, so in principle it can make a cleanup exit
    0 while it survives; no such forgery was built or measured. The observer of Cleanup does not run as the slot uid
    and gives `clean` only for a settled window whose two scans counted no process of the slot uid. While the
    conditions of Image hold, that means no process of the slot uid was alive or being created at the end of that
    window, and none can start before the slot's next setup; so such a process ends the check's cleanup with a
    result other than `clean`, and the slot runs no later check (Slot trust). A process of any uid, the terminal's
    included, that keeps starting processes through every window of the observer, or keeps the container's CPU so
    busy that no window ends within 0.2 s, leaves none settled: the result is `unsettled`, or `timed-out` when the service's 30 s wait for the observer ends first,
    and the container stops as after any other result, which ends the terminal session too; how often work in a
    terminal does that is not measured."
- #332 (Proposed), 2026-12-04. Deployment on a VPS (ADR-0014). Proposed until Stepan accepts it in the #332 PR; the
  text above stays, and the text here wins once accepted.
  - Alternatives, the bullet "VPS: access from anywhere, ..." reads: "VPS on the internet: declined; a VPS reachable
    only from the learner's tailnet is ADR-0014, which relies on the isolation of items 1, 5, 6 and 15 as amended by
    #293."
  - Alternatives, the bullet "(#31) A socket proxy, userns-remap or rootless Docker: declined ..." gains: "On the VPS
    of ADR-0014 the socket is root on a host shared with other services; Stepan accepts that in the #332 PR as
    ADR-0014 residual 1, and the decline stands."
  - Consequences, "Docker Desktop (or an equivalent) is required on the learner's machine." reads: "Docker Desktop on
    the learner's machine, or a Linux host with Docker Engine 28 or later under ADR-0014."
  - Item 6, #293 Linux paragraph, precondition (e), "#313 accepts that or runs the red run on its host." reads:
    "ADR-0014 item 9 (#313) accepts that; no red run is made on the VPS." After the paragraph: "On the VPS of
    ADR-0014 the stack, deployed by #313, runs as project `academy-vps` and instance `vps`, so the probes run there
    unmodified (precondition (a))."
- #38 (Proposed), 2026-12-04. The transcript store (ADR-0013). Proposed until Stepan accepts it in the #38 A1 PR;
  the text above stays, and the text here wins once accepted.
  - Item 1, "with the Docker socket bind-mounted (`/var/run/docker.sock`), `course/` read-only at `/course`," reads
    "with the Docker socket bind-mounted (`/var/run/docker.sock`), `course/` read-only at `/course`, the compose
    named volume `transcripts` writable at `/transcripts` (the transcript store, ADR-0013),". The socket stays the
    service's whole grant over workspaces; the store holds nothing the service executes, and from #327 on it holds
    copies of session files.
  - Item 14, "Where copies can go", gains after "(the agent CLI's transcripts and its record of the approval)": "; the
    transcript store (ADR-0013) when a capture copies a session file, in every form but the
    occurrences the capture replaces (ADR-0013 item 5, residual 1)".
- #330 (Proposed), 2026-12-05. The egress proxy's own error answers half-close toward the client like its refusals,
  so a client that keeps sending, but sends no further request other than a `CONNECT`, and reads before the drain
  deadline receives a `400`, `405`, `408` or `431`. Proposed until Stepan accepts it in the #330 PR; the text above
  stays, and the text here wins once accepted.
  - Item 15, the bound as amended by #320, "toward the client, after the server's clean close and after a `403`,
    `502`, `503` or `504`," reads "toward the client, after the server's clean close and after a `400`, `403`, `405`,
    `408`, `431`, `502`, `503` or `504`,".
  - Item 15, after the #320 sentences that follow "never a header or tunnel content.": "A connection is answered once.
    After a `400`, `405`, `408` or `431` the proxy reads and drops what the client still sends, a request body
    included. A `CONNECT` completed on that connection afterwards gets no decision, no log line and no slot, and the
    connection stays until the client's FIN or the 10 s bound above, because Node parses nothing after a `CONNECT`. A
    further request other than a `CONNECT` on an answered connection, behind a `405` or completed after a `408`,
    closes it at once, ahead of the client's FIN and of the 10 s bound above, because Node would keep every such
    request until the drain deadline; a client that sent it and reads late may lose the `405` or `408`. A `400` or
    `431` leaves the parser in its error, so no request follows them. The `405` writes one log line per connection;
    the `400`, `408` and `431` write none. A request without `Host`, or with an `Expect` other than `100-continue`,
    gets the `405` too, and on an answered connection the same cut; Node would otherwise answer it itself, with a
    `400` that closes the connection at once or a `417` that on an answered connection is never sent while Node keeps
    the request. The `405` carries no `Date` header, like the proxy's other answers."
  - Residual (8) of the #320 entry is closed, except for a client that sends a further request other than a `CONNECT`
    on an answered connection (behind a `405`, or completed after a `408`) and reads late: cases 20 to 24 of
    `services/workspace/test/unit/egress/server.test.ts`, red on the code before #330, deliver each status to a client
    that keeps sending and reads late. Its text in the #320 entry stays as history.
  - Rollback (`git revert` of the #330 squash commit, then `docker compose up -d --build`; revert it before any revert
    of #320, whose helper it uses): the proxy again closes the connection as soon as a `400`, `405`, `408` or `431` is
    written, so a client that keeps sending may lose the status to a reset, and a request without `Host` or with an
    unknown `Expect` gets Node's own `400` or `417` again; no state is involved.
- #75 (Proposed), 2026-12-15. Bug-hunt checks. Proposed until Stepan accepts it in the #75 PR; the text above stays,
  and the text here wins once accepted.
  - Item 12 as amended by #199, "A lesson's `command` check runs in the lesson's own container, never as the
    learner.", reads: "A lesson's `command` check, and its `bug-hunt` check run as a platform command check (#75),
    runs in the lesson's own container, never as the learner. For a `bug-hunt` check the checks tar holds only the
    platform grader `bug_hunt.py` and `key.json`, the lesson's answer key reduced to the fields grading reads."
    In a lesson with no `command` check, that reduced key is the first grader material to reach the slot directory;
    it gets there through the same path, owner, mode and cleanup as a command check's `checks/`.
- #37 (Proposed), 2026-12-15. The rubric mentor: a `rubric` check runs the agent CLI in print mode on its own exec,
  with the agent key; the route is ADR-0010 item 14 and the result mapping ADR-0007, both as amended by #37. Proposed
  until Stepan accepts it in the #37 PR; the text above stays, and the text here wins once accepted.
  - Item 12 as amended by #199 and #75, "**Checks** (#34). A lesson's `command` check, and its `bug-hunt` check run
    as a platform command check (#75), runs in the lesson's own container, never as the learner." reads: "**Checks**
    (#34, #37). A lesson's `command` check, its `bug-hunt` check run as a platform command check (#75), and the
    mentor run of its `rubric` check (#37), run in the lesson's own container, never as the learner." The #75
    sentences on a bug-hunt check's checks tar stay.
  - Item 12 as amended by #199, **Exec**, "stdin, stdout and stderr attached, no TTY, no `Env` (item 14)." reads:
    "stdin, stdout and stderr attached, no TTY, no `Env` (item 14), except the mentor exec below."
  - Item 12 gains a part after **Exec**: "**Mentor exec** (#37). The exec of a rubric check is the check exec above
    plus `Env` holding exactly `ANTHROPIC_API_KEY=<key>`, or nothing when the service has no key: the seventh exact
    allowlist of `services/workspace/src/docker/spec.ts`, chosen only for a run the route marks as a mentor run. Its
    checks tar holds only the rubric file and its parent directories, never the rest of the lesson's `checks/`; a
    rubric path that names no file there ends the run `not-started` with stage `checks-missing` before any exec. Its
    `<run>` is built by the service, every value single-quoted: `cd "$ACADEMY_GRADER_SCRATCH" && exec
    /opt/claude/bin/claude -p <prompt> --bare --strict-mcp-config --add-dir '/workspace/home/work' --output-format
    json --json-schema <verdict schema> --max-budget-usd <cap> --max-turns 30 --model <id> --tools "Read,Glob,Grep"
    --disallowedTools "mcp__*" --no-session-persistence`. Its cwd is the slot directory, its HOME the setup's fresh
    `<slot directory>/home`, the rubric lies inside cwd at `checks/<file>`, and the learner's work dir is reachable
    only through `--add-dir`. `--bare` takes auth only from `ANTHROPIC_API_KEY`, so the learner's `/login`
    credentials are never used, and skips hooks, LSP, plugin sync, auto-memory and CLAUDE.md discovery.
    `--strict-mcp-config` with no `--mcp-config` starts no MCP server from any configuration source.
    `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD` is never set on this exec, so no CLAUDE.md or `.claude/rules` of
    the work dir is loaded. The model's tools are Read, Glob and Grep, MCP tools are denied, and no session file is
    written. Skills, commands and subagents are still loaded from the `--add-dir` directory, but with these tools
    there is no Skill or Agent tool to invoke them. Learner configuration in the work dir starts no process under
    this run line: measured on CLI 2.1.311 (measurement A of the CLI bump procedure below), with a positive control
    in which three planted markers appeared. The claim holds only while the flags above, cwd = slot directory and the
    unset variable stay, and while every CLI bump repeats the procedure."
  - Item 14, "Entry", "Only as `ANTHROPIC_API_KEY=<value>` in the `Env` of the terminal shell's exec create body
    (item 13)." reads: "Only as `ANTHROPIC_API_KEY=<value>` in the `Env` of the terminal shell's exec create body
    (item 13) and in the `Env` of a mentor exec create body (item 12, Mentor exec)." The sentence as amended by #199
    and #293, "Never in the container create body (...), any other exec, any `Cmd` element or the image.", stays:
    the mentor exec is one of the two bodies the first sentence names, and its `Cmd` holds no key.
  - Item 14, "Who can read it", gains: "During a mentor run, the agent CLI and every process it starts, as the slot
    uid; under its run line no process configured by the learner starts (Mentor exec, with the gaps of residual (R7)
    below). uid 1000 cannot read their `/proc/<pid>/environ`: another uid fails the `PTRACE_MODE_READ_FSCREDS` check,
    the rule by which a slot uid cannot read a shell's (I-c12 measures that direction); root and whoever holds the
    Docker socket can. The learner already holds the same key in the terminal."
  - Item 14, "Where copies can go", gains: "A mentor run leaves no session file (`--no-session-persistence`, and its
    HOME is the slot's, emptied before each run). Its end line
    carries the CLI's stdout, from which the check route (ADR-0010 item 14 as amended by #37) replaces the key and
    its JSON-string form with ADR-0013 item 5's marker before the line leaves the service, so a key the model echoes
    into its feedback reaches neither web nor Postgres, except as residual (R3) states."
  - Item 14, "Consumers", "The terminal shell only." reads "The terminal shell and the rubric mentor (#37, item 12,
    Mentor exec)." The sentence as amended by #199, "Lesson checks (#34) never get it in their environment: ...",
    reads with "Lesson `command` checks (#34)" for "Lesson checks (#34)". "Agent-eval checks (#39) and the mentor
    (#37) are added here by their own amendment, each on its own exec." reads "Agent-eval checks (#39) are added here
    by their own amendment, on their own exec."
  - Residuals of the mentor exec. (R2) Read follows symlinks: an artifact the learner symlinks to a file the slot uid
    can read lets the mentor read it and paraphrase it in its feedback; the slot's `checks/` holds only the rubric,
    so no other check material of the lesson is there to read. (R3) A key the model splits or paraphrases is not
    replaced. The runner cuts stdout at 64 KiB before the route replaces the key, so a key that straddles the cut
    leaves an unreplaced prefix in the line sent to web; such a stdout is no parseable JSON, and web stores nothing
    from it (ADR-0007 as amended by #37, `mentor: no-verdict`). (R5) uid 1000 reads the mentor's arguments in
    `/proc/<pid>/cmdline`: the prompt template, the rubric file name, the artifact globs, the model, the cap and the
    `--add-dir` path; no rubric content and no key. (R7) Measurement A ran with no key and no network, so the CLI
    stopped at its first API call: a process the CLI would start only after a model turn is not covered, and the
    directory-source plugin did not install even in the positive control, so an installed plugin is not covered
    either. Installing a plugin would write under the CLI's HOME (inferred, not measured), which is the slot's and is
    emptied each run. Stepan's acceptance run after the deploy repeats the marker check with a real key.
  - **CLI bump procedure.** No probe script is committed, so the procedure lives here. A version bump of the agent
    CLI in the image (item 10) repeats measurements A and B on the new image before it merges; any result other than
    the pass below blocks the bump and reopens the mentor's run line. Every run uses the new image, `--network none`
    and never a key (no `-e` or `--env-file` carrying `ANTHROPIC_API_KEY`), and its shell script is fed on stdin
    (`docker run -i ... <image> sh -s <args> < <script>`), so no file is mounted. `<run line>` is what `mentorRun`
    prints for a rubric check with the default settings, after `pnpm --filter @academy/workspace build`, run from the
    repository root: `node --input-type=module -e 'import { mentorRun } from
    "./services/workspace/dist/checks/mentor.js"; console.log(mentorRun({ id: "plan-rubric", rubric:
    "checks/rubric-plan.md", artifacts: ["plan.md"] }, { model: "claude-sonnet-5-5", budgetUsd: "1.00" }).run)'`.
    Because the line ends in `exec`, every run of it is wrapped as `( <run line> ) > out 2> err`.
    - Measurement B (the slot uid). `docker run -i --rm --network none --user 2000:2000 --read-only --tmpfs /tmp
      --tmpfs /workspace/home/work --tmpfs /workspace/.academy-grader/2000:uid=2000,gid=2000,mode=0700 -w / <image>
      sh -s /workspace/.academy-grader/2000 < <script>`, where the script creates `home/`, `tmp/` and
      `checks/<rubric file>` in the slot directory `$1`, exports `HOME`, `TMPDIR` and `ACADEMY_GRADER_SCRATCH` into
      it, runs the wrapped run line, and prints the exit code, the number of stdout lines, stdout and stderr. Pass:
      exit 1, stdout exactly one line holding `"is_error":true` and `"terminal_reason":"api_error"`, stderr empty.
    - Measurement A (learner configuration). Two fresh containers, each `docker run -i --rm --network none <image>
      sh -s < <script>`. The script plants in a work dir `/tmp/w`: `.claude/settings.json` and
      `.claude/settings.local.json` holding `env`, `apiKeyHelper`, `statusLine`, a SessionStart hook,
      `enableAllProjectMcpServers: true`, and a directory-source `extraKnownMarketplaces` plus `enabledPlugins` entry
      for a plugin with an MCP server, an LSP server and a SessionStart hook; and a top-level `/tmp/w/.mcp.json` MCP
      server. Every command they configure is `touch /tmp/marker-<name>`. The slot directory is `/tmp/s` with `home/`
      and `checks/<rubric file>`; the script exports `HOME=/tmp/s/home` and `ACADEMY_GRADER_SCRATCH=/tmp/s` before
      the run line runs, so its `cd "$ACADEMY_GRADER_SCRATCH"` lands in `/tmp/s`. Run 1 (the design): the run line
      with `/tmp/w` as the `--add-dir` value. Run 2 (positive control): cwd `/tmp/w`, the run line without `--bare`,
      `--strict-mcp-config` and `--add-dir`. In both runs the CLI is started as `timeout -s KILL 150 <cli> ...`,
      because the positive control never returns by itself (measured: it hung for over 2 minutes, the markers present
      when it was killed), and an unbounded run blocks whoever runs the procedure. `ls /tmp | grep marker-` runs 6 s
      after the CLI ended. Pass: run 1 exits 1 by itself (not 137, the kill) and leaves no marker; run 2 leaves at
      least one of `marker-apikeyhelper`, `marker-settings-hook` and `marker-top-mcp`. A control with no marker
      proves nothing and fails the procedure.
    Nothing enforces that a bump author reads this; the CLI version pin of the image is the only trigger.
- #39 (Proposed), 2026-12-23. Hidden-task checks: a `hidden-task` check runs as two execs in one check run, the
  agent CLI with the agent key on a copy of the work dir, then the lesson's `verify` without it; the route is ADR-0010
  item 14 and the result mapping ADR-0007, both as amended by #39. Proposed until Stepan accepts it in the #39 PR; the
  text above stays, and the text here wins once accepted.
  - Item 12 as amended by #37, "**Checks** (#34, #37). A lesson's `command` check, its `bug-hunt` check run as a
    platform command check (#75), and the mentor run of its `rubric` check (#37), run in the lesson's own container,
    never as the learner." reads: "**Checks** (#34, #37, #39). A lesson's `command` check, its `bug-hunt` check run as
    a platform command check (#75), the mentor run of its `rubric` check (#37) and both execs of its `hidden-task`
    check (#39) run in the lesson's own container, never as the learner."
  - Item 12, **Scratch**, gains: "The same tar also puts `/workspace/.academy-grader/<uid>.hidden`, owned by the slot
    uid, mode 0700, the copy root of a hidden-task run (Hidden-task execs below). The platform puts no grader material there;
    learner code of either exec can (Hidden-task residuals H2, H3).
    Neither the setup nor the cleanup empties it: exec A of a hidden-task run empties the whole root before it
    copies, and exec B's `<run>` removes only the copy `work` after verify. A copy left by any other end of the run,
    whatever any process of either exec wrote into the root outside `work`, and whatever a learner child of verify
    writes into the root after that removal until exec B's cleanup (Hidden-task residual H6) stay until that slot's
    next hidden-task run or `DELETE W`, at most one copy per slot."
  - Item 12, **Exec**, as amended by #37, "except the mentor exec below" reads "except the mentor exec and the agent
    exec of a hidden-task run below".
  - Item 12, **Mentor exec**, "chosen only for a run the route marks as a mentor run" reads "chosen only for a run
    the route marks as a mentor run or as the agent exec of a hidden-task run (Hidden-task execs)".
  - Item 12, **Cleanup**, "A check whose exec start succeeded ends with one cleanup unless the service process ends
    without its shutdown (residual 3): `CheckProcess.terminate`, called once per check by the runner of ADR-0010 item
    14." reads "A check whose exec start succeeded ends with one cleanup per exec it started unless the service
    process ends without its shutdown (residual 3); a hidden-task run that switched to exec B has two, exec A's
    between the execs and exec B's at the end: `CheckProcess.terminate`, called once per exec by the runner of
    ADR-0010 item 14, for exec A between its execs, awaited, and for exec B after the end."
  - Item 12 gains a part after **Mentor exec**: "**Hidden-task execs** (#39). A hidden-task run is two execs in one
    slot, one after the other, inside one run of the runner of ADR-0010 item 14. Exec A has the mentor exec's body
    (the agent key in `Env`); its checks tar holds only the lesson's `task` file and its parent directories. Its
    `<run>`, built by the service with every value single-quoted, sets the copy root `<slot directory>.hidden` to
    0700, makes every entry under it writable for its owner and empties it (exit 113 when it cannot), copies the
    setup's working directory, the work dir resolved by the setup's `cd -P`, with `cp -a` to `<copy root>/work` (on a
    failure of the copy or of the `cd` into it, it removes the partial copy and exits 114), and runs `timeout -s KILL
    <share> /opt/claude/bin/claude -p --output-format json --permission-mode bypassPermissions --max-budget-usd
    <lesson budgetUsd in whole cents, rounded down, at least 0.01> --model <WORKSPACE_MENTOR_MODEL>
    --no-session-persistence` in the copy, with the task file on its stdin, its stdout in `<slot
    directory>/agent.json` and its stderr discarded. It then prints, with `python3 -I`, one JSON object with only
    those scalar values of `subtype`, `is_error`, `terminal_reason` and `api_error_status` in that file that are at
    most 64 characters long, never `result` (nothing when the file is no JSON object), and exits with the code `timeout` returned: the CLI's own, or 137 when a KILL ended
    the CLI, the share's or any other. `<share>` is a third of the check's `timeoutSec`, rounded down, at least 1
    (`timeout` reads 0 as no limit, #669). Without
    `--bare` the CLI loads the copy's project configuration (AGENTS.md when the copy has no CLAUDE.md, `.claude/`
    settings, hooks, skills, commands and subagents, `.mcp.json` servers) and every tool is allowed; a project
    SessionStart hook runs before the CLI's first API call (measurement C). The `<run>` passes the task text as no
    argument. When exec A ended with an exit, the service reads its exit code and parses its stdout with the schema of
    that object, and either ends the run (copy failed,
    budget stop, agent or API error, or no result; ADR-0007 as amended by #39) or ends exec A with the cleanup of
    this item and starts exec B only when that cleanup's observer reported `clean`. Exec B is the check exec above,
    with no `Env`; its checks tar is the lesson's `checks/` without the `task` file, read before exec A started, and
    its setup empties the slot directory and unpacks it again. Its `<run>` sets the copy root to 0700, changes into
    `<copy root>/work` with `cd -P`, refuses any other `$PWD` (exit 112), runs `python3 -I <checks dir>/<verify>`,
    makes the copy writable for its owner, removes the copy `work` (nothing else of the copy root) and exits with
    verify's code. Learner code of either exec runs as the slot uid and can write anything that uid can write, as
    learner code of any command check can (residuals of this item and of item 15): among it the channels of the
    run, exec A's stdout, `agent.json`, the copy root, the slot directory and exec B's stdout (Hidden-task residuals
    H2, H3, H4), and also `/tmp`, `/dev/shm` and the CONNECT targets the egress proxy logs. Of the run's channels the
    service parses exec A's stdout to a token, relays exec B's stdout redacted in the end line, and reads nothing
    else. The workspace service and the run lines put neither the task text nor the agent's answer into exec B's
    checks tar, the workspace service's own end line and log lines, or the run lines (any argument a `<run>`
    passes); the egress proxy's log lines are not among them, they carry the target names learner code chose
    (Hidden-task residual H2). Exec B's checks tar holds no
    task file; exec A's stdout is what the run line's filter prints, plus any bytes learner code in exec A writes to
    it directly; the filter drops `result` and every value over 64 characters, the values it prints come from
    `agent.json`, which learner code in exec A can write (Hidden-task residual H4), and the service only parses that
    stdout and puts nothing of it into any line or the end line's object but the token and, in a log line, whether
    it was cut at 64 KiB. The end line relays verify's
    stdout as verify and the learner code it starts print it (Hidden-task residual H2). That is all this part
    guarantees about them; it says nothing about what learner code writes elsewhere as the slot uid, and every
    command check of the lesson already unpacks the whole `checks/`, the task file included, where learner code can
    read it (residual (1) of this item; Hidden-task residual H2 below)."
  - Item 14, "Entry", as amended by #37, "and in the `Env` of a mentor exec create body (item 12, Mentor exec)" reads
    "and in the `Env` of a mentor exec create body, which the agent exec of a hidden-task run also uses (item 12,
    Mentor exec and Hidden-task execs)".
  - Item 14, "Who can read it", gains: "During exec A of a hidden-task run, the agent CLI and every process it or
    the learner's project configuration starts, as the slot uid: hooks, MCP servers, and every command the agent
    runs, the learner's Makefile and tests included. This is learner-controlled code with the key in its
    environment; the learner already holds the same key in the terminal (Consumers). No process of exec A survives
    into exec B (item 12, Hidden-task execs), and exec B has no key in its environment. Neither exec runs as uid
    1000."
  - Item 14, "Where copies can go", gains: "A hidden-task run leaves no session file (`--no-session-persistence`, a
    HOME the next setup empties). Learner code in exec A can write the key into the copy, which verify may print;
    the service replaces the key in verify's stdout before it builds the end line's object, and the end line is
    redacted as the mentor's is (ADR-0010 item 14 as amended by #39). That code can also write the key into
    `agent.json`, exec A's stdout or anywhere else the slot uid can write, the egress proxy's decision log included
    (Hidden-task residual H2), as the terminal can with the key it holds; the service puts nothing of exec A's stdout into any line but the token and, in
    a log line, whether it was cut at 64 KiB."
  - Item 14, "Consumers", as amended by #37, "The terminal shell and the rubric mentor (#37, item 12, Mentor exec)."
    reads "The terminal shell, the rubric mentor (#37, item 12, Mentor exec) and exec A of a hidden-task run (#39,
    item 12, Hidden-task execs)." "Agent-eval checks (#39) are added here by their own amendment, on their own
    exec." is removed: this amendment adds them.
  - Residuals of the hidden-task execs. (H1) Exec A runs learner-controlled code with the agent key, so that code can
    spend the key until exec A's cleanup, and after a service crash until the container stops (residual 3); the
    CLI's own `--max-budget-usd` does not bound spend by processes it did not start. (H2) The task text and the
    agent's output reach learner-controlled code in exec A: the learner's hooks receive the prompt and the tool
    outputs, and that code can read the task file, `agent.json` and the copy, write any of them anywhere the slot uid
    can write, as learner code of any command check can (`/tmp` and `/dev/shm`, where uid 1000 reads; the egress
    proxy's decision log, which records the CONNECT target that code chooses, so a target name can carry text it
    read; data sent to allowed hosts is item 15 residual (1)), open the copy root to other uids (each exec's `<run>` sets it to 0700 again at its start), or leave them
    in the copy, where exec B's verify and the learner code it starts can print them into the end line web stores.
    uid 1000 also reads the arguments of the agent's commands in `/proc/<pid>/cmdline` (residual 2). Outside exec A
    the task text was readable to learner code before #39: every command check of the lesson unpacks the whole
    `checks/`, the task file and any reference solution of the hidden change (lesson 08's `checks/reference-change/`)
    included, and a command check that runs the learner's code (lesson 08's `visible-change-gate` runs its `make`)
    lets that code read them, print them into the line web stores or copy them into the work dir (residual (1) of
    this item, which #100 closes by making `checks/` unreadable to learner code). A copy left in `<uid>.hidden` (H6)
    is readable by learner code of every later check of the same slot uid. What #39 itself guarantees is only that
    the workspace service and the run lines put neither the task text nor the agent's output into exec B's checks
    tar, the workspace service's own end line and log lines, or the run lines (any argument a `<run>` passes). The
    egress proxy's log lines are not among them: they carry the CONNECT target names learner code chose. Exec A's stdout is not among them: it is what the
    run line's filter prints from `agent.json` plus any bytes learner code in exec A writes to it directly (H4), and
    the service puts nothing of it into a line but the token and, in a log line, whether it was cut at 64 KiB. The
    end line relays verify's stdout as verify and the learner code it starts print it, so it can carry what that code
    found in the copy. Accepted for #39 (Stepan): the learner
    configures that code, and knowing the task lets the learner do only what H3 already allows. (H3) The check
    measures what the learner's configuration makes happen in the copy: a hook that writes the change itself passes.
    Exec B's checks tar holds the whole `checks/` but the task file, a reference solution of the hidden change
    included, so learner code verify starts can copy that solution into the copy before verify's probes read it;
    content decides whether a reference solution ships in `checks/` (a #39 follow-up). (H4) Learner code in exec A can rewrite
    `agent.json`, and can write any bytes into exec A's stdout directly through `/proc/<pid>/fd/1` of the run line's
    shell, which runs as the same uid; either way it can turn its run into an uncounted agent error (also by
    writing more than 64 KiB there) or a counted budget stop (ADR-0007 as amended by #39); learner hooks run even on a run that ends in an API error (measurement C). (H5) An absolute symbolic link
    inside the work dir that points into `/workspace/home/work` points out of the copy, which verify refuses, while a
    command check on the work dir would accept it. (H6) A copy left by a run that did not reach the end of exec B
    (every end but a verify exit or exit 114, exec B's exit 112 included) stays in `<uid>.hidden` until that slot's
    next hidden-task run or `DELETE W`, readable by learner code of every later check of that slot uid. Exec B's
    `<run>` removes `work` only, so after a verify exit whatever any process of either exec wrote into the copy root
    outside `work` stays the same way, as does whatever a learner child of verify writes into the root after that
    removal until exec B's cleanup ends it; an entry the
    slot uid cannot remove there ends every later hidden-task run of the slot with exit 113 until `DELETE W`, as
    residual 4. uid 1000 can plant such an entry once learner code of the slot uid has opened the copy root (H2;
    measured: exec A's prologue exits 113 after a uid-1000 entry). (H7) The copy (with `frontend/node_modules`) and verify's own 1.2 GB free check
    share the volume, which has no quota (item 5 residual). (H8) Measured on 2.1.311 without a key (measurement C):
    the flags parse, `bypassPermissions` is accepted for a non-root uid and refused for root, stdin carries the
    prompt, a project hook runs. Not measured: AGENTS.md loading, tool runs after a model turn, the exit code of a
    budget stop and the up to 10 minute wait for background commands after the turn; Stepan's acceptance run with a
    real key measures them. (H9) Exec A, exec B and the terminal share the container's 2 GiB memory and CPU limit;
    the OOM killer ends a non-init process and the container runs on (ADR-0010 item 4): a killed CLI exits 137 and
    verify still runs; only a killed keeper ends the container.
  - **CLI bump procedure** gains measurement C (the hidden-task run lines), repeated with measurements A and B on
    every CLI or base-image bump; any result other than its pass blocks the bump as theirs does. No probe script is
    committed, so the commands, the gate script and the pass greps are all here. Unlike A and B, C mounts one
    read-only directory: it holds exec A's and exec B's `<run>` as the built `hiddenTaskTarget` prints them for a
    check with `task: checks/hidden-change/task.md`, `verify: checks/verify_hidden.py`, `timeoutSec: 3600`,
    `budgetUsd: 8` and the current default model (`claude-sonnet-5-5` in the `node -e` line below; edit this
    literal when the default changes), so the lines tested are the lines the service sends. The container is
    bounded at 150 s, removed afterwards and never gets a key. Root only plants what a running workspace has (a
    uid-1000 work dir with AGENTS.md, a file, a 0555 directory and a project SessionStart hook writing a marker to
    `/tmp`; the slot directory and the copy root, owned by 2000, mode 0700); every run line runs as 2000 through
    `setpriv` with `env -i` and the container and setup environment. Run from the repository root with `D` a directory
    that does not exist yet (an absolute path; the first command creates it), `L` a log path outside it and `I` the new image:
    ```
    mkdir -p "$D/mc" && pnpm exec turbo run build --filter=@academy/workspace... > "$D/build.log" 2>&1; echo "build exit=$?"
    (cd services/workspace && node --input-type=module -e '
    const { hiddenTaskTarget } = await import("./dist/checks/hidden-task.js");
    const { writeFileSync } = await import("node:fs");
    const check = { id: "hidden-change", task: "checks/hidden-change/task.md", verify: "checks/verify_hidden.py", timeoutSec: 3600, budgetUsd: 8 };
    const key = { userId: "gate", courseId: "ai-for-developers", lessonId: "08-deploy-and-change" };
    const target = hiddenTaskTarget("ai-for-developers/04-final-project/08-deploy-and-change", key, check, { model: "claude-sonnet-5-5", agentApiKey: null });
    writeFileSync(process.argv[1] + "/runline-a", target.check.run + "\n");
    const step = target.followUp.afterFirst({ exitCode: 0, stdout: "{\"subtype\": \"success\", \"is_error\": false}", truncated: false });
    writeFileSync(process.argv[1] + "/runline-b", step.run + "\n");' "$D/mc"); echo "node exit=$?"
    awk '/^# mc3-begin$/,/^# mc3-end$/' docs/adr/0002-workspace-runtime.md > "$D/gate.sh"
    { timeout 150 docker run -i --rm --name mc-c-gate --network none --read-only --tmpfs /tmp --tmpfs /workspace:mode=0755 -v "$D/mc:/mc:ro" -w / --user 0:0 --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add CHOWN --cap-add FOWNER --cap-add DAC_OVERRIDE "$I" sh -s 2000 < "$D/gate.sh" 2>&1; echo "docker exit=$?"; } > "$L"
    docker rm -f mc-c-gate >/dev/null 2>&1; docker ps -a --filter name=mc-c-gate --format '{{.Names}}'
    ```
    Pass: `build exit=0`, `node exit=0`, `wc -l < "$D/gate.sh"` 47, the last command prints nothing, and on `$L`
    each of these prints the number after it:
    `grep -cE '^exit=1 secs=[0-9]+ stdout-lines=1 stderr-bytes=0$' "$L"` 2 (exec A twice, the second over the
    first's copy, which holds a 0555 directory);
    `grep -cxF '{"subtype": "success", "is_error": true, "terminal_reason": "api_error"}' "$L"` 2 (the filtered
    result of a run with no key);
    `grep -cx 'marker-session-hook' "$L"` 1 (the copy's project hook ran);
    `grep -A1 -x -- '--- copy root' "$L" | grep -cx work` 1;
    `grep -cE '^exit=3 secs=[0-9]+ stdout-lines=2 stderr-bytes=0$' "$L"` 1 (exec B ran the planted verify);
    `grep -cx 'cwd=/workspace/.academy-grader/2000.hidden/work' "$L"` 1 (in the copy);
    `grep -cE '^exit=114 secs=[0-9]+ stdout-lines=0 ' "$L"` 1 (a work-dir file unreadable to 2000);
    `grep -A1 -E '^--- copy root after (B|A3)$' "$L" | grep -cx '(end)'` 2 (exec B removed the copy, the failed
    copy left the root empty);
    `grep -cx 'docker exit=0' "$L"` 1.
    The gate script, between its two marker lines, fed on stdin as `sh -s 2000`:
```
# mc3-begin
# Measurement C (rev 3): root only plants what a running workspace has, then each run drops to the slot uid.
# Input: /mc/runline-a (exec A's run line, printed from built code); optional /mc/runline-b (exec B's).
set -u
u="$1"; s="/workspace/.academy-grader/$u"; r="$s.hidden"
envs() { setpriv --reuid "$u" --regid "$u" --clear-groups env -i PATH="$PATH" LANG=C.UTF-8 DISABLE_AUTOUPDATER=1 \
  HTTPS_PROXY=http://egress:3128 NO_PROXY=localhost,127.0.0.1,::1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
  ACADEMY_CHECKS_DIR="$s/checks" ACADEMY_GRADER_SCRATCH="$s" HOME="$s/home" TMPDIR="$s/tmp" "$@"; }
slot() {
  rm -rf "$s" && mkdir -p "$s/home" "$s/tmp" "$s/checks" && chown -R "$u:$u" "$s" && chmod 700 "$s"
}
run() {
  start=$(date +%s)
  envs sh -c 'cd -P /workspace/home/work && exec /bin/sh "$0"' "$1" > /tmp/out 2> /tmp/err
  echo "exit=$? secs=$(( $(date +%s) - start )) stdout-lines=$(wc -l < /tmp/out) stderr-bytes=$(wc -c < /tmp/err)"
  echo "--- stdout"; cat /tmp/out
}
mkdir -p /workspace/home/work/.claude /workspace/home/work/ro && cd /workspace/home/work
printf '# Agents\nUse make.\n' > AGENTS.md
printf 'hello\n' > app.txt
printf 'x\n' > ro/f
cfg=.claude/settings
printf '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"touch /tmp/marker-session-hook"}]}]}}\n' \
  > "$cfg.json"
chown -R 1000:1000 /workspace/home/work && chmod 755 /workspace/home/work && chmod 555 ro
chmod 1777 /tmp
mkdir -p "$r" && chown "$u:$u" "$r" && chmod 700 "$r"
cp /mc/runline-a /tmp/runline-a && chmod 644 /tmp/runline-a
slot; mkdir -p "$s/checks/hidden-change" && printf 'Add a line to app.txt. CANARY-T39\n' > "$s/checks/hidden-change/task.md"
chown -R "$u:$u" "$s/checks"
echo "=== A1 exec A, uid $u"; run /tmp/runline-a
echo "--- copy"; ls -lan "$r/work"
sleep 6; echo "--- markers"; ls /tmp | grep marker- || echo none
echo "=== A2 exec A again over A1's copy (holds a 0555 dir)"; run /tmp/runline-a
echo "--- copy root"; ls -A "$r"
if [ -f /mc/runline-b ]; then
  cp /mc/runline-b /tmp/runline-b && chmod 644 /tmp/runline-b
  slot; printf 'import os\nprint("cwd=" + os.getcwd())\nprint("files=" + ",".join(sorted(os.listdir("."))))\nraise SystemExit(3)\n' \
    > "$s/checks/verify_hidden.py" && chown "$u:$u" "$s/checks/verify_hidden.py"
  echo "=== B exec B"; run /tmp/runline-b
  echo "--- copy root after B"; ls -A "$r"; echo "(end)"
fi
printf 'secret\n' > /workspace/home/work/zz-private && chown 1000:1000 /workspace/home/work/zz-private
chmod 600 /workspace/home/work/zz-private
echo "=== A3 exec A, a work-dir file unreadable to the slot uid"; run /tmp/runline-a
echo "--- copy root after A3"; ls -A "$r"; echo "(end)"
# mc3-end
```
