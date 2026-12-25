# Academy

A personal learning platform in the spirit of Hexlet. The first course: "AI for developers". All
learning happens in the web interface: theory, a workspace with a terminal and an agent in a Docker
container, checks, mentor review, progress on the dashboard.

Three agent teams build the platform, the course and its design, and the process works like a real product team:
tasks in GitHub Issues, branches, PRs, CI, ADRs. Some platform tasks (`tier:learn`) I write myself,
while the agents design and review.

## Where things are

```
docs/learning-process.md  how learning works (start here)
docs/architecture.md      platform components
docs/adr/                 architecture decisions
docs/courses/<course-id>/ reference program of each course (reference.md)
docs/check-exit-codes.md  how a command check's grader ends, for every course
docs/deploy-vps.md        running the platform on a VPS inside a tailnet (ADR-0014)
packages/lesson-schema/   lesson contract between the teams + validator
course/                   course content (written by the methodologists)
design/                   flows, design system and page prototypes (written by the design team, ADR-0006)
scripts/                  design token validator (ADR-0006)
tests/design/             tests of the design token validator
```

### Citations of working notes

Designs, research notes and judge reviews are working notes kept on the author's machine; they are not
published. Comments and docs cite them by short ids: "design 4.Q5", "design §3", "(design 0.2)",
"decision A5", "deviation D1", "assumption A15", "(Arch A4)", "O N2", "research §2", "round-4 advisory",
"judge_ux round 1", or a bare id such as "(A17)" or "(U1)" that the file does not define. Such an id cites
the notes of the pull request that first added it to that file:
`git log --reverse --format=%s -S '<id>' -- <file> | head -1` prints that commit, whose subject ends with
the pull request number; the pull request names its issue. A citation that names its issue ("the #50 design
notes") says so itself. F, R and AC ids are defined in `design/flows/` and `design/pages/*/acceptance.md`.

## Getting started

Requirements: Node 22, pnpm 10, Docker, git, gh, python3. The line before the last builds the lesson image
`academy-workspace:dev` (several minutes the first time; section Workspace image). The web unit tests launch the
Chromium shell, so the second line installs it.

```bash
pnpm install
pnpm --filter @academy/web exec playwright install --only-shell chromium
pnpm lint && pnpm typecheck && pnpm test && pnpm content:validate
cp .env.example .env
printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env
printf 'WORKSPACE_SERVICE_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env
bash scripts/build-workspace-image.sh
docker compose up -d --build --wait
```

### Chromium on the same Linux host as Docker

With Docker Engine installed on a Linux machine itself, Chromium and Chrome on that machine can fail requests with
`ERR_NETWORK_CHANGED` right after a lesson environment starts, stops, restarts or is reset, in every tab (#204). Each
workspace start and stop adds or removes an IPv6 link-local (`fe80::`) address on a `veth` interface on the host, and
no Docker option prevents it. Docker Desktop on macOS is not affected, its interfaces stay inside its VM. The VPS
setup (`docs/deploy-vps.md`) is not affected either, the browser runs on another device. Docker Desktop on Windows or
Linux, WSL2 and Firefox were not checked.

A workaround, opt-in and at your own risk. Stop running lesson environments first (command under "Workspace
service"; `docker compose restart` leaves them running), run this, then start the stack or run
`docker compose restart`:

```bash
sudo sysctl -w net.ipv6.conf.default.disable_ipv6=1
```

Every interface created afterwards on the host, outside containers, gets no IPv6: Docker `veth` interfaces, network
cards plugged in later and VPN interfaces. A VPN that connects while the setting is on can fail to connect or let
IPv6 traffic go around the tunnel (inferred from kernel behaviour, not tried), so connect a VPN before you run it, or
undo the setting first. Interfaces that already exist keep IPv6. The setting is gone after a reboot: run it again,
then restart the stack. Do not put it in `/etc/sysctl.d`: at boot it can take IPv6 off the machine's own network
card. To undo, run `sudo sysctl -w net.ipv6.conf.default.disable_ipv6=0`; interfaces created in the meantime stay
without IPv6 until they are created again. CI sets the same value on its runner (`.github/workflows/ci.yml`, #201).
A udev rule that took IPv6 off new `veth` interfaces only was tried in #204 and lost the race: one interface still
got its address first.

## Web app

`apps/web` applies the database migrations at startup and exits if the database is down or a migration
fails, so start the database first. It also exits when `BETTER_AUTH_SECRET` is missing, shorter than 32
characters or Better Auth's public default. Append a generated one to the root `.env` without printing
it: `printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env`. Every compose command that reads
the file needs it, including `docker compose up -d --wait db`, and so does `pnpm dev`. Every compose
command also needs `WORKSPACE_SERVICE_SECRET` (at least 32 characters), appended the same way:
`printf 'WORKSPACE_SERVICE_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env`.

The database is not published on the host by default. `pnpm dev`, `pnpm seed` and DB clients reach it only
while the shell that starts it has exported `COMPOSE_FILE=docker-compose.yml:compose.db-port.yaml`, which adds
`127.0.0.1:5432` (`DB_PORT`). While that port is published, a workspace created before #293 that has not
restarted since reaches Postgres as the superuser on Docker Desktop
([ADR-0002](docs/adr/0002-workspace-runtime.md) item 6, residuals 1, 2 and 5); workspaces created or restarted
since #293 cannot reach it (no route out of their network). So stop workspaces first
(command under "Workspace service") and, when done, unset the variable and recreate db without the port:

```bash
# stop workspaces first (see "Workspace service")
export COMPOSE_FILE=docker-compose.yml:compose.db-port.yaml
docker compose up -d --wait db   # the database alone, on 127.0.0.1:5432
pnpm dev                         # http://localhost:3000, reads DATABASE_URL from the root .env
# when done, in the same shell:
unset COMPOSE_FILE
docker compose up -d --wait db   # db recreated without the host port
```

```bash
docker compose up -d --build --wait   # the whole stack, web on http://127.0.0.1:3080 (WEB_PORT)
```

Always pass `--build` after a change: compose tags the images `academy-web:local` and
`academy-workspace-service:local`, and `up` without `--build` reuses stale ones.

### Course content

The catalog and lesson pages read `course/` at request time (ADR-0009). Every directory in it is a course
named by its id, which its `course.yaml` must repeat. The image carries a copy of only the files the web may read of
every course, in `/app/course`: each `<course>/course.yaml`, every listed `module.yaml`, and `lesson.yaml`,
`theory.md`, `task.md` of every listed lesson, plus `quiz.yaml` of every listed lesson with a quiz check, which
only the server reads (it holds the answers); never `checks/` or `starter/`. So a content change
shows up in the compose stack only after `docker compose up -d --build`; `pnpm dev` shows it on reload.
`bash apps/web/scripts/check-image-course.sh` checks the image against the current `course/` and prints the
lines `C1 OK` to `C4 OK`.

`COURSE_ROOT` names the directory that holds the courses, as an absolute path. Unset, `pnpm dev` reads the
repository's `course/`; the image sets `/app/course`; a relative path puts the course pages into their course
error state and logs `web: course read failed: root: COURSE_ROOT: must be an absolute path`. The line
`web: course read failed: root: .: missing` means the course root itself does not exist: `COURSE_ROOT` points
nowhere, or the image was built without `/app/course`; `root: .: no course` means it holds no directory, and
`root: .: unreadable (E...)` that it cannot be listed.

Each line names a course or the root, a file relative to the root and a closed reason, never file contents; a
course id that is not in the id form is printed JSON-quoted. A request logs each failing course it reads once:

- `web: course read failed: course <id>: <file>: <reason>`: that course shows its course error, the others
  read. A `course.yaml` whose `id` is not its directory's name gives `id is not the directory name`.
- `web: lesson outcome recompute skipped: root: <file>: <reason>`: at startup, no outcome was recomputed.
- `web: lesson outcome recompute skipped: course <id>: <file>: <reason>`: at startup, that course's progress
  rows were left alone; the other courses were recomputed.
- `web: lesson outcome recompute skipped: course <id>: no course directory, rows: <n>`: progress rows of a
  course id that has no directory, usually a renamed course; renaming the directory back restores them.
- `export-course: CourseExportError: course <id>: <file>: <reason>` (one per failing course) and
  `export-course: CourseExportError: root: <file>: <reason>`: the image build failed and copied nothing.

`ACADEMY_SKIP_ROOT_ENV` is for isolated test runs that must not read the root `.env`. Unset, which is the
normal case, `pnpm dev`, `pnpm build`, `pnpm seed` and `pnpm test:e2e` load the root `.env` exactly as
before. Exported as `1`, they skip it and print `root .env not loaded: ACADEMY_SKIP_ROOT_ENV=1` on stderr;
any other value stops startup with an error naming the variable. `COMPOSE_ENV_FILES=/dev/null` is the
compose counterpart. Export both in the shell, never in `.env`. Compose then reads no `.env` at all, so an
isolated compose run passes `BETTER_AUTH_SECRET` and `WORKSPACE_SERVICE_SECRET` in its own environment
(`services/workspace/test/manual/isolated-stack.sh` generates throwaway ones).

### Signing in

On a stack without `ACADEMY_PUBLIC_ORIGIN` learners sign up at `/sign-up` and confirm their address by a mailed link;
a deploy with it, such as the VPS, has sign-up off and its one account is the seeded owner (ADR-0008 as amended by
#574). The seed creates or re-keys the owner, the `SEED_EMAIL` user, with a confirmed address. Without SMTP
(`.env.example`) no mail is sent and the confirmation and reset links are written to the web log
(`docker compose logs web`). From the repository root:

1. `ls .env`; if it is missing, `cp .env.example .env`.
2. Append both secrets as above; `grep -c '^BETTER_AUTH_SECRET=' .env` and
   `grep -c '^WORKSPACE_SERVICE_SECRET=' .env` each print `1`.
3. Open `.env` in an editor and add `SEED_EMAIL=...` and `SEED_PASSWORD=...` (8 to 128 characters). The
   file is git-ignored. Never type the password on a command line, where the shell history keeps it.
4. Stop workspaces first (command under "Workspace service"), then
   `export COMPOSE_FILE=docker-compose.yml:compose.db-port.yaml` and
   `docker compose up -d --build --wait` (web applies the migrations, including the auth tables; db gets its
   host port for the seed).
5. In the same shell, `pnpm seed` prints `seed: created` (it builds `@academy/db` and `@academy/lesson-schema`
   first). To keep the password out of `.env`, in zsh: `read -rs "SEED_PASSWORD?Seed password: " && export
   SEED_PASSWORD && SEED_EMAIL=you@example.com pnpm seed; unset SEED_PASSWORD`.
6. Open http://127.0.0.1:3080 and sign in with those values.
7. `unset COMPOSE_FILE` and `docker compose up -d --wait db`: db loses its host port again (ADR-0002 item 6).

To change the password, change `SEED_PASSWORD` in `.env`, stop workspaces, export
`COMPOSE_FILE=docker-compose.yml:compose.db-port.yaml`, run `docker compose up -d --wait db` and then
`pnpm seed` again: it prints `seed: updated` and ends every existing session. Afterwards `unset COMPOSE_FILE`
and run `docker compose up -d --wait db` once more. The seed leaves every other user alone.

End-to-end tests sign in with the same `SEED_EMAIL` / `SEED_PASSWORD` and run against the compose stack.
A Playwright trace of a failed local run can hold the typed password; `test-results/` is git-ignored,
delete it when you share a machine.

```bash
pnpm --filter @academy/web exec playwright install chromium --only-shell   # once
pnpm test:e2e                    # E2E_BASE_URL overrides http://127.0.0.1:3080
```

Plain `pnpm test:e2e` against your own stack skips the specs that type into a terminal (`terminal.spec.ts`,
`region-keys.spec.ts`), so it runs no commands in your workspaces and writes no `lesson_progress` rows. It still
opens lesson pages, which starts those lessons' workspaces and can take over a terminal you have open on one of
them. `E2E_TERMINAL=1` runs the terminal specs; only CI and `isolated-stack.sh --e2e` set it, so do not set it
against your own stack. `E2E_DISPOSABLE_STACK=1` is set only by CI and `isolated-stack.sh --e2e`; it allows
`environment-actions.spec.ts`, which resets a working folder, `check-run.spec.ts`, which passes a lesson, and
`step-rail.spec.ts`, which signs up users and starts a workspace, and is ignored when it comes from `.env`. Run the
suite once per stack: `check-run.spec.ts` expects the lesson's untouched files, and its passing run leaves the
answers in them. That run needs python3 in the workspace: it is skipped with that reason on
`isolated-stack.sh` and must run in CI.
`E2E_COURSE_UNREADABLE=1` is set only by CI and `isolated-stack.sh --e2e`, together with `E2E_DISPOSABLE_STACK=1`
and `E2E_COMPOSE_PROJECT` naming that stack's compose project; it runs `course-unreadable.spec.ts`,
`course-states.spec.ts` and `frame-states.spec.ts`, which make course files unreadable or stage a course inside that
stack's web container. `frame-states.spec.ts` also needs `DATABASE_URL` naming that stack's database: it renames
`lesson_progress` or `attempts` there and back, after checking that the database holds the user it signed up through
the stack.
`E2E_VOLUME_RECREATED=1` is set only by CI and `isolated-stack.sh --e2e`, together with
`E2E_DISPOSABLE_STACK=1`, `E2E_COMPOSE_PROJECT` and `E2E_WORKSPACE_INSTANCE` naming that stack's compose project and
workspace instance (never `local`); it runs `volume-recreated.spec.ts`, which removes one lesson's workspace container
and volume of that instance and writes `lesson/app-recreated-*` screenshots and the destructive button colours under
`E2E_DESIGN_SHOTS_DIR`, or under its test-results output when that is unset.
`E2E_FIXTURE_COURSE_ROOT=1` runs `several-courses.spec.ts` and, when `E2E_DESIGN_SHOTS_DIR` is an absolute path,
`design-shots.spec.ts`, which writes its screenshots under that directory. Both expect a stack whose web serves an
export of `tests/fixtures/course-root` (`compose.fixture-course-root.yaml`); CI sets the switch for the several-course
spec only, `isolated-stack.sh --e2e` for its fixture-root stage.
`E2E_FIXTURE_CHECKS=1` (with `E2E_DISPOSABLE_STACK=1` and `DATABASE_URL`) runs `fixture-checks.spec.ts`, a timed-out
check and the grader's checks dir during a run (the first also takes the check bar through summaries 7 and 6, the second
through summary 7 with the runner-error note; both measure AC13 and AC1 there), against a stack whose web serves that
export and whose workspace service reads `tests/fixtures/course-root` itself; CI and `isolated-stack.sh --e2e` set it in
the fixture-root stage.
`E2E_HANDOVER=1` runs `handover.spec.ts`, the AC68 handovers (#334), against a web with the e2e read hold below;
`E2E_HANDOVER_REPETITIONS` (1 to 10, default 10) sets the repetitions per case. CI's `e2e-handover` job and
`isolated-stack.sh --handover` set them.
`E2E_WEBKIT=1` adds the region-key spec in WebKit and `E2E_FIREFOX=1` in Firefox, as the last project (once:
`pnpm --filter @academy/web exec playwright install chromium webkit firefox`). Playwright's Firefox does not
launch on macOS 27 by itself ("Could not find profile folder.", measured with Playwright 1.64.1 and 1.65.1), so on
macOS the config starts it with `CFFIXED_USER_HOME` set to `academy-playwright-firefox-home-<uid>` under the temp
folder (`/tmp` under `isolated-stack.sh`). That folder is reused by every run; `rm -rf` of it may stop at
`Library/Application Support` with "Permission denied". Each switch is `1` or unset
(any other value stops the run); export it in the shell, never in `.env`.

`compose.e2e-hold.yaml` turns on web's e2e read hold (ADR-0008 item 9 as amended by #359): a signed-in request for
`/` whose `academy-e2e-read-hold` cookie names 1 to 5000 milliseconds (decimal digits, no leading zero) waits that
long right before the dashboard's course read, so a spec can see the dashboard's loading state. CI's e2e and
`e2e-handover` jobs select the file in their job-level `COMPOSE_FILE` (the e2e job's fixture-root web runs without
it), and `isolated-stack.sh --e2e` for the stack's web, the fixture-root web included; web then logs
`web: e2e read hold on (ACADEMY_E2E_READ_HOLD, test stacks only)` at startup. Any web whose environment holds
`ACADEMY_E2E_READ_HOLD=1` and an empty or unset `ACADEMY_PUBLIC_ORIGIN` runs the hold, however it got there: keep
the file out of your own stack's file set, the variable out of `.env` (`next.config.ts` loads it into `next dev`
and `next start` from the checkout, `pnpm dev` included, unless `ACADEMY_SKIP_ROOT_ENV=1` or the process already
holds the variable) and out of the shell that starts a web without turbo, such as
`pnpm --filter @academy/web dev`. Web refuses to start with it next to a non-empty `ACADEMY_PUBLIC_ORIGIN`.

`apps/web/app/globals.css` carries `design/system/tokens.css` verbatim between the `design-tokens`
markers, and `pnpm test` fails when they differ. When a DESIGN PR changes `tokens.css`, its CI goes red;
the orchestrator opens a dev HOTFIX issue "re-copy the token block" whose branch is cut from the DESIGN
branch and whose PR targets it (`gh pr create --base <design-branch>`). The coder copies the file between
the markers and nothing else. GitHub does not close an issue from a PR into a non-default branch, so that
issue is closed by hand after the DESIGN PR merges. A re-copy that changes more than 5 lines runs as
TASK, not HOTFIX.

## Workspace service

`services/workspace` runs one Docker container per learner and lesson (ADR-0002, its HTTP API in ADR-0010).
Compose starts it as `workspace`, on the internal network `workspace-api` only: no host port, no route to
db; web calls it at `http://workspace:4100` with `WORKSPACE_SERVICE_SECRET` (#32, "Browser terminal" below).
It drives Docker through the mounted socket, which is root on the Docker VM. Its workspaces are named
`wks-local-...`, carry the labels `academy.workspace.managed=true` and `academy.workspace.instance=local`, keep
the learner's files in a volume `wks-local-...-files` (kept when a workspace stops) and share the network
`wks-local-internal`, an internal network whose only way out is the `egress` proxy
([ADR-0002](docs/adr/0002-workspace-runtime.md) item 15). Every lesson names the image `academy-workspace:dev`,
which you build yourself (next section); the service never pulls one and answers 409 `image-missing` while it is
absent.

Each workspace gets at most 2 CPUs, 2 GiB of memory without swap and 512 processes, and stops after 30 idle
minutes (`.env.example` lists the variables). Docker Desktop's default VM of about 7.75 GiB holds db, web and
three busy workspaces. `WORKSPACE_CPU_LIMIT` must not exceed the CPUs Docker has
(`docker info --format '{{.NCPU}}'`); a larger value fails every start with 502 `docker-error`, and the
service log shows `Docker API error during create container (status 400)`.

Workspaces outlive the service: stopping or removing `workspace` leaves them running. Stop them all:

```bash
docker ps -q --filter label=academy.workspace.managed=true --filter label=academy.workspace.instance=local \
  | xargs -r docker stop
```

Rollback (a `git revert` of the #31 commits): first run the stop command above, because the reverted compose
publishes db on the host again and running workspaces would reach it. Then `docker compose up -d --remove-orphans`
removes the orphaned `workspace` container. It leaves the network `academy_workspace-api` behind; remove it with
`docker network rm academy_workspace-api`. The workspaces' volumes stay for a later return.

Compose also starts `egress` (#88, [ADR-0002](docs/adr/0002-workspace-runtime.md) item 15), a CONNECT proxy run
from the service image. It lets through only `api.anthropic.com`, `registry.npmjs.org` and `platform.claude.com` on
port 443, refuses a name that resolves to a loopback, private, link-local or other non-public address, and logs one
JSON line per decision and per tunnel end. It is the only member of the network `academy_egress` and publishes no
port. Workspaces reach the internet only through it: their network `wks-local-internal` is internal and the proxy
is its other member. A workspace that was running when you upgraded keeps its old network until it stops;
`docker network rm wks-local-net` removes the old network once nothing uses it. Stop workspaces before changing the
`workspaces` network block of `docker-compose.yml`. Rollback (a `git revert` of the #88 squash commit):
`docker compose up -d --remove-orphans` removes the orphaned `egress` container; then
`docker network rm academy_egress`.

`services/workspace/test/manual/isolated-stack.sh [t31|t32] [--e2e [--handover] [--design-shots=<dir>]]` runs a throwaway compose stack next to
yours. The run name (`t31`, the default, or `t32`) picks the project `academy-<run>`, the image tag, the
workspace instance and the host ports (`t31`: 55432 and 53080, `t32`: 55433 and 53081). A preflight stops the
script before anything starts, and so removes nothing, when objects of that project, instance or images are left
over from an earlier run, or when a Docker listing fails. A run of this version or later first claims its slot
(`/tmp/academy-isolated-stack-<uid>-<run>.lock`); a second such run of the same slot stops at once and names the
holder's pid, branch and worktree. A claim left by a killed run is taken over by the next run, except after a killed
takeover, whose STOP message names the two paths to remove. Runs from worktrees without this change take no claim and
are not seen. `--e2e` adds the seed, the whole e2e suite with the terminal
specs (the region keys in Chromium, WebKit and Firefox), the volume-recreated spec (line `volume-recreated`), the
course-unreadable, course-states and frame-states specs with a check that the web user can read `course.yaml` again
(line `course-restore`) and that `lesson_progress` and `attempts` are back under their names (line `progress-restore`,
after the lines naming the state it found), the service-down spec and the fixture-root stage.
That stage exports `tests/fixtures/course-root` and recreates web from the same image over the export, keeping db,
the seeded user and the stopped workspace service. It runs `several-courses.spec.ts` (line `fixture-root`) and, with
`--design-shots=<dir>`, `design-shots.spec.ts`, which writes its screenshots under `<dir>` (line `design-shots`); each
fails unless its JSON report counts no unexpected and no skipped test and more passed tests than the one setup
test. For this stage only, the workspace service is then started on the raw fixture tree and
`fixture-checks.spec.ts` runs (line `fixture-checks`, with the same report check); `service-back` later puts the
service back on `course/`. It then checks the recreated web's log for a
server error (line `web-log-fixture`) and recreates web with the run's own file set (line `fixture-restore`).
With `--e2e` the stack's web, the fixture-root web included, also runs with `compose.e2e-hold.yaml` (the e2e read
hold above).
`--design-shots` needs `--e2e` and the absolute path of an existing directory. `--handover` (needs `--e2e`) runs
`handover.spec.ts` right after the e2e suite (line `handover`): the AC68 handovers of #334, 20 cases with
`E2E_HANDOVER_REPETITIONS` repetitions each (passed through from your shell, 10 when unset), on two workers.
The last line is `T32 RESULT OK` (the prefix is the run name), or `RESULT FAIL (run rc=..., check status=...,
teardown failed=...)`, where `check status` covers the probes, the red runs and the e2e stages.

### Workspace image

1. What it is: Ubuntu 24.04 with python3 3.12, git, make, ripgrep, less and tzdata; Go 1.27.3 at
   `/usr/local/go`, Node 22.23.4 at `/opt/node`, the TypeSpec tools in `/opt/academy`, the agent CLI 2.1.311 in its
   own directory under `/opt`, off the search path the lesson checks use; the user `learner` (uid 1000) with home
   `/workspace/home`. It is about 1 GB, built from `images/workspace`, where every version is pinned.
2. Build and rebuild:
   ```zsh
   bash scripts/build-workspace-image.sh
   ```
   It builds `academy-workspace:dev-candidate`, tests it, and only then moves `academy-workspace:dev` to it. A good
   run ends with `SMOKE result OK` and then a line starting `build-workspace-image: OK academy-workspace:dev`.
   That line says `(previous: absent)` on the first build, `(previous: sha256:...)` followed by a
   `docker image rm sha256:...` hint when the image changed, and `(unchanged: the same image as before)` when the
   rebuild produced the same image (then there is nothing to remove).

   **In a terminal inside the agent CLI** (where `CLAUDECODE` is set) the script refuses with a line starting
   `build-workspace-image: refusing academy-workspace:dev`; that refusal is meant for agents. Run it from your own
   terminal, or there as:
   ```zsh
   env -u CLAUDECODE bash scripts/build-workspace-image.sh
   ```

   **If the script fails** (a line `build-workspace-image: FAIL ...`, exit code 1), the line says where
   `academy-workspace:dev` stands. `academy-workspace:dev unchanged (...)` names the Id it had before, or `absent`, or
   `unknown` when Docker could not be asked: it is exactly what it was. On the first build (step 4a), stop there and
   do not delete the `.env` line: lessons keep running on `node:22.23.4-alpine`, without a terminal (that image has
   no bash, "Browser terminal" below). On a rebuild nothing changed for the service or your workspaces, there is
   nothing to undo. After a failed smoke test or a failed `docker tag` the new build stays as
   `academy-workspace:dev-candidate` for the bug report; `docker image rm academy-workspace:dev-candidate`
   removes it. On "no space left on device", `docker system df` shows what holds the Docker disk. Its
   `Build Cache` line is explained in "Build cache" below. A line
   `academy-workspace:dev is now sha256:... (tested; previous: ...)` means the new, tested build
   is already delivered and only the extra tag is left: `docker image rm academy-workspace:dev-candidate` removes it,
   and on the first build step 4a goes on to 4b. A line `academy-workspace:dev is ... (before this run: ...)` means
   the script could not tell (Docker did not answer, or another run moved the tag): run the build again before going
   on.

   **If you interrupt it** (Ctrl-C, closing the terminal): `academy-workspace:dev` is unchanged, or, if the
   interrupt came after the last check, already the new tested build; after Ctrl-C the script says which in a line
   `build-workspace-image: FAIL: interrupted ...`. Left behind at most: the tag
   `academy-workspace:dev-candidate` (remove it as above). If you run the script again without removing it, the
   old candidate becomes an untagged image; `docker image ls --filter dangling=true` lists such images and
   `docker image rm ID` with an Id from that list removes one. The smoke test's own container and volume are
   removed on the interrupt.

   **When to rebuild**: the image carries the git tree id of `images/workspace` it was built from. Compare:
   ```zsh
   [[ "$(docker image inspect --format '{{index .Config.Labels "academy.image.context"}}' academy-workspace:dev)" == "$(git rev-parse --verify -q HEAD:images/workspace || printf none)" ]] && echo current || echo rebuild
   ```
   It prints `rebuild` after a pull that changed `images/workspace/`, and also when the image is absent (Docker
   then also prints `No such image`). It sees committed content only: an image built from uncommitted changes
   carries `<tree>-dirty` and always reads `rebuild`; uncommitted edits made after a build are not detected. A
   rebuild reaches each workspace at its next start: a stopped one is re-created from the new image when you start
   it, with its files kept, and a running one once it has stopped (ADR-0002 item 5). The previous image stays on
   disk untagged until you run the `docker image rm` line the script printed, once no container uses it.
3. The agent CLI in a workspace, with an API key or with `/login`.

   **Optional: the agent key.** Copy the key, then run these lines one at a time in the repository root, so the key
   reaches neither the shell history nor the screen:
   ```zsh
   /usr/bin/sed -i '' '/^WORKSPACE_AGENT_API_KEY=/d' .env
   printf '\nWORKSPACE_AGENT_API_KEY=%s\n' "$(pbpaste)" >> .env
   grep -c '^WORKSPACE_AGENT_API_KEY=' .env
   ```
   The last line must print `1`. Then run `docker compose up -d --build --wait`. The `sed` line removes an older key
   line first, so there is never more than one. The leading `\n` is there because `.env` may not end with a newline:
   without it the key would be glued onto the value of the previous line, and nothing would fail.

   The key must be 16 to 1024 printable ASCII characters without a space. If the workspace service receives a non-empty
   value that breaks this rule, it exits at every start, and `docker compose logs workspace` names the rule, never the
   key.

   Every terminal opened after that has the key; the agent CLI asks once per workspace whether to use it, and then
   uses it instead of `/login`. To check it without printing it, in a lesson terminal:
   ```bash
   [ -n "$ANTHROPIC_API_KEY" ] && echo key-present || echo key-absent
   ```
   Who can read it: every program in the workspace, the Docker socket holder, and anything that can open a terminal
   through web or the workspace service (web itself, a signed-in session, and whoever holds `WORKSPACE_SERVICE_SECRET`
   or `BETTER_AUTH_SECRET` from `.env`). So never type or paste the key into a terminal (bash history is on the
   workspace volume), and do not run code you do not trust while the key is set (ADR-0002 item 14).

   To rotate the key, run the three lines above again with the new key copied, then the same `up` command. To remove
   it, run only the `sed` line; `grep -c '^WORKSPACE_AGENT_API_KEY=' .env` then prints `0`; then the `up` command. A
   graceful restart of the service ends every open shell; the shells of a service that crashed, and programs detached
   with `setsid`, keep the old key until the environment stops ("Browser terminal" below). A leaked key is revoked at
   the provider; the platform cannot revoke it.

   **Without the key**, start the agent CLI, then `/login` (press `c` to copy the login URL, paste the code back).
   The credentials are stored in the agent CLI's directory in the home on that workspace's volume: each lesson's
   workspace logs in once, and deleting a workspace's volume deletes its login file, but not the token's validity
   (ADR-0002 item 10). They are a long-lived login token: every program running in that workspace can read it, so do
   not run code you do not trust there while logged in. To use a key instead, see "Optional: the agent key" above.
4. Moving from `WORKSPACE_IMAGE` (once, in this order, one block at a time).

   4a. Build, as in step 2:
   ```zsh
   bash scripts/build-workspace-image.sh
   ```
   Go on only if the output has a line starting with `build-workspace-image: OK academy-workspace:dev`. On `FAIL`
   stop here, unless that line says `academy-workspace:dev is now sha256:... (tested; ...)` (step 2).

   4b. Remove the override:
   ```zsh
   grep -c '^WORKSPACE_IMAGE=' .env
   docker image inspect --format '{{.Id}}' academy-workspace:dev && /usr/bin/sed -i '' '/^WORKSPACE_IMAGE=/d' .env
   grep -c '^WORKSPACE_IMAGE=' .env
   echo "${WORKSPACE_IMAGE-unset}"
   ```
   Expected output, line by line: `1` (the override is there; `0` means there is nothing to delete, which is fine);
   the image Id `sha256:...` (the second line deletes the `.env` line only after Docker confirmed the image exists:
   if it prints `No such image`, nothing was deleted and you go back to 4a); `0`; `unset`. `/usr/bin/sed` is macOS
   sed by its full path, and the pattern deletes only lines starting `WORKSPACE_IMAGE=`. If `echo` prints an image
   name, your shell exports `WORKSPACE_IMAGE` (a profile file or an earlier `export`), and compose prefers it over
   `.env`: run `unset WORKSPACE_IMAGE`, remove it from the profile, then continue.

   4c. Recreate the service and check it:
   ```zsh
   docker compose up -d --build --wait workspace
   docker compose exec -T workspace printenv WORKSPACE_IMAGE
   ```
   The second line prints an empty line: the override is off. If it prints an image name, the service still has
   the override: check 4b and run 4c again.

   4d. Since #92 4d and 4e are optional: the service re-creates each of these containers from
   `academy-workspace:dev` at its next start (ADR-0002 item 5); they only free the old image sooner. List the
   workspace containers that were created from another image. Only containers that carry the
   service's labels for instance `local` and are named `wks-local-...` are listed, so nothing of compose project
   `academy` (`academy-db-1`, `academy-web-1`, the `workspace` service, volume `academy_db-data`, volume
   `academy_transcripts`, the `academy-web:*` and `academy-workspace-service:*` images) can match:
   ```zsh
   docker ps -a --filter label=academy.workspace.managed=true --filter label=academy.workspace.instance=local \
     --format '{{.ID}} {{.Names}} {{.Image}}' | awk '$2 ~ /^wks-local-/ && $3 != "academy-workspace:dev"'
   ```

   4e. Stop and remove exactly those (the volumes, with the learner's files, stay; the next start of each lesson
   creates its container from the new image on the same volume, ADR-0002 item 7):
   ```zsh
   docker ps -a --filter label=academy.workspace.managed=true --filter label=academy.workspace.instance=local \
     --format '{{.ID}} {{.Names}} {{.Image}}' | awk '$2 ~ /^wks-local-/ && $3 != "academy-workspace:dev" { print $1 }' \
     | xargs -r docker stop
   docker ps -a --filter label=academy.workspace.managed=true --filter label=academy.workspace.instance=local \
     --format '{{.ID}} {{.Names}} {{.Image}}' | awk '$2 ~ /^wks-local-/ && $3 != "academy-workspace:dev" { print $1 }' \
     | xargs -r docker rm
   ```
   The same commands remove workspace containers left on an older build of `academy-workspace:dev`: after a
   rebuild, `docker ps` usually shows such a container's image as an Id instead of the name, so it matches too.

   Caveat (Docker Desktop's containerd image store): `docker ps` may keep showing the name
   `academy-workspace:dev` for a container on an older build. Then that container is not listed and stays on the
   old build: the commands fail safe (they never remove a container on the current build). To check one, put its
   ID from `docker ps -a` in place of the word `ID` in the first line and compare the two Ids printed:
   ```zsh
   docker inspect --format '{{.Image}}' ID
   docker image inspect --format '{{.Id}}' academy-workspace:dev
   ```
   If they differ, `docker rm -f ID` (with that ID) removes the container; its volume stays.

   4f. Optional, to start every lesson from a fresh starter (this deletes the learner's files in those
   workspaces): list the workspace volumes that no container uses (`dangling=true`):
   ```zsh
   docker volume ls --filter dangling=true --filter label=academy.workspace.managed=true \
     --filter label=academy.workspace.instance=local --format '{{.Name}}' | grep -E '^wks-local-[0-9a-f]{20}-files$'
   ```
   (`grep` exits 1 and prints nothing when there is none.) Remove the ones you choose with `docker volume rm NAME`,
   NAME being a name the listing printed.
5. **Rollback of #33.** A `git revert` of the #33 commits changes files only: the built image, your `.env` and the
   running service stay as they are, and every lesson still names `academy-workspace:dev` (that name comes from the
   lesson schema, not from #33). To put workspaces back on the Alpine image, first check that `.env` has no
   override line: `grep -c '^WORKSPACE_IMAGE=' .env` prints `0` (if it prints `1`, edit that line to
   `WORKSPACE_IMAGE=node:22.23.4-alpine` instead and skip to the `compose` lines). Then:
   ```zsh
   if [ -n "$(tail -c 1 .env)" ]; then printf '\n' >> .env; fi
   printf '%s\n' 'WORKSPACE_IMAGE=node:22.23.4-alpine' >> .env
   tail -n 2 .env
   docker compose up -d --build --wait workspace
   docker compose exec -T workspace printenv WORKSPACE_IMAGE
   ```
   The first line adds a line break only when `.env` does not end with one, so the new setting never joins the
   last line. `tail` shows the new line on its own; the last line prints
   `node:22.23.4-alpine`. Then remove the workspace containers created from the lesson image with the 4d and 4e
   commands, with `$3 != "node:22.23.4-alpine"` in place of `$3 != "academy-workspace:dev"` in each `awk`
   condition (volumes stay). `docker image rm academy-workspace:dev` frees about 1 GB once no container uses it.

### Sweep of test leftovers

The integration tests remove their own objects and sweep those of interrupted runs older than 60 minutes.
To remove leftovers by hand (for example when Docker reports no free network address pool), list them first,
then remove them. Never run the commands of this section while integration tests run: they also take the
objects of a run in progress. Every test object carries `academy.workspace.test-run`, whatever its value (a run
id of 8 hex digits, `probe-<epoch>` for the network probe's helper, or `smoke-<8 hex digits>` for the objects of the
workspace image's smoke test; the tests' own sweep never removes the last two):

```bash
docker ps -a --filter label=academy.workspace.test-run --format '{{.ID}} {{.Names}}'
docker volume ls --filter label=academy.workspace.test-run --format '{{.Name}}'
docker network ls --filter label=academy.workspace.test-run --format '{{.ID}} {{.Name}}'
docker ps -aq --filter label=academy.workspace.test-run | xargs -r docker rm -f
docker volume ls -q --filter label=academy.workspace.test-run | xargs -r docker volume rm
docker network ls -q --filter label=academy.workspace.test-run | xargs -r docker network rm
```

Workspaces the tests create through the service belong to a test instance `t<8 hex digits>-<letter>`, never
`local`. The commands below remove them; without the `| xargs ...` part each one only lists:

```bash
pattern=' t[0-9a-f]{8}-[a-z]$'
docker ps -a --filter label=academy.workspace.instance --format '{{.ID}} {{.Label "academy.workspace.instance"}}' \
  | grep -E "$pattern" | cut -d' ' -f1 | xargs -r docker rm -f
docker volume ls --filter label=academy.workspace.instance --format '{{.Name}} {{.Label "academy.workspace.instance"}}' \
  | grep -E "$pattern" | cut -d' ' -f1 | xargs -r docker volume rm
docker network ls --filter label=academy.workspace.instance --format '{{.ID}} {{.Label "academy.workspace.instance"}}' \
  | grep -E "$pattern" | cut -d' ' -f1 | xargs -r docker network rm
```

I-image-rebuilt tags a run-scoped image `wks-rebuilt-image:<run id>`, which the commands above do not reach. List
them, then remove each by its tag, never by its Id and never with `-f`: a tag left by a run that failed before its
commit still names the shared `node` image, and only the tag form merely untags it.

```bash
docker image ls --filter reference=wks-rebuilt-image --format '{{.Repository}}:{{.Tag}}'
docker image ls --filter reference=wks-rebuilt-image --format '{{.Repository}}:{{.Tag}}' | xargs -r -n1 docker image rm
```

### Build cache

Every build of the `web` and `workspace` images leaves build cache records on the Docker disk, also the builds
of `isolated-stack.sh`, which removes its images but not the cache. A change to sources alone reuses the install
step of both Dockerfiles. The install runs again when one of the files it is given changes: `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, the root `package.json`, or the `package.json` of `apps/web`, `packages/db`,
`packages/lesson-schema` or `services/workspace`. Other `package.json` files, such as
`images/workspace/package.json`, do not re-run it.
`docker system df` shows the total on the `Build Cache` line. To free it, run these when no build is running:

```zsh
docker system df
docker builder prune --filter 'type!=exec.cachemount'
docker system df
```

This is not an academy-only clean-up. The prune works on the whole build cache of the current Docker builder: it
removes the build cache of every project you have built on this Docker, not only of academy. It does not touch
images, containers or volumes, and the filter is there to keep cache mounts, among them the pnpm package store both
Dockerfiles mount (`--mount=type=cache,id=pnpm`). Without `-f` it asks for confirmation first.
After it, expect the next build of each image to run its install and build steps again; with the store kept, the
install should take its packages from the store instead of downloading them. No script or test in this repository
prunes the build cache.

## Browser terminal

Every lesson page has an environment region next to the lesson text with one tab, the terminal: a bash shell
in that lesson's workspace container ([ADR-0011](docs/adr/0011-browser-terminal.md)). Opening a lesson
starts its workspace (created on the first visit, started when stopped); it stops after 30 idle minutes as
before. The browser talks to web's own port (`/api/terminal/socket`), web relays the connection to the workspace
service, and the service keeps one terminal session per learner and lesson. A dropped connection reconnects to
the same session and redraws the screen; a second browser tab on the same lesson takes the session over, and the
first tab offers to take it back. The first key or paste typed into a lesson's terminal records the lesson as
started in the database (an enrollment and an `in-progress` `lesson_progress` row).

**Before the first deploy:** build the lesson image and move off `WORKSPACE_IMAGE` ("Workspace image" above, step
4). Without the image every lesson says that the environment image `academy-workspace:dev` is missing. The terminal
runs `/bin/bash` (`TERMINAL_SHELL`), which the lesson image has and `node:22.23.4-alpine` does not: on that image
the terminal closes right after it opens.

- **`pnpm dev` has no terminal.** It runs `next dev` without web's custom server; the lesson's environment says it
  could not start. The terminal works in the compose stack on http://127.0.0.1:3080.
- **The site does not depend on the workspace service.** Web starts after db only. With the service down or
  broken, every page works and only the lesson's terminal says the environment could not start, with a retry
  button; `docker compose up -d --build --wait` then exits non-zero after its wait timeout while web is up.
- **Restarting or rebuilding the workspace service ends every open terminal session and its shell.** Each terminal
  reconnects to a new shell; the old shell and the programs started in it get SIGHUP and, 2 seconds later, SIGKILL.
  A program that detached itself with `setsid` (a daemon) keeps running until the environment stops (idle stop after
  30 minutes, or a restart); so does everything if the service crashed instead of stopping. Files stay. Rebuilding
  web only makes open terminals reconnect to the same session.
- **`exit` in the terminal also stops its background jobs** (`npm run dev &`, `nohup ...`) the same way.
- **An open terminal renews its connection silently about every 15 minutes** (`TERMINAL_RELAY_MAX_SECONDS`, 900),
  and each renewal checks the session again: after a sign-out in another tab or a re-key, an open terminal stops
  within that bound and the page shows the session alert. The shell keeps running across a renewal; a text
  selection is cleared. A full-screen program (an editor, `top`) may show a stray cursor or misread the mouse after
  a renewal until it redraws; Ctrl+L redraws it.
- **F6, Shift+F6, Ctrl+Shift+. and Ctrl+Shift+, never reach the shell**: they move focus between the page regions.

Rollback: `git revert` the #32 commit (`a2cef86`). Since #33 later edited some of the same lines, the revert stops
with conflicts; resolve each so that #32's additions go and #33's stay, run `git revert --continue`, then
`docker compose up -d --build --wait`. The terminal's `lesson_progress` rows stay valid ADR-0007 rows; nothing needs
to be removed.
