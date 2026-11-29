import assert from 'node:assert/strict'
import test from 'node:test'
import { buildEvidence } from './build-profit-evidence.mjs'

const salesTotals = {
  net_items_sold: 2, gross_sales: 100, discounts: -20, sales_reversals: -10,
  net_sales: 70, taxes: 14, shipping_charges: 0, total_sales: 84,
}
const control = {
  currency: 'GBP', week_total: { ...salesTotals, orders: 1 },
  by_day: [{ day: '2026-01-01', ...salesTotals }],
  by_line_type: [{ line_type: 'Product', net_items_sold: 2, net_sales: 70 }],
}
const ledger = '\ufeffday,order_name,shipping_country,sku,line_type,net_items_sold,gross_sales,discounts,sales_reversals,net_sales,taxes,shipping_charges,total_sales\r\n' +
  'Thu Jan 1,#123,"United Kingdom",SKU/1,product,2,100,-20,-10,70,14,0,84\r\n'
const sources = {
  asOf: '2026-01-03', shopifyThrough: '2026-01-02', dailyThrough: '2026-01-02',
  master: [[], ['Example', 'OLD/1', 'SKU/1', 'Example', 'Bag', 'Bags']],
  shopifyMonthlySku: [['Jan 2026', 'SKU/1', 2, 70]],
  shopifyMonthControls: [['2026-01-01', 2, 70]],
  datedSales: [[46054, 'SKU/1', 2, 70]],
  trading: [[46023, 'All markets', 'All products']],
  adjustments: [[], [1, 'High', 'Check', '', '', 'Review source', null, null, 'Open']],
  mails: [1, 2].map(n => ({
    id: String(n), received: '2026-01-03T00:00:0' + n + 'Z',
    subject: 'Daily P&L: Jan 1, 2026 – Jan 2, 2026',
    body: 'Daily P&L\r\nJan 1, 2026 – Jan 2, 2026\r\nNet sales: £70\r\nOpen the dashboard: https://example.com',
  })),
}

test('retains exact amounts, ISO dates, mail deduplication and Drive date offset', () => {
  const snapshot = buildEvidence(sources, ledger, control, { by_sku: {} })
  assert.deepEqual(snapshot.sales, [{ month: '2026-01-01', sku: 'SKU/1', units: 2, sales: 7000 }])
  assert.equal(snapshot.week.rows[0].market, 'UK')
  assert.equal(snapshot.week.rows[0].reversals, -1000)
  assert.equal(snapshot.week.rows[0].lines, 1)
  assert.equal(snapshot.reports[0].id, '2')
  assert.equal(snapshot.reports[0].copies, 2)
  assert.equal(snapshot.adjustments.length, 1)
  assert.deepEqual(snapshot.coverage.flowMatches, [{ label: '2026-02-01', month: '2026-01-01', unitDelta: 0, penceDelta: 0 }])
})

test('rejects incomplete or duplicate monthly captures', () => {
  assert.throws(() => buildEvidence({ ...sources, shopifyMonthlySku: [] }, ledger, control, { by_sku: {} }), /Shopify control/)
  assert.throws(() => buildEvidence({ ...sources, shopifyMonthlySku: [...sources.shopifyMonthlySku, ...sources.shopifyMonthlySku] }, ledger, control, { by_sku: {} }), /Duplicate SKU-month/)
})

test('rejects omitted Shopify lines, bad dates and control mismatches', () => {
  assert.throws(() => buildEvidence(sources, ledger.replace(/Thu Jan 1.*\r\n/, ''), control, { by_sku: {} }), /Week net_items_sold/)
  assert.throws(() => buildEvidence(sources, ledger.replace('Thu Jan 1', '2026-02-01'), control, { by_sku: {} }), /outside declared period/)
  assert.throws(() => buildEvidence(sources, ledger.replace(',70,14', ',71,14'), control, { by_sku: {} }), /Week net_sales/)
})
