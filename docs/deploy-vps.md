# Deploying on a VPS

The decision and its residual risks are [ADR-0014](adr/0014-vps-deployment.md). Part 1 prepares the host and writes
its config; "Once the stack runs" covers backup, the off-host copy and restore. Commands that run the stack come with
later issues; until then nothing of the stack runs on the host.

Placeholders: `<user>` is the operator's account on the host, `<app-subdomain>.<domain>` the site name the internal
Caddy serves, `<internal caddy container>` that Caddy's container name, `<host>` the host's name as the laptop's ssh
reaches it.

## Part 1: setup

1. Directories and the tool clone (`--no-tags`: the deploy command of #313 will deploy only commits of `origin/main`):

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

The deploy commands of #313 start the stack. While its db container runs, two more commands of the tool work on the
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
   container at all, `restore` refuses and prints the same deploy with `--restore-db <path>`. It refuses with less than 1 GiB free in the
   backup directory (the pre-restore dump goes there) or less than 2 GiB free under Docker's data root, because the
   restored copy sits beside the live database while it runs.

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
