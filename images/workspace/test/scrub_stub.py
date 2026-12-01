"""Messages API stand-in for smoke.sh's SCRUB rows (#169), served on the workspace container's loopback."""
from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Dict, List, Tuple

STUB_ADDRESS = ("127.0.0.1", 18169)
READY_FILE = "/tmp/scrub-stub.ready"
PROBE_CALL: Dict[str, object] = {"command": "sh /tmp/scrub-probe.sh tool", "description": "smoke probe"}


def holds_tool_result(messages: object) -> bool:
    if not isinstance(messages, list):
        return False
    for message in messages:
        content = message.get("content") if isinstance(message, dict) else None
        if isinstance(content, list) and any(
            isinstance(block, dict) and block.get("type") == "tool_result" for block in content
        ):
            return True
    return False


def offers_bash(tools: object) -> bool:
    return isinstance(tools, list) and any(isinstance(tool, dict) and tool.get("name") == "Bash" for tool in tools)


def event(name: str, payload: Dict[str, object]) -> str:
    return "event: %s\ndata: %s\n\n" % (name, json.dumps({"type": name, **payload}))


def event_stream(model: str, use_probe: bool) -> bytes:
    start: Dict[str, object]
    delta: Dict[str, object]
    if use_probe:
        start = {"type": "tool_use", "id": "toolu_scrub", "name": "Bash", "input": {}}
        delta = {"type": "input_json_delta", "partial_json": json.dumps(PROBE_CALL)}
        stop_reason = "tool_use"
    else:
        start = {"type": "text", "text": ""}
        delta = {"type": "text_delta", "text": "stub done"}
        stop_reason = "end_turn"
    usage = {"input_tokens": 1, "output_tokens": 1}
    message: Dict[str, object] = {"id": "msg_scrub", "type": "message", "role": "assistant", "model": model,
                                  "content": [], "stop_reason": None, "stop_sequence": None, "usage": usage}
    events: List[Tuple[str, Dict[str, object]]] = [
        ("message_start", {"message": message}),
        ("content_block_start", {"index": 0, "content_block": start}),
        ("content_block_delta", {"index": 0, "delta": delta}),
        ("content_block_stop", {"index": 0}),
        ("message_delta", {"delta": {"stop_reason": stop_reason, "stop_sequence": None},
                           "usage": {"output_tokens": 1}}),
        ("message_stop", {}),
    ]
    return "".join(event(name, payload) for name, payload in events).encode()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: object) -> None:
        pass

    def do_POST(self) -> None:
        try:
            length = max(int(self.headers.get("content-length", "0")), 0)
        except ValueError:
            length = 0
        try:
            request: object = json.loads(self.rfile.read(length))
        except ValueError:
            request = None
        if not isinstance(request, dict):
            request = {}
        model = request.get("model")
        use_probe = offers_bash(request.get("tools")) and not holds_tool_result(request.get("messages"))
        data = event_stream(model if isinstance(model, str) else "stub-model", use_probe)
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main() -> None:
    server = ThreadingHTTPServer(STUB_ADDRESS, Handler)
    # smoke.sh's SCRUB-ready row waits for this file; the socket is bound by now.
    with open(READY_FILE, "w"):
        pass
    server.serve_forever()


if __name__ == "__main__":
    main()
