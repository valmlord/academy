# Deploying on a VPS

The decision and its residual risks are [ADR-0014](adr/0014-vps-deployment.md). Part 1 prepares the host and writes
its config; "Once the stack runs" covers backup, the off-host copy and restore; part 2 checks the host, wires the
proxy and deploys.

Placeholders: `<user>` is the operator's account on the host, `<app-subdomain>.<domain>` the site name the internal
Caddy serves, `<internal caddy container>` that Caddy's container name, `<host>` the host's name as the laptop's ssh
reaches it, `<public-ip>` the host's public address.

## Part 1: setup

1. Directories and the tool clone (`--no-tags`: `deploy` deploys only commits of `origin/main` and refuses while
   the clone holds a tag):

   ```sh
   sudo install -d -o <user> -m 755 /opt/academy
   git clone --no-tags https://github.com/valmlord/academy /opt/academy/repo
   ```

2. Check that `python3 --version` prints 3.12 or later and that `id -nG` lists `docker`.

3. The config directory and the backup directory, both 700 and owned by `<user>`:

   ```sh
   sudo install -d -o <user> -m 700 /etc/academy /var/backups/academy
   ```

4. Write the config in one subshell, so the file is created with mode 600 and no secret is typed on a command line.
   Secrets are generated here and live only in this file. The agent key is read first, without echo:

   ```sh
   read -rs -p 'Agent API key: ' agent_key; echo
   (umask 077 && {
     printf '%s=%s\n' BETTER_AUTH_SECRET "$(openssl rand -hex 32)"
     printf '%s=%s\n' WORKSPACE_SERVICE_SECRET "$(openssl rand -hex 32)"
     printf '%s=%s\n' POSTGRES_PASSWORD "$(openssl rand -hex 16)"
     printf '%s=%s\n' WORKSPACE_AGENT_API_KEY "$agent_key"
     printf '%s=%s\n' ACADEMY_PUBLIC_ORIGIN 'https://<app-subdomain>.<domain>'
     printf '%s=%s\n' ACADEMY_PROXY_CONTAINER '<internal caddy container>'
   } > /etc/academy/academy.env)
   unset agent_key
   ```

   These are the five required keys and the agent key. Every other key is optional and has a default; the allowlist
   and each key's rule live in `scripts/vps/academyvps/config.py`. No value may hold whitespace, a quote, `$`, `#` or
   a backslash.

   The confirmation and reset mails go out through SMTP when the five optional keys `SMTP_HOST`, `SMTP_PORT`,
   `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` are set (host, port and from together, user and password together;
   web refuses a partial set at startup). The SMTP password must pass the same value rule: no whitespace, quote, `$`,
   `#` or backslash. Without these keys no mail is sent, and each confirmation or reset link is written to
   `docker compose logs web`, where it works for an hour.

5. Check the file:

   ```sh
   python3 -I /opt/academy/repo/scripts/vps/academy_vps.py check-config
   ```

   It prints `academy-vps: config OK`, or one `check-config refused:` line per problem it finds and exits 1; fix them
   and run it again. A refusal names the file, the line, the key and the rule it breaks, never a value. A few
   refusals name the key or the path without a line: a missing required key, and a file or directory the tool cannot
   open or whose owner, mode or place is wrong. An unknown key is refused by name (a line whose key is not an
   upper-case name is refused by line number only, in case it holds a secret), and so is a key the tool sets itself
   or never keeps at rest. The file must be owned by `<user>` with mode 600, in a directory no one else can write,
   and outside `/opt/academy` and `/var/backups/academy`. After the file, `check-config` only reads Docker: Engine
   28 or later, `docker compose up --wait`, buildx, a daemon without userns-remap or rootless mode, and that the
   container `ACADEMY_PROXY_CONTAINER` names runs with network mode `host` (ADR-0014 items 1 and 2).

## Once the stack runs

`deploy` (part 2) starts the stack. While its db container runs, two more commands of the tool work on the
database. Each takes the tool's lock, so they never run beside each other or beside a deploy.

1. A dump by hand (kind `daily`, like the daily timer's):

   ```sh
   python3 -I /opt/academy/repo/scripts/vps/academy_vps.py backup
   ```

   It prints `academy-vps: wrote /var/backups/academy/daily-<UTC time>-m<newest migration>.dump`. The newest 14
   daily, 10 pre-deploy and 5 pre-restore dumps are kept; older ones of the same kind are deleted, except the dump
   a restore is reading. It refuses when the backup directory has less than 1 GiB free.

2. The off-host copy, run on the laptop. It copies dumps only (a dump being written starts with a dot) and never
   deletes a laptop copy that the host has rotated out:

   ```sh
   mkdir -p ~/academy-backups && chmod 700 ~/academy-backups
   rsync -a --ignore-existing --exclude '.*' <user>@<host>:/var/backups/academy/ ~/academy-backups/
   ```

   A dump holds password hashes and live session tokens: keep that directory private.

3. A restore, from an absolute path in the backup directory:

   ```sh
   python3 -I /opt/academy/repo/scripts/vps/academy_vps.py restore /var/backups/academy/<name>.dump
   ```

   It asks for the word `restore` (or takes `--yes`), stops web, dumps the current database as `pre-restore`,
   restores the file into a temporary database and swaps it in. It never starts web; the next deploy does, after its
   schema guard. Its result line names the pre-restore dump: restoring that one is the way back. The line after it,
   also after a failure, prints that deploy: the current release, or `deploy main` before the first one. With no db
   container at all, `restore` refuses and prints the same deploy with `--restore-db <path>`. It refuses with less
   than 1 GiB free in the backup directory (the pre-restore dump goes there) or less than 2 GiB free under Docker's
   data root, because the restored copy sits beside the live database while it runs.

   A failure line names the step, what happened to web, the database and the pre-restore dump. When it says the
   database is `unknown`, wait 10 seconds and run the check it prints; the line says how to read the result. If the
   check says `unchanged`, run the restore again. If it says `the restored one`, the restore is done; the replaced
   database stays as `<db>__old` until the next restore drops it.

   Restore only dumps this tool wrote. A dump is restored as the database superuser, so a crafted one runs any SQL it
   holds. To put back a laptop copy, run on the laptop (`-a` keeps its mode 600 and its name):

   ```sh
   rsync -a ~/academy-backups/<name>.dump <user>@<host>:/var/backups/academy/
   ```

   Then restore that path at once: the next `backup` deletes a daily dump that is not among the newest 14, and the
   next restore of another file deletes a pre-restore dump that is not among the newest 5.

   Then run the account listing of part 2 step 5.

## Part 2: checks, proxy and deploy

Below, `academy-vps` stands for `python3 -I /opt/academy/repo/scripts/vps/academy_vps.py`, and `<proxy stack dir>`
for the directory the internal Caddy's compose file and Caddyfile live in, `<public caddy config dir>` for the public
site's. Run the checks on the host; each says what to expect, and any other answer stops the setup until it is
decided. K3 is part 1 step 2, K6 is `check-config`'s proxy check.

1. Host checks:

   - K1: `uname -m` (`x86_64` or `aarch64`), `nproc` (2 or more), `df -h /` (40G or more available).
   - K2: `docker compose version` prints v2 or later; `docker info --format '{{.LoggingDriver}}
     {{.DockerRootDir}}'` prints `json-file`. The rest of the Docker checks are `check-config`'s (part 1, step 5).
   - K4, before the first deploy, so that "used" holds no academy container (1920 MiB are the stack's caps, 512 the
     headroom): `free -m | awk '/^Mem:/ {left=$2-$3-1920-512; printf "left %d MiB, %d workspaces of 2048 MiB\n",
     left, (left<0?0:int(left/2048))}'`. Below 2, lower `WORKSPACE_MEMORY_LIMIT`.
   - K5: `tailscale serve status` shows 443 forwarded over TCP to `127.0.0.1:8443`; `tailscale funnel status` is
     empty.
   - K7: `ss -ltn` shows nothing on `WEB_PORT` (default 3080), and nothing of the monitoring stack listens on
     `0.0.0.0` or `[::]` that web should not reach (web and db keep outbound access, ADR-0014 residual 2).
   - K8: the provider's firewall drops all inbound traffic; public ssh is closed.
   - K9: `for n in <app-subdomain> nx-$(date +%s); do printf '%s: ' "$n"; dig +short "$n.<domain>" | tr '\n' ' ';
     echo; done`: the first line is empty or equals the second (a wildcard), Cloudflare has no record named exactly
     `<app-subdomain>`, and `grep -rn '<app-subdomain>' <proxy stack dir>` finds nothing.
   - K10: the public Caddy does not serve the name: `curl -sk -o /dev/null -w '%{http_code}\n' --resolve
     <app-subdomain>.<domain>:443:<public-ip> https://<app-subdomain>.<domain>/` prints `000` or that site's 404, and
     `grep -rnE ':<WEB_PORT>|127\.0\.0\.1:<WEB_PORT>' <public caddy config dir>` finds nothing: the public Caddy
     proxies no name to web (ADR-0014 residual 14).
   - K11: `curl -m 3 -s -o /dev/null -w '%{http_code}\n' http://169.254.169.254/` prints `000` (no metadata service
     reachable) and `cloud-id` names the provider (it exists only where cloud-init runs). Any other code means web
     and db reach that service (ADR-0014 residual 2): accept it as stated, or decide a DOCKER-USER firewall rule
     first.
   - K12: what the host reaches on the tailnet: `tailscale status --json | python3 -I -c 'import json,sys;
     [print(p["TailscaleIPs"][0], p["HostName"]) for p in json.load(sys.stdin).get("Peer", {}).values() if
     p.get("TailscaleIPs")]' | while read -r ip name; do for port in 22 80 443 445 3000 5000 8080; do nc -z -w 2 "$ip"
     "$port" 2>/dev/null && echo "$name $ip:$port REACHABLE"; done; done` prints no line, or only devices and ports you
     intend; anything else is a change of your Tailscale policy (web and db reach what the host reaches).
   - K13: the internal Caddy runs from its Caddyfile: `docker inspect -f '{{json .Mounts}} {{json
     .Config.Entrypoint}} {{json .Config.Cmd}}' <internal caddy container>` shows the Caddyfile mounted from
     `<proxy stack dir>` and `caddy run --config <that file>` without `--resume`; with `--resume`, a JSON config or
     one loaded through the admin API the grep below proves nothing, and the setup stops. Then
     `grep -rniE 'trusted_proxies|client_ip_headers|x-forwarded-for|import' <proxy stack dir>` finds no
     `trusted_proxies`, `client_ip_headers` or `X-Forwarded-For` rule covering `127.0.0.1` (`private_ranges` covers
     it); follow every `import` it lists into its file and grep that too.
   - K14: the internal Caddy's own listeners, found by its PIDs, because the host network is shared with every other
     host-networked container:
     `for p in $(docker top <internal caddy container> -o pid | tail -n +2); do sudo ss -ltnpH | grep -F "pid=$p,";
     done`.
     The output holds `127.0.0.1:8443` (no output means the check failed), and every address in it starts with
     `127.0.0.1:` or `[::1]:`; an admin endpoint on another address is reachable from web and db.
   - K15: who shares loopback with web (ADR-0014 residual 14). Containers in the host network, or in the network of
     one that is: `docker ps -aq | xargs -r docker inspect -f '{{.Name}} {{.HostConfig.NetworkMode}}' | awk '$2 ==
     "host" || $2 ~ /^container:/'`. Privileged, host-PID or Docker-socket containers: `docker ps -aq | xargs -r
     docker inspect -f '{{.Name}} {{.HostConfig.Privileged}} {{.HostConfig.PidMode}} {{json .Mounts}}' | grep -E
     'true|host|docker\.sock'`. Listeners: `sudo ss -ltnupH`. Login users: `getent passwd | awk -F: '$7 !~
     /(nologin|false)$/ {print $1}'`. Each name must be yours: your stacks, root, `<user>`, and the OS's own system
     accounts and services (`sync`, systemd-resolved, tailscaled). Repeat after adding a host-networked service.

2. A DNS-only A record `<app-subdomain>.<domain>` to the host's tailnet address, like the other internal sites.

3. The daily dump at 03:30, run as `<user>` (before the first deploy it only prints that it skipped):

   ```sh
   cd /opt/academy/repo/scripts/vps/systemd
   for unit in academy-backup.service academy-backup.timer; do
     sed 's/<user>/'"$(id -un)"'/' "$unit" | sudo install -m 644 /dev/stdin "/etc/systemd/system/$unit"
   done
   sudo systemctl daemon-reload && sudo systemctl enable --now academy-backup.timer
   ```

4. The site block in the internal Caddy's Caddyfile, then reload that Caddy:

   ```
   <app-subdomain>.<domain> {
       # tls: the same line as the other internal site blocks (the wildcard certificate files)
       reverse_proxy 127.0.0.1:<WEB_PORT> {
           # Without it every reload of this Caddy closes the terminal's WebSocket.
           stream_close_delay 5m
       }
   }
   ```

   Add no `trusted_proxies` and no `header_up X-Forwarded-For`: Caddy then overwrites the header with the address it
   accepted the connection from, which is what web's sign-in limiter keys on (ADR-0014 residual 9).

5. Deploy in `tmux` (the first workspace image build takes up to about 25 minutes), then create the user:

   ```sh
   git -C /opt/academy/repo pull --ff-only
   academy-vps deploy main
   academy-vps seed
   ```

   Each step prints its name, and builds and compose calls write their output to `/opt/academy/state/deploy.log`
   as it comes (`rollback.log` for a rollback, `seed.log` for the seed's build; `tail -f` follows a build); a failed
   step quotes the log's last line and names the log.

   `deploy` takes `main` or a full commit id of `origin/main`. It dumps the database as `pre-deploy`, starts the
   stack, checks it through Caddy and ends with
   `academy-vps: deployed <commit>`. It keeps the current and the previous release and removes older ones. `seed`
   asks for the email, the name and the password twice; the password is never stored by the tool. While the seed's
   container runs, its config holds `DATABASE_URL` and the password, readable by anyone in the `docker` group, until
   `--rm` removes it.

   Account listing: sign-up is off on this deploy while a release with #574 runs, so `seed` is the only way to create
   the account. List the accounts:

   ```sh
   docker exec "$(docker ps -q --filter label=com.docker.compose.project=academy-vps --filter label=com.docker.compose.service=db)" psql -X -U academy -d academy -tAc 'SELECT email, email_verified FROM users'
   ```

   Project, user and database are the config defaults (`ACADEMY_PROJECT`, `POSTGRES_USER`, `POSTGRES_DB`); use your
   values if you changed them. It prints only the seeded address; any other row is an account made by sign-up: stop
   and decide before the host is used. Run it once after the first deploy with #574; after every `rollback`, every
   `deploy <commit id>`, every `restore` and every `--restore-db`; and once more after the next deploy of a release
   with #574 when the one that ran in between lacked it. Why: a release older than #574 has sign-up on while it runs,
   and a dump can hold accounts made before #574 or during such a run (ADR-0014 residual 16).

6. Rollback: `academy-vps rollback` deploys the previous release. When that release lacks migrations the database
   holds, it refuses, lists up to three dumps that release can run on, newest first, and prints the
   `rollback --restore-db <path>` command for the newest; data written since that dump is lost. `--restore-db` asks
   for the word `restore` (or takes `--yes`). A second rollback moves forward again. Then run the account listing of
   step 5.

7. A failed deploy prints what failed (for a build or compose step its last line and the log), the guard's dumps or
   the database state when those apply, the `status` command to run, and a deploy to recover with: the current
   release, or `deploy main` before the first deploy. Nothing recovers by itself: read `academy-vps status`, then
   deploy the commit you choose. Then run the account listing of step 5.

8. Restore on a fresh host: copy the dump into `/var/backups/academy` (part "Once the stack runs", step 3), then
   `academy-vps deploy main --restore-db /var/backups/academy/<name>.dump`. If the database was dropped by hand and no
   dump fits, create an empty one and deploy: `docker exec <db container> createdb -U <POSTGRES_USER> -O
   <POSTGRES_USER> <POSTGRES_DB>`. Then run the account listing of step 5.

9. `academy-vps status` prints the current and previous release, the stack's containers, the proxy's network mode,
   every dump with its age (and a warning when no daily dump is under 26 hours old), the free space in the backup
   directory, whether an operation holds the lock, and releases or images outside current and previous.
   `docker builder prune` is yours to run when the build cache grows; it affects every stack. Add
   `https://<app-subdomain>.<domain>/sign-in` to your uptime monitoring.

10. Host acceptance, after the first deploy and after any change of Docker, the kernel or the compose networks:

    ```sh
    bash /opt/academy/repo/services/workspace/test/network/probe-isolation.sh academy-vps vps --rows all
    bash /opt/academy/repo/services/workspace/test/network/probe-egress.sh academy-vps vps
    ```

    Then the restore drill: `academy-vps backup`; `academy-vps restore <that dump> --yes` (`status` shows web
    exited); `academy-vps deploy <the current commit as status prints it>` brings web back. Then run the account
    listing of step 5.
