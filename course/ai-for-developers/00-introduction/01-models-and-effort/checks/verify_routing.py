"""Grade routing.json against the pristine key in data/routing_key.json.

Learner-facing messages are Russian (course language). Format errors name the field and the
allowed form; key mismatches are reported only as an aggregate count, so a single submission
never tells which card is wrong (design 2.3, attempt cap 2.5.6).

Exit codes (ADR-0007 rule 3, ADR-0001 item 8): 0 passed; 3 format error, not counted toward the
attempt limit and decided before any comparison with the key; 1 wrong answer, counted.
"""

import errno
import json
import os
import stat
import sys
from pathlib import Path

CHECKS_DIR = Path(__file__).resolve().parent
KEY_PATH = CHECKS_DIR / "data" / "routing_key.json"
ANSWER_NAME = "routing.json"
# A link could point at the grader's own reference answer, and a FIFO would block the read, so only a regular
# file in the working directory is graded (rule L, #275). O_PATH needs only search permission on the directory.
DIRECTORY_FLAGS = os.O_PATH | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
LINK_MESSAGE = "{path}: символическая ссылка; нужен обычный файл или папка, а не ссылка"
NOT_REGULAR_MESSAGE = "{path}: не обычный файл; нужен обычный файл"

ALLOWED = {
    "tier": ("frontier", "large", "mid", "small"),
    "effort": ("low", "medium", "high", "xhigh", "max"),
    "deployment": ("cloud", "local"),
    "binding_constraint": ("quality", "latency", "price", "context", "privacy"),
}
PASSED_EXIT = 0
FORMAT_ERROR_EXIT = 3
COUNTED_EXIT = 1
REASON_MAX_CHARS = 200
# Pass bar from the design: at least 5 of the 6 cards fully correct.
MIN_CORRECT_CARDS = 5


class RoutingFormatError(Exception):
    pass


def reject_constant(name: str) -> None:
    raise RoutingFormatError(f"routing.json: недопустимое значение {name}: нужен строгий JSON")


def refuse_if_not_regular(cwd_fd: int, open_error: OSError) -> None:
    """Refuses a non-link, non-regular entry whose open failed with an errno other than ENOENT, ELOOP, ENOTDIR.

    A socket opens with ENXIO and a FIFO or directory the grader may not read with EACCES; both are refused
    here as not regular. An unreadable regular file, a link, or an lstat that fails returns, and the caller
    re-raises.
    """
    try:
        mode = os.stat(ANSWER_NAME, dir_fd=cwd_fd, follow_symlinks=False).st_mode
    except OSError:
        return
    if not stat.S_ISLNK(mode) and not stat.S_ISREG(mode):
        raise RoutingFormatError(NOT_REGULAR_MESSAGE.format(path=ANSWER_NAME)) from open_error


def read_answer_bytes() -> bytes | None:
    """The answer file's bytes, read once from one descriptor; None when there is no such file.

    A link or a non-regular file is refused, including a socket or a FIFO the open itself fails on (ENXIO,
    EACCES); any other OS error propagates, an unreadable regular file among them.
    """
    cwd_fd = os.open(".", DIRECTORY_FLAGS)
    try:
        try:
            file_fd = os.open(ANSWER_NAME, FILE_FLAGS, dir_fd=cwd_fd)
        except OSError as error:
            if error.errno == errno.ENOENT:
                return None
            if error.errno not in (errno.ELOOP, errno.ENOTDIR):
                refuse_if_not_regular(cwd_fd, error)
                raise
            try:
                mode = os.stat(ANSWER_NAME, dir_fd=cwd_fd, follow_symlinks=False).st_mode
            except OSError:
                return None
            if stat.S_ISLNK(mode):
                raise RoutingFormatError(LINK_MESSAGE.format(path=ANSWER_NAME)) from error
            return None
        # Checked before open(): it refuses a directory descriptor with its own error.
        if not stat.S_ISREG(os.fstat(file_fd).st_mode):
            os.close(file_fd)
            raise RoutingFormatError(NOT_REGULAR_MESSAGE.format(path=ANSWER_NAME))
        with open(file_fd, "rb") as handle:
            return handle.read()
    finally:
        os.close(cwd_fd)


def load_answers(card_ids: list[str]) -> dict[str, dict[str, object]]:
    answer_bytes = read_answer_bytes()
    if answer_bytes is None:
        raise RoutingFormatError("routing.json не найден в корне рабочего места")
    try:
        text = answer_bytes.decode("utf-8")
    except UnicodeDecodeError as error:
        raise RoutingFormatError("routing.json: файл не в кодировке UTF-8") from error
    try:
        data = json.loads(text, parse_constant=reject_constant)
    except json.JSONDecodeError as error:
        raise RoutingFormatError(f"routing.json: невалидный JSON (строка {error.lineno})") from error
    except RecursionError as error:
        raise RoutingFormatError("routing.json: невалидный JSON (слишком глубокая вложенность)") from error
    except ValueError as error:
        # Outside JSONDecodeError, json.loads raises ValueError only for an integer longer than
        # Python's int-string conversion limit (sys.get_int_max_str_digits, 4300 digits by default).
        raise RoutingFormatError("routing.json: невалидный JSON (слишком длинное число)") from error
    if not isinstance(data, dict):
        raise RoutingFormatError("routing.json: ожидается объект {id карточки: ответ}")
    missing = [card for card in card_ids if card not in data]
    extra = [key for key in data if key not in card_ids]
    if missing or extra:
        raise RoutingFormatError(
            f"routing.json: ключи должны быть ровно id карточек из cards.json; "
            f"нет: {missing}, лишние: {extra}"
        )
    errors: list[str] = []
    for card in card_ids:
        answer = data[card]
        if not isinstance(answer, dict):
            errors.append(f"routing.json: {card}: ожидается объект")
            continue
        unknown = sorted(set(answer) - set(ALLOWED) - {"reason"})
        if unknown:
            errors.append(f"routing.json: {card}: лишние поля {unknown}")
        for field, values in ALLOWED.items():
            if answer.get(field) not in values:
                errors.append(f"routing.json: {card}.{field}: ожидается одно из {'|'.join(values)}")
        reason = answer.get("reason")
        if not isinstance(reason, str) or not reason.strip() or len(reason) > REASON_MAX_CHARS:
            errors.append(
                f"routing.json: {card}.reason: ожидается непустая строка до {REASON_MAX_CHARS} символов"
            )
    if errors:
        raise RoutingFormatError("\n".join(errors))
    return data


def matches_entry(answer: dict[str, object], entry: dict[str, list[str]]) -> bool:
    return all(answer[field] in entry[field] for field in ("tier", "effort", "deployment"))


def is_card_correct(answer: dict[str, object], key: dict[str, object]) -> bool:
    entries = key["accept"]
    if not isinstance(entries, list) or not any(matches_entry(answer, entry) for entry in entries):
        return False
    return answer["binding_constraint"] == key["binding_constraint"]


def main() -> int:
    key = json.loads(KEY_PATH.read_text(encoding="utf-8"))["cards"]
    card_ids = list(key)
    try:
        answers = load_answers(card_ids)
    except RoutingFormatError as error:
        print("Ошибка формата (попытка не засчитывается):")
        print(error)
        return FORMAT_ERROR_EXIT
    wrong = sum(1 for card in card_ids if not is_card_correct(answers[card], key[card]))
    total = len(card_ids)
    if total - wrong >= MIN_CORRECT_CARDS:
        print(f"Пройдено: не меньше {MIN_CORRECT_CARDS} из {total} карточек верны.")
        return PASSED_EXIT
    print(f"{wrong} из {total} карточек неверны.")
    return COUNTED_EXIT


if __name__ == "__main__":
    sys.exit(main())
