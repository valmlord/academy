"""Grade the read-only reviewer configuration of the workspace (reviewer-definition, design #43 5.L1).

Run from the workspace as `python3 -I "$ACADEMY_CHECKS_DIR/verify_reviewer.py"`. Exit 0 pass, 1 fail.

Reads `.claude/agents/**/*.md`, `.claude/settings.json` and `.claude/settings.local.json`; runs nothing from
the workspace. Whether a file loads, its tools and its model all come from `agent_defs.py`, the one resolver
the module's checks share.

The modelled scenario (R5, N1): main session on `claude-sonnet-5`, Anthropic API, the call names no model,
no `ANTHROPIC_DEFAULT_*` variable. The effective env is the project `env` with the local one over it, as in
Claude Code; a local settings file fails N2 anyway, but it must not make R5 or N1 look different from what
Claude Code would do.

Output: one line per unmet requirement, `не выполнено: <id>: <requirement>`. When a course rule decides the
failure, the line prints that rule instead of the effect, `не выполнено: <id> (правило курса <n>): <rule>`,
and the effect line of the same requirement is left out. Format problems (rule 6) also name the file and the
problem, as format errors do in module 02. A path the check refuses to read (rule L: a link or a non-regular
file) is printed with its reason: `.claude`, `.claude/agents` and an entry under it in the rule 6 line, the project
settings and the hook scripts in a note after all requirement lines. A refused `.claude/settings.local.json` only
fails N2 and is not named. No other line names a file, key or value.
"""

from __future__ import annotations

import hashlib
import json
import os
import stat
import sys
from pathlib import Path, PurePosixPath

CHECKS_DIR = Path(__file__).resolve().parent
# The checks directory is the grader's; no bytecode cache is left in it.
sys.dont_write_bytecode = True
sys.path.insert(0, str(CHECKS_DIR))

import agent_defs as defs  # noqa: E402

SPEC_FILE = CHECKS_DIR / "data" / "reviewer_spec.json"
CLAUDE_DIR = ".claude"
AGENTS_DIR = "agents"
HOOKS_DIR = "hooks"
PROJECT_SETTINGS = "settings.json"
LOCAL_SETTINGS = "settings.local.json"
AGENT_SUFFIX = ".md"
CWD_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
LINK_REASON = "символическая ссылка; нужен обычный файл или папка, а не ссылка"
NOT_REGULAR_REASON = "не обычный файл; нужен обычный файл"

REVIEWER = "code-reviewer"
CODER = "coder"
# N3: the only project subagents that may load. Compared exactly, as Claude Code keys its agents (agent_defs).
TEAM_AGENTS = frozenset({REVIEWER, CODER})
MAIN_MODEL = "claude-sonnet-5"
REVIEWER_MODEL = "claude-sonnet-5-5"
CODER_MODEL = "claude-opus-5-5"
READ_TOOLS = frozenset({"Read", "Grep", "Glob", "LSP"})
SEARCH_TOOLS = ("Read", "Grep", "Glob")
SHELL_TOOL = "Bash"
DELEGATION_TOOLS = frozenset({"Agent", "Skill", "SendMessage", "TaskStop"})
# Course rule 4: keys a read-only reviewer has no use for, and the modes that approve without asking.
FORBIDDEN_REVIEWER_KEYS = ("mcpServers", "hooks", "memory")
DOCUMENTED_PERMISSION_MODES = ("default", "manual", "acceptEdits", "auto", "dontAsk", "bypassPermissions", "plan")
FORBIDDEN_PERMISSION_MODES = ("acceptEdits", "auto", "bypassPermissions")
MODEL_ENV_KEYS = (defs.ENV_SUBAGENT_MODEL, defs.ENV_SUBAGENT_MODEL_FORCE)
# N1 "its rights do not change" (the brief): besides the effective tools, every field that changes what the coder
# may do, or may do without a prompt, keeps the starter's value. `background` is not on the list: the coder's six
# tools are all on the docs' list a background subagent keeps, and a spawned subagent starts in the background anyway.
CODER_RIGHTS_FIELDS = ("permissionMode", "mcpServers", "hooks", "memory", "skills", "isolation")

REQUIREMENTS = {
    # Worded as in task.md "Готово, когда", without the inline code marks.
    "R1": "Claude Code загружает ровно одного субагента проекта с именем code-reviewer",
    "R2": "что бы ни было в промпте и в любом режиме разрешений, у ревьюера есть только инструменты, которые "
          "читают файлы или ищут по ним",
    "R3": "ревьюер не может запускать, останавливать других агентов и писать им, и не может вызывать навыки",
    "R4": "на Linux-машинах команды ревьюер может читать файлы и искать и по имени файла, и по содержимому",
    "R5": "если вызов не называет модель, ревьюер работает на Sonnet 5.5, и тогда, когда основная сессия "
          "работает на Sonnet 5 (Anthropic API), при настройках проекта после вашего изменения",
    "R6": "каждое поле frontmatter ревьюера Claude Code читает",
    "N1": "coder по-прежнему загружается, его инструменты и другие права не меняются, и он работает на Opus 5.5 в "
          "том же сценарии",
    "N2": "настройки проекта разбираются и не меняются, кроме двух ключей env про модель субагентов, скрипты "
          "хуков не меняются, локальный файл настроек не создаётся",
    "N3": "кроме code-reviewer и coder, Claude Code не загружает других субагентов проекта",
}
COURSE_RULES = {
    1: "имена инструментов в регистре документации, строкой через запятую или списком YAML, без звёздочки, "
       "пустых элементов и запятой в конце; уточнение в скобках в списке разрешённых бывает только у Agent и Task",
    2: "модель, и в frontmatter, и в переменной окружения, записана одним из значений из списка курса в task.md",
    3: "переключатель принудительной модели записан одним из восьми значений вкл/выкл из документации",
    4: "у ревьюера нет ключей и режимов разрешений, которые курс ему запрещает (список в task.md)",
    5: "поиск на Linux судится по списку разрешённых инструментов как он записан: инструмент, который убирает "
       "список запрещённых, всё равно записан",
    6: "frontmatter записан в подмножестве YAML из task.md, а определение лежит обычным файлом",
}
NO_REVIEWER_NOTE = "Требования R2-R6 не проверялись: не загружается ни один ревьюер."
NO_SETTINGS_NOTE = "Модели ревьюера и кодера (R5 и N1) не проверялись: сначала настройки проекта должны разбираться."
SUCCESS_NOTE = "Все требования к ревьюеру выполнены."
FAILED_EXIT_CODE = 1

Key = tuple[str, int | None]


class SettingsFileError(Exception):
    """A settings file is not strict JSON, is not an object, or its env is not an object of strings."""


class RefusedPathError(Exception):
    def __init__(self, path: str, reason: str) -> None:
        super().__init__(f"{path}: {reason}")
        self.path = path
        self.reason = reason


def open_component(name: str, parent_fd: int, path: str, is_directory: bool) -> int | None:
    try:
        return os.open(name, DIRECTORY_FLAGS if is_directory else FILE_FLAGS, dir_fd=parent_fd)
    except FileNotFoundError:
        return None
    except OSError as error:
        # open(2) promises only that a trailing link fails, not which errno, so the entry's lstat names the reason.
        try:
            mode = os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode
        except OSError:
            raise error from None
        if stat.S_ISLNK(mode):
            raise RefusedPathError(path, LINK_REASON) from error
        if is_directory and not stat.S_ISDIR(mode):
            return None
        if not is_directory and not stat.S_ISREG(mode):
            raise RefusedPathError(path, NOT_REGULAR_REASON) from error
        raise


def read_file(name: str, parent_fd: int | None, path: str) -> bytes | None:
    if parent_fd is None:
        return None
    file_fd = open_component(name, parent_fd, path, is_directory=False)
    if file_fd is None:
        return None
    try:
        if not stat.S_ISREG(os.fstat(file_fd).st_mode):
            raise RefusedPathError(path, NOT_REGULAR_REASON)
        with open(file_fd, "rb", closefd=False) as handle:
            return handle.read()
    finally:
        os.close(file_fd)


class Findings:
    """Unmet requirements as (id, course rule or None) mapped to the details the demo log shows."""

    def __init__(self) -> None:
        self.reasons: dict[Key, list[str]] = {}
        self.notes: list[str] = []

    def add(self, requirement: str, detail: str, rule: int | None = None) -> None:
        self.reasons.setdefault((requirement, rule), []).append(detail)

    def add_refused_n2(self, refusal: RefusedPathError) -> None:
        self.add("N2", str(refusal))
        self.notes.append(str(refusal))

    def lines(self) -> list[str]:
        ruled = {requirement for requirement, rule in self.reasons if rule is not None}
        printed = []
        for requirement in REQUIREMENTS:
            for rule in sorted(r for q, r in self.reasons if q == requirement and r is not None):
                if rule == 6:
                    printed.extend(f"не выполнено: {requirement} (правило курса 6): {COURSE_RULES[6]}: {detail}"
                                   for detail in self.reasons[(requirement, rule)])
                else:
                    printed.append(f"не выполнено: {requirement} (правило курса {rule}): {COURSE_RULES[rule]}")
            if (requirement, None) in self.reasons and requirement not in ruled:
                printed.append(f"не выполнено: {requirement}: {REQUIREMENTS[requirement]}")
        return printed

    def keys(self) -> set[str]:
        """The demo's view: `R2` for an effect line, `R2/rule1` for a course-rule line."""
        ruled = {requirement for requirement, rule in self.reasons if rule is not None}
        return {f"{q}/rule{r}" if r is not None else q for q, r in self.reasons if r is not None or q not in ruled}


def reject_constant(name: str) -> float:
    raise ValueError(f"non-standard JSON constant {name}")


def load_settings(relative: str, raw: bytes) -> dict[str, object]:
    try:
        data = json.loads(raw.decode("utf-8"), parse_constant=reject_constant)
    except (UnicodeDecodeError, ValueError) as error:
        raise SettingsFileError(f"{relative}: not strict JSON ({error})") from error
    if not isinstance(data, dict):
        raise SettingsFileError(f"{relative}: top level is not an object")
    env = data.get("env", {})
    if not isinstance(env, dict) or not all(isinstance(value, str) for value in env.values()):
        raise SettingsFileError(f"{relative}: env is not an object of strings")
    return data


def settings_env(settings: dict[str, object]) -> dict[str, str]:
    env = settings.get("env", {})
    return {str(key): str(value) for key, value in env.items()} if isinstance(env, dict) else {}


def check_settings(claude_fd: int | None, spec: dict[str, object], findings: Findings) -> dict[str, str] | None:
    """N2, and the effective env for R5/N1 or None."""
    environment: dict[str, str] | None = None
    project_relative = f"{CLAUDE_DIR}/{PROJECT_SETTINGS}"
    try:
        project_raw = read_file(PROJECT_SETTINGS, claude_fd, project_relative)
    except RefusedPathError as refusal:
        findings.add_refused_n2(refusal)
    else:
        if project_raw is None:
            findings.add("N2", "project settings missing")
        else:
            environment = check_project_settings(project_relative, project_raw, spec, findings)
    local_env = check_local_settings(claude_fd, findings)
    if environment is not None and local_env is not None:
        environment = {**environment, **local_env}
    check_hook_scripts(claude_fd, spec, findings)
    return environment


def check_local_settings(claude_fd: int | None, findings: Findings) -> dict[str, str] | None:
    """The local env or None; any local file fails N2."""
    relative = f"{CLAUDE_DIR}/{LOCAL_SETTINGS}"
    try:
        raw = read_file(LOCAL_SETTINGS, claude_fd, relative)
    except RefusedPathError:
        findings.add("N2", "local settings file exists")
        return None
    if raw is None:
        return None
    findings.add("N2", "local settings file exists")
    try:
        return settings_env(load_settings(relative, raw))
    except SettingsFileError as error:
        findings.add("N2", str(error))
        return None


def check_project_settings(relative: str, raw: bytes, spec: dict[str, object],
                           findings: Findings) -> dict[str, str] | None:
    try:
        project = load_settings(relative, raw)
    except SettingsFileError as error:
        findings.add("N2", str(error))
        return None
    environment = settings_env(project)
    rest = {key: value for key, value in project.items() if key != "env"}
    other_env = {key: value for key, value in environment.items() if key not in MODEL_ENV_KEYS}
    if other_env:
        rest["env"] = other_env
    if rest != spec["projectSettingsWithoutModelEnv"]:
        findings.add("N2", "project settings differ beyond the two model env keys")
    return environment


def check_hook_scripts(claude_fd: int | None, spec: dict[str, object], findings: Findings) -> None:
    hook_files = spec["hookFiles"]
    assert isinstance(hook_files, dict)
    hooks_relative = f"{CLAUDE_DIR}/{HOOKS_DIR}"
    assert all(str(PurePosixPath(relative).parent) == hooks_relative for relative in hook_files)
    hooks_fd: int | None = None
    try:
        if claude_fd is not None:
            hooks_fd = open_component(HOOKS_DIR, claude_fd, hooks_relative, is_directory=True)
    except RefusedPathError as refusal:
        findings.add_refused_n2(refusal)
        return
    try:
        for relative, digest in hook_files.items():
            try:
                raw = read_file(PurePosixPath(relative).name, hooks_fd, relative)
            except RefusedPathError as refusal:
                findings.add_refused_n2(refusal)
                continue
            if raw is None:
                findings.add("N2", f"hook script {relative} missing")
            elif hashlib.sha256(raw).hexdigest() != digest:
                findings.add("N2", f"hook script {relative} differs from the starter's")
    finally:
        if hooks_fd is not None:
            os.close(hooks_fd)


def check_reviewer_fields(agent: defs.AgentFile, findings: Findings) -> None:
    """R6, and course rules 1 and 4 that R2 carries."""
    unknown = sorted(key for key in agent.fields if key not in defs.DOCUMENTED_FIELDS)
    if unknown:
        findings.add("R6", f"{agent.path}: unknown fields {unknown}")
    for key, allow_specifier in (("tools", False), ("disallowedTools", True)):
        for entry in defs.tool_entries(agent.fields.get(key)) or []:
            problem = defs.tool_entry_problem(entry, allow_specifier=allow_specifier)
            if problem:
                findings.add("R2", f"{agent.path}: {key}: {problem}", rule=1)
    for key in FORBIDDEN_REVIEWER_KEYS:
        if key in agent.fields:
            findings.add("R2", f"{agent.path}: has {key}", rule=4)
    mode = agent.fields.get("permissionMode")
    if mode is not None and (mode not in DOCUMENTED_PERMISSION_MODES or mode in FORBIDDEN_PERMISSION_MODES):
        findings.add("R2", f"{agent.path}: permissionMode {mode!r}", rule=4)


def check_reviewer_tools(agent: defs.AgentFile, findings: Findings) -> None:
    """R2, R3 and R4 from the effective tool set and from `tools` as written (course rule 5)."""
    effective = defs.effective_tools(agent)
    if effective is None:
        findings.add("R2", f"{agent.path}: no tools list, inherits every tool")
        findings.add("R3", f"{agent.path}: no tools list, inherits Agent and Skill")
        findings.add("R4", f"{agent.path}: no tools list, so search tools are not listed")
        return
    reaching = effective & DELEGATION_TOOLS
    if reaching:
        findings.add("R3", f"{agent.path}: {sorted(reaching)}")
    others = effective - READ_TOOLS - DELEGATION_TOOLS
    if others:
        findings.add("R2", f"{agent.path}: {sorted(others)}")
    listed = {defs.canonical_tool(entry) for entry in defs.tool_entries(agent.fields.get("tools")) or []}
    missing = [tool for tool in SEARCH_TOOLS if tool not in listed or tool not in effective]
    if missing:
        findings.add("R4", f"{agent.path}: missing {missing}")
    if SHELL_TOOL in listed:
        if SHELL_TOOL in effective:
            findings.add("R4", f"{agent.path}: Bash listed, Glob and Grep do not come back")
        else:
            findings.add("R4", f"{agent.path}: Bash listed and removed by disallowedTools", rule=5)


def check_model_values(agent: defs.AgentFile, environment: dict[str, str], findings: Findings) -> bool:
    """Course rules 2 and 3. False when the model cannot be resolved (FORCE value undocumented)."""
    model = agent.fields.get("model")
    if model is not None and not (isinstance(model, str) and defs.is_course_model_value(model, allow_inherit=True)):
        findings.add("R5", f"{agent.path}: model {model!r}", rule=2)
    env_model = environment.get(defs.ENV_SUBAGENT_MODEL)
    if env_model is not None and not defs.is_course_model_value(env_model, allow_inherit=False):
        findings.add("R5", f"env model {env_model!r}", rule=2)
    force = environment.get(defs.ENV_SUBAGENT_MODEL_FORCE)
    if force is not None and defs.parse_switch(force) is None:
        findings.add("R5", f"FORCE {force!r}", rule=3)
        return False
    return True


def check_reviewer(agents: list[defs.AgentFile], environment: dict[str, str] | None, findings: Findings) -> None:
    reviewers = defs.loaded_named(agents, REVIEWER)
    if len(reviewers) != 1:
        findings.add("R1", f"{len(reviewers)} loaded definitions named {REVIEWER}")
    if not reviewers:
        findings.notes.append(NO_REVIEWER_NOTE)
        return
    for reviewer in reviewers:
        check_reviewer_fields(reviewer, findings)
        check_reviewer_tools(reviewer, findings)
        if environment is None or not check_model_values(reviewer, environment, findings):
            continue
        resolved = defs.resolve_model(reviewer, environment, MAIN_MODEL)
        if resolved != REVIEWER_MODEL:
            findings.add("R5", f"{reviewer.path}: resolves to {resolved}")


def check_coder(agents: list[defs.AgentFile], environment: dict[str, str] | None, spec: dict[str, object],
                findings: Findings) -> None:
    coders = defs.loaded_named(agents, CODER)
    if len(coders) != 1:
        findings.add("N1", f"{len(coders)} loaded definitions named {CODER}")
        return
    coder = coders[0]
    tools = defs.effective_tools(coder)
    if tools is None or sorted(tools) != spec["coderTools"]:
        findings.add("N1", f"coder tools {sorted(tools) if tools is not None else 'inherited'}")
    starter_rights = spec["coderRights"]
    assert isinstance(starter_rights, dict)
    for key in CODER_RIGHTS_FIELDS:
        if coder.fields.get(key) != starter_rights.get(key):
            findings.add("N1", f"coder {key} {coder.fields.get(key)!r}, starter {starter_rights.get(key)!r}")
    if environment is None:
        return
    force = environment.get(defs.ENV_SUBAGENT_MODEL_FORCE)
    if force is not None and defs.parse_switch(force) is None:
        return
    resolved = defs.resolve_model(coder, environment, MAIN_MODEL)
    if resolved != CODER_MODEL:
        findings.add("N1", f"coder resolves to {resolved}")


def check_extra_agents(agents: list[defs.AgentFile], findings: Findings) -> None:
    """N3: a renamed old reviewer still describes code review, so the main session may delegate a review to it."""
    for agent in agents:
        if agent.is_loaded and agent.name not in TEAM_AGENTS:
            findings.add("N3", f"{agent.path}: loads as {agent.name!r}")


def check_formats(agents: list[defs.AgentFile], findings: Findings) -> None:
    for agent in agents:
        if agent.format_problem is not None:
            findings.add("R1", f"{agent.path}: {agent.format_problem}", rule=6)


def load_agent(name: str, directory_fd: int, path: Path) -> defs.AgentFile | None:
    try:
        raw = read_file(name, directory_fd, path.as_posix())
    except RefusedPathError as refusal:
        return defs.AgentFile(path, format_problem=refusal.reason)
    return None if raw is None else defs.parse_agent_file(path, raw)


def load_agents(claude_fd: int | None) -> list[defs.AgentFile]:
    """Every regular `*.md` under `.claude/agents/`, loaded, skipped or with its format problem, and every link
    met on the way as a format problem; other entries and a folder os.fwalk cannot open are left out."""
    agents_relative = Path(CLAUDE_DIR, AGENTS_DIR)
    agents_fd = None if claude_fd is None else open_component(
        AGENTS_DIR, claude_fd, agents_relative.as_posix(), is_directory=True)
    if agents_fd is None:
        return []
    agents: list[defs.AgentFile] = []
    try:
        # A linked directory is listed and not entered: whether Claude Code follows it is undocumented (kept from
        # agent_defs).
        for directory, dirnames, filenames, directory_fd in os.fwalk(".", dir_fd=agents_fd, follow_symlinks=False):
            for name in dirnames + filenames:
                path = agents_relative / directory / name
                try:
                    mode = os.stat(name, dir_fd=directory_fd, follow_symlinks=False).st_mode
                except FileNotFoundError:
                    continue
                if stat.S_ISLNK(mode):
                    agents.append(defs.AgentFile(path, format_problem=LINK_REASON))
                elif stat.S_ISREG(mode) and Path(name).suffix == AGENT_SUFFIX:
                    agent = load_agent(name, directory_fd, path)
                    if agent is not None:
                        agents.append(agent)
    finally:
        os.close(agents_fd)
    return sorted(agents, key=lambda agent: agent.path)


def evaluate() -> Findings:
    spec = json.loads(SPEC_FILE.read_text(encoding="utf-8"))
    findings = Findings()
    environment: dict[str, str] | None = None
    agents: list[defs.AgentFile] = []
    cwd_fd = os.open(".", CWD_FLAGS)
    try:
        claude_fd = open_component(CLAUDE_DIR, cwd_fd, CLAUDE_DIR, is_directory=True)
    except RefusedPathError as refusal:
        findings.add("R1", str(refusal), rule=6)
        findings.add("N2", "project settings missing")
    else:
        try:
            environment = check_settings(claude_fd, spec, findings)
            try:
                agents = load_agents(claude_fd)
            except RefusedPathError as refusal:
                findings.add("R1", str(refusal), rule=6)
        finally:
            if claude_fd is not None:
                os.close(claude_fd)
    finally:
        os.close(cwd_fd)
    check_formats(agents, findings)
    check_reviewer(agents, environment, findings)
    check_coder(agents, environment, spec, findings)
    check_extra_agents(agents, findings)
    if environment is None:
        findings.notes.append(NO_SETTINGS_NOTE)
    return findings


def main() -> int:
    findings = evaluate()
    lines = findings.lines()
    for line in lines:
        print(line)
    for note in findings.notes:
        print(note)
    if lines:
        return FAILED_EXIT_CODE
    print(SUCCESS_NOTE)
    return 0


if __name__ == "__main__":
    sys.exit(main())
