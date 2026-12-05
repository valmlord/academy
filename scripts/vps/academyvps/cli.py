"""Command check-config (ADR-0014 items 2 and 6).

Phase A reads argv and the config and, for a command that changes something, takes the lock; phase B only reads
Docker; phase C changes something. A refusal in phase A or B changes nothing. check-config runs phase A only and
takes no lock; the commands of #345 and #313 add their phases B and C here.
"""
import argparse
from collections.abc import Mapping, Sequence
from typing import NoReturn, TextIO

from academyvps.config import DEFAULT_CONFIG_PATH, ConfigError, load_config


class _ParserExit(Exception):
    def __init__(self, status: int, message: str | None) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


class _Parser(argparse.ArgumentParser):
    """Reports through main's stderr and return code instead of exiting the process."""

    def exit(self, status: int = 0, message: str | None = None) -> NoReturn:
        raise _ParserExit(status, message)

    def error(self, message: str) -> NoReturn:
        raise _ParserExit(2, f"{self.format_usage()}{self.prog}: error: {message}\n")


def _parser() -> _Parser:
    parser = _Parser(prog="academy-vps")
    parser.add_argument("--config", default=DEFAULT_CONFIG_PATH)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check-config")
    return parser


def main(argv: Sequence[str], environ: Mapping[str, str], stdin: TextIO, stdout: TextIO, stderr: TextIO) -> int:
    """environ is the operator's environment; a command that starts a child passes it to run.Runner, which keeps
    only the keys of run.CHILD_ENVIRONMENT_KEYS."""
    try:
        args = _parser().parse_args(argv)
    except _ParserExit as stop:
        if stop.message:
            stderr.write(stop.message)
        return stop.status
    command: str = args.command
    try:
        load_config(args.config)
    except ConfigError as error:
        for message in error.messages:
            print(f"academy-vps: {command} refused: {message}", file=stderr, flush=True)
        return 1
    except OSError as error:
        print(f"academy-vps: {command} refused: {error}", file=stderr, flush=True)
        return 1
    print("academy-vps: config OK", file=stdout, flush=True)
    return 0
