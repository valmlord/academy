"""A stdio MCP server (revision 2026-07-28) with one tool, get_stock.

The read loop below is complete: it reads one JSON-RPC message per line from stdin, passes it to
handle_message and writes the returned message as one line to stdout. Your work is handle_message.
"""

from __future__ import annotations

import json
import os
import sys
from typing import Any

import stock

PROTOCOL_VERSION = "2026-07-28"
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
UNSUPPORTED_PROTOCOL_VERSION = -32022


def log(*parts: object) -> None:
    """Write a diagnostic line to stderr: the client never reads it as a protocol message."""
    print(*parts, file=sys.stderr, flush=True)


def send(message: dict[str, Any]) -> None:
    """Write one message as one line to stdout and flush it, so the client sees it at once."""
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def handle_message(message: dict[str, Any], items: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    """Answer one incoming JSON-RPC message.

    `message` is the parsed line. `items` is what stock.load_stock returned: the records of
    STOCK_FILE keyed by SKU. Return the response to send, or None to send nothing (a message without
    an "id" key is a notification and never gets a response). Every response is
    {"jsonrpc": "2.0", "id": <the request's id, same type and value>} plus exactly one of
    "result" (an object) or "error" ({"code": <int>, "message": <non-empty str>, "data"?: ...}).
    The requirements R1-R12 are in task.md.
    """
    raise NotImplementedError("handle_message is not written yet")


def main() -> None:
    items = stock.load_stock(os.environ["STOCK_FILE"])
    for line in sys.stdin:
        if not line.strip():
            continue
        message = json.loads(line)
        response = handle_message(message, items)
        if response is not None:
            send(response)
    # The loop ends when stdin is closed (EOF): returning here lets the process exit.


if __name__ == "__main__":
    main()
