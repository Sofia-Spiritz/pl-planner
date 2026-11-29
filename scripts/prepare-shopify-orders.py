#!/usr/bin/env python3
"""Validate a Shopify Analytics export and prepare private, replayable SQL import batches."""
import csv
import hashlib
import json
import os
import sys
from collections import defaultdict
from datetime import date
from decimal import Decimal
from pathlib import Path

FIELDS = ("net_items_sold", "gross_sales", "discounts", "sales_reversals",
          "net_sales", "taxes", "shipping_charges", "total_sales")
MARKETS = {"United Kingdom": "UK", "United States": "US", "Australia": "AU"}


def measures(row, missing_is_zero=False):
    values = []
    for i, field in enumerate(FIELDS):
        raw = row.get(field)
        if raw is None or raw == "":
            if not missing_is_zero:
                raise ValueError(f"Missing {field}")
            raw = "0"
        value = Decimal(str(raw)) * (1 if i == 0 else 100)
        if not value.is_finite() or value != value.to_integral_value():
            raise ValueError(f"Invalid precision for {field}")
        values.append(int(value))
    return values


def load_orders(source, controls):
    if controls["currency"] != "GBP":
        raise ValueError("Expected Shopify amounts in GBP")
    dates = {}
    for control in controls["by_day"]:
        day = date.fromisoformat(control["day"])
        dates[day.isoformat()] = day.isoformat()
        dates[f"{day:%a %b} {day.day}"] = day.isoformat()
    totals = defaultdict(lambda: [0] * len(FIELDS))
    rows = []
    keys = set()
    with source.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        required = {*FIELDS, "day", "order_name", "shipping_country", "sku", "line_type"}
        if not required.issubset(reader.fieldnames or ()):
            raise ValueError("Unexpected Shopify CSV headers")
        for index, row in enumerate(reader, start=1):
            day = dates[row["day"].strip()]
            order = row["order_name"].strip()
            country = row["shipping_country"].strip()
            sku = row["sku"].strip().upper() or "(unmapped)"
            line_type = row["line_type"].strip().lower()
            key = day, order, country, sku, line_type
            if key in keys or not order or not line_type:
                raise ValueError(f"Duplicate or incomplete source row {index}")
            keys.add(key)
            amounts = measures(row, missing_is_zero=True)
            for bucket in ("all", day, f"type:{line_type}"):
                for i, value in enumerate(amounts):
                    totals[bucket][i] += value
            rows.append([index, day, order, MARKETS.get(country, country or "Unknown"), sku, line_type, *amounts])
    controls_to_check = {"all": controls["week_total"]}
    controls_to_check.update({row["day"]: row for row in controls["by_day"]})
    for key, control in controls_to_check.items():
        if totals[key] != measures(control):
            raise ValueError(f"Shopify controls do not match for {key}")
    product = next(row for row in controls["by_line_type"] if row["line_type"] == "Product")
    if totals["type:product"][0] != int(product["net_items_sold"]) or totals["type:product"][4] != int(Decimal(str(product["net_sales"])) * 100):
        raise ValueError("Shopify product controls do not match")
    return rows, totals["all"]


def main(args):
    source, controls_path, output = map(Path, args)
    controls = json.loads(controls_path.read_text())
    rows, totals = load_orders(source, controls)
    batch = hashlib.sha256(source.read_bytes()).hexdigest()
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    chunk_size = 8000
    chunks = []
    for start in range(0, len(rows), chunk_size):
        name = f"lines-{start // chunk_size:03}.private.json"
        (output / name).write_text(json.dumps(rows[start:start + chunk_size], separators=(",", ":")), encoding="utf-8")
        chunks.append(name)
    info = {"id": batch, "from": min(row[1] for row in rows), "through": max(row[1] for row in rows),
            "row_count": len(rows), "totals": totals, "chunks": chunks}
    (output / "manifest.private.json").write_text(json.dumps(info), encoding="utf-8")
    print(f"Validated {len(rows)} Shopify rows across {len(controls['by_day'])} days. Prepared {len(chunks)} private chunks.")


if __name__ == "__main__":
    os.umask(0o077)
    if len(sys.argv) != 4:
        raise SystemExit("Usage: prepare-shopify-orders.py SHOPIFY_CSV CONTROLS_JSON PRIVATE_OUTPUT_DIR")
    main(sys.argv[1:])
