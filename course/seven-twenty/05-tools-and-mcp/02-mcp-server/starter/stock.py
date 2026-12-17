"""Load the stock file that the warehouse system exports."""

from __future__ import annotations

import json
from typing import Any


def load_stock(path: str) -> dict[str, dict[str, Any]]:
    """Return every record of the file, keyed by its "sku", with all of its fields."""
    with open(path, encoding="utf-8") as stock_file:
        records = json.load(stock_file)
    items = {record["sku"]: record for record in records}
    print(f"stock: loaded {len(items)} items from {path}")
    return items
