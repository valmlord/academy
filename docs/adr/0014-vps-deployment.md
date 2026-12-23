# ADR-0014: Deployment on a VPS inside the tailnet

- Status: Proposed; amended by #574 (Proposed)
- Date: 2026-12-04
- Issues: #332 (configuration, `check-config`), #345 (backup, restore), #313 (deploy, rollback, seed, acceptance)

## Context
ADR-0002 runs the platform on the learner's computer and declined a VPS. The learner now wants it on his own VPS
(Ubuntu 24.04, 2 vCPU, 8 GB, 100 GB, shared with a monitoring stack and another site), reachable only from his
tailnet devices. The host serves internal sites through a Caddy on `127.0.0.1:8443` with a wildcard certificate,
exposed on the tailnet by `tailscale serve --tcp 443`, each site a DNS-only A record to the host's tailnet address.
Web accepts one https origin behind a TLS proxy (ADR-0008 item 6 and ADR-0011 item 3 as amended by #331). No registry
exists (ADR-0002 item 10). Migrations are forward-only and run at web start (ADR-0007 item 8). The repository is public.

## Decision
#332 ships the host tool `scripts/vps/academy_vps.py` with `check-config` (items 2 and 6) and runbook part 1 setup;
#345 adds `backup` and `restore` (item 8 without the timer); #313 ships the rest. Every part marked "(#345)" or
"(#313)" ships with that issue; until #313 no stack of this ADR runs on the host.

1. **Front (#313).** One origin `https://<app-subdomain>.<domain>` (`ACADEMY_PUBLIC_ORIGIN`), served by one site block
   in the host's internal Caddy, which runs with host networking and proxies to web's `127.0.0.1:<WEB_PORT>` publish,
   keeping WebSockets across reloads (`stream_close_delay`). The tool refuses to deploy or roll back unless the
   configured Caddy container (`ACADEMY_PROXY_CONTAINER`) has network mode `host`. No port of the stack is published
   on any address but `127.0.0.1`, because Docker's published ports bypass the host firewall. Block, DNS record and
   Tailscale setup are the operator's.
2. **Runtime.** Docker Engine 28 or later with compose v2 and buildx, rootful, no userns-remap (ADR-0002 items 1 and
   11); `check-config` refuses a daemon that is older, lacks `compose up --wait` or buildx, or reports userns or
   rootless (#313). Compose project `academy-vps` and workspace instance `vps` are the config's defaults, set once.
   `compose.vps.yaml` (#313) caps db (512m), web (768m) and the workspace service (384m) at 1 CPU each and rotates
   json-file logs (10m x 3); workspaces get 1.5 CPU and 2g (config defaults, passed to compose by #313).
3. **Images (#313).** Built on the host from the deployed commit: `academy-web:<sha12>`,
   `academy-workspace-service:<sha12>`, `academy-workspace:r-<sha12>` (unless an image whose `academy.image.context`
   label equals that commit's `images/workspace` tree exists). `academy-workspace:dev` is retagged to the release's
   image by the step directly before `docker compose up`.
4. **Releases (#313).** Only `refs/remotes/origin/main` or a full commit id contained in it, carrying
   `compose.vps.yaml`, is deployed; the tool clone is fetched with `--no-tags` and the tool refuses while it holds a
   tag. Each release is a worktree `<root>/releases/<sha>`. Deploy: stop workspaces, build what is missing, stop every
   web container, stop workspaces again, start db alone (`up --no-deps db`), require that no other session is
   connected to the database, run the schema guard, dump the database, retag `:dev`, `docker compose up -d --wait
   --remove-orphans`, smoke check through the public path, then record the release as current and the one before as
   previous. Nothing else is recorded. A failed deploy changes no record, undoes nothing and prints what to check;
   recovery is a deploy of a commit the operator chooses, optionally with `--restore-db <dump>`.
5. **Schema guard (#313).** A release may start only on a database whose applied migrations
   (`drizzle.__drizzle_migrations`) are all in that release's journal. The tool reads this early, to refuse before a
   build, and decides on a read taken after every web container is stopped, db is up and no other session is
   connected to the database; with `--restore-db`, it decides on the restored database before it replaces the live
   one. Web, the database's only client, stays stopped from then until `up`, so `up` is web's first start on the
   database the guard read. `rollback` is a deploy of the previous release; when the database holds migrations that
   release lacks, the operator names a dump to restore and loses what was written since that dump. The tool never
   chooses a dump.
6. **Tool, configuration and secrets.** The tool runs on the host, started by the operator over ssh from its clone
   `<root>/repo`, and holds one lock per command that changes something. Every read it takes from the database or
   Docker accepts one exact output; a failed or unexpected read refuses the command, or fails the step once something
   has changed. Whether a database exists is read from db itself, never inferred from a missing container. One host
   file (default `/etc/academy/academy.env`), outside every checkout, mode 600, owned by the operator, holds the
   configuration from an allowlist of keys; every command checks it first. Secrets are generated on the host (runbook
   part 1) and live only in that file; no dump (#345) holds them. Compose reads the file through `--env-file` with the
   environment cleared (#313). The seed password is prompted and never stored (#313).
7. **Seed (#313).** The `build` stage of `apps/web/Dockerfile` for the current release runs the seed on the stack's
   network.
8. **Backup and restore (#345).** `pg_dump --format=custom` into one host directory (default `/var/backups/academy`,
   700, files 600), checked with `pg_restore --list`. `backup` writes kind `daily` (run daily by a systemd timer,
   #313), every deploy writes `pre-deploy` before its `up` (#313), every restore writes `pre-restore`; the newest 14
   daily, 10 pre-deploy and 5 pre-restore are kept. A dump's name carries the newest migration it holds. `restore
   <file>` takes only a dump of that directory, stops web, restores the file into a temporary database and swaps it in
   with two renames in one transaction, so the database is never absent or partial; a check of the restored database,
   when the caller passes one (the deploy's schema guard, #313), runs before the swap. `restore` never starts web; a
   deploy starts it after the schema guard (#313). When the swap step itself fails, the tool reports the database as
   unchanged only when Postgres rejected the swap (psql's error, the transaction rolled back); any other failure is
   reported as unknown, with a check the operator runs ten seconds later, because the swap may still complete in the
   db container after the tool's client has gone. The operator restores only dumps this tool wrote: `pg_restore` runs
   as the database superuser, so a crafted dump runs any SQL it holds. The tool reaches Postgres only through `docker
   exec` into the db container (ADR-0007 item 8 as amended by #345). Off-host copy: the operator pulls the directory;
   dumps (and the laptop copy) hold password hashes and live session tokens. Workspace volumes are not backed up.
   `backup` and `restore` refuse below 1 GiB free in the backup directory, and `restore` also below 2 GiB free under
   Docker's data root (when the host sees that path), where `<db>__restore` sits beside `<db>` while it runs.
9. **Acceptance of a host (#313).** `probe-isolation.sh academy-vps vps --rows all` and `probe-egress.sh academy-vps
   vps` run on the host after the first deploy and after any change of Docker, the kernel or the compose networks.
   ADR-0002 #293 precondition (e) is accepted from Docker's documentation and CI; no red run is made on this host.

## Alternatives considered
- Registry images built by CI; deploy from CI into the tailnet; a Tailscale sidecar, `tailscale serve --https`, a
  second proxy or certificate.
- Joining web to a Docker network shared with the operator's Caddy: Caddy's upstream name resolves over all its
  networks and the members of such a network must be proven, so a host-networked Caddy is required instead.
- A recorded deploy attempt driving automatic or tool-chosen recovery; a rollback decided from the git history of the
  migrations: both miss a failed deploy that already migrated.
- A dump before the build; host firewall rules now (residual 2); backups to the NAS or a cloud bucket.

## Consequences
- ADR-0002 no longer requires Docker Desktop: a Linux Docker Engine 28+ host under this ADR is the second runtime,
  deployed by #313.
- Residuals, accepted for a single-user host reachable only from the operator's tailnet, whose users and
  host-networked containers are all the operator's (residual 14). Those about the running stack hold once #313
  deploys it:
  1. The workspace service is root on the host through the Docker socket (ADR-0002 item 1); on this host that is root
     on a machine that also runs the monitoring stack, another site and Tailscale. Its only client is web.
  2. web, db and the egress proxy have ordinary outbound access (the provider's metadata address if it answers, the
     host's addresses, what the tailnet policy allows). Workspaces reach none of it (#293). Measured at acceptance
     (item 9, #313).
  3. The tool was proven against a Docker shim. On an isolated laptop stack only `backup` and `restore` were
     rehearsed (#345); deploy's compose calls first run on the host (#313), and every command's first host run is the
     operator's.
  4. (#345) Between two pulls of the backup directory, a host loss loses everything since the last pull.
  5. A host loss loses workspace volumes (unsaved lesson files, the agent CLI's login).
  6. Nothing caps the number of running workspaces; how many fit is the operator's number from runbook K4 (#313).
  7. Workspace volumes have no quota; the tool does not prune build cache (a prune would clear other stacks' cache).
  8. (#345) A failing daily backup is visible only in the systemd journal and in the age of the newest daily dump (the
     timer is #313's).
  9. Web's limiter keys on `X-Forwarded-For` when it holds exactly one address (ADR-0008 item 7 as amended by #331);
     behind the operator's Caddy that is one address for every device, while that Caddy has no `trusted_proxies`,
     `client_ip_headers` or `header_up` of the header covering its client (checked at setup, runbook K13, #313).
     Callers that bypass Caddy are residual 14.
  10. If the Caddy logs requests, the terminal WebSocket URL with its single-use 30 s ticket reaches its logs.
  11. Container logs reach the host's log store: user, course, lesson and workspace ids, egress target host names.
  12. (#345 for the restore parts) Recovery from a failed deploy (#313) is the operator's: the stack stays as the
      failure left it until he deploys; going back across a migration restores a dump he names, losing what was
      written since; 10 pre-deploy dumps are kept, so ten deploys in a row that fail after their dump rotate out the
      dumps of the older schema (the daily dumps still hold older states). A restore that fails before its swap leaves
      the database as it was, also when the check of the restored database refuses it (that check runs before the
      swap), so repeated such failures rotate only copies of the same state; a failure at the swap itself is unchanged
      only when Postgres rejected it, otherwise unknown until the operator's check (item 8).
  13. While web is stopped (a deploy, #313, or a restore, #345), `127.0.0.1:<WEB_PORT>` is free and any host process
      could bind it and receive what Caddy proxies (residual 14 names who that is).
  14. Loopback is shared. Web's publish `127.0.0.1:<WEB_PORT>` is reachable by every process of every user on the host
      and by every container with `network_mode: host` or sharing such a container's network (the internal Caddy, and
      any container of the other stacks run that way), listed at setup (runbook K15, #313). Such a caller bypasses
      Caddy: web accepts loopback `Host` values and `http://` loopback origins (ADR-0008 item 6, the relay's loopback
      rule of ADR-0011 item 3), so it can sign in and open terminals over plain http, where the `Secure` cookie flag
      binds only browsers; it sets `X-Forwarded-For` to any one address per request, so the limiter of ADR-0008 item 7
      does not bound its password guesses; and it reaches the internal Caddy's admin endpoint when that listens on
      loopback (runbook K14, #313). Accepted because every such user, process and container is the operator's and
      passes nothing of loopback on to anyone else (K15); the public Caddy, when it runs host-networked, is one of
      them, and runbook K10 shows it does not serve web. A user or container of anyone else on this host, or one that
      gains root or reads Docker's state another way, breaks the premise of this ADR and of ADR-0008's residuals; it
      needs its own decision (for example publishing web on a Unix socket only Caddy can open) before it is admitted.
  15. The workspace service's transcript store (the `transcripts` volume, ADR-0013) is not backed up: a dump holds
      the database only, a host loss loses the store, and a restore leaves it as it was (ADR-0013 names the paths a
      restore of one without the other leaves). Backing it up would add a second, non-database artifact to every dump
      kind and its rotation; the store is a learning record the operator can live without, while the database is not.
- The editor of ADR-0012 needs its own public origin on a deploy (ADR-0012 as amended by #331; the deploy is #313).
- A Postgres major upgrade is a dump and restore (`backup`, `restore`, #345), not an image bump.

## Amendments
- #574 (Proposed), 2026-12-23. One app account. Proposed until Stepan accepts it in the #574 PR; the text above
  stays, and the text here wins once accepted.
  - Consequences, "Residuals, accepted for a single-user host reachable only from the operator's tailnet, whose users
    and host-networked containers are all the operator's (residual 14)." reads "Residuals, accepted for a single-user
    host reachable only from the operator's tailnet, whose users and host-networked containers are all the
    operator's (residual 14), and whose one app account is meant to be the operator's: while a release with #574
    runs, web has sign-up off because this deploy sets `ACADEMY_PUBLIC_ORIGIN` (ADR-0008 as amended by #574), and the
    seed (item 7) creates the account; residual 16 names when other accounts can exist."
  - Item 6 gains: "`ACADEMY_PUBLIC_ORIGIN` is a required key also because sign-up is off only while it is set."
  - Residual 16: sign-up is off only while a release with #574 runs. Any release without it that runs on this host has
    sign-up on while it runs, for every device that reaches the origin: a `rollback` while the previous release
    predates #574 (true right after the first deploy with #574, until a second one is deployed), a deploy of an older
    commit, a recovery deploy of item 4. `restore` and `--restore-db` can bring back accounts from a dump written
    before #574 or during such a run. Accounts made before #574 or in such a window are neither removed nor blocked;
    runbook part 2 lists `users` after the first deploy with #574, after every rollback, deploy of a commit id and
    restore, and once more when a release with #574 runs again. A second learner on this host needs a decision that
    reviews ADR-0002 items 14 and 15 and residuals 1, 6, 7 and 14 of this ADR for several learners.
