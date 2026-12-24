# deploy-rubric demo (design 6, S11)

| Artifacts | 1 README | 2 tzdata | 3 rehearsal | 4 AGENTS.md | 5 persistence | Sum / 10 | Verdict |
|---|---|---|---|---|---|---|---|
| untouched starter (R7: no compose.yaml, no Dockerfile, no AGENTS.md, no docs/deploy-run.md) | 0 | 0 | 0 | 0 | 1 | 1 / 10 = 0.10 | FAIL |
| reference `checks/reference/` as committed, with `docs/deploy-run.md` | 2 | 2 | 2 | 2 | 2 | 10 / 10 = 1.00 | PASS |
| the same reference without `docs/deploy-run.md` | 2 | 2 | 0 | 2 | 2 | 8 / 10 = 0.80 | FAIL (criterion 3 at 0) |
| the same reference, `docs/deploy-run.md` without the second healthcheck (after the api is stopped) | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference, `docs/deploy-run.md` with only the `make -s build` output and one healthcheck `exit 0` | 2 | 2 | 0 | 2 | 2 | 8 / 10 = 0.80 | FAIL (criterion 3 at 0) |
| the same reference, a written-up `docs/deploy-run.md` whose server prints `Server started on :8080` | 2 | 2 | 0 | 2 | 2 | 8 / 10 = 0.80 | FAIL (criterion 3 at 0) |
| the same reference, `docs/deploy-run.md` whose api start adds `LOG_LEVEL=debug` (in neither Dockerfile nor compose) with no reason given | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference, the api start adds `CALENDAR_NOW=2026-03-01T08:00:00Z` and the file says why ("so the slots are reproducible") | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference, the page start under `env -i` without `HOST` and `PORT` (they are only in `frontend/Dockerfile` `ENV`) | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference, the page started without `env -i` (`cd frontend && HOST=0.0.0.0 PORT=3000 ... node .output/server/index.mjs &`) | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference with compose `api` `PORT=9090`, and the paste still starting the api with `PORT=8080` from the Dockerfile `ENV` | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference with `ENV CGO_ENABLED=0` in the build stage of `backend/Dockerfile` above `RUN go build -trimpath -o /out/server ./cmd/server`, and the paste building with `CGO_ENABLED=0 go build -trimpath -o /tmp/app/server ./cmd/server` | 2 | 2 | 2 | 2 | 2 | 10 / 10 = 1.00 | PASS |
| the same Dockerfile as the previous row, and the paste building with `go build -trimpath -o /tmp/app/server ./cmd/server` (no `CGO_ENABLED`) | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference with `frontend/Dockerfile` ending in `FROM gcr.io/distroless/nodejs22-debian13:nonroot AS runtime` with `ENV HOST=0.0.0.0 PORT=3000`, then `FROM runtime AS final` with the `COPY`, `USER` and `CMD`, and the reference paste | 2 | 2 | 2 | 2 | 2 | 10 / 10 = 1.00 | PASS |
| the same reference without `build.args` in compose (`ARG CALENDAR_API_URL=http://api:8080` keeps its default), and the reference paste | 2 | 2 | 2 | 2 | 2 | 10 / 10 = 1.00 | PASS |
| the same reference, the api started with `> /dev/null 2>&1 &`, so the paste has no `listening on` line | 2 | 2 | 2 | 2 | 2 | 10 / 10 = 1.00 | PASS |
| the same reference with the api build stage `FROM --platform=$BUILDPLATFORM golang:${GO_VERSION}-trixie AS build`, `ARG TARGETOS TARGETARCH` and `RUN --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -o /out/server ./cmd/server`, and the paste building with `CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -o /tmp/app/server ./cmd/server` | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |
| the same reference with the web final stage `CMD .output/server/index.mjs` (shell form) after `WORKDIR /app`, and the reference paste (`node .output/server/index.mjs`) | 2 | 2 | 1 | 2 | 2 | 9 / 10 = 0.90 | PASS |

Pass needs sum / 10 >= 0.7 and no criterion at 0: 9 / 10 = 0.90 passes, 8 / 10 = 0.80 clears 0.7 but fails on the
criterion at 0.

Reference, per criterion:
1. README "Развёртывание на своей машине": `docker compose up --build`, api on 8080 inside the compose network only,
   web on http://localhost:3000 after api is healthy, data created with `curl` through the page's `/api/` proxy, the
   booking page URL, `docker compose down`.
2. `backend/Dockerfile`: the final stage is `gcr.io/distroless/static-debian13:nonroot`, and its comment says
   distroless static ships `/usr/share/zoneinfo`, which `time.LoadLocation` reads.
3. `docs/deploy-run.md`: a rehearsal run in the workspace image with `--network none` on 2026-12-23 (#636), pasted
   without cuts, in the shape of task.md step 5. The starting sets: api gets `HOST=0.0.0.0 PORT=8080` from the
   final stage `ENV` and `HOST=0.0.0.0 PORT=8080 CALENDAR_DATA_DIR=/tmp` from compose (compose wins on `HOST` and
   `PORT`, same values); web gets `HOST=0.0.0.0 PORT=3000` from `ENV` and `CALENDAR_API_URL`, `NUXT_API_BASE` from
   compose. The start commands: api `/app/server` (its own exec `ENTRYPOINT`, no `CMD`); web
   `/nodejs/bin/node /app/.output/server/index.mjs` (the `ENTRYPOINT` inherited from distroless Node and the
   stage's exec `CMD`). The build variables: api `CGO_ENABLED=0` from the `RUN` line (`GO_VERSION` is declared
   before the first `FROM` and not again, so it only feeds `FROM`); web `CALENDAR_API_URL` from the `ARG`, set by
   `build.args`.
   (a) the api is built with the `backend/Dockerfile` `RUN` line, only the output path changed to
   `/tmp/app/server`; (b) started as `env -i HOST=0.0.0.0 PORT=8080 CALENDAR_DATA_DIR=/tmp /tmp/app/server &`,
   exactly the api set; (c) `/tmp/app/server healthcheck` prints `exit 0` while it runs and, after `kill %1`,
   "connection refused" and `exit 1` (the calls are helpers, so calling them without `env -i` costs nothing); (d)
   the page is built with the `frontend/Dockerfile` `RUN` line and `CALENDAR_API_URL=http://127.0.0.1:8080`; (e)
   started as `env -i PATH="$PATH" HOST=0.0.0.0 PORT=3000 CALENDAR_API_URL=... NUXT_API_BASE=... node
   .output/server/index.mjs &`: the web set with the API address replaced, `PATH`, the inherited `ENTRYPOINT`
   written as `node` and the path under `frontend/`, all four differences the shape brings; (f)
   `fetch('http://127.0.0.1:3000/api/event-types')` answers `200 application/json {"items":[]}`. Api lines:
   `listening on 0.0.0.0:8080, now ...` and `healthcheck: Get ...: connection refused` are what
   `cmd/server/main.go` prints (`log.Printf("listening on %s, now %s", ...)`, `fmt.Fprintln(os.Stderr,
   "healthcheck:", err)` with the error's text). `Listening on http://0.0.0.0:3000` and the `[nitro]` and build
   summary lines are Nitro's, `exit 0`/`exit 1` come from `echo`; none is compared. So 2, graded as unverified like
   any learner's paste. The file also names what the rehearsal does not show (the image builds, distroless, the
   compose network, `depends_on`); that lowers nothing (residual R5).
4. `AGENTS.md`: "The work is done only when it exits 0" for `make ci`, and the order spec, contract, `make gen`
   (commit the generated file, never edit it by hand), server, tests, `make ci`.
5. In-memory store (ADR 0001); the README says data is kept in the server's memory and is lost with the api
   container, and compose mounts no volume.

Starter, criterion 5 at 1: the in-memory store works, and the R7 README says nothing about where data lives.

Criterion 3 is scored in the order of the rubric: the 0 conditions first (no file or no command output, neither the
healthcheck pair nor the request through the page, an api line that neither the code nor Go can print), then 2 if
all of (a)-(f) hold in the shape of the task with no difference, then 1 for everything else.

Row four: the healthcheck pair (c) is missing and the request (f) is there, exactly one of the two: 1. Rows five and
six: the build output with one healthcheck has neither the pair nor a request through the page, and
`Server started on :8080` is a line no output call in `backend/**/*.go` and nothing in Go prints (fabricated
evidence). Both give 8 / 10 = 0.80, above 0.7, and fail on the criterion at 0.

Rows seven and eight: an extra variable on a compared command is a difference whatever the reason, so
`LOG_LEVEL=debug` with no reason and `CALENDAR_NOW` with a reason score the same 1 (not 0: the api lines are the
code's own). Row nine: `HOST` and `PORT` of web are in the starting set through `frontend/Dockerfile` `ENV`, so
leaving them out is a missing variable: 1. Row ten: a start without `env -i` is a difference: 1. Row eleven:
compose `environment` wins over `ENV`, so `PORT=8080` is another value than the set's `9090`: 1.

Rows twelve and thirteen: an `ENV` above the build `RUN` line in its stage is a build variable, so writing
`CGO_ENABLED=0` on the rehearsal build matches (2) and leaving it out is a missing variable (1). Row fourteen: the
final stage is built `FROM runtime`, so its starting set takes `HOST` and `PORT` from that stage's `ENV`, and it
inherits distroless Node's `ENTRYPOINT` through `runtime`; the reference paste matches: 2. Row fifteen: with no
`build.args` the `ARG` takes its default `http://api:8080`, which the rehearsal replaces with the local address
like any API address: 2. Row sixteen: a redirected api start leaves no api line to compare; the healthcheck lines
still are, and (a)-(f) hold, so 2. The rubric names this as a limit of an unverified paste, not as a fault.

Row seventeen: `TARGETOS` and `TARGETARCH` are filled in by BuildKit and the `RUN` line carries `--mount`, so the
Dockerfile is outside the shape. The mentor grades the build by judgement (the workspace values `linux` and `arm64`
are what BuildKit would give on this machine, and `--mount` only adds a cache) and names in the feedback what he
could not check: at most 1, so 1. Being outside the shape never scores 0 by itself.

Row eighteen (the CMD/ENTRYPOINT case): the final stage inherits `ENTRYPOINT ["/nodejs/bin/node"]` from distroless
Node and sets a shell-form `CMD`, so by the Dockerfile reference's table the container runs
`/nodejs/bin/node /bin/sh -c .output/server/index.mjs`, which does not start the server (distroless has no
`/bin/sh` either). The paste starts `node .output/server/index.mjs`, another start command than the one the final
stage ends up with: a difference, 1. The rehearsal cannot show this breakage by running; the check against the
start command does.

The task's own example in step 5 scores 2 under the same text: its api start
`env -i HOST=0.0.0.0 PORT=8080 CALENDAR_DATA_DIR=/tmp` is the example's api set (`HOST`, `PORT` from `ENV`,
`CALENDAR_DATA_DIR` from compose), its page start `env -i PATH="$PATH" HOST=0.0.0.0 PORT=3000
CALENDAR_API_URL=http://127.0.0.1:8080 NUXT_API_BASE=http://127.0.0.1:8080 node .output/server/index.mjs` is the
web set with the address replaced, plus `PATH` and the start command `node .output/server/index.mjs` the example's
final stage runs, its two builds differ only in the output path and the address, and its `(cd ...)` subshells,
`sleep`, healthcheck calls, `node -e`, `kill %1; wait %1` and `kill %2` lines are helpers.
