"""A stdio MCP server (revision 2026-07-28) with one tool, get_stock. Reference solution."""

from __future__ import annotations

import json
import os
import re
import sys
from typing import Any

import stock

PROTOCOL_VERSION = "2026-07-28"
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
UNSUPPORTED_PROTOCOL_VERSION = -32022

META_VERSION = "io.modelcontextprotocol/protocolVersion"
META_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities"
# The tool list never changes while the process runs, so clients may keep it for an hour.
CACHE_TTL_MS = 3_600_000
SKU_PATTERN = "^[A-Z]{3}-[0-9]{4}$"
SKU_FORMAT_HINT = "Pass sku as a string of three capital letters, a hyphen and four digits, for example ABC-1234."

GET_STOCK_TOOL = {
    "name": "get_stock",
    "description": (
        "Look up how many units of one product are in the warehouse and where they are stored. "
        "Use it when the user asks about stock, availability or the shelf location of a product. "
        "The only argument is sku, the product code: three capital letters, a hyphen and four digits, "
        "for example KTL-2041. If the user has not given a product code, ask for it instead of guessing "
        "one from the product name."
    ),
    "inputSchema": {
        "type": "object",
        "properties": {"sku": {"type": "string", "pattern": SKU_PATTERN}},
        "required": ["sku"],
        "additionalProperties": False,
    },
}
KNOWN_METHODS = ("server/discover", "tools/list", "tools/call")


def log(*parts: object) -> None:
    """Write a diagnostic line to stderr: the client never reads it as a protocol message."""
    print(*parts, file=sys.stderr, flush=True)


def send(message: dict[str, Any]) -> None:
    """Write one message as one line to stdout and flush it, so the client sees it at once."""
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def result(request_id: Any, body: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": request_id, "result": {"resultType": "complete", **body}}


def error(request_id: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    body: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        body["data"] = data
    return {"jsonrpc": "2.0", "id": request_id, "error": body}


def text_result(request_id: Any, text: str, is_error: bool) -> dict[str, Any]:
    return result(request_id, {"content": [{"type": "text", "text": text}], "isError": is_error})


def meta_error(request_id: Any, params: Any) -> dict[str, Any] | None:
    """The error for a request whose _meta is missing a required field or names another version."""
    meta = params.get("_meta") if isinstance(params, dict) else None
    if not isinstance(meta, dict) or META_VERSION not in meta or META_CAPABILITIES not in meta:
        return error(request_id, INVALID_PARAMS,
                     f"params._meta must carry {META_VERSION} and {META_CAPABILITIES}")
    requested = meta[META_VERSION]
    if requested != PROTOCOL_VERSION:
        return error(request_id, UNSUPPORTED_PROTOCOL_VERSION, "Unsupported protocol version",
                     {"supported": [PROTOCOL_VERSION], "requested": requested})
    return None


def call_get_stock(request_id: Any, arguments: Any, items: dict[str, dict[str, Any]]) -> dict[str, Any]:
    sku = arguments.get("sku") if isinstance(arguments, dict) else None
    if not isinstance(sku, str) or not re.fullmatch(SKU_PATTERN, sku):
        return text_result(request_id, f"Invalid sku {sku!r}. {SKU_FORMAT_HINT}", is_error=True)
    record = items.get(sku)
    if record is None:
        return text_result(request_id, f"No product with sku {sku} in the warehouse. "
                                       "Check the code with the user.", is_error=True)
    shaped = {"sku": sku, "quantity": record["quantity"], "location": record["location"]}
    return text_result(request_id, json.dumps(shaped), is_error=False)


def handle_message(message: dict[str, Any], items: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    """Answer one incoming JSON-RPC message; None for a notification (no "id" key)."""
    if "id" not in message:
        return None
    request_id = message["id"]
    method = message.get("method")
    params = message.get("params")
    if method == "initialize":
        return error(request_id, METHOD_NOT_FOUND,
                     f"This server speaks MCP {PROTOCOL_VERSION} only; initialize is not supported",
                     {"supported": [PROTOCOL_VERSION]})
    if method not in KNOWN_METHODS:
        return error(request_id, METHOD_NOT_FOUND, f"Method not found: {method}")
    rejected = meta_error(request_id, params)
    if rejected is not None:
        return rejected
    if method == "server/discover":
        return result(request_id, {
            "supportedVersions": [PROTOCOL_VERSION],
            "capabilities": {"tools": {}},
            "_meta": {"io.modelcontextprotocol/serverInfo": {"name": "stock-server", "version": "1.0.0"}},
            "ttlMs": CACHE_TTL_MS,
            "cacheScope": "public",
        })
    if method == "tools/list":
        return result(request_id, {"tools": [GET_STOCK_TOOL], "ttlMs": CACHE_TTL_MS, "cacheScope": "public"})
    name = params.get("name")
    if not isinstance(name, str):
        return error(request_id, INVALID_PARAMS, "tools/call needs params.name")
    if name != GET_STOCK_TOOL["name"]:
        return error(request_id, INVALID_PARAMS, f"Unknown tool: {name}")
    return call_get_stock(request_id, params.get("arguments"), items)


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
