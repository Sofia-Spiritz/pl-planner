#!/usr/bin/env python3
"""Check a normalized engine order export against the matching Shopify sales period."""
import csv
import json
import os
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

AMOUNTS = ("net_sales_pence", "tax_pence", "shipping_pence", "total_sales_pence")
COSTS = ("product_cost_pence", "postage_pence", "pick_pack_pence", "payment_fees_pence", "duties_pence")
REQUIRED = ("order_ref", "period_from", "period_through", "currency", *AMOUNTS, *COSTS)
# Positions in the validated Shopify batch row.
SHOPIFY_FIELDS = dict(zip(AMOUNTS, (10, 11, 12, 13)))


def integer(value):
    return int(value) if value and value.strip() else None


def compare(ledger_path, engine_path):
    ledger = json.loads((ledger_path / "manifest.private.json").read_text())
    start = date.fromisoformat(ledger["from"])
    end = date.fromisoformat(ledger["through"])
    totals = defaultdict(Counter)
    for name in ledger["chunks"]:
        for values in json.loads((ledger_path / name).read_text()):
            order = values[2]
            for field, index in SHOPIFY_FIELDS.items():
                totals[order][field] += values[index]

    engine = {}
    with engine_path.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        if not set(REQUIRED).issubset(reader.fieldnames or ()):
            raise ValueError("Engine export does not match the required headers")
        for index, row in enumerate(reader, 2):
            order = row["order_ref"].strip()
            if not order or order in engine:
                raise ValueError(f"Missing or duplicate order on CSV row {index}")
            if row["currency"].strip().upper() != "GBP":
                raise ValueError(f"Expected GBP on CSV row {index}")
            if date.fromisoformat(row["period_from"]) != start or date.fromisoformat(row["period_through"]) != end:
                raise ValueError(f"Reporting period does not match Shopify on CSV row {index}")
            engine[order] = {field: integer(row[field]) for field in (*AMOUNTS, *COSTS)}

    if not engine:
        raise ValueError("Engine export contains no rows")
    shared = sorted(totals.keys() & engine.keys())
    differences = {}
    for order in shared:
        values = {}
        for field in AMOUNTS:
            engine_value = engine[order][field]
            shopify_value = totals[order][field]
            if engine_value is None or engine_value != shopify_value:
                values[field] = {"shopify": shopify_value, "engine": engine_value,
                                 "delta": None if engine_value is None else engine_value - shopify_value}
        if values:
            differences[order] = values
    return {
        "from": str(start), "through": str(end), "match_key": "Shopify order reference",
        "shopify_orders": len(totals), "engine_orders": len(engine), "matched_orders": len(shared),
        "shopify_only": sorted(totals.keys() - engine.keys()), "engine_only": sorted(engine.keys() - totals.keys()),
        "amount_differences": differences,
        "missing_cost_by_field": {field: sum(row[field] is None for row in engine.values()) for field in COSTS},
    }


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("Usage: check-engine-export.py PRIVATE_SHOPIFY_BATCH ENGINE_CSV PRIVATE_REPORT_JSON")
    os.umask(0o077)
    ledger, engine, output = map(Path, sys.argv[1:])
    report = compare(ledger, engine)
    temporary = output.with_name(output.name + f".{os.getpid()}.tmp")
    with temporary.open("x", encoding="utf-8") as destination:
        json.dump(report, destination, indent=2)
    temporary.replace(output)
    print(f"{report['matched_orders']} matched orders. {len(report['amount_differences'])} matched orders with sales differences or missing measures.")
