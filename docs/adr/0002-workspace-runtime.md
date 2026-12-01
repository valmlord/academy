# ADR-0002: Workspaces: local Docker, one container per lesson

- Status: Proposed (refined by #31; becomes Accepted when Stepan accepts it in the PR); amended by #115 (Proposed), #240 (Proposed)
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
      refuses a non-empty value that is not 1-1024 printable ASCII characters without space, naming the variable and
      the rule, never the value.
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
