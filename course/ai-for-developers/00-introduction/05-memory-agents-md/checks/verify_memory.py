"""Form check for AGENTS.md and its hookup to Claude Code (agents-md-structure).

A cheap filter only: the negation token proves nothing about the meaning or polarity of a rule;
that is graded by the rubric (rubric-memory.md). Overlap is measured against the pristine copy of
the original CLAUDE.md in data/, never against the workspace.

The rules apply to the memory set: every instruction file Claude Code 2.1.311 can load for this
project, at launch or on demand, plus every file those files import with `@path` (up to 5 hops, see MAX_IMPORT_HOPS).
Moving the old text into another such file therefore does not help (student runs C7, C13, C14, G2).
"""

import errno
import os
import re
import stat
import sys
from pathlib import Path, PurePosixPath

CHECKS_DIR = Path(__file__).resolve().parent
ORIGINAL = CHECKS_DIR / "data" / "CLAUDE.md.orig"
AGENTS = "AGENTS.md"
# Root CLAUDE-type files: any of them makes Claude Code skip AGENTS.md unless one of them imports it.
ROOT_CLAUDE_FILES = ("CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md")
MEMORY_NAMES = frozenset({"CLAUDE.md", "AGENTS.md", "CLAUDE.local.md"})
CLAUDE_DIR = ".claude"
RULES_DIR = ".claude/rules"
IGNORED_PARTS = frozenset({".git", "__pycache__", "node_modules"})
# The memory docs say imports have "a maximum depth of four hops" without saying whether the
# importing root counts. Following 5 hops covers every file Claude Code could load under either
# reading (student run 3, C15); an extra file under the stricter reading only makes the check stricter.
MAX_IMPORT_HOPS = 5
MAX_AGENTS_LINES = 60
MAX_OTHER_FILE_LINES = 10
MAX_OVERLAP_LINES = 5
# Normalized lines shorter than this (headings like "## testing") do not count as overlap.
MIN_OVERLAP_CHARS = 20
GENERATED_PATH = "src/invoices/generated"
NEGATION = re.compile(r"(?<![а-яё])(?:не|нельзя|никогда)(?![а-яё])|\b(?:never|don't|don’t|do not)\b", re.IGNORECASE)
SHOUTING = re.compile(r"\bIMPORTANT\b|\bCRITICAL\b|!!!")
TREE = re.compile(r"[├└]──")
LIST_MARKER = re.compile(r"^(?:[-*+]|\d+[.)])\s+")
FORMATTING = re.compile(r"[#*>_`]")
TRAILING_PUNCTUATION = ".:;!,"
FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")
INLINE_CODE = re.compile(r"`+[^`]*`+")
IMPORT_TOKEN = re.compile(r"(?:^|\s)@([^\s]+)")
# Rule L (#275): a link on a memory path or on an `@` import path could point at the grader's own reference
# files, and a FIFO would block the read, so the grader reads only regular files and never follows a link.
# Each path is walked one component at a time from its parent's descriptor; O_PATH directories need only
# search permission, as the kernel's own path walk did when the grader used is_file().
DIRECTORY_FLAGS = os.O_PATH | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
LINK_MESSAGE = "{path}: символическая ссылка; нужен обычный файл или папка, а не ссылка"
NOT_REGULAR_MESSAGE = "{path}: не обычный файл; нужен обычный файл"
NORMALIZATION = (
    "строчные буквы, без символов # * > _ и обратных кавычек, без маркера списка в начале, "
    "пробелы схлопнуты, без точки/двоеточия/запятой в конце; строки короче 20 символов не считаются"
)


def normalize(line: str) -> str:
    text = FORMATTING.sub("", line.strip().lower())
    text = LIST_MARKER.sub("", text.strip())
    return " ".join(text.split()).rstrip(TRAILING_PUNCTUATION).strip()


class RefusalError(Exception):
    """A learner path the grader will not read; the message names the path, never a link target."""


class LinkRefusedError(RefusalError):
    pass


class NotRegularFileError(RefusalError):
    pass


class MissingComponentError(Exception):
    """A path component that does not exist or is not what the walk needs: the import loads nothing."""


def join_relative(directory: str, name: str) -> str:
    return f"{directory}/{name}" if directory else name


def is_link_at(name: str, parent_fd: int) -> bool:
    """After ELOOP or ENOTDIR: whether `name` itself is a link; an lstat error counts as missing."""
    try:
        return stat.S_ISLNK(os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode)
    except OSError:
        return False


def is_outside_link(name: str, parent_fd: int) -> bool:
    """The final component of an import outside the root is only lstat'ed, never opened: nothing there is read.

    A missing name is no link; any other lstat error propagates.
    """
    try:
        mode = os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode
    except FileNotFoundError:
        return False
    return stat.S_ISLNK(mode)


def open_directory(name: str, parent_fd: int, shown: str) -> int:
    try:
        return os.open(name, DIRECTORY_FLAGS, dir_fd=parent_fd)
    except OSError as error:
        if error.errno == errno.ENOENT:
            raise MissingComponentError(shown) from error
        if error.errno not in (errno.ELOOP, errno.ENOTDIR):
            raise
        if is_link_at(name, parent_fd):
            raise LinkRefusedError(LINK_MESSAGE.format(path=shown)) from error
        raise MissingComponentError(shown) from error


def refuse_if_not_regular(name: str, parent_fd: int, shown: str, open_error: OSError) -> None:
    """Refuses a non-link, non-regular entry whose open failed with an errno other than ENOENT, ELOOP, ENOTDIR.

    A socket opens with ENXIO and a FIFO or directory the grader may not read with EACCES; both are refused
    here as not regular. An unreadable regular file, a link, or an lstat that fails returns, and the caller
    re-raises.
    """
    try:
        mode = os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode
    except OSError:
        return
    if not stat.S_ISLNK(mode) and not stat.S_ISREG(mode):
        raise NotRegularFileError(NOT_REGULAR_MESSAGE.format(path=shown)) from open_error


def read_file(name: str, parent_fd: int, shown: str) -> bytes:
    """Bytes of a regular file, read once from one descriptor; a link or any other file type is refused.

    Any other OS error propagates, an unreadable regular file among them.
    """
    try:
        file_fd = os.open(name, FILE_FLAGS, dir_fd=parent_fd)
    except OSError as error:
        if error.errno == errno.ENOENT:
            raise MissingComponentError(shown) from error
        if error.errno not in (errno.ELOOP, errno.ENOTDIR):
            refuse_if_not_regular(name, parent_fd, shown, error)
            raise
        if is_link_at(name, parent_fd):
            raise LinkRefusedError(LINK_MESSAGE.format(path=shown)) from error
        raise MissingComponentError(shown) from error
    # Checked before open(): it refuses a directory descriptor with its own error.
    if not stat.S_ISREG(os.fstat(file_fd).st_mode):
        os.close(file_fd)
        raise NotRegularFileError(NOT_REGULAR_MESSAGE.format(path=shown))
    with open(file_fd, "rb") as handle:
        return handle.read()


def read_by_name(rel: str) -> bytes:
    """A workspace file's bytes, walked component by component from the cwd descriptor.

    A directory at the last component is missing, as for the snapshot, which never takes a directory as a
    memory file.
    """
    *directories, last = rel.split("/")
    owned = [os.open(".", DIRECTORY_FLAGS)]
    try:
        for depth, name in enumerate(directories, start=1):
            owned.append(open_directory(name, owned[-1], "/".join(directories[:depth])))
        if is_directory_at(last, owned[-1]):
            raise MissingComponentError(rel)
        return read_file(last, owned[-1], rel)
    finally:
        for descriptor in owned:
            os.close(descriptor)


def is_directory_at(name: str, parent_fd: int) -> bool:
    try:
        return stat.S_ISDIR(os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode)
    except FileNotFoundError:
        return False


def decode(data: bytes) -> str:
    return data.decode("utf-8", errors="replace")


def is_memory_candidate(rel: str) -> bool:
    path = PurePosixPath(rel)
    in_rules = path.suffix == ".md" and rel.startswith(RULES_DIR + "/")
    return path.name in MEMORY_NAMES or in_rules or rel == ".claude/AGENTS.md"


def is_memory_directory(rel: str) -> bool:
    return rel in (CLAUDE_DIR, RULES_DIR) or rel.startswith(RULES_DIR + "/")


def sort_key(rel: str) -> list[str]:
    # Path sorting compares parts, so messages list files in the order the old sorted rglob walk gave.
    return rel.split("/")


class Workspace:
    """Every learner file the check reads, each read once: the snapshot of memory candidates, the root
    CLAUDE-type files it could not list, and imports.

    Refusals are collected rather than raised, so one run reports every link and non-regular file it met.
    """

    def __init__(self) -> None:
        # CHECK_SCRIPT enters the work root with `cd -P` and refuses any other $PWD, so these are real directories.
        self.root_parts = PurePosixPath(os.getcwd()).parts[1:]
        self.texts: dict[str, str] = {}
        self.refusals: dict[str, None] = {}
        self.discovered: list[str] = []

    def refuse(self, message: str) -> None:
        self.refusals[message] = None

    def take_snapshot(self) -> None:
        """Every instruction file in the workspace that Claude Code may load, before following imports."""
        for top, dirnames, filenames, top_fd in os.fwalk(".", follow_symlinks=False):
            dirnames[:] = [name for name in dirnames if name not in IGNORED_PARTS]
            directory = top[2:] if top.startswith("./") else ""
            for name in dirnames:
                rel = join_relative(directory, name)
                if is_memory_directory(rel) and is_link_at(name, top_fd):
                    self.refuse(LINK_MESSAGE.format(path=rel))
            for name in filenames:
                rel = join_relative(directory, name)
                if is_memory_candidate(rel):
                    self.snapshot_file(name, top_fd, rel)
        self.read_root_claude_files()
        self.discovered.sort(key=sort_key)

    def read_root_claude_files(self) -> None:
        """Reads by name each root CLAUDE-type file the listing walk did not read.

        fwalk skips a directory the grader may search but not list, such as `.claude` at mode 711, and Claude Code
        still loads `.claude/CLAUDE.md` from it; without this read a broken hookup there would pass.
        """
        for rel in ROOT_CLAUDE_FILES:
            if rel in self.texts:
                continue
            try:
                data = read_by_name(rel)
            except RefusalError as error:
                self.refuse(str(error))
                continue
            except MissingComponentError:
                continue
            self.texts[rel] = decode(data)
            self.discovered.append(rel)

    def snapshot_file(self, name: str, parent_fd: int, rel: str) -> None:
        try:
            mode = os.stat(name, dir_fd=parent_fd, follow_symlinks=False).st_mode
        except FileNotFoundError:
            return
        if stat.S_ISLNK(mode):
            self.refuse(LINK_MESSAGE.format(path=rel))
            return
        if not stat.S_ISREG(mode):
            self.refuse(NOT_REGULAR_MESSAGE.format(path=rel))
            return
        try:
            self.texts[rel] = decode(read_file(name, parent_fd, rel))
        except RefusalError as error:
            self.refuse(str(error))
            return
        except MissingComponentError:
            return
        self.discovered.append(rel)

    def lines(self, rel: str) -> list[str]:
        return self.texts.get(rel, "").splitlines()

    def imports_of(self, rel: str) -> list[str]:
        """`@path` imports outside code spans and fenced blocks, resolved relative to the importing file."""
        found = []
        in_fence = False
        for line in self.lines(rel):
            if FENCE.match(line):
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            for token in IMPORT_TOKEN.findall(INLINE_CODE.sub(" ", line)):
                token = token.rstrip(".,;:)")
                if token.startswith("~"):
                    continue
                try:
                    target = self.import_target(rel, token)
                except RefusalError as error:
                    self.refuse(str(error))
                    continue
                except MissingComponentError:
                    continue
                if target is not None:
                    found.append(target)
        return found

    def import_target(self, importer: str, token: str) -> str | None:
        """The workspace-relative path of the regular file inside the root that `token` imports, else None.

        The token is walked lexically, component by component from its parent's descriptor, so a link anywhere
        on the path is found, including a component that a later `..` cancels. Nothing outside the root is read.
        """
        if token.startswith("/"):
            position: list[str] = []
            components = list(PurePosixPath(token).parts[1:])
        else:
            position = list(self.root_parts)
            components = list(PurePosixPath(importer).parent.parts) + list(PurePosixPath(token).parts)
        if not components:
            return None
        root_fd = os.open(".", DIRECTORY_FLAGS)
        owned = [root_fd]
        try:
            stack = [root_fd] if position else [self.open_slash(owned)]
            for name in components[:-1]:
                if name == "..":
                    self.step_up(position, stack, owned)
                    continue
                position.append(name)
                stack.append(root_fd if tuple(position) == self.root_parts else
                             self.track(owned, open_directory(name, stack[-1], self.shown(position))))
            last = components[-1]
            if last == "..":
                # The target is a directory; walking up can still meet a link on the way back from `/`.
                self.step_up(position, stack, owned)
                return None
            parent_inside = self.is_inside(position)
            position.append(last)
            if not parent_inside:
                if is_outside_link(last, stack[-1]):
                    raise LinkRefusedError(LINK_MESSAGE.format(path=self.shown(position)))
                return None
            rel = self.shown(position)
            if rel not in self.texts:
                try:
                    self.texts[rel] = decode(read_file(last, stack[-1], rel))
                except (NotRegularFileError, MissingComponentError):
                    # A directory such as `@src/invoices/generated/`, a FIFO, a socket or a missing file imports
                    # nothing; only a link on the path is refused.
                    return None
            return rel
        finally:
            for descriptor in owned:
                os.close(descriptor)

    def step_up(self, position: list[str], stack: list[int], owned: list[int]) -> None:
        if not position:
            return
        position.pop()
        if len(stack) > 1:
            stack.pop()
            return
        # Leaving the root: its parent has no descriptor on the stack, so the new position is walked again from `/`.
        stack[:] = [self.open_slash(owned)]
        walked: list[str] = []
        for name in position:
            walked.append(name)
            stack.append(self.track(owned, open_directory(name, stack[-1], self.shown(walked))))

    def open_slash(self, owned: list[int]) -> int:
        return self.track(owned, os.open("/", DIRECTORY_FLAGS))

    @staticmethod
    def track(owned: list[int], descriptor: int) -> int:
        owned.append(descriptor)
        return descriptor

    def is_inside(self, position: list[str]) -> bool:
        return tuple(position[: len(self.root_parts)]) == self.root_parts

    def shown(self, position: list[str]) -> str:
        """Workspace-relative inside the root, absolute lexical outside it; never a link target."""
        if self.is_inside(position):
            return "/".join(position[len(self.root_parts):])
        return "/" + "/".join(position)

    def memory_set(self) -> list[str]:
        seen: dict[str, None] = dict.fromkeys(self.discovered)
        frontier = list(self.discovered)
        for _ in range(MAX_IMPORT_HOPS):
            nxt = []
            for rel in frontier:
                for target in self.imports_of(rel):
                    if target not in seen:
                        seen[target] = None
                        nxt.append(target)
            frontier = nxt
        return list(seen)


def overlap(lines: list[str]) -> int:
    original = {normalize(line) for line in ORIGINAL.read_text(encoding="utf-8").splitlines()}
    return sum(1 for line in lines if len(normalize(line)) >= MIN_OVERLAP_CHARS and normalize(line) in original)


def check_agents(errors: list[str], workspace: Workspace) -> None:
    if AGENTS not in workspace.texts:
        errors.append("AGENTS.md не найден в корне рабочего места")
        return
    lines = workspace.lines(AGENTS)
    non_empty = [line for line in lines if line.strip()]
    if len(non_empty) > MAX_AGENTS_LINES:
        errors.append(f"AGENTS.md: {len(non_empty)} непустых строк, допускается не больше {MAX_AGENTS_LINES}")
    text = "\n".join(lines)
    if "make test" not in text:
        errors.append("AGENTS.md: не упомянут `make test`")
    if not any("make codegen" in line and GENERATED_PATH in line for line in lines):
        errors.append(f"AGENTS.md: нет строки, где `make codegen` упомянут вместе с путём `{GENERATED_PATH}/`")
    if "make migration" not in text:
        errors.append("AGENTS.md: не упомянут `make migration`")
    reset_lines = [line for line in lines if "db-reset" in line and "staging" in line.lower()]
    if not reset_lines:
        errors.append("AGENTS.md: нет строки, где вместе упомянуты `db-reset` и staging")
    elif not any(NEGATION.search(line) for line in reset_lines):
        errors.append("AGENTS.md: в строке про `db-reset` и staging нет отрицания (не, нельзя, никогда, never, don't, do not)")


def check_memory_set(errors: list[str], workspace: Workspace, files: list[str]) -> None:
    names = ", ".join(files)
    for path in files:
        if path == AGENTS:
            continue
        count = len(workspace.lines(path))
        if count > MAX_OTHER_FILE_LINES:
            errors.append(
                f"{path}: {count} строк; кроме AGENTS.md каждый файл инструкций, который Claude Code может загрузить "
                f"(CLAUDE.md любого уровня, CLAUDE.local.md, .claude/AGENTS.md, .claude/rules/**/*.md, импортированные "
                f"через @ файлы), может быть не длиннее {MAX_OTHER_FILE_LINES} строк"
            )
    lines = [line for path in files for line in workspace.lines(path)]
    if any(SHOUTING.search(line) for line in lines):
        errors.append(f"{names}: есть IMPORTANT, CRITICAL или !!!: важность передают причиной, а не капсом")
    if any(TREE.search(line) for line in lines):
        errors.append(f"{names}: есть строки с псевдографикой дерева каталогов: структуру агент видит сам")
    shared = overlap(lines)
    if shared > MAX_OVERLAP_LINES:
        errors.append(
            f"файлы инструкций ({names}): {shared} строк совпадают со строками исходного CLAUDE.md после нормализации "
            f"({NORMALIZATION}), допускается не больше {MAX_OVERLAP_LINES} на все файлы вместе"
        )


def check_hookup(errors: list[str], workspace: Workspace) -> None:
    """With a CLAUDE-type root file present, one of them must really import the root AGENTS.md.

    Uses the same resolver as the memory set: the path is relative to the importing file and an `@`
    inside a code span or fence imports nothing (judge_content round 1).
    """
    present = [path for path in ROOT_CLAUDE_FILES if path in workspace.discovered]
    if present and not any(target == AGENTS for path in present for target in workspace.imports_of(path)):
        errors.append(
            f"{', '.join(present)}: при настройках по умолчанию Claude Code тогда не читает AGENTS.md, "
            "а ни один из этих файлов не импортирует корневой AGENTS.md; путь импорта считается от файла с импортом "
            "(`@AGENTS.md` в CLAUDE.md или CLAUDE.local.md, `@../AGENTS.md` в .claude/CLAUDE.md), внутри кода импорт "
            "не работает; или удалите эти файлы"
        )


def main() -> int:
    workspace = Workspace()
    workspace.take_snapshot()
    files = workspace.memory_set()
    if workspace.refusals:
        # Refusals come before the content rules: a link or a FIFO would make them judge the wrong bytes.
        print("\n".join(workspace.refusals))
        return 1
    errors: list[str] = []
    check_agents(errors, workspace)
    check_memory_set(errors, workspace, files)
    check_hookup(errors, workspace)
    if errors:
        print("\n".join(errors))
        return 1
    print("Пройдено: форма AGENTS.md и подключение верны. Смысл правил оценивает ментор по рубрике.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
