"""The host config file (ADR-0014 item 6). Messages name the file, line, key and rule, never a value."""
import os
import re
import stat
from collections.abc import Callable
from dataclasses import dataclass, field

DEFAULT_CONFIG_PATH = "/etc/academy/academy.env"
GROUP_OTHER_BITS = 0o077
GROUP_OTHER_WRITE_BITS = 0o022
ROOT_UID = 0

# Compose's --env-file (#313) reads quotes, $ and # itself, so no value may hold them.
VALUE_PATTERN = re.compile(r"[^\s\"'$#\\]*")
VALUE_RULE_TEXT = "value holds whitespace, a quote, $, # or a backslash"
KEY_NAME_PATTERN = re.compile(r"[A-Z][A-Z0-9_]*")
ORIGIN_PATTERN = re.compile(
    r"https://((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)(?::([1-9][0-9]{0,4}))?"
)
HTTPS_DEFAULT_PORT = 443
MAX_TCP_PORT = 65535
FIRST_UNPRIVILEGED_PORT = 1024
SECRET_MIN_LENGTH = 32
# The same number as AGENT_API_KEY_MIN_LENGTH in services/workspace/src/config.ts, which says why. Without this rule a
# deploy would stop web before the service refused a shorter key.
AGENT_API_KEY_MIN_LENGTH = 16
# The mentor's two settings (#37), with the grammar and range of services/workspace/src/config.ts: a value accepted
# here and refused by the service would stop the service at deploy, after web was stopped.
MENTOR_MODEL_PATTERN = r"[a-z0-9][a-z0-9.-]{0,63}"
MENTOR_BUDGET_PATTERN = r"(0|[1-9][0-9]?)(\.[0-9]{1,2})?"
# 0.01 to 20 USD, compared in whole cents as the service does, never as a float.
MENTOR_BUDGET_CENTS_MIN = 1
MENTOR_BUDGET_CENTS_MAX = 2000
CENTS_PER_DOLLAR = 100
ORIGIN_CASE_FILE = "apps/web/server/public-origin.cases.json"
RESERVED_DATABASES = frozenset({"postgres", "template0", "template1"})
# The restore's working names beside <db> (backup.replace_database); no configured database may end with them.
RESTORE_SUFFIX = "__restore"
OLD_SUFFIX = "__old"
TEMPORARY_SUFFIXES = (RESTORE_SUFFIX, OLD_SUFFIX)
# At most 54 characters, so the name with __restore still fits Postgres' 63-byte limit.
DATABASE_NAME_PATTERN = r"[a-z_][a-z0-9_]{0,53}"
LOCAL_PROJECT = "academy"
LOCAL_INSTANCE = "local"
INTEGER_KEYS = (
    "WORKSPACE_PIDS_LIMIT",
    "ENVIRONMENT_IDLE_STOP_MINUTES",
    "ENVIRONMENT_IDLE_WARNING_MINUTES",
    "ENVIRONMENT_START_SLOW_SECONDS",
    "TERMINAL_SCROLLBACK_LINES",
    "TERMINAL_RECONNECT_ATTEMPTS",
    "TERMINAL_RELAY_MAX_SECONDS",
)
REQUIRED_KEYS = (
    "BETTER_AUTH_SECRET",
    "WORKSPACE_SERVICE_SECRET",
    "POSTGRES_PASSWORD",
    "ACADEMY_PUBLIC_ORIGIN",
    "ACADEMY_PROXY_CONTAINER",
)
DEFAULTS = {
    "ACADEMY_PROJECT": "academy-vps",
    "WORKSPACE_INSTANCE": "vps",
    "ACADEMY_ROOT": "/opt/academy",
    "ACADEMY_BACKUP_DIR": "/var/backups/academy",
    "ACADEMY_PROXY_LOCAL_ADDRESS": "127.0.0.1:8443",
    "WEB_PORT": "3080",
    "POSTGRES_USER": "academy",
    "POSTGRES_DB": "academy",
    "WORKSPACE_CPU_LIMIT": "1.5",
    "WORKSPACE_MEMORY_LIMIT": "2g",
    "TERMINAL_SHELL": "/bin/bash",
}
REFUSED_KEYS = frozenset(
    {"WEB_IMAGE_TAG", "WORKSPACE_SERVICE_IMAGE_TAG", "WORKSPACE_IMAGE", "DB_PORT", "BETTER_AUTH_SECRETS", "DATABASE_URL"}
)
REFUSED_PREFIXES = ("SEED_", "COMPOSE_")


class ConfigError(Exception):
    def __init__(self, messages: list[str]) -> None:
        super().__init__(messages[0])
        self.messages = messages


@dataclass(frozen=True)
class Config:
    path: str
    project: str
    instance: str
    root: str
    backup_dir: str
    postgres_user: str
    postgres_db: str
    proxy_container: str
    proxy_local_address: str
    web_port: int
    public_origin: str
    # Kept out of repr, so no traceback or debug print of a Config shows them.
    postgres_password: str = field(repr=False)
    better_auth_secret: str = field(repr=False)


@dataclass(frozen=True)
class Rule:
    accepts: Callable[[str], bool]
    text: str


def _pattern_rule(pattern: str, also: Rule | None = None) -> Rule:
    """A rule whose message quotes the pattern it checks, so the two cannot differ; also adds a second condition."""
    compiled = re.compile(pattern)
    text = f"must match ^{pattern}$"
    if also is None:
        return Rule(lambda value: compiled.fullmatch(value) is not None, text)
    return Rule(lambda value: compiled.fullmatch(value) is not None and also.accepts(value), f"{text} and {also.text}")


def _either(words: tuple[str, ...]) -> str:
    return f"{', '.join(words[:-1])} or {words[-1]}"


def _normalized_absolute(value: str) -> bool:
    # POSIX normpath keeps exactly two leading slashes, so a leading // is refused on its own. / itself passes here;
    # the location checks refuse it, since every config path is inside it.
    return os.path.isabs(value) and os.path.normpath(value) == value and not value.startswith("//")


def _within_cpu_count(value: str) -> bool:
    cpu_count = os.cpu_count()
    return re.fullmatch(r"[0-9]+(\.[0-9]+)?", value) is not None and cpu_count is not None and float(value) <= cpu_count


def _web_port(value: str) -> bool:
    return re.fullmatch(r"[1-9][0-9]{3,4}", value) is not None and FIRST_UNPRIVILEGED_PORT <= int(value) <= MAX_TCP_PORT


def _smtp_port(value: str) -> bool:
    # No leading zero and no sign. An SMTP port may be below 1024 (25, 465, 587), unlike WEB_PORT.
    return re.fullmatch(r"[1-9][0-9]{0,4}", value) is not None and int(value) <= MAX_TCP_PORT


def is_valid_origin(value: str) -> bool:
    match = ORIGIN_PATTERN.fullmatch(value)
    if match is None:
        return False
    host, port = match.group(1), match.group(2)
    if port is not None and (int(port) == HTTPS_DEFAULT_PORT or int(port) > MAX_TCP_PORT):
        return False
    # ORIGIN_PATTERN needs a dot in the host, so a bare localhost never gets here.
    return not host.endswith(".localhost")


def _budget_cents(value: str) -> int:
    """The whole part times 100 plus the fraction right-padded to two digits; the pattern has checked the shape."""
    whole, _, fraction = value.partition(".")
    return int(whole) * CENTS_PER_DOLLAR + int(fraction.ljust(2, "0"))


def _min_length_rule(minimum: int) -> Rule:
    return Rule(lambda value: len(value) >= minimum, f"must be at least {minimum} characters")


_SECRET_RULE = _min_length_rule(SECRET_MIN_LENGTH)
_PATH_RULE = Rule(_normalized_absolute, "must be an absolute path with no . or .. segment, no // and no trailing /")
_INTEGER_RULE = _pattern_rule(r"[0-9]{1,6}")
_NOT_RESERVED_DATABASE = Rule(
    lambda v: v not in RESERVED_DATABASES and not v.endswith(TEMPORARY_SUFFIXES),
    f"not be {_either(tuple(sorted(RESERVED_DATABASES)))}, not end with {_either(TEMPORARY_SUFFIXES)}",
)
RULES: dict[str, Rule] = {
    "BETTER_AUTH_SECRET": _SECRET_RULE,
    "WORKSPACE_SERVICE_SECRET": _SECRET_RULE,
    "POSTGRES_PASSWORD": _pattern_rule(r"[A-Za-z0-9]{32,}"),
    "ACADEMY_PUBLIC_ORIGIN": Rule(is_valid_origin, f"is invalid (rules: {ORIGIN_CASE_FILE})"),
    "ACADEMY_PROXY_CONTAINER": _pattern_rule(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,62}"),
    "ACADEMY_PROJECT": _pattern_rule(
        r"[a-z0-9][a-z0-9_-]*",
        Rule(lambda v: v != LOCAL_PROJECT, f"not be {LOCAL_PROJECT} (the local stack's project)"),
    ),
    "WORKSPACE_INSTANCE": _pattern_rule(
        r"[a-z0-9][a-z0-9-]{0,15}",
        Rule(lambda v: v != LOCAL_INSTANCE, f"not be {LOCAL_INSTANCE} (the local stack's instance)"),
    ),
    "ACADEMY_ROOT": _PATH_RULE,
    "ACADEMY_BACKUP_DIR": _PATH_RULE,
    "ACADEMY_PROXY_LOCAL_ADDRESS": _pattern_rule(r"127\.0\.0\.1:[0-9]{1,5}"),
    "WEB_PORT": Rule(_web_port, f"must be a port from {FIRST_UNPRIVILEGED_PORT} to {MAX_TCP_PORT}"),
    "POSTGRES_USER": _pattern_rule(r"[a-z_][a-z0-9_]{0,62}"),
    "POSTGRES_DB": _pattern_rule(DATABASE_NAME_PATTERN, _NOT_RESERVED_DATABASE),
    "WORKSPACE_AGENT_API_KEY": _min_length_rule(AGENT_API_KEY_MIN_LENGTH),
    # Both mirror services/workspace/src/config.ts (see MENTOR_MODEL_PATTERN above).
    "WORKSPACE_MENTOR_MODEL": _pattern_rule(MENTOR_MODEL_PATTERN),
    "WORKSPACE_MENTOR_BUDGET_USD": _pattern_rule(
        MENTOR_BUDGET_PATTERN,
        Rule(
            lambda v: MENTOR_BUDGET_CENTS_MIN <= _budget_cents(v) <= MENTOR_BUDGET_CENTS_MAX,
            "be from 0.01 to 20",
        ),
    ),
    "WORKSPACE_CPU_LIMIT": Rule(_within_cpu_count, "must be a number no larger than this host's CPU count"),
    "WORKSPACE_MEMORY_LIMIT": _pattern_rule(r"[0-9]+[mg]"),
    "TERMINAL_SHELL": _pattern_rule(r"/[A-Za-z0-9/_.-]+"),
    # Optional (ADR-0008 as amended by #223); web itself refuses a partial set at startup.
    "SMTP_HOST": _pattern_rule(r"[A-Za-z0-9.-]{1,253}"),
    "SMTP_PORT": Rule(_smtp_port, f"must be a port from 1 to {MAX_TCP_PORT}"),
    "SMTP_USER": _min_length_rule(1),
    "SMTP_PASSWORD": _min_length_rule(1),
    "SMTP_FROM": _pattern_rule(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+"),
    **{key: _INTEGER_RULE for key in INTEGER_KEYS},
}


def _is_under(path: str, directory: str) -> bool:
    return os.path.commonpath([path, directory]) == directory


def _read_file(path: str) -> str:
    try:
        info = os.lstat(path)
    except FileNotFoundError:
        raise ConfigError([f"{path} does not exist"]) from None
    if not stat.S_ISREG(info.st_mode):
        raise ConfigError([f"{path} is not a regular file (a symlink is refused)"])
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
    with os.fdopen(fd, "rb") as file:
        opened = os.fstat(file.fileno())
        if not stat.S_ISREG(opened.st_mode) or (opened.st_ino, opened.st_dev) != (info.st_ino, info.st_dev):
            raise ConfigError([f"{path} changed while it was opened"])
        if opened.st_uid != os.geteuid():
            raise ConfigError([f"{path} is not owned by the current user"])
        if opened.st_mode & GROUP_OTHER_BITS:
            raise ConfigError([f"{path} is open to group or others (mode must be 600)"])
        parent = os.path.dirname(os.path.abspath(path))
        parent_info = os.lstat(parent)
        if (
            not stat.S_ISDIR(parent_info.st_mode)
            or parent_info.st_uid not in (os.geteuid(), ROOT_UID)
            or parent_info.st_mode & GROUP_OTHER_WRITE_BITS
        ):
            raise ConfigError([f"{parent} must be a directory owned by the current user or root, not group/other-writable"])
        try:
            return file.read().decode("utf-8")
        except UnicodeDecodeError:
            raise ConfigError([f"{path} is not UTF-8"]) from None


def _parse_lines(path: str, text: str, errors: list[str]) -> dict[str, str]:
    values: dict[str, str] = {}
    seen_at: dict[str, int] = {}
    # Split like compose --env-file: on \n only, one trailing \r dropped. str.splitlines also splits on \v, \f and
    # other separators, so one value compose reads would pass here as two lines.
    for number, raw_line in enumerate(text.split("\n"), start=1):
        line = raw_line.removesuffix("\r")
        where = f"{path}:{number}"
        if not line.strip() or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator:
            errors.append(f"{where}: not a KEY=value line")
            continue
        # A mistyped line can hold a secret where the key should be, so only a key-shaped name is printed.
        if KEY_NAME_PATTERN.fullmatch(key) is None:
            errors.append(f"{where}: unknown key (not shown: not an upper-case name before =)")
            continue
        if key in REFUSED_KEYS or key.startswith(REFUSED_PREFIXES):
            errors.append(f"{where}: {key} is refused (set by the tool or never kept at rest)")
            continue
        if key not in RULES:
            errors.append(f"{where}: unknown key {key}")
            continue
        if key in seen_at:
            errors.append(f"{where}: {key} duplicates line {seen_at[key]}")
            continue
        seen_at[key] = number
        if VALUE_PATTERN.fullmatch(value) is None:
            errors.append(f"{where}: {key} {VALUE_RULE_TEXT}")
        elif not RULES[key].accepts(value) and (value or key in REQUIRED_KEYS):
            errors.append(f"{where}: {key} {RULES[key].text}")
        # An empty optional value means unset: its consumers read the default.
        if value or key in REQUIRED_KEYS:
            values[key] = value
    return values


def _check_location(path: str, values: dict[str, str], errors: list[str]) -> None:
    root = os.path.realpath(values["ACADEMY_ROOT"])
    backup_dir = values["ACADEMY_BACKUP_DIR"]
    real_backup_dir = os.path.realpath(backup_dir)
    real_path = os.path.realpath(path)
    # A file inside the clone could reach an image build context (.dockerignore excludes only .env files).
    if _is_under(real_path, root):
        errors.append(f"{path}: the config must not be inside ACADEMY_ROOT")
    # The off-host pull copies the backup directory, so a config there would leave the host.
    if _is_under(real_path, real_backup_dir):
        errors.append(f"{path}: the config must not be inside ACADEMY_BACKUP_DIR")
    if _is_under(real_backup_dir, root):
        errors.append(f"{path}: ACADEMY_BACKUP_DIR must not be inside ACADEMY_ROOT")
    try:
        info = os.lstat(backup_dir)
    except FileNotFoundError:
        errors.append(f"{path}: ACADEMY_BACKUP_DIR does not exist (the runbook creates it)")
        return
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & GROUP_OTHER_BITS:
        errors.append(f"{path}: ACADEMY_BACKUP_DIR must be a directory owned by the current user, mode 700")


def load_config(path: str) -> Config:
    text = _read_file(path)
    errors: list[str] = []
    values = {**DEFAULTS, **_parse_lines(path, text, errors)}
    errors.extend(f"{path}: {key} is required" for key in REQUIRED_KEYS if key not in values)
    if not errors:
        _check_location(path, values, errors)
    if errors:
        raise ConfigError(errors)
    return Config(
        path=path,
        project=values["ACADEMY_PROJECT"],
        instance=values["WORKSPACE_INSTANCE"],
        root=values["ACADEMY_ROOT"],
        backup_dir=values["ACADEMY_BACKUP_DIR"],
        postgres_user=values["POSTGRES_USER"],
        postgres_db=values["POSTGRES_DB"],
        proxy_container=values["ACADEMY_PROXY_CONTAINER"],
        proxy_local_address=values["ACADEMY_PROXY_LOCAL_ADDRESS"],
        web_port=int(values["WEB_PORT"]),
        public_origin=values["ACADEMY_PUBLIC_ORIGIN"],
        postgres_password=values["POSTGRES_PASSWORD"],
        better_auth_secret=values["BETTER_AUTH_SECRET"],
    )
