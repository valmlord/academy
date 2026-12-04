"""slot-cases-kill-mutants (design #44, 4.L3 check 2): the case files agree with the model and kill 12 mutants.

Cases are data, never code, and no learner process runs. Every regular `testdata/slots/*.json` file (that
directory only, no subdirectories) holds one case `{id, req, request, expected}` in the format of the L1
examples, read with the strict JSON reader and model.parse_request (closed key sets, zones from the closed
set, range at most 14 days, at most 30 bookings). Then, in this process:
- every case's `expected` must equal the model's list (instants, in order);
- each of the 12 engine mutants (model.L1_MUTANTS + model.L3_EXTRA_MUTANTS) must answer differently from
  the model on at least one case.
The message shows the model's list for the first disagreeing case and names each surviving mutant by its
decision class and the requirement of the starter spec. Lines starting with "к сведению" never fail the
check: they say which cases L7 cannot replay over HTTP (design 4.L1/4.L3 replay recommendation).
"""

from __future__ import annotations

import errno
import os
import re
import stat
import sys
from dataclasses import dataclass
from pathlib import Path

CHECKS_DIR = Path(__file__).resolve().parent
# `python3 -I` leaves the script directory off sys.path; the shared modules live next to this script.
sys.path.insert(0, str(CHECKS_DIR))
sys.path.insert(0, str(CHECKS_DIR / "data"))

import final_runtime as runtime  # noqa: E402
import model  # noqa: E402
import sdd_grammar as grammar  # noqa: E402

CASES_DIR = "testdata/slots"
CASE_KEYS = frozenset({"id", "req", "request", "expected"})
CASE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
REQ_REFERENCE = re.compile(r"^REQ-\d{2}$")
MAX_CASES = 60
MAX_FILE_BYTES = 64 * 1024
MAX_SLOTS_SHOWN = 12
MUTANTS = model.L1_MUTANTS + model.L3_EXTRA_MUTANTS
# The requirement of the starter's docs/spec.md (the L1 reference spec) that each decision belongs to.
STARTER_REQUIREMENT = {
    "gap": "REQ-03", "overlap": "REQ-04", "adjacency": "REQ-07", "one-side-buffer": "REQ-06",
    "notice-from-day-start": "REQ-08", "window-extra-day": "REQ-09", "override-merged": "REQ-02",
    "weekday-utc": "REQ-01", "day-step-24h": "REQ-01", "last-slot-dropped": "REQ-05",
    "cancelled-blocks": "REQ-10", "increment-from-hour": "REQ-05",
}
# Rule L, grader-channels.md (#278).
FILE_LINK = "{path}: символическая ссылка не допускается, нужен обычный файл"
DIR_LINK = "{path}: символическая ссылка не допускается, нужен обычный каталог"
NOT_REGULAR = "{path}: не обычный файл, нужен обычный файл"
READ_CHUNK_BYTES = 1 << 16


class LearnerPathRefused(Exception):
    pass


class NotRegularFile(LearnerPathRefused):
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
        raise NotRegularFile(NOT_REGULAR.format(path=relative))
    return read_opened(parent, relative, name)


def read_opened(parent: int, relative: str, name: str, limit: int | None = None) -> bytes | None:
    """At most `limit` bytes of an entry classified as a regular file, or None when it is gone; a link
    (LearnerPathRefused) or a non-regular file (NotRegularFile) found at this open is never read."""
    try:
        descriptor = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    except FileNotFoundError:
        return None
    except OSError as error:
        if error.errno == errno.ELOOP:
            raise LearnerPathRefused(FILE_LINK.format(path=relative)) from None
        if error.errno == errno.ENXIO:
            raise NotRegularFile(NOT_REGULAR.format(path=relative)) from None
        raise
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise NotRegularFile(NOT_REGULAR.format(path=relative))
        chunks: list[bytes] = []
        remaining = limit
        while remaining is None or remaining > 0:
            chunk = os.read(descriptor, READ_CHUNK_BYTES if remaining is None else min(READ_CHUNK_BYTES, remaining))
            if not chunk:
                break
            chunks.append(chunk)
            if remaining is not None:
                remaining -= len(chunk)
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


class CaseError(Exception):
    """A case file outside the format; Russian message with the file name."""


@dataclass(frozen=True)
class Case:
    id: str
    where: str
    request: model.SlotsRequest
    expected: list[model.Slot]


def case_names(slots: int) -> tuple[list[str], list[str]]:
    """(names of the regular `*.json` files of testdata/slots in name order, problem lines for linked
    `*.json` entries); nothing is read."""
    names: list[str] = []
    problems: list[str] = []
    for name in sorted(os.listdir(slots)):
        if not name.endswith(".json"):
            continue
        opened = open_entry(slots, name)
        if opened is None:
            continue
        os.close(opened[0])
        if stat.S_ISLNK(opened[1]):
            problems.append(FILE_LINK.format(path=f"{CASES_DIR}/{name}"))
        elif stat.S_ISREG(opened[1]):
            names.append(name)
    return names, problems


def spec_requirement_ids() -> set[str]:
    text = read_learner_text(grammar.SPEC)
    if text is None:
        return set()
    return {requirement.id for requirement in grammar.parse_spec(text).requirements}


def read_cases(slots: int, names: list[str], known: set[str], problems: list[str]) -> list[Case]:
    seen: dict[str, str] = {}
    cases: list[Case] = []
    for name in names:
        where = f"{CASES_DIR}/{name}"
        try:
            raw = read_opened(slots, where, name, MAX_FILE_BYTES + 1)
        except NotRegularFile:
            continue  # skipped like the non-regular entries case_names leaves out
        except LearnerPathRefused as refusal:
            problems.append(str(refusal))
            continue
        if raw is None:
            continue
        try:
            cases.append(parse_case(where, raw, known, seen))
        except CaseError as error:
            problems.append(str(error))
    return cases


def parse_case(where: str, raw: bytes, known: set[str], seen: dict[str, str]) -> Case:
    if len(raw) > MAX_FILE_BYTES:
        raise CaseError(f"{where}: файл больше {MAX_FILE_BYTES // 1024} КБ")
    try:
        data = runtime.strict_json(raw.decode("utf-8"))
    except UnicodeDecodeError as error:
        raise CaseError(f"{where}: файл не в UTF-8") from error
    except runtime.StrictJsonError as error:
        raise CaseError(f"{where}: {error}") from error
    if not isinstance(data, dict):
        raise CaseError(f"{where}: в файле должен быть один объект JSON")
    unknown = sorted(set(data) - CASE_KEYS)
    missing = sorted(CASE_KEYS - set(data))
    if unknown or missing:
        detail = "; ".join(part for part in (f"неизвестные поля {', '.join(unknown)}" if unknown else "",
                                              f"нет полей {', '.join(missing)}" if missing else "") if part)
        raise CaseError(f"{where}: {detail}; поля случая: id, req, request, expected")
    case_id = data["id"]
    if not isinstance(case_id, str) or not CASE_ID.match(case_id):
        raise CaseError(f"{where}: id должен быть строкой из букв, цифр, `_` и `-` (1-64 символа)")
    if case_id in seen:
        raise CaseError(f"{where}: случай с id {case_id!r} уже есть ({seen[case_id]})")
    seen[case_id] = where
    where = f"{where} (случай {case_id})"
    requirements = data["req"]
    if not isinstance(requirements, list) or not requirements or not all(
            isinstance(item, str) and REQ_REFERENCE.match(item) for item in requirements):
        raise CaseError(f"{where}: req должен быть непустым списком строк вида \"REQ-NN\"")
    dangling = sorted(set(requirements) - known)
    if dangling:
        raise CaseError(f"{where}: в docs/spec.md нет требований {', '.join(dangling)}")
    try:
        request = model.parse_request(data["request"])
        expected = model.parse_slot_list(data["expected"], "expected")
    except model.RequestFormatError as error:
        raise CaseError(f"{where}: {error}") from error
    return Case(case_id, where, request, expected)


def show(slots: list[model.Slot], request: model.SlotsRequest) -> str:
    zone = request.schedule.zone
    shown = [f"{model.format_local(start, zone)}..{model.format_local(end, zone)}" for start, end in slots[:MAX_SLOTS_SHOWN]]
    more = len(slots) - len(shown)
    return ("[" + ", ".join(shown) + (f", и ещё {more}" if more > 0 else "") + "]") if slots else "[] (пусто)"


def replay_notes(case: Case) -> list[str]:
    if case.request.now != model.parse_rfc3339(model.REPLAY_NOW):
        return [f"к сведению: случай {case.id}: now не равен {model.REPLAY_NOW}; в уроке 7 он пройдёт только через "
                "bin/slots, не через HTTP"]
    return [f"к сведению: случай {case.id}: бронирование {index + 1} нельзя создать через POST /bookings при now = "
            f"{model.REPLAY_NOW} в порядке списка; в уроке 7 случай пройдёт только через bin/slots"
            for index in range(len(case.request.bookings)) if not model.is_replayable_booking(case.request, index)]


def evaluate() -> tuple[list[str], list[str], int, int]:
    """(problems, notes, number of cases, number of killed mutants)."""
    slots = open_listing(CASES_DIR.split("/"))
    names: list[str] = []
    problems: list[str] = []
    cases: list[Case] = []
    try:
        if slots is not None:
            names, problems = case_names(slots)
        known = spec_requirement_ids()
        if not names and not problems:
            problems.append(f"в {CASES_DIR}/ нет ни одного файла случая *.json")
        if len(names) > MAX_CASES:
            return [f"в {CASES_DIR}/ {len(names)} файлов *.json, допускается не больше {MAX_CASES}"], [], 0, 0
        if slots is not None:
            cases = read_cases(slots, names, known, problems)
    finally:
        if slots is not None:
            os.close(slots)
    agreeing: list[Case] = []
    shown_first = False
    for case in cases:
        actual = model.available_slots(case.request)
        if actual == case.expected:
            agreeing.append(case)
        elif not shown_first:
            shown_first = True
            problems.append(f"{case.where}: expected расходится с моделью заказчика.\n"
                            f"  модель:  {show(actual, case.request)}\n"
                            f"  у вас:   {show(case.expected, case.request)}")
        else:
            problems.append(f"{case.where}: expected расходится с моделью заказчика")
    killed = 0
    for mutant in MUTANTS:
        if any(model.available_slots(case.request, mutant.decisions) != model.available_slots(case.request)
               for case in agreeing):
            killed += 1
        else:
            problems.append(f"ни один случай, совпадающий с моделью, не различает решение: {mutant.decision_class} "
                            f"({STARTER_REQUIREMENT[mutant.id]} в спецификации стартера)")
    notes = [note for case in agreeing for note in replay_notes(case)]
    return problems, notes, len(cases), killed


def main() -> int:
    runtime.make_grader_non_dumpable()
    try:
        runtime.tzdata_self_check(CHECKS_DIR / "data" / "tzdata-expected.json")
    except runtime.GraderError as error:
        print(error)
        return 1
    try:
        problems, notes, count, killed = evaluate()
    except LearnerPathRefused as refusal:
        print(refusal)
        return 1
    if problems:
        print("\n".join(problems + notes))
        print(f"различено решений: {killed} из {len(MUTANTS)}")
        return 1
    if notes:
        print("\n".join(notes))
    print(f"Пройдено: случаев {count}, все совпадают с моделью заказчика и различают все {len(MUTANTS)} решений о времени.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
