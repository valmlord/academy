"""Grade a bug-hunt findings.json against key.json, which the workspace service writes beside it.

Exit codes (ADR-0007 rule 3, docs/check-exit-codes.md): 0 passed; 1 not passed, printing nothing,
so a failed submission reveals nothing about the key; 3 format error, not counted, decided from the
learner's file alone before the key is opened. Learner-facing messages are Russian (the course
language), except the per-element format lines, whose English form the lesson task texts quote.
"""

import errno
import json
import os
import stat
import sys
from dataclasses import dataclass
from pathlib import Path

FINDINGS_NAME = "findings.json"
KEY_NAME = "key.json"
# A full report is at most maxReports entries of one sentence each, under 10 KB; the cap bounds
# memory before parsing.
MAX_FINDINGS_BYTES = 1024 * 1024
MAX_LISTED_ERRORS = 20

PASSED_EXIT = 0
NOT_PASSED_EXIT = 1
FORMAT_ERROR_EXIT = 3

# O_PATH exists only on Linux, where the lesson image runs this grader; the O_RDONLY fallback serves
# the unit tests that run it on a macOS host. A link could point at the key, and a FIFO would block
# the read, so only a regular file in the working directory is graded (ADR-0002 rule L).
DIRECTORY_FLAGS = getattr(os, "O_PATH", os.O_RDONLY) | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC

FORMAT_HEADER = "Ошибка формата (попытка не засчитывается):"
PASS_MESSAGE = "Пройдено: findings.json сверен с ключом ошибок."
NOT_FOUND_MESSAGE = "findings.json не найден в корне рабочего места"
LINK_MESSAGE = "findings.json: символическая ссылка; нужен обычный файл"
NOT_REGULAR_MESSAGE = "findings.json: не обычный файл; нужен обычный файл"
UNREADABLE_MESSAGE = (
    "findings.json: не удалось прочитать файл; "
    "проверьте права (например chmod 644 findings.json)"
)
TOO_LARGE_MESSAGE = "findings.json: файл больше 1 МиБ"
NOT_UTF8_MESSAGE = "findings.json: файл не в кодировке UTF-8"
SYNTAX_MESSAGE = "findings.json: невалидный JSON (строка {lineno})"
CONSTANT_MESSAGE = "findings.json: недопустимое значение {name}: нужен строгий JSON"
TOO_DEEP_MESSAGE = "findings.json: невалидный JSON (слишком глубокая вложенность)"
TOO_LONG_NUMBER_MESSAGE = "findings.json: невалидный JSON (слишком длинное число)"
NOT_ARRAY_MESSAGE = "findings: expected array"
EMPTY_MESSAGE = "findings.json: пустой массив; добавьте хотя бы одну находку"
MORE_ERRORS_MESSAGE = "findings.json: ещё ошибок формата: {count}"

STRING_FIELDS = ("file", "category", "why")
FIELD_ORDER = ("file", "line", "category", "why")

Range = tuple[int, int]


class FindingsFormatError(Exception):
    def __init__(self, lines: list[str]) -> None:
        super().__init__("\n".join(lines))
        self.lines = lines


@dataclass(frozen=True)
class Report:
    file: str
    line: int
    category: str


@dataclass(frozen=True)
class Bug:
    file: str
    lines: tuple[Range, ...]
    category: str


@dataclass(frozen=True)
class Decoy:
    file: str
    lines: tuple[Range, ...]


@dataclass(frozen=True)
class Key:
    min_found: int
    max_reports: int
    max_decoy_hits: int
    bugs: tuple[Bug, ...]
    decoys: tuple[Decoy, ...]


def format_error(line: str) -> FindingsFormatError:
    return FindingsFormatError([line])


def refusal_after_open_error(cwd_fd: int) -> FindingsFormatError:
    """The message for an open that failed with anything but ENOENT, from the entry's own lstat.

    A link fails the open with ELOOP, a socket with ENXIO, a FIFO or directory the grader may not
    read with EACCES. An entry gone before the lstat is missing; a regular file is unreadable.
    """
    try:
        mode = os.stat(FINDINGS_NAME, dir_fd=cwd_fd, follow_symlinks=False).st_mode
    except FileNotFoundError:
        return format_error(NOT_FOUND_MESSAGE)
    except OSError:
        return format_error(UNREADABLE_MESSAGE)
    if stat.S_ISLNK(mode):
        return format_error(LINK_MESSAGE)
    if not stat.S_ISREG(mode):
        return format_error(NOT_REGULAR_MESSAGE)
    return format_error(UNREADABLE_MESSAGE)


def read_from_directory(cwd_fd: int) -> bytes:
    try:
        file_fd = os.open(FINDINGS_NAME, FILE_FLAGS, dir_fd=cwd_fd)
    except OSError as error:
        if error.errno == errno.ENOENT:
            raise format_error(NOT_FOUND_MESSAGE) from error
        raise refusal_after_open_error(cwd_fd) from error
    # Checked before open(): it refuses a directory descriptor with its own error.
    if not stat.S_ISREG(os.fstat(file_fd).st_mode):
        os.close(file_fd)
        raise format_error(NOT_REGULAR_MESSAGE)
    with open(file_fd, "rb") as handle:
        return handle.read(MAX_FINDINGS_BYTES + 1)


def read_findings_bytes() -> bytes:
    """The bytes of findings.json in the working directory, or FindingsFormatError.

    Every OSError is a format error too: nothing here has touched the key, so the verdict cannot
    depend on it.
    """
    try:
        cwd_fd = os.open(".", DIRECTORY_FLAGS)
    except OSError as error:
        raise format_error(UNREADABLE_MESSAGE) from error
    try:
        data = read_from_directory(cwd_fd)
    except OSError as error:
        raise format_error(UNREADABLE_MESSAGE) from error
    finally:
        os.close(cwd_fd)
    if len(data) > MAX_FINDINGS_BYTES:
        raise format_error(TOO_LARGE_MESSAGE)
    return data


def reject_constant(name: str) -> None:
    raise format_error(CONSTANT_MESSAGE.format(name=name))


def decode_json(data: bytes) -> object:
    try:
        # utf-8-sig: an editor may write a BOM, and it changes no meaning.
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise format_error(NOT_UTF8_MESSAGE) from error
    try:
        return json.loads(text, parse_constant=reject_constant)
    except json.JSONDecodeError as error:
        raise format_error(SYNTAX_MESSAGE.format(lineno=error.lineno)) from error
    except RecursionError as error:
        raise format_error(TOO_DEEP_MESSAGE) from error
    except ValueError as error:
        # Outside JSONDecodeError, json.loads raises ValueError only for an integer longer than
        # Python's int-string conversion limit (sys.get_int_max_str_digits, 4300 digits by
        # default).
        raise format_error(TOO_LONG_NUMBER_MESSAGE) from error


def element_errors(index: int, element: object) -> list[str]:
    if not isinstance(element, dict):
        return [f"findings[{index}]: expected object"]
    errors: list[str] = []
    for field in FIELD_ORDER:
        if field not in element:
            errors.append(f"findings[{index}].{field}: missing")
            continue
        value = element[field]
        if field in STRING_FIELDS and not isinstance(value, str):
            errors.append(f"findings[{index}].{field}: expected string")
        # type() rather than isinstance(): bool is an int subclass, and true is no line number.
        if field == "line" and type(value) is not int:
            errors.append(f"findings[{index}].line: expected integer")
    return errors


def parse_findings(data: bytes) -> list[Report]:
    """The reports of findings.json, or FindingsFormatError listing element errors up to the cap."""
    value = decode_json(data)
    if not isinstance(value, list):
        raise format_error(NOT_ARRAY_MESSAGE)
    if not value:
        raise format_error(EMPTY_MESSAGE)
    errors: list[str] = []
    for index, element in enumerate(value):
        errors.extend(element_errors(index, element))
    if errors:
        listed = errors[:MAX_LISTED_ERRORS]
        if len(errors) > MAX_LISTED_ERRORS:
            listed.append(MORE_ERRORS_MESSAGE.format(count=len(errors) - MAX_LISTED_ERRORS))
        raise FindingsFormatError(listed)
    return [
        Report(file=item["file"], line=item["line"], category=item["category"]) for item in value
    ]


def ranges_of(raw: list[list[int]]) -> tuple[Range, ...]:
    return tuple((start, end) for start, end in raw)


def load_key() -> Key:
    """The key the service wrote. A failure here is a platform fault, left to raise (counted)."""
    path = Path(__file__).resolve().parent / KEY_NAME
    raw = json.loads(path.read_text(encoding="utf-8"))
    return Key(
        min_found=raw["minFound"],
        max_reports=raw["maxReports"],
        max_decoy_hits=raw["maxDecoyHits"],
        bugs=tuple(
            Bug(file=bug["file"], lines=ranges_of(bug["lines"]), category=bug["category"])
            for bug in raw["bugs"]
        ),
        decoys=tuple(
            Decoy(file=decoy["file"], lines=ranges_of(decoy["lines"]))
            for decoy in raw["decoys"]
        ),
    )


def is_in_ranges(line: int, ranges: tuple[Range, ...]) -> bool:
    return any(start <= line <= end for start, end in ranges)


def decoy_hits(reports: list[Report], key: Key) -> int:
    """Reports in a decoy range of the same file, whatever their category; each counts once."""
    return sum(
        1
        for report in reports
        if any(
            decoy.file == report.file and is_in_ranges(report.line, decoy.lines)
            for decoy in key.decoys
        )
    )


def fits(report: Report, bug: Bug) -> bool:
    return (
        report.file == bug.file
        and report.category == bug.category
        and is_in_ranges(report.line, bug.lines)
    )


def matched_bugs(reports: list[Report], key: Key) -> int:
    """The size of a maximum matching between reports and bugs (Kuhn's augmenting paths).

    Greedy can under-count: a report fitting two bugs may take the only bug another report fits.
    """
    candidates = [
        [index for index, bug in enumerate(key.bugs) if fits(report, bug)] for report in reports
    ]
    owner: dict[int, int] = {}

    def augment(report_index: int, visited: set[int]) -> bool:
        for bug_index in candidates[report_index]:
            if bug_index in visited:
                continue
            visited.add(bug_index)
            current = owner.get(bug_index)
            if current is None or augment(current, visited):
                owner[bug_index] = report_index
                return True
        return False

    return sum(1 for report_index in range(len(reports)) if augment(report_index, set()))


def is_passed(reports: list[Report], key: Key) -> bool:
    # In this order, so the matching only ever sees at most maxReports reports.
    if len(reports) > key.max_reports:
        return False
    if decoy_hits(reports, key) > key.max_decoy_hits:
        return False
    return matched_bugs(reports, key) >= key.min_found


def main() -> int:
    try:
        reports = parse_findings(read_findings_bytes())
    except FindingsFormatError as error:
        print(FORMAT_HEADER)
        for line in error.lines:
            print(line)
        return FORMAT_ERROR_EXIT
    if is_passed(reports, load_key()):
        print(PASS_MESSAGE)
        return PASSED_EXIT
    return NOT_PASSED_EXIT


if __name__ == "__main__":
    sys.exit(main())
