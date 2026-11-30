# P&L Planner

Order-by-order profit and loss in one place: revenue after tax, COGS, pick & pack, shipping and payment fees per order, then marketing and OPEX down to net profit. Viewed by day, week or month, and by market, 3PL and product collection, with every cost shown as a share of net revenue.

**Live planner.** Signed-in dashboard users see client data. The public demo uses invented figures and labels them as sample data.

## What is in this folder

| File | What it is |
|---|---|
| `web/` | The dashboard's source (React, shadcn/ui, Evil Charts). Change it here, then run `node scripts/build-web.mjs` |
| `index.html`, `assets/` | The built dashboard that GitHub Pages serves. Made by the build, not edited by hand |
| `classic/` | The earlier plain-HTML dashboard, kept at `/pl-planner/classic/`. Its `config.js` holds the address and public key of the Sofia & Spiritz Supabase project (the public key is safe to share; the secret key never goes in this folder) |
| `scripts/build-sku-pl.mjs` | Works out an estimated profit per SKU and market for a period, from private files kept outside this folder, and writes a private seed file. Revenue is actual; costs are estimates |
| `next/` | A redirect only. It was the preview address of the React dashboard before it became the main one |
| `supabase/migrations/` | Database changes, in order. The first one creates the tables, the security rules and the reporting function |
| `supabase/seeds/01_sample_data.sql` | Fills the tables with about 180 days of invented orders |
| `supabase/seeds/00_private_users.sql` | The emails allowed to see the data. Kept on the PC only, never committed |
| `sql/003_clear_sample_data.sql` | Removes the invented rows before real data goes in |

## Seeing it

Open https://sofia-spiritz.github.io/pl-planner/ (hosted on GitHub Pages from the `main` branch) and choose **Open the demo with sample data**. The demo makes its numbers in the browser and reads nothing from the database.

## Connecting the database (one-off)

The tables and sample data are applied from this folder with the Supabase command-line tool, signed in to the **Sofia & Spiritz** account:

    npx supabase db push --remote --include-seed

In the Supabase dashboard, for each person who should see the data:

1. Authentication > Users > Add user: create their sign-in.
2. Add the same email to `supabase/seeds/00_private_users.sql` and run the command above again.
3. Authentication > Sign In / Providers: turn off "Allow new users to sign up".

Then sign in on the page with that email and password. Only signed-in users on the allowed list can read the data, and nobody can change data from the web page.

## Live Google Sheets (receiving side)

The database can pull Google Sheet tabs into itself every 15 minutes:

- `sheet_sources` lists the tabs to read; `sheet_rows` holds a copy of each tab's rows; `sheet_sync_log` records every run.
- The `sync-sheets` function (in `supabase/functions/`) does the reading, through a read-only Google service account. Each sheet must be shared as Viewer with that account's email.
- The service account key is stored as the Supabase secret `GOOGLE_SERVICE_ACCOUNT`. It is never kept in this repo.
- The dashboard's Data notes tab shows each sheet and when it last synced.

Not done yet: the Google service account itself, listing the real sheets, and the rules that turn raw sheet rows into dashboard numbers.

## How the numbers are defined

- **Revenue**: sales after discounts and refunds, tax still included.
- **Net revenue**: revenue minus the tax for the ship-to market. All percentages are a share of net revenue.
- **Gross profit**: net revenue minus COGS, pick & pack, shipping and payment fees.
- **Contribution**: gross profit minus marketing.
- **Net profit**: contribution minus OPEX (monthly, shared evenly across the days of the month).
- Each cost on each order line is marked **actual** (invoice or payout) or **estimate** (rate card or model).

## Not built yet

- Imports of real orders, 3PL invoices, payouts, ad spend and OPEX.
- The FIFO engine for landed cost per unit (COGS is currently a stored figure per order line).
- Reconciliation against payouts and the bank; the bridge to Lifetimely and Profitably.
- Export to PowerPoint or a spreadsheet.


## Refreshing profit evidence

The live Profit evidence page reads the private `planner_evidence` snapshot through the existing dashboard allowlist. The demo never requests this snapshot. Client data stays outside the source tree and the published web assets.

Run `node scripts/build-profit-evidence.mjs SOURCES ORDERS_CSV CONTROL FIFO OUTPUT` to validate and rebuild the snapshot. The source JSON contains the capture date (`asOf`), last complete Shopify day (`shopifyThrough`), Daily Funnel coverage (`dailyThrough`), Shopify Analytics month/SKU rows (`shopifyMonthlySku` as display month, SKU, net units, GBP net sales), and independent monthly control rows (`shopifyMonthControls` as ISO month start, net units, GBP net sales). It also contains the Drive Product Master (`master`), dated Shopify Flow rows (`datedSales`), Daily Funnel monthly market rows (`trading`), accounting adjustments (`adjustments`), and Reportslayer plain-text messages with ID, subject, received timestamp, and body (`mails`). The weekly order-line CSV and Shopify independent controls use the fields named in the script.

The build requires matching monthly totals and matching daily, weekly, and product controls for the order-line test window. Refresh using a full snapshot upsert, keyed by `snapshot = 'profit'` with a non-decreasing `as_of`. Keep publication separate from source collection so a partial or failed refresh does not replace a previously validated snapshot.

Reportslayer emails are date-window snapshots. Duplicate deliveries of the same report and window keep the newest copy. Overlapping windows are never summed. Shopify product sales, estimated weekly contribution, Drive accounting adjustments, and FIFO costs retain their separate definitions. Keep missing costs and campaign mappings visible until matched evidence arrives.

### Shopify order drill-down and engine comparison

Run `python3 scripts/prepare-shopify-orders.py SHOPIFY_CSV CONTROLS_JSON PRIVATE_OUTPUT_DIR` for a Shopify Analytics sales export grouped by transaction day, order reference, destination, SKU and line type. This requires GBP measures and independent day, week and product controls. It rejects duplicate groups and publishes a manifest and numbered private import chunks. Load the chunks in a staged `planner_shopify_batches` batch keyed by the source checksum. Before switching the published batch, verify the row count, dates and monetary controls in Supabase. Only the published batch is readable through the planner's allowlist. Treat order references and sales lines as client data and keep them out of the repository.

When the engine export arrives, normalize it to one GBP row per Shopify order reference for the same reporting period. Use `order_ref`, `period_from`, `period_through`, `currency`, `net_sales_pence`, `tax_pence`, `shipping_pence`, `total_sales_pence`, `product_cost_pence`, `postage_pence`, `pick_pack_pence`, `payment_fees_pence`, and `duties_pence`. Confirm the reporting cutoff, tax and refund basis, and whether the export uses Shopify transaction dates or original order dates before interpreting variances. Keep absent amounts blank. A zero means the export reported zero.

Run `python3 scripts/check-engine-export.py PRIVATE_SHOPIFY_BATCH ENGINE_CSV PRIVATE_REPORT_JSON` to detect missing or duplicate order references, compare Shopify sales measures for shared orders and count missing engine costs. An engine order total must use the same period and sales measures to qualify for comparison. Keep source flags for actual versus estimated costs in the original export. Add allocation and campaign mapping only after confirming their definitions.

For the Excel reconciliation workflow, `python3 scripts/pull-shopify-exceptions.py PRIVATE_RECONCILIATION_JSON` reports the size of the Shopify-only and order-total exception groups. To pull the source details with an authorized read-only Shopify Admin API app, set `SHOPIFY_RECON_SHOP` to its `.myshopify.com` domain and provide `SHOPIFY_RECON_ACCESS_TOKEN` through your local secret store. Run the same command with `--output PRIVATE_SHOPIFY_DETAIL_JSON`. The pull validates exact references, includes order status, original/current totals, line discounts, refunds and fulfilment, and keeps its output local. Review missing references and refund cutoff differences before updating the planner. Orders outside Shopify's standard access window require older-order access. Gateway fees and FIFO costs are separate inputs.

### Campaign spend on SKU profit

In Reportslayer's Paid ads overview, set the exact SKU P&L period and export **All campaigns**. Run `python3 scripts/map-campaign-spend.py EXPORT_CSV FROM THROUGH ROUNDED_GBP_TOTAL PRIVATE_JSON` with the displayed GBP control total. The script checks the total and groups spend by named market and category, retaining shared and unclassified spend.

Store the validated aggregate JSON at `sku_pl_meta.notes.campaign_spend` for the matching period in private Supabase. The existing allowlisted SKU P&L endpoint serves the aggregates. Keep campaign exports and financial data outside the repository. The page deducts mapped spend at market/category level and shows SKU contribution before ads.
