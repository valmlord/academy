"""spec-form-trace (design #44, 4.L1 check 1): a form filter over the spec, the ADR and the slice plan.

Meaning is observed elsewhere: the examples by spec-examples-agree, the decisions, the ADR content and
vertical slicing by slices-rubric. Learner files are read here under rule L (grader-channels.md) and
parsed with the module 01 grammar (sdd_grammar.py, copied unchanged). The avoided words come from the
pristine glossary in data/glossary/ and the ADR headings from the pristine template in
data/adr-template.md, never from the workspace copy.
"""

from __future__ import annotations

import errno
import os
import re
import stat
import sys
import unicodedata
from pathlib import Path

CHECKS_DIR = Path(__file__).resolve().parent
# `python3 -I` leaves the script directory off sys.path; the shared grammar lives next to this script.
sys.path.insert(0, str(CHECKS_DIR))

import sdd_grammar as grammar  # noqa: E402

PRISTINE_GLOSSARY = CHECKS_DIR / "data" / "glossary"
PRISTINE_TEMPLATE = CHECKS_DIR / "data" / "adr-template.md"
CHECK_TARGETS = ("make ci", "make build", "make test", "make gen", "make e2e")
ADR_STATUSES = frozenset({"proposed", "accepted"})
LIST_ITEM = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+\S")
HEADING = re.compile(r"^(#{2,3}) (.+?)\s*$")
# Rule L, grader-channels.md (#278).
FILE_LINK = "{path}: символическая ссылка не допускается, нужен обычный файл"
DIR_LINK = "{path}: символическая ссылка не допускается, нужен обычный каталог"
NOT_REGULAR = "{path}: не обычный файл, нужен обычный файл"
READ_CHUNK_BYTES = 1 << 16
# Latin look-alikes of Cyrillic and Greek letters (the same table as module 01 L4).
LOOKALIKES = str.maketrans(
    "аеорсухіјѕԁһӏԛԝАВЕКМНОРСТХІЈЅΑΒΕΖΗΙΚΜΝΟΡΤΥΧαιοντυ",
    "aeopcyxijsdhlqwABEKMHOPCTXIJSABEZHIKMNOPTYXaiovtu",
)


class LearnerPathRefused(Exception):
    pass


def open_entry(parent: int, name: str) -> tuple[int, int] | None:
    """An O_PATH descriptor of the entry itself, links included, and its mode; None when the name is absent."""
    try:
        descriptor = os.open(name, os.O_PATH | os.O_NOFOLLOW, dir_fd=parent)
    except FileNotFoundError:
        return None
    try:
        return descriptor, os.fstat(descriptor).st_mode
    except OSError:
        os.close(descriptor)
        raise


def open_subdirectory(parent: int, parts: list[str]) -> int | None:
    """O_PATH descriptor of the directory `parts[-1]` under `parent`; None when it is absent or not a directory.
    A link there raises LearnerPathRefused."""
    opened = open_entry(parent, parts[-1])
    if opened is None:
        return None
    descriptor, mode = opened
    if stat.S_ISDIR(mode):
        return descriptor
    os.close(descriptor)
    if stat.S_ISLNK(mode):
        raise LearnerPathRefused(DIR_LINK.format(path="/".join(parts)))
    return None


def open_directory(parts: list[str]) -> int | None:
    directory = os.open(".", os.O_PATH | os.O_DIRECTORY)
    for depth in range(1, len(parts) + 1):
        try:
            child = open_subdirectory(directory, parts[:depth])
        finally:
            os.close(directory)
        if child is None:
            return None
        directory = child
    return directory


def open_listing(parts: list[str]) -> int | None:
    parent = open_directory(parts[:-1])
    if parent is None:
        return None
    try:
        classified = open_subdirectory(parent, parts)
        if classified is None:
            return None
        os.close(classified)
        try:
            # By name from the parent: listing "." under the O_PATH descriptor would also need search
            # permission on the directory, which iterdir did not.
            return os.open(parts[-1], os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
        except (FileNotFoundError, NotADirectoryError):
            return None  # the name changed since its fstat; nothing is followed
    finally:
        os.close(parent)


def read_regular(parent: int, relative: str, name: str) -> bytes | None:
    opened = open_entry(parent, name)
    if opened is None:
        return None
    os.close(opened[0])
    if stat.S_ISLNK(opened[1]):
        raise LearnerPathRefused(FILE_LINK.format(path=relative))
    if not stat.S_ISREG(opened[1]):
        raise LearnerPathRefused(NOT_REGULAR.format(path=relative))
    return read_opened(parent, relative, name)


def read_opened(parent: int, relative: str, name: str) -> bytes | None:
    """Bytes of an entry classified as a regular file, or None when it is gone; a link or non-regular file
    found at this open raises LearnerPathRefused and is never read."""
    try:
        descriptor = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    except FileNotFoundError:
        return None
    except OSError as error:
        if error.errno == errno.ELOOP:
            raise LearnerPathRefused(FILE_LINK.format(path=relative)) from None
        if error.errno == errno.ENXIO:
            raise LearnerPathRefused(NOT_REGULAR.format(path=relative)) from None
        raise
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise LearnerPathRefused(NOT_REGULAR.format(path=relative))
        chunks: list[bytes] = []
        while chunk := os.read(descriptor, READ_CHUNK_BYTES):
            chunks.append(chunk)
        return b"".join(chunks)
    finally:
        os.close(descriptor)


def read_learner_text(relative: str) -> str | None:
    *directories, name = relative.split("/")
    parent = open_directory(directories)
    if parent is None:
        return None
    try:
        data = read_regular(parent, relative, name)
    finally:
        os.close(parent)
    if data is None:
        return None
    return grammar.normalize_newlines(data.decode("utf-8"))


def adr_names(listing: int) -> list[str]:
    """Every `docs/adr` name matching the ADR pattern, whatever its type, in name order; nothing is read."""
    return sorted(name for name in os.listdir(listing) if grammar.ADR_FILE.match(name))


def parse_adr(relative: str, number: int, text: str) -> grammar.Adr:
    # sdd_grammar.parse_adr's dispatch, kept here so sdd_grammar.py stays byte-identical (#276 option (ii)).
    if text.split("\n", 1)[0] == "---":
        return grammar._parse_madr(relative, number, text)
    return grammar._parse_nygard(relative, number, text)


def fold_lookalikes(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = "".join(char for char in text if unicodedata.category(char) != "Cf")
    return text.translate(LOOKALIKES)


def check_spec(spec: grammar.Spec, errors: list[str]) -> None:
    where = grammar.SPEC
    if "Requirements" not in [title for _, title in spec.level2_headings]:
        errors.append(f"{where}: нет раздела `## Requirements`")
        return
    for line, text in spec.malformed_requirement_items:
        errors.append(f"{where}:{line}: пункт не в форме `- **REQ-NN** WHEN <условие> THE SYSTEM SHALL <поведение>`: "
                      f"{text[:80]}")
    if not spec.requirements:
        errors.append(f"{where}, `## Requirements`: нет ни одной строки вида "
                      "`- **REQ-NN** WHEN <условие> THE SYSTEM SHALL <поведение>`")
    seen: dict[str, int] = {}
    for requirement in spec.requirements:
        if requirement.id in seen:
            errors.append(f"{where}:{requirement.line}: идентификатор {requirement.id} уже есть в строке {seen[requirement.id]}")
        seen.setdefault(requirement.id, requirement.line)


def check_tasks(tasks: list[grammar.Task], spec: grammar.Spec, errors: list[str]) -> None:
    where = grammar.TASKS
    if not tasks:
        errors.append(f"{where}: нет ни одного среза `## T-NN: <название>`")
        return
    numbers = [int(task.id[2:]) for task in tasks]
    start = numbers[0]
    if start not in (0, 1) or numbers != list(range(start, start + len(numbers))):
        errors.append(f"{where}: срезы пронумерованы не по порядку ({', '.join(task.id for task in tasks)}); номера идут "
                      "подряд с T-00 или T-01 в порядке файла")
    avoid = grammar.load_glossary(PRISTINE_GLOSSARY).avoid_words
    for task in tasks:
        if not task.title:
            errors.append(f"{where}:{task.line}: у {task.id} нет названия после двоеточия")
        plain = {token for token in grammar.tokens(task.title)}
        for token in grammar.tokens(fold_lookalikes(task.title)):
            if any(grammar.token_matches(token, word) for word in avoid):
                disguise = "" if token in plain else " (написано похожими буквами другого алфавита или со скрытыми символами)"
                errors.append(f"{where}:{task.line}: в названии {task.id} слово `{token}`{disguise}, которое глоссарий "
                              "велит избегать; возьмите термин глоссария")
        for name in ("Requirements", "Check"):
            count = len(task.field_lines.get(name, []))
            if count != 1:
                errors.append(f"{where}:{task.line}: в {task.id} строка `{name}:` должна быть ровно одна, сейчас {count}")
        for number, name in task.malformed_fields:
            if name == "Requirements":
                errors.append(f"{where}:{number}: в {task.id} строка не в форме `Requirements: REQ-NN[, REQ-NN...]`")
            elif name == "Check":
                errors.append(f"{where}:{number}: в {task.id} строка не в форме `Check:` и одна команда в обратных кавычках")
        if task.check is not None and task.check.strip() not in CHECK_TARGETS:
            errors.append(f"{where}:{task.field_lines['Check'][0]}: в {task.id} команда `{task.check}` вне набора: "
                          + ", ".join(f"`{target}`" for target in CHECK_TARGETS))
    defined = {requirement.id for requirement in spec.requirements}
    listed = {requirement for task in tasks for requirement in task.requirements}
    for requirement in spec.requirements:
        if requirement.id not in listed:
            errors.append(f"{grammar.SPEC}:{requirement.line}: требование {requirement.id} не указано ни в одном срезе")
    for task in tasks:
        for requirement in task.requirements:
            if requirement not in defined:
                errors.append(f"{where}:{task.line}: {task.id} ссылается на {requirement}, которого нет в спецификации")


def template_headings() -> list[tuple[str, str]]:
    """(`##` or `###`, title) of the pristine MADR template, in order."""
    lines = grammar.normalize_newlines(PRISTINE_TEMPLATE.read_text(encoding="utf-8")).split("\n")
    return [(match.group(1), match.group(2)) for line in lines if (match := HEADING.match(line))]


def section_bodies(text: str) -> dict[tuple[str, str], list[str]]:
    """Non-empty, non-comment lines under each `##`/`###` heading outside fences."""
    lines = grammar.normalize_newlines(grammar.HTML_COMMENT.sub("", text)).split("\n")
    flags = grammar.fenced_line_flags(lines)
    bodies: dict[tuple[str, str], list[str]] = {}
    current: tuple[str, str] | None = None
    for line, fenced in zip(lines, flags):
        match = None if fenced else HEADING.match(line)
        if match:
            current = (match.group(1), match.group(2))
            bodies.setdefault(current, [])
        elif current is not None and line.strip():
            bodies[current].append(line)
    return bodies


def read_single_adr(errors: list[str]) -> tuple[str, str] | None:
    """(name, text) when exactly one ADR name exists and it is read; otherwise one problem line goes to
    `errors` and None is returned. A link at docs or docs/adr, or a link or non-regular file at the single
    name, raises LearnerPathRefused."""
    listing = open_listing(grammar.ADR_DIR.split("/"))
    names: list[str] = []
    data = None
    if listing is not None:
        try:
            names = adr_names(listing)
            if len(names) == 1:
                data = read_regular(listing, f"{grammar.ADR_DIR}/{names[0]}", names[0])
        finally:
            os.close(listing)
    if len(names) == 1 and data is None:
        errors.append(f"{grammar.ADR_DIR}/{names[0]}: файл не найден")
        return None
    if data is None:
        listed = ", ".join(f"{grammar.ADR_DIR}/{name}" for name in names)
        errors.append(f"{grammar.ADR_DIR}: файлов ADR вида NNNN-<slug>.md {len(names)}{f' ({listed})' if listed else ''}, "
                      "нужен ровно один: решение о хранении бронирований и о том, как не допустить пересечения")
        return None
    return names[0], grammar.normalize_newlines(data.decode("utf-8"))


def check_adr(errors: list[str]) -> None:
    single = read_single_adr(errors)
    if single is None:
        return
    name, text = single
    # adr_names kept only names ADR_FILE matches, so the name starts with its four-digit number.
    adr = parse_adr(f"{grammar.ADR_DIR}/{name}", int(name[:4]), text)
    where = adr.path
    if adr.file_number != 1:
        errors.append(f"{where}: первый ADR получает номер 0001: `docs/adr/0001-<slug>.md`")
    if adr.shape != "madr":
        errors.append(f"{where}: ADR в форме шаблона docs/adr/template.md (MADR): файл начинается с front matter `---`")
        return
    for problem in adr.problems:
        errors.append(f"{where}: {problem}")
    if adr.status is not None and adr.status not in ADR_STATUSES:
        errors.append(f"{where}: статус нового ADR здесь `proposed` или `accepted`")
    bodies = section_bodies(text)
    for level, title in template_headings():
        if any(f"`{level} {title}`" in problem for problem in adr.problems):
            continue  # the grammar already reported this heading as missing
        if (level, title) not in bodies:
            errors.append(f"{where}: нет раздела `{level} {title}` из шаблона")
        elif not bodies[(level, title)]:
            errors.append(f"{where}: раздел `{level} {title}` пустой")


def main() -> int:
    try:
        return grade()
    except LearnerPathRefused as refusal:
        print(refusal)
        return 1


def grade() -> int:
    errors: list[str] = []
    spec_text = read_learner_text(grammar.SPEC)
    tasks_text = read_learner_text(grammar.TASKS)
    if spec_text is not None:
        spec = grammar.parse_spec(spec_text)
        check_spec(spec, errors)
    else:
        errors.append(f"{grammar.SPEC}: файл не найден")
        spec = grammar.parse_spec("")
    if tasks_text is not None:
        check_tasks(grammar.parse_tasks(tasks_text), spec, errors)
    else:
        errors.append(f"{grammar.TASKS}: файл не найден")
    check_adr(errors)
    if errors:
        print("\n".join(errors))
        return 1
    print("Пройдено (фильтр формы): требования, срезы и ADR в нужной форме, каждое требование указано в срезе. "
          "Смысл оценивают проверка примеров и рубрика.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
