"""Load the stock file that the warehouse system exports."""

from __future__ import annotations

import json
import sys
from typing import Any


def load_stock(path: str) -> dict[str, dict[str, Any]]:
    """Return every record of the file, keyed by its "sku", with all of its fields."""
    with open(path, encoding="utf-8") as stock_file:
        records = json.load(stock_file)
    items = {record["sku"]: record for record in records}
    # stdout carries only MCP messages on the stdio transport, so diagnostics go to stderr.
    print(f"stock: loaded {len(items)} items from {path}", file=sys.stderr)
    return items
