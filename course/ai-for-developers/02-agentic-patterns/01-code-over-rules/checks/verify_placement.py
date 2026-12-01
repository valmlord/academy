"""Check rule-placement (L1): free stage 0 (task.md items 1-5), then the placement key (item 6).

Run from the workspace as `python3 -I "$ACADEMY_CHECKS_DIR/verify_placement.py"`. Exit 0 pass, 3 a
stage-0 failure (not counted against the cap of 3 scored submissions), 1 a counted "не пройдено".
Stage 0 reads only workspace files and the pristine data and runs no learner code. It reads only
regular files and real folders: a link on a path it reads is refused by name, and no other link is
followed (rule L). The key part says
only "не пройдено": a count would let a learner who is sure of 8 cards search the rest (design #42 L1).
"""

import ctypes
import sys

if sys.platform.startswith("linux"):
    # First statement, as in every grader of this module: the process holds the key.
    if ctypes.CDLL(None, use_errno=True).prctl(4, 0, 0, 0, 0) != 0:  # 4 = PR_SET_DUMPABLE
        raise SystemExit("prctl(PR_SET_DUMPABLE) failed")

import json
import os
import re
import stat
import unicodedata
from pathlib import Path

CHECKS_DIR = Path(__file__).resolve().parent
DATA = CHECKS_DIR / "data"
PLACEMENT = "placement.json"
MEMORY_FILE = "CLAUDE.md"
CLAUDE_DIR = ".claude"
RULES_DIR = "rules"
RULES_PATH = Path(CLAUDE_DIR, RULES_DIR)
CWD_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
LINK_REASON = "символическая ссылка; нужен обычный файл или папка, а не ссылка"
NOT_REGULAR_REASON = "не обычный файл; нужен обычный файл"
LAYERS = ("delete", "code", "check", "hook", "memory")
OTHER_MEMORY_NAMES = frozenset({"CLAUDE.md", "CLAUDE.local.md", "AGENTS.md"})
STAGE0_EXIT = 3
COUNTED_EXIT = 1
MIN_CORRECT = 11
MAX_EXTRA_WORDS_ON_TAGGED_LINE = 10
MAX_UNTAGGED_LINES = 3
MAX_WORDS_ON_UNTAGGED_LINE = 15
RUN_WORDS = 6
TAG = re.compile(r"\[(R\d{2})\]")
# Module 01 L2's import token, verbatim: any `@` not after a letter or digit, followed by a non-space.
# Stricter than Claude Code by construction: it also matches inside code spans and fences, which
# Claude Code does not import from; the exercise forbids those as well (task.md item 2).
IMPORT_TOKEN = re.compile(r"(?<![A-Za-z0-9])@(?=((?:[^\s\\]|\\ )+))")
NOT_WORD = re.compile(r"[^\w\s]|_")
UTF8_BOM = b"\xef\xbb\xbf"


class PlacementFormatError(Exception):
    pass


class RefusedPathError(Exception):
    def __init__(self, path: str, reason: str) -> None:
        super().__init__(f"{path}: {reason}")
        self.path = path
        self.reason = reason


def open_file(name: str, parent_fd: int) -> int | None:
    try:
        return os.open(name, FILE_FLAGS, dir_fd=parent_fd)
    except FileNotFoundError:
        return None
    except OSError as error:
        # open(2) promises only that a trailing link fails, not which errno, so the entry's lstat names the reason.
        try:
            mode = os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode
        except OSError:
            raise error from None
        if stat.S_ISLNK(mode):
            raise RefusedPathError(name, LINK_REASON) from error
        if not stat.S_ISREG(mode):
            raise RefusedPathError(name, NOT_REGULAR_REASON) from error
        raise


def read_root_file(name: str) -> bytes | None:
    cwd_fd = os.open(".", CWD_FLAGS)
    try:
        file_fd = open_file(name, cwd_fd)
        if file_fd is None:
            return None
        try:
            if not stat.S_ISREG(os.fstat(file_fd).st_mode):
                raise RefusedPathError(name, NOT_REGULAR_REASON)
            with open(file_fd, "rb", closefd=False) as handle:
                return handle.read()
        finally:
            os.close(file_fd)
    finally:
        os.close(cwd_fd)


def decode_text(raw: bytes) -> str:
    """UTF-8 text with the newline translation Path.read_text applied, so line numbers stay as before."""
    return raw.decode("utf-8").replace("\r\n", "\n").replace("\r", "\n")


def reject_constant(name: str) -> None:
    raise PlacementFormatError(f"недопустимое значение {name}, нужен строгий JSON")


def reject_duplicates(pairs: list[tuple[str, object]]) -> dict[str, object]:
    keys = [key for key, _ in pairs]
    repeated = sorted({key for key in keys if keys.count(key) > 1})
    if repeated:
        raise PlacementFormatError(f"ключ повторяется: {', '.join(repeated)}")
    return dict(pairs)


def load_placement(rule_ids: list[str]) -> tuple[dict[str, str] | None, list[str]]:
    try:
        raw = read_root_file(PLACEMENT)
    except RefusedPathError as refusal:
        return None, [f"пункт 1: {refusal}"]
    if raw is None:
        return None, ["пункт 1: placement.json не найден в корне рабочей папки"]
    if raw.startswith(UTF8_BOM):
        return None, ["пункт 1: placement.json начинается с метки BOM; сохраните файл в UTF-8 без BOM"]
    try:
        data = json.loads(decode_text(raw), parse_constant=reject_constant,
                          object_pairs_hook=reject_duplicates)
    except PlacementFormatError as error:
        return None, [f"пункт 1: placement.json: {error}"]
    except UnicodeDecodeError:
        return None, ["пункт 1: placement.json не читается как UTF-8"]
    except json.JSONDecodeError as error:
        return None, [f"пункт 1: placement.json не строгий JSON (строка {error.lineno})"]
    except RecursionError:
        return None, ["пункт 1: placement.json не строгий JSON (слишком глубокая вложенность)"]
    except ValueError:
        # Outside JSONDecodeError, json.loads raises ValueError only for an integer longer than
        # Python's int-string conversion limit (sys.get_int_max_str_digits, 4300 digits by default).
        return None, ["пункт 1: placement.json не строгий JSON (слишком длинное число)"]
    if not isinstance(data, dict):
        return None, ["пункт 1: placement.json должен быть объектом {\"R01\": ступень, ...}"]
    missing = [rule for rule in rule_ids if rule not in data]
    extra = sorted(key for key in data if key not in rule_ids)
    problems: list[str] = []
    if missing or extra:
        problems.append(f"пункт 1: в placement.json нужны ровно ключи R01-R12; нет: {missing or 'нет'}, "
                        f"лишние: {extra or 'нет'}")
    bad = [rule for rule in rule_ids if rule in data and data[rule] not in LAYERS]
    if bad:
        problems.append(f"пункт 1: значение должно быть одним из {'|'.join(LAYERS)}, а у {', '.join(bad)} это не так")
    if problems:
        return None, problems
    return {rule: str(data[rule]) for rule in rule_ids}, []


def is_link(name: str, parent_fd: int) -> bool:
    try:
        mode = os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode
    except FileNotFoundError:
        return False
    return stat.S_ISLNK(mode)


def other_memory_files() -> tuple[list[str], list[str]]:
    """Other memory files and the refused folders on their way: an entry with a memory name anywhere but
    the root `CLAUDE.md`, and every entry below `.claude/rules/`, a link listed by its name and never
    read. A link at `.claude` or `.claude/rules` is refused; no link is followed. `.git` at the top and a
    folder os.fwalk cannot open are passed over."""
    found: set[str] = set()
    refusals: list[str] = []
    # Links are not followed, so a learner venv (`lib64 -> lib`) passes stage 0;
    # memory behind a link stays unseen, a known gap (decision 2, #277 D7-1).
    for directory, dirnames, filenames, directory_fd in os.fwalk(".", follow_symlinks=False):
        relative_dir = Path(directory)
        if relative_dir == Path("."):
            dirnames[:] = [name for name in dirnames if name != ".git"]
        guarded = {Path("."): CLAUDE_DIR, Path(CLAUDE_DIR): RULES_DIR}.get(relative_dir)
        if guarded is not None and is_link(guarded, directory_fd):
            refusals.append(str(RefusedPathError((relative_dir / guarded).as_posix(), LINK_REASON)))
        is_below_rules = relative_dir == RULES_PATH or RULES_PATH in relative_dir.parents
        for name in dirnames + filenames:
            path = relative_dir / name
            if is_below_rules or (name in OTHER_MEMORY_NAMES and path != Path(MEMORY_FILE)):
                found.add(path.as_posix())
    return sorted(found), refusals


def words(text: str) -> list[str]:
    return NOT_WORD.sub(" ", TAG.sub(" ", text.lower())).split()


def word_runs(text: str) -> set[tuple[str, ...]]:
    stream = words(text)
    return {tuple(stream[i:i + RUN_WORDS]) for i in range(len(stream) - RUN_WORDS + 1)}


def check_memory_file(text: str, placement: dict[str, str] | None, data: dict[str, dict[str, str]]) -> list[str]:
    problems: list[str] = []
    others, refusals = other_memory_files()
    if others:
        problems.append("пункт 2: кроме ./CLAUDE.md в рабочей папке есть файлы памяти: " + ", ".join(others))
    problems += [f"пункт 2: {refusal}" for refusal in refusals]
    match = IMPORT_TOKEN.search(text)
    if match:
        line = text.count("\n", 0, match.start()) + 1
        problems.append(f"пункт 2: в CLAUDE.md, строка {line}, есть `@`, перед которым не буква и не цифра "
                        "(импорт или похожая на него запись)")
    lines = text.splitlines()
    tagged: dict[str, list[int]] = {}
    for number, line in enumerate(lines, start=1):
        tags = TAG.findall(line)
        if len(tags) > 1:
            problems.append(f"пункт 3: строка {number} несёт {len(tags)} тега, а можно не больше одного")
        for tag in tags:
            tagged.setdefault(tag, []).append(number)
    if placement is not None:
        memory = sorted(rule for rule, layer in placement.items() if layer == "memory")
        if sorted(tagged) != memory:
            problems.append(f"пункт 3: теги в CLAUDE.md ({', '.join(sorted(tagged)) or 'нет'}) не совпадают "
                            f"с правилами на memory ({', '.join(memory) or 'нет'})")
    for tag, numbers in sorted(tagged.items()):
        if len(numbers) > 1:
            problems.append(f"пункт 3: тег {tag} стоит на {len(numbers)} строках (строки "
                            f"{', '.join(map(str, numbers))}), а нужен ровно на одной")
            continue
        pristine = data["pristineLines"].get(tag)
        if pristine is None:
            continue
        extra = len(lines[numbers[0] - 1].split()) - len(pristine.split())
        if extra > MAX_EXTRA_WORDS_ON_TAGGED_LINE:
            problems.append(f"пункт 3: строка {numbers[0]} с тегом {tag} длиннее исходного правила на {extra} "
                            f"слов, можно не больше {MAX_EXTRA_WORDS_ON_TAGGED_LINE}")
    headings = {heading.rstrip() for heading in data["starterHeadings"]}
    untagged = [(number, len(line.split())) for number, line in enumerate(lines, start=1)
                if line.strip() and not TAG.search(line) and line.rstrip() not in headings]
    detail = ", ".join(f"строка {number}, слов: {count}" for number, count in untagged)
    if len(untagged) > MAX_UNTAGGED_LINES:
        problems.append(f"пункт 4: непустых строк без тега {len(untagged)}, можно не больше "
                        f"{MAX_UNTAGGED_LINES} ({detail})")
    long_lines = [(number, count) for number, count in untagged if count > MAX_WORDS_ON_UNTAGGED_LINE]
    if long_lines:
        problems.append(f"пункт 4: строки без тега длиннее {MAX_WORDS_ON_UNTAGGED_LINE} слов ("
                        + ", ".join(f"строка {number}, слов: {count}" for number, count in long_lines) + ")")
    if placement is not None:
        stream = words(text)
        present = {tuple(stream[i:i + RUN_WORDS]) for i in range(len(stream) - RUN_WORDS + 1)}
        for rule, layer in placement.items():
            if layer != "memory" and word_runs(unicodedata.normalize("NFKC", data["rules"][rule])) & present:
                problems.append(f"пункт 5: в CLAUDE.md осталось {RUN_WORDS} слов подряд из правила {rule}, "
                                f"которое вы поставили на {layer}")
    return problems


def read_memory_text() -> tuple[str | None, str | None]:
    try:
        raw = read_root_file(MEMORY_FILE)
    except RefusedPathError as refusal:
        return None, f"пункт 3: {refusal}"
    if raw is None:
        return None, "пункт 3: CLAUDE.md не найден в корне рабочей папки"
    try:
        return unicodedata.normalize("NFKC", decode_text(raw)), None
    except UnicodeDecodeError:
        return None, "пункт 3: CLAUDE.md не читается как UTF-8"


def main() -> int:
    data = json.loads((DATA / "rule_texts.json").read_text(encoding="utf-8"))
    rule_ids = sorted(data["rules"])
    placement, problems = load_placement(rule_ids)
    text, problem = read_memory_text()
    if problem is not None:
        problems.append(problem)
    if text is not None:
        problems += check_memory_file(text, placement, data)
    if problems or placement is None:
        print("Этап 0 не пройден (отправка не засчитывается):")
        for problem in problems:
            print(f"- {problem}")
        return STAGE0_EXIT
    key = json.loads((DATA / "placement_key.json").read_text(encoding="utf-8"))["key"]
    correct = sum(1 for rule in rule_ids if placement[rule] == key[rule])
    if correct >= MIN_CORRECT:
        print("Пройдено: этап 0 выполнен, размещение правил совпадает с лестницей.")
        return 0
    print("Не пройдено (отправка засчитывается).")
    return COUNTED_EXIT


if __name__ == "__main__":
    sys.exit(main())
