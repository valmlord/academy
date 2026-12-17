"""Manual run: start server.py, send three requests, show everything it printed, close stdin.

Usage: python3 try_server.py
This is not the check: the check sends many more messages, including the error cases.
"""

from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import threading
from pathlib import Path
from typing import IO

HERE = Path(__file__).resolve().parent
ANSWER_WAIT_SEC = 5
EXIT_WAIT_SEC = 3
META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
    "io.modelcontextprotocol/clientInfo": {"name": "try_server", "version": "1.0"},
}
REQUESTS = [
    {"jsonrpc": "2.0", "id": 1, "method": "server/discover", "params": {"_meta": META}},
    {"jsonrpc": "2.0", "id": "list-1", "method": "tools/list", "params": {"_meta": META}},
    {"jsonrpc": "2.0", "id": 3, "method": "tools/call",
     "params": {"_meta": META, "name": "get_stock", "arguments": {"sku": "KTL-2041"}}},
]


def pump(stream: IO[bytes], lines: queue.Queue[bytes | None]) -> None:
    for line in iter(stream.readline, b""):
        lines.put(line)
    lines.put(None)


def show(line: bytes) -> None:
    text = line.decode("utf-8", errors="replace").rstrip("\n")
    try:
        json.loads(text)
        note = ""
    except ValueError:
        note = "    <- не JSON"
    print(f"stdout: {text}{note}")


def main() -> int:
    env = dict(os.environ, STOCK_FILE=str(HERE / "sample_stock.json"))
    server = subprocess.Popen([sys.executable, "server.py"], cwd=HERE, env=env,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert server.stdin is not None and server.stdout is not None and server.stderr is not None
    lines: queue.Queue[bytes | None] = queue.Queue()
    threading.Thread(target=pump, args=(server.stdout, lines), daemon=True).start()
    stderr_text: list[bytes] = []
    stderr_reader = threading.Thread(target=lambda: stderr_text.append(server.stderr.read()), daemon=True)
    stderr_reader.start()

    for request in REQUESTS:
        print(f"\n>>> {json.dumps(request)}")
        try:
            server.stdin.write((json.dumps(request) + "\n").encode("utf-8"))
            server.stdin.flush()
        except BrokenPipeError:
            print("сервер уже завершился, запрос не отправлен")
            break
        try:
            line = lines.get(timeout=ANSWER_WAIT_SEC)
        except queue.Empty:
            print(f"нет ни одной строки за {ANSWER_WAIT_SEC} с")
            continue
        if line is None:
            print("stdout закрыт: процесс сервера завершился")
            break
        show(line)

    try:
        server.stdin.close()
    except BrokenPipeError:
        pass
    try:
        server.wait(timeout=EXIT_WAIT_SEC)
        print(f"\nstdin закрыт, сервер завершился за {EXIT_WAIT_SEC} с (код {server.returncode}).")
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()
        print(f"\nstdin закрыт, но сервер не завершился за {EXIT_WAIT_SEC} с: остановлен принудительно.")
    while True:
        try:
            line = lines.get(timeout=1)
        except queue.Empty:
            break
        if line is None:
            break
        show(line)
    stderr_reader.join(timeout=1)
    print("\nstderr:")
    print(b"".join(stderr_text).decode("utf-8", errors="replace") or "(пусто)")
    print("Это не проверка: она проверяет больше.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
