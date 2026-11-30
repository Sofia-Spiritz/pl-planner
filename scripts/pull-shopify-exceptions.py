#!/usr/bin/env python3
"""Read Shopify order details for exceptions from the independent engine comparison."""
import argparse
import json
import os
import re
import time
from collections import Counter
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

QUERY = """
query ReconciliationOrder($search: String!) {
  orders(first: 2, query: $search) {
    pageInfo { hasNextPage }
    nodes {
      id name createdAt processedAt cancelledAt updatedAt
      displayFinancialStatus displayFulfillmentStatus test
      originalTotalPriceSet { ...ShopMoney }
      currentTotalPriceSet { ...ShopMoney }
      currentTotalTaxSet { ...ShopMoney }
      currentShippingPriceSet { ...ShopMoney }
      lineItems(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          id sku quantity currentQuantity isGiftCard
          variant { id }
          lineItemGroup { id variantSku }
          originalUnitPriceSet { ...ShopMoney }
          discountAllocations { allocatedAmountSet { ...ShopMoney } }
          taxLines { priceSet { ...ShopMoney } }
        }
      }
      refunds {
        id createdAt processedAt
        totalRefundedSet { ...ShopMoney }
        refundLineItems(first: 50) {
          pageInfo { hasNextPage }
          nodes {
            lineItem { id sku }
            quantity restockType subtotalSet { ...ShopMoney } totalTaxSet { ...ShopMoney }
          }
        }
        transactions(first: 20) {
          pageInfo { hasNextPage }
          nodes { id kind status gateway processedAt amountSet { ...ShopMoney } }
        }
      }
      fulfillments {
        id createdAt status location { id name }
        fulfillmentLineItems(first: 50) {
          pageInfo { hasNextPage }
          nodes { lineItem { id sku } quantity }
        }
      }
    }
  }
}
fragment ShopMoney on MoneyBag {
  shopMoney { amount currencyCode }
  presentmentMoney { amount currencyCode }
}
"""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def cohort(report):
    period = [date.fromisoformat(value) for value in report["summary"]["period"]]
    if len(period) != 2 or period[0] > period[1]:
        raise ValueError("Invalid reconciliation period")
    groups = {ref: "shopify_only" for ref in report["shopify_only_refs"]}
    for ref, row in report["matched_order_exceptions"].items():
        if "total" in row["delta_pence"]:
            if ref in groups:
                raise ValueError("An order is in both reconciliation populations")
            groups[ref] = "order_total_difference"
    if any(not re.fullmatch(r"[#A-Za-z0-9_-]+", ref) for ref in groups):
        raise ValueError("Unexpected Shopify order reference format")
    return period, groups


def read_order(open_url, endpoint, token, ref):
    request = Request(endpoint, data=json.dumps({"query": QUERY, "variables": {"search": f'name:"{ref}"'}}).encode(),
                      headers={"Content-Type": "application/json", "X-Shopify-Access-Token": token})
    for attempt in range(5):
        try:
            with open_url(request, timeout=30) as response:
                result = json.load(response)
        except HTTPError as error:
            if error.code not in (429, 502, 503, 504) or attempt == 4:
                raise RuntimeError(f"Shopify request failed with HTTP {error.code}") from None
            time.sleep(2 ** attempt)
            continue
        if errors := result.get("errors"):
            codes = {error.get("extensions", {}).get("code") for error in errors}
            if codes == {"THROTTLED"} and attempt < 4:
                time.sleep(2 ** attempt)
                continue
            raise RuntimeError(f"Shopify returned GraphQL errors ({', '.join(sorted(str(code) for code in codes))})")
        matches = result["data"]["orders"]
        return match_order(matches, ref)
    raise RuntimeError("Shopify retry limit reached")


def match_order(matches, ref):
    orders = [order for order in matches["nodes"] if order["name"] == ref]
    if matches["pageInfo"]["hasNextPage"] or len(orders) > 1:
        raise ValueError("Shopify returned an ambiguous order reference")
    return orders[0] if orders else None


def validate_complete(record):
    if isinstance(record, dict):
        if record.get("pageInfo", {}).get("hasNextPage") is True:
            raise ValueError("Shopify returned a partial order; paginate its nested rows before using it")
        for child in record.values():
            validate_complete(child)
    elif isinstance(record, list):
        for child in record:
            validate_complete(child)


def shop_amount(money):
    value = money["shopMoney"]
    if value["currencyCode"] != "GBP":
        raise ValueError("Expected GBP shop money for this comparison")
    return Decimal(value["amount"])


def summarize(period, entries):
    start, end = period
    counts = Counter()
    cash_refunds = Counter()
    for entry in entries:
        order = entry["order"]
        if order is None:
            counts["not_found"] += 1
            continue
        validate_complete(order)
        counts["found"] += 1
        counts["cancelled"] += int(bool(order["cancelledAt"]))
        counts["test_orders"] += int(order["test"])
        counts["current_total_zero"] += int(shop_amount(order["currentTotalPriceSet"]) == 0)
        counts["total_changed_since_creation"] += int(
            shop_amount(order["originalTotalPriceSet"]) != shop_amount(order["currentTotalPriceSet"]))
        for refund in order["refunds"]:
            for tx in refund["transactions"]["nodes"]:
                if tx["kind"] != "REFUND" or tx["status"] != "SUCCESS":
                    continue
                if tx["processedAt"] is None:
                    counts["refund_transactions_without_processed_at"] += 1
                    continue
                day = datetime.fromisoformat(tx["processedAt"].replace("Z", "+00:00")).astimezone(timezone.utc).date()
                window = "before" if day < start else "after" if day > end else "within"
                cash_refunds[window] += shop_amount(tx["amountSet"])
    return {"counts": dict(counts), "cash_refunds_gbp_by_utc_processing_date":
            {window: str(cash_refunds[window]) for window in ("before", "within", "after")}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reconciliation_report", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    period, groups = cohort(json.loads(args.reconciliation_report.read_text()))
    print(json.dumps({"period": [str(day) for day in period], "cohort": dict(Counter(groups.values()))}))
    if args.output is None:
        return
    if args.output.exists():
        parser.error("Choose a new private output path")
    shop = os.getenv("SHOPIFY_RECON_SHOP", "")
    token = os.getenv("SHOPIFY_RECON_ACCESS_TOKEN")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*\.myshopify\.com", shop) or not token:
        parser.error("Set SHOPIFY_RECON_SHOP and SHOPIFY_RECON_ACCESS_TOKEN for an authorized read-only store app")
    endpoint = f"https://{shop}/admin/api/2026-10/graphql.json"
    opener = build_opener(NoRedirect)
    entries = [{"reason": reason, "reference": ref, "order": read_order(opener.open, endpoint, token, ref)}
               for ref, reason in sorted(groups.items())]
    summary = summarize(period, entries)
    os.umask(0o077)
    with args.output.open("x", encoding="utf-8") as target:
        json.dump({"summary": summary, "details": entries}, target, indent=2)
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
