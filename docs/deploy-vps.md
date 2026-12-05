# Deploying on a VPS

The decision and its residual risks are [ADR-0014](adr/0014-vps-deployment.md). This is part 1: preparing the host
and writing its config. Commands that run the stack come with later issues; until then nothing of the stack runs on
the host.

Placeholders: `<user>` is the operator's account on the host, `<app-subdomain>.<domain>` the site name the internal
Caddy serves, `<internal caddy container>` that Caddy's container name.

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
   and outside `/opt/academy` and `/var/backups/academy`. `check-config` reads only this file; its Docker checks come
   with the deploy commands.
