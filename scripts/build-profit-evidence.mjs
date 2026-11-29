// Builds a private, GBP evidence snapshot from Drive ranges, Reportslayer mail,
// and the Shopify sales ledger. Data and output stay outside the web build.
import assert from 'node:assert/strict'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const finite = value => typeof value === 'number' && Number.isFinite(value)
const pennies = value => Math.round(value * 100)
const skuCode = value => typeof value === 'string' && value.trim() && !/^(?:none|\(blank\)|\(unmapped\))$/i.test(value.trim()) ? value.trim().toUpperCase() : '(unmapped)'
const date = value => new Date(Date.UTC(1899, 11, 30) + value * 864e5).toISOString().slice(0, 10)
const skuFamilies = { BAGA: 'Alba', BAGAP: 'Alba Plus', BAGE: 'Elara', BAGL: 'Lyla', GLS: 'Glasses Cases',
  CRD: 'Card Holders', PRS: 'Purses', STP: 'Straps', TAS: 'Tassel Keyrings', CCB: 'Dust Bags', BOX: 'Packaging' }
const family = sku => skuFamilies[sku.match(/^[A-Z]+/)?.[0]] ?? 'Unmapped'
const productGroups = { 'Glasses Case': 'Glasses Cases', 'Card Holder': 'Card Holders', Purse: 'Purses', Strap: 'Straps', 'Tassel Keyring': 'Tassel Keyrings' }
const fields = ['net_items_sold', 'gross_sales', 'discounts', 'sales_reversals', 'net_sales', 'taxes', 'shipping_charges', 'total_sales']

function csv(text) {
  const rows = []
  let row = [], value = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (text[i + 1] === '"') { value += c; i++ }
      else quoted = false
    } else if (c === '"') {
      assert.equal(value, '', 'Unexpected quote in CSV')
      quoted = true
    } else if (c === ',' || c === '\n') {
      row.push(value)
      value = ''
      if (c === '\n') { rows.push(row); row = [] }
    } else if (c !== '\r') value += c
  }
  assert(!quoted, 'Unclosed CSV quote')
  if (value || row.length) rows.push([...row, value])
  return rows
}

function weekEvidence(text, control) {
  assert.equal(control.currency, 'GBP')
  const [header, ...rows] = csv(text.replace(/^\uFEFF/, ''))
  for (const field of ['day', 'order_name', 'shipping_country', 'sku', 'line_type', ...fields]) assert(header.includes(field), 'Missing CSV column ' + field)
  const days = new Map(control.by_day.map(({ day }) => [
    new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
      .format(new Date(day + 'T00:00:00Z')).replace(',', ''), day,
  ]))
  const totals = () => Array(8).fill(0)
  const byDay = new Map(), products = new Map(), orderIds = new Set()
  const aggregate = totals()
  const column = Object.fromEntries(header.map((key, i) => [key, i]))
  for (const row of rows) {
    assert.equal(row.length, header.length, 'Unexpected CSV row width')
    const dayValue = row[column.day]
    const day = days.get(dayValue) ?? dayValue
    assert([...days.values()].includes(day), 'Order row outside declared period: ' + dayValue)
    const country = row[column.shipping_country].trim()
    const market = ({ 'United Kingdom': 'UK', 'United States': 'US', Australia: 'AU' })[country] ?? (country || 'Unknown')
    const sku = skuCode(row[column.sku])
    assert(row[column.order_name], 'Missing order reference')
    orderIds.add(row[column.order_name])
    const amounts = fields.map((field, i) => {
      const input = row[column[field]].trim()
      assert(!input || /^-?\d+(\.\d+)?$/.test(input), 'Unexpected Shopify value in ' + field)
      return i === 0 ? Number(input) : pennies(Number(input))
    })
    assert(Number.isInteger(amounts[0]), 'Non-integer units')
    const daily = byDay.get(day) ?? totals()
    amounts.forEach((value, index) => { aggregate[index] += value; daily[index] += value })
    byDay.set(day, daily)
    if (row[column.line_type] !== 'product') continue
    const key = JSON.stringify([day, market, sku])
    const product = products.get(key) ?? { day, market, sku, units: 0, gross: 0, discounts: 0, reversals: 0, sales: 0, tax: 0, lines: 0 }
    product.units += amounts[0]
    product.gross += amounts[1]
    product.discounts += amounts[2]
    product.reversals += amounts[3]
    product.sales += amounts[4]
    product.tax += amounts[5]
    product.lines++
    products.set(key, product)
  }
  const controls = []
  for (const [period, reference, actual] of [
    ['Week', control.week_total, aggregate],
    ...control.by_day.map(row => [row.day, row, byDay.get(row.day)]),
  ]) {
    for (const [i, field] of fields.entries()) {
      assert(finite(reference[field]) && actual, 'Incomplete Shopify controls for ' + period)
      const expected = i === 0 ? reference[field] : pennies(reference[field])
      assert.equal(actual[i], expected, period + ' ' + field)
      controls.push({ period, field, actual: actual[i] })
    }
  }
  const records = [...products.values()]
  const productControl = control.by_line_type.find(row => row.line_type === 'Product')
  assert.equal(records.reduce((sum, row) => sum + row.sales, 0), pennies(productControl.net_sales), 'Product sales tie-out')
  assert.equal(records.reduce((sum, row) => sum + row.units, 0), productControl.net_items_sold, 'Product units tie-out')
  return { from: control.by_day[0].day, through: control.by_day.at(-1).day, rows: records, controls, lineCount: rows.length, distinctOrderRefs: orderIds.size, shopifyOrderCount: control.week_total.orders }
}

function mailEvidence(messages) {
  const windows = new Map()
  for (const { id, received, subject, body } of [...messages].sort((a, b) => a.received.localeCompare(b.received))) {
    const title = subject.split(': ')[0]
    const [heading, range, ...raw] = body.replace(/\r/g, '').split('\n')
    assert.equal(heading, title, 'Report heading differs from subject')
    const match = /^([A-Za-z]{3} \d{1,2}, \d{4}) – ([A-Za-z]{3} \d{1,2}, \d{4})$/.exec(range)
    assert(match, 'Missing report window')
    const [from, through] = match.slice(1).map(day => new Date(day + ' UTC').toISOString().slice(0, 10))
    const footer = raw.findIndex(line => line.startsWith('Open the dashboard:'))
    const lines = (footer < 0 ? raw : raw.slice(0, footer)).map(line => line.trim()).filter(Boolean)
    const issues = lines.filter(line => /don't have access|no metric called/i.test(line))
    const type = !issues.length ? 'Snapshot' : issues.length === lines.length ? 'Unavailable' : 'Incomplete'
    const key = JSON.stringify([title, from, through])
    const previous = windows.get(key)
    windows.set(key, { id, title, from, through, received, type, issues: issues.length, copies: (previous?.copies ?? 0) + 1, lines })
  }
  return [...windows.values()].sort((a, b) => b.through.localeCompare(a.through) || a.title.localeCompare(b.title))
}

export function buildEvidence(sources, orderCsv, control, fifo) {
  assert.equal(sources.datedSales[0].length, 4, 'Unexpected Shopify Flow range width')
  const sales = [], catalog = {}
  for (const [title, , raw, product, type, category] of sources.master.slice(1)) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const sku = skuCode(raw)
    const group = sku.startsWith('BAGAP/') ? 'Alba Plus' : product && product !== 'N/A' ? product : productGroups[type] || type || family(sku)
    catalog[sku] = { title, product: group, category: category || group }
  }
  assert(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(sources.shopifyThrough) && sources.shopifyThrough <= sources.asOf)
  const sourceControls = new Map(sources.shopifyMonthControls.map(([month, units, sales]) => [month, [units, pennies(sales)]]))
  const year = sources.shopifyThrough.slice(0, 4)
  const throughMonth = Number(sources.shopifyThrough.slice(5, 7))
  assert.equal(sourceControls.size, throughMonth, 'Missing or duplicate Shopify control month')
  for (let month = 1; month <= throughMonth; month++) {
    assert(sourceControls.has(year + '-' + String(month).padStart(2, '0') + '-01'), 'Missing Shopify control month ' + month)
  }
  const monthly = new Map()
  const keys = new Set()
  for (const [period, raw, units, GBP] of sources.shopifyMonthlySku) {
    const month = new Date('1 ' + period + ' UTC').toISOString().slice(0, 10)
    const sku = skuCode(raw)
    catalog[sku] ??= { title: sku === '(unmapped)' ? 'No SKU in Shopify' : sku, product: family(sku), category: family(sku) }
    assert(sourceControls.has(month), 'Unexpected Shopify month: ' + month)
    assert(Number.isInteger(units) && finite(GBP), 'Invalid Shopify amount in ' + month + ' / ' + sku)
    const key = JSON.stringify([month, sku])
    assert(!keys.has(key), 'Duplicate SKU-month: ' + key)
    keys.add(key)
    const value = pennies(GBP)
    sales.push({ month, sku, units, sales: value })
    const total = monthly.get(month) ?? [0, 0]
    total[0] += units
    total[1] += value
    monthly.set(month, total)
  }
  for (const [month, expected] of sourceControls) assert.deepEqual(monthly.get(month), expected, month + ' Shopify control')
  const flow = new Map()
  for (const [serial, , units, GBP] of sources.datedSales) {
    assert(finite(serial) && Number.isInteger(units) && finite(GBP), 'Invalid dated Shopify Flow row')
    const label = date(serial)
    const sum = flow.get(label) ?? [0, 0]
    sum[0] += units
    sum[1] += pennies(GBP)
    flow.set(label, sum)
  }
  // The Flow date is the first day of the following month for these rows.
  // Match both measures to the independent Shopify controls before using that fact.
  const flowMatches = [...flow.entries()].map(([label, total]) => {
    const bound = new Date(label + 'T00:00:00Z')
    bound.setUTCMonth(bound.getUTCMonth() - 1)
    const month = bound.toISOString().slice(0, 10)
    const expected = sourceControls.get(month)
    return { label, month, unitDelta: expected ? total[0] - expected[0] : null, penceDelta: expected ? total[1] - expected[1] : null }
  })
  const week = weekEvidence(orderCsv, control)
  const reports = mailEvidence(sources.mails)
  const trading = sources.trading.filter(row => finite(row[0])).map(row => ({
    month: date(row[0]), market: row[1], segment: row[2],
    ad_spend: finite(row[6]) ? row[6] : null, shopify_sales: finite(row[7]) ? row[7] : null,
    net_revenue: finite(row[9]) ? row[9] : null, contribution: finite(row[11]) ? row[11] : null,
  })).filter(row => row.month.startsWith(sources.asOf.slice(0, 4)) && row.month <= sources.asOf)
  const adjustments = sources.adjustments.slice(1).filter(row => finite(row[0]) && row[8] === 'Open')
    .map(row => ({ id: row[0], priority: row[1], area: row[2], action: row[5] }))
  const benchmark = Object.fromEntries(Object.entries(fifo.by_sku).map(([sku, row]) => [
    sku, { landed: row.landed_unit_cost, positiveUnits: row.shopify_test_week_positive_units },
  ]))
  return {
    version: 1, asOf: sources.asOf, shopifyThrough: sources.shopifyThrough, dailyThrough: sources.dailyThrough, catalog, sales, week, reports, trading, adjustments,
    coverage: { monthlyChecks: sourceControls.size * 2, flowMatches },
    benchmark,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [sources, csvPath, control, fifo, output] = process.argv.slice(2)
  if (!output) throw new Error('Usage: node scripts/build-profit-evidence.mjs SOURCES ORDERS_CSV CONTROL FIFO OUTPUT')
  const read = path => JSON.parse(readFileSync(path, 'utf8'))
  const data = buildEvidence(read(sources), readFileSync(csvPath, 'utf8'), read(control), read(fifo))
  const temp = output + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(data) + '\n', { mode: 0o600, flag: 'wx' })
  renameSync(temp, output)
  console.log(JSON.stringify({ rows: data.sales.length, weekRows: data.week.rows.length, lineCount: data.week.lineCount, checks: data.week.controls.length + 2, reports: data.reports.length, monthlyChecks: data.coverage.monthlyChecks, flowMatches: data.coverage.flowMatches, adjustments: data.adjustments.length }))
}
