#!/usr/bin/env python3
"""Validate and bucket a GBP Reportslayer All campaigns export for one SKU P&L period."""
import argparse
import csv
import json
import os
import re
from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path


def classify(name):
    markets = {
        market for market, pattern in {
            "UK": r"\b(?:uk|united kingdom)\b",
            "US": r"\b(?:us|usa|united states)\b",
            "AU": r"\b(?:au|aus|australia)\b",
        }.items() if re.search(pattern, name, re.I)
    }
    market = next(iter(markets)) if len(markets) == 1 else None
    if re.search(r"\b(?:black[\s_-]*friday|bfcm|trybe)\b", name, re.I):
        return market, "shared"
    categories = [
        category for category, pattern in {
            "bags": r"\b(?:alba|lyla|elara|bags?)\b",
            "cases": r"\bglass(?:es)?\b",
            "card-holders": r"\bcard[\s_-]*holders?\b",
        }.items() if re.search(pattern, name, re.I)
    ]
    return market, categories[0] if market and len(categories) == 1 else "unclassified"


def map_export(source, control):
    buckets = defaultdict(Decimal)
    seen = set()
    total = Decimal(0)
    reader = csv.DictReader(source)
    if not {"Channel", "Campaign", "Ad spend"}.issubset(reader.fieldnames or ()):
        raise ValueError("Expected a Reportslayer All campaigns export")
    for row in reader:
        channel, name = (row[field].strip() for field in ("Channel", "Campaign"))
        key = channel.casefold(), name.casefold()
        if not all(key) or key in seen:
            raise ValueError("Blank or duplicate channel and campaign combination")
        spend = Decimal(row["Ad spend"])
        if not spend.is_finite():
            raise ValueError("Invalid campaign spend")
        seen.add(key)
        buckets[classify(name)] += spend
        total += spend
    if not seen or total.quantize(Decimal(1), rounding=ROUND_HALF_UP) != control:
        raise ValueError("Campaign spend does not match the report's rounded GBP control total")
    return {
        "campaigns": len(seen),
        "total": float(total),
        "rows": [
            {"market": market, "bucket": bucket, "spend": float(spend)}
            for (market, bucket), spend in sorted(buckets.items(), key=lambda item: (item[0][0] or "", item[0][1]))
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("start", type=date.fromisoformat)
    parser.add_argument("end", type=date.fromisoformat)
    parser.add_argument("rounded_total_gbp", type=Decimal)
    parser.add_argument("private_output", type=Path)
    args = parser.parse_args()
    if args.start > args.end:
        parser.error("Start date is after end date")
    with args.csv.open(encoding="utf-8-sig", newline="") as source:
        mapped = map_export(source, args.rounded_total_gbp)
    mapped.update({"from": str(args.start), "to": str(args.end), "source": "Reportslayer · Paid ads overview"})
    os.umask(0o077)
    with args.private_output.open("x", encoding="utf-8") as output:
        json.dump(mapped, output, indent=2)
    print(f"{mapped['campaigns']} campaign rows reconciled to £{mapped['total']:,.2f}.")


if __name__ == "__main__":
    main()
