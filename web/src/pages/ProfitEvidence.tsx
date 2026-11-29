import { useEffect, useMemo, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { ArrowDownUp, CalendarRange, Download, FileCheck2, Search } from 'lucide-react'
import { EChartsComposedChart as Chart } from '@/components/evilcharts/charts/echarts-composed-chart'
import { DateRangeSlider, includesDay, type DateRange } from '@/components/DateRangeSlider'
import { ShopifyOrderDrill } from '@/components/ShopifyOrderDrill'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { categoryKey, includesMonth, marketKey, monthSelection, usePlannerScope } from '@/lib/planner-scope'
import { fmtDay, money2, monthEnd } from '@/lib/data'
import { readProfitEvidence, type MailReport, type ProfitEvidence, type WeekSale } from '@/lib/profit-evidence'

type View = 'sales' | 'week' | 'reports' | 'adjustments'
const views: [View, string][] = [['sales', 'Monthly SKU sales'], ['week', 'Shopify test week'], ['reports', 'Report inbox'], ['adjustments', 'Open adjustments']]
const monthName = (day: string) => new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'))
const money = (pence: number) => money2(pence / 100)
const count = (value: number) => value.toLocaleString('en-GB')
const selectStyle = 'h-9 max-w-full rounded-md border bg-background px-3 text-sm'
const chartConfig = { sales: { label: 'Net sales', colors: { light: ['#087d87'], dark: ['#4bb9c0'] } } }

function exportSales(rows: (string | number | null)[][], filename: string) {
  const csv = rows.map(row => row.map(value => {
    if (typeof value === 'number') return String(value)
    const raw = value ?? ''
    const safe = /^\s*[=+@-]|^[\t\r]/.test(raw) ? "'" + raw : raw
    return '"' + safe.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ReportInbox({ reports }: { reports: MailReport[] }) {
  const [active, setActive] = useState<MailReport>()
  const [range, setRange] = useState<DateRange>()
  const dates = [...new Set(reports.map(report => report.through))].sort()
  const visibleReports = reports.filter(report => includesDay(range, report.through))
  return <Card>
    <CardHeader>
      <CardTitle>Reportslayer inbox</CardTitle>
      <CardDescription>Each row is one emailed report and date window. Reports retain their own metrics and may cover overlapping dates. Select a report to read its figures and gaps.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      <DateRangeSlider label="Report period end dates" dates={dates} range={range} onChange={setRange} />
      <Table>
        <TableHeader><TableRow><TableHead>Report</TableHead><TableHead>Period</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Emails</TableHead></TableRow></TableHeader>
        <TableBody>{visibleReports.map(report => <TableRow key={report.id}>
          <TableCell><Button variant="ghost" size="sm" className="-ml-2" onClick={() => setActive(report)}>{report.title}</Button></TableCell>
          <TableCell className="whitespace-nowrap">{fmtDay(report.from)} – {fmtDay(report.through, true)}</TableCell>
          <TableCell><Badge variant={report.issues ? 'outline' : 'secondary'}>{report.type}</Badge></TableCell>
          <TableCell className="text-right tabular-nums">{report.copies}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
      <Dialog open={Boolean(active)} onOpenChange={open => { if (!open) setActive(undefined) }}>
        <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{active?.title}</DialogTitle>
            <DialogDescription>{active && fmtDay(active.from) + ' – ' + fmtDay(active.through, true) + ' · Reportslayer email'}</DialogDescription>
          </DialogHeader>
          {active && <div className="space-y-2">
            <ul className="space-y-1.5 text-sm">{active.lines.map((line, i) => <li key={i} className="break-words">{line}</li>)}</ul>
            <a className="text-sm text-primary underline" target="_blank" rel="noreferrer" href={'https://mail.google.com/mail/u/0/#all/' + encodeURIComponent(active.id)}>Open original email</a>
          </div>}
        </DialogContent>
      </Dialog>
    </CardContent>
  </Card>
}

function detailWeek(rows: WeekSale[]) {
  const days = new Map<string, WeekSale>()
  for (const row of rows) {
    const key = row.day + '/' + row.market
    const total = days.get(key)
    if (!total) days.set(key, { ...row })
    else for (const field of ['units', 'gross', 'discounts', 'reversals', 'sales', 'tax', 'lines'] as const) total[field] += row[field]
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day) || a.market.localeCompare(b.market))
}

function SkuWorkspace({ evidence, weekly }: { evidence: ProfitEvidence; weekly: boolean }) {
  const { scope, change } = usePlannerScope()
  const { range, category } = scope
  const market = weekly ? scope.market : ''
  const month = !weekly && range && range[0].slice(0, 7) === range[1].slice(0, 7) ? range[0].slice(0, 7) + '-01' : ''
  const day = weekly && range?.[0] === range?.[1] ? range?.[0] ?? '' : ''
  const [product, setProduct] = useState('')
  const activeProduct = !category || categoryKey(product) === category ? product : ''
  const [query, setQuery] = useState('')
  const [lowFirst, setLowFirst] = useState(false)
  const [active, setActive] = useState<string>()
  const reducedMotion = useReducedMotion()
  const sourceRows = weekly ? evidence.week.rows : evidence.sales
  const months = [...new Set(evidence.sales.map(row => row.month))].sort()
  const dates = weekly ? [...new Set(evidence.week.rows.map(row => row.day))].sort() : months
  const shownMonths = months.filter(value => includesMonth(range, value))
  const throughMonth = (value: string) => value === months.at(-1) ? evidence.shopifyThrough : monthEnd(value)
  const setMonth = (value: string) => change({ range: value ? [value, throughMonth(value)] : undefined })
  const setDay = (value: string) => change({ range: value ? [value, value] : undefined })
  const applyRange = ([from, through]: DateRange) => change({ range: [from, weekly ? through : throughMonth(through)] })
  const selectProduct = (value: string) => {
    setProduct(value)
    if (value && categoryKey(value) !== category) change({ category: categoryKey(value) })
  }
  const { results, products, series, totalSales } = useMemo(() => {
    const groups = new Set<string>()
    const values = new Map<string, { sku: string; title: string; product: string; sales: number; units: number; unitsComplete: boolean }>()
    const trend = new Map<string, number>()
    let totalSales = 0
    for (const row of sourceRows) {
      if ('month' in row ? !includesMonth(range, row.month) : !includesDay(range, row.day)) continue
      if ('market' in row && market && marketKey(row.market) !== market) continue
      const entry = evidence.catalog[row.sku]
      const label = entry?.product || 'Unmapped'
      groups.add(label)
      if (category && categoryKey(label) !== category) continue
      if (activeProduct && label !== activeProduct) continue
      const title = entry?.title || row.sku
      if (!(row.sku + ' ' + title).toLowerCase().includes(query.trim().toLowerCase())) continue
      const period = 'month' in row ? row.month : row.day
      trend.set(period, (trend.get(period) ?? 0) + row.sales)
      if ('month' in row && month && row.month !== month) continue
      const sum = values.get(row.sku) ?? { sku: row.sku, title, product: label, sales: 0, units: 0, unitsComplete: true }
      sum.sales += row.sales
      sum.units += row.units ?? 0
      sum.unitsComplete &&= row.units !== null
      values.set(row.sku, sum)
      totalSales += row.sales
    }
    const results = [...values.values()].sort((a, b) => (lowFirst ? a.sales - b.sales : b.sales - a.sales) || a.sku.localeCompare(b.sku))
    const series = [...trend].sort(([a], [b]) => a.localeCompare(b)).map(([period, sales]) => ({
      period, label: weekly ? fmtDay(period) : monthName(period), sales: sales / 100,
    }))
    return { results, products: [...groups].sort(), series, totalSales }
  }, [sourceRows, evidence.catalog, market, category, activeProduct, query, month, lowFirst, weekly, range])
  const selectedSkus = new Set(results.map(row => row.sku))
  const activeMonthly = evidence.sales.filter(row => row.sku === active && includesMonth(range, row.month) && (!month || row.month === month)).sort((a, b) => a.month.localeCompare(b.month))
  const activeWeek = detailWeek(evidence.week.rows.filter(row => row.sku === active && includesDay(range, row.day) && (!market || marketKey(row.market) === market) && (!day || row.day === day)))
  const shown = day ? evidence.week.rows.filter(row => row.day === day && selectedSkus.has(row.sku) && (!market || marketKey(row.market) === market)) : []
  const bySku = new Map<string, { sales: number; units: number }>()
  for (const row of shown) {
    const sum = bySku.get(row.sku) ?? { sales: 0, units: 0 }
    sum.sales += row.sales
    sum.units += row.units
    bySku.set(row.sku, sum)
  }
  const rows = day ? results.filter(row => bySku.has(row.sku)).sort((a, b) => {
    const delta = (bySku.get(a.sku)?.sales ?? 0) - (bySku.get(b.sku)?.sales ?? 0)
    return lowFirst ? delta : -delta
  }) : results
  const benchmark = active ? evidence.benchmark[active] : undefined
  const orderRange: DateRange = [
    range && range[0] > evidence.week.from ? range[0] : evidence.week.from,
    range && range[1] < evidence.week.through ? range[1] : evidence.week.through,
  ]
  const productsShown = new Map<string, number>()
  for (const row of rows) productsShown.set(row.product, (productsShown.get(row.product) ?? 0) + (day ? bySku.get(row.sku)?.sales ?? 0 : row.sales))
  const topProducts = [...productsShown].sort((a, b) => b[1] - a[1])
  const download = () => {
    const header = ['SKU', 'Variant', 'Product', 'Net units', 'Net sales GBP', 'Period', 'Market', 'Source']
    const firstMonth = shownMonths[0]
    const lastMonth = shownMonths.at(-1)
    const period = weekly ? day || (range?.[0] ?? evidence.week.from) + ' to ' + (range?.[1] ?? evidence.week.through)
      : firstMonth && lastMonth ? firstMonth + ' to ' + throughMonth(lastMonth) : ''
    exportSales([header, ...rows.map(row => [
      row.sku, row.title, row.product, row.unitsComplete ? (day ? bySku.get(row.sku)?.units ?? 0 : row.units) : null,
      (day ? bySku.get(row.sku)?.sales ?? 0 : row.sales) / 100, period, market || 'All markets', 'Shopify Analytics',
    ])], 'shopify-sku-sales-' + evidence.asOf + '.csv')
  }

  return <div className="space-y-4">
    <DateRangeSlider label={weekly ? 'Shopify test-week dates' : 'SKU sales months'} dates={dates} range={weekly ? range : monthSelection(range)}
      format={weekly ? value => fmtDay(value, true) : monthName} onChange={applyRange} />
    {!weekly && (scope.market || range) && <p className="text-sm text-muted-foreground">
      Monthly SKU sales use full available months across all markets. Open Shopify test week for shipping-market detail.
    </p>}
    <div className="grid gap-3 sm:grid-cols-3">
      <Card className="gap-1 py-4"><CardContent><p className="text-sm text-muted-foreground">{weekly ? 'Net product sales' : 'Shopify net sales'}</p><p className="text-2xl font-semibold tabular-nums">{money(day ? shown.reduce((sum, row) => sum + row.sales, 0) : totalSales)}</p></CardContent></Card>
      <Card className="gap-1 py-4"><CardContent><p className="text-sm text-muted-foreground">SKUs shown</p><p className="text-2xl font-semibold tabular-nums">{count(rows.filter(row => row.sku !== '(unmapped)').length)}</p></CardContent></Card>
      <Card className="gap-1 py-4"><CardContent><p className="text-sm text-muted-foreground">{weekly ? 'Shopify source rows' : 'Months with SKU sales'}</p><p className="text-2xl font-semibold tabular-nums">{count(weekly ? evidence.week.lineCount : month ? 1 : shownMonths.length)}</p></CardContent></Card>
    </div>

    <Card>
      <CardHeader>
        <CardTitle>{weekly ? fmtDay(evidence.week.from) + ' – ' + fmtDay(evidence.week.through, true) + ' Shopify lines' : '2026 SKU sales coverage'}</CardTitle>
        <CardDescription>{weekly
          ? `${evidence.week.controls.length + 2} control totals tied to Shopify controls. ${count(evidence.week.distinctOrderRefs)} order references appear on sales lines, including older orders with transactions in the period. Shopify reports ${count(evidence.week.shopifyOrderCount)} orders.`
          : `Shopify transactions from January through ${fmtDay(evidence.shopifyThrough, true)}. Units and net sales tie to Shopify for every month (${evidence.coverage.monthlyChecks} checks).` }</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">Product
            <select className={selectStyle} value={activeProduct} onChange={event => selectProduct(event.target.value)}>
              <option value="">All matching products</option>{products.filter(value => !category || categoryKey(value) === category).map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          {!weekly && <label className="grid gap-1 text-sm">Reporting month
            <select className={selectStyle} value={month} onChange={event => setMonth(event.target.value)}>
              <option value="">All covered months</option>{shownMonths.map(value => <option key={value} value={value}>{monthName(value)}</option>)}
            </select>
          </label>}
          <label className="grid gap-1 text-sm">Search
            <div className="relative"><Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" /><Input className="h-9 pl-9" placeholder="SKU or product name" value={query} onChange={event => setQuery(event.target.value)} /></div>
          </label>
        </div>
        {!!series.length && <div role="group" aria-label={weekly ? 'Daily SKU sales' : 'Monthly SKU sales'}>
          <Chart data={series} config={chartConfig} xDataKey="label" className="h-56 w-full" animation={!reducedMotion}
            onPointClick={label => {
              const period = series.find(point => point.label === label)?.period
              if (!period) return
              if (weekly) setDay(day === period ? '' : period)
              else setMonth(month === period ? '' : period)
            }}>
            <Chart.Grid /><Chart.XAxis /><Chart.YAxis tickFormatter={value => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', notation: 'compact', maximumFractionDigits: 1 }).format(value)} /><Chart.Tooltip /><Chart.Bar dataKey="sales" isClickable />
          </Chart>
        </div>}
        {weekly && <div className="flex flex-wrap gap-1.5" aria-label="Filter days">
          <Button size="sm" variant={day ? 'outline' : 'default'} onClick={() => setDay('')}>All days</Button>
          {series.map(point => <Button key={point.period} size="sm" variant={point.period === day ? 'default' : 'outline'} onClick={() => setDay(point.period)}>{point.label}</Button>)}
        </div>}
      </CardContent>
    </Card>

    {topProducts.length > 1 && <Card>
      <CardHeader><CardTitle>Sales by product</CardTitle><CardDescription>Select a product to filter its variants.</CardDescription></CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {topProducts.map(([label, sales]) => <button key={label} type="button" onClick={() => selectProduct(label)}
          className="flex items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-2">
          <span>{label}</span><span className="shrink-0 font-medium tabular-nums">{money(sales)}</span>
        </button>)}
      </CardContent>
    </Card>}
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1"><CardTitle>Product and SKU detail</CardTitle><CardDescription>Select a SKU to see {weekly ? 'the day and market breakdown, discounts, reversals and FIFO coverage' : 'the reported amounts by month and source' }.</CardDescription></div>
        <Button size="sm" variant="outline" onClick={download} disabled={!rows.length}><Download /> Export filtered sales</Button>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>SKU and variant</TableHead><TableHead>Product</TableHead><TableHead className="text-right">Units</TableHead><TableHead className="text-right"><Button size="sm" variant="ghost" onClick={() => setLowFirst(value => !value)}>Net sales <ArrowDownUp className="size-3.5" /></Button></TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(row => <TableRow key={row.sku}>
            <TableCell><button type="button" className="grid rounded-sm py-1 text-left hover:text-primary focus-visible:outline-2" onClick={() => setActive(row.sku)}>
              <span className="font-medium">{row.title}</span><span className="text-xs text-muted-foreground">{row.sku}</span>
            </button></TableCell>
            <TableCell>{row.product}</TableCell>
            <TableCell className="text-right tabular-nums">{row.unitsComplete ? count(day ? bySku.get(row.sku)?.units ?? 0 : row.units) : '—'}</TableCell>
            <TableCell className="text-right tabular-nums">{money(day ? bySku.get(row.sku)?.sales ?? 0 : row.sales)}</TableCell>
          </TableRow>)}
          {!rows.length && <TableRow><TableCell colSpan={4}>No SKUs match these filters.</TableCell></TableRow>}</TableBody>
        </Table>
      </CardContent>
    </Card>
    <Dialog open={Boolean(active)} onOpenChange={open => { if (!open) setActive(undefined) }}>
      <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{active ? evidence.catalog[active]?.title || active : 'SKU detail'}</DialogTitle>
          <DialogDescription>{active} · {weekly ? 'Shopify transaction dates and ship-to markets' : 'Monthly source sales in GBP'}</DialogDescription>
        </DialogHeader>
        {weekly ? <>
          <Table><TableHeader><TableRow>{['Day', 'Market', 'Units', 'Gross', 'Discounts', 'Reversals', 'Net sales', 'Tax'].map(header => <TableHead key={header}>{header}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{activeWeek.map(row => <TableRow key={row.day + row.market}>
              <TableCell>{fmtDay(row.day)}</TableCell><TableCell>{row.market}</TableCell><TableCell>{count(row.units)}</TableCell>
              {[row.gross, row.discounts, row.reversals, row.sales, row.tax].map((amount, i) => <TableCell className="tabular-nums" key={i}>{money(amount)}</TableCell>)}
            </TableRow>)}</TableBody></Table>
          {active && activeWeek.length > 0 && <ShopifyOrderDrill key={active} sku={active} range={orderRange} market={market} />}
          <p className="text-sm text-muted-foreground">{benchmark?.landed
            ? `Exact FIFO match for ${count(benchmark.positiveUnits)} positive units. Landed unit cost in the workbook: ${benchmark.landed}. Workbook currency and cost period still need confirmation.`
            : 'No usable exact-SKU landed unit cost in the FIFO workbook.'}</p>
        </> : <Table>
          <TableHeader><TableRow><TableHead>Month</TableHead><TableHead>Source</TableHead><TableHead>Units</TableHead><TableHead>Net sales</TableHead></TableRow></TableHeader>
          <TableBody>{activeMonthly.map(row => <TableRow key={row.month}>
            <TableCell>{monthName(row.month)}</TableCell><TableCell>Shopify Analytics</TableCell><TableCell>{row.units === null ? '—' : count(row.units)}</TableCell><TableCell>{money(row.sales)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>}
      </DialogContent>
    </Dialog>
  </div>
}

export function ProfitEvidencePage({ mode }: { mode: 'live' | 'demo' }) {
  const { scope } = usePlannerScope()
  const [selectedView, setView] = useState<View>()
  const view = selectedView ?? (scope.market ? 'week' : 'sales')
  const [result, setResult] = useState<{ evidence?: ProfitEvidence | null; message?: string }>()
  useEffect(() => {
    if (mode !== 'live') return
    const controller = new AbortController()
    readProfitEvidence(controller.signal).then(evidence => {
      if (!controller.signal.aborted) setResult({ evidence })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ message: error.message })
    })
    return () => controller.abort()
  }, [mode])

  const evidence = result?.evidence
  return <div className="mx-auto max-w-7xl space-y-5">
    <section className="rounded-xl border bg-card px-5 py-5 md:px-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><FileCheck2 className="size-4" /> Source coverage</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Product profitability evidence</h2>
        </div>
        {evidence && <Badge variant="secondary"><CalendarRange className="size-3.5" /> {fmtDay(evidence.asOf, true)} snapshot</Badge>}
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Explore Shopify sales by product and SKU and check the figures against source reports. Verified YTD SKU profit requires costs, fees, duties and ad attribution at matching detail. Open <a href="#skus" className="font-medium text-primary underline">SKU profit</a> for the test-week estimates.</p>
    </section>
    {mode === 'demo' ? <Card><CardContent className="text-sm text-muted-foreground">Sign in to view client evidence.</CardContent></Card>
      : !result ? <p role="status" className="text-sm text-muted-foreground">Loading evidence…</p>
      : !evidence ? <Card><CardContent className="text-sm text-muted-foreground" role="status">{result.message ?? 'There is no evidence snapshot available for this account.'}</CardContent></Card>
      : <>
        <nav aria-label="Evidence views" className="flex flex-wrap gap-2">{views.map(([key, label]) => <Button key={key} aria-pressed={view === key} size="sm" variant={view === key ? 'default' : 'outline'} onClick={() => setView(key)}>{label}</Button>)}</nav>
        {view === 'sales' && <SkuWorkspace key="sales" evidence={evidence} weekly={false} />}
        {view === 'week' && <SkuWorkspace key="week" evidence={evidence} weekly />}
        {view === 'reports' && <ReportInbox reports={evidence.reports} />}
        {view === 'adjustments' && <Card>
          <CardHeader><CardTitle>Open accounting adjustments</CardTitle><CardDescription>Drive findings to verify before changing the profit model or posting accounting entries.</CardDescription></CardHeader>
          <CardContent className="divide-y">
            <div className="pb-3"><DateRangeSlider label="Adjustments snapshot" dates={[evidence.asOf]} onChange={() => {}} /></div>
            {evidence.coverage.flowMatches.filter(row => row.penceDelta !== null).map(row => <div key={row.label} className="space-y-1 py-3">
              <p className="font-medium">Shopify Flow month label</p>
              <p className="text-sm text-muted-foreground">{fmtDay(row.label, true)} is the tracker label. Compared with {monthName(row.month)} Shopify, the tracker differs by {money(row.penceDelta ?? 0)} in net sales and {count(row.unitDelta ?? 0)} units. The planner uses Shopify’s transaction month and net units.</p>
            </div>)}
            {evidence.adjustments.map(item => <div key={item.id} className="space-y-1 py-3">
            <div className="flex flex-wrap items-center gap-2"><p className="font-medium">{item.area}</p><Badge variant="outline">{item.priority}</Badge></div>
            <p className="text-sm text-muted-foreground">{item.action}</p>
          </div>)}</CardContent>
        </Card>}
      </>}
  </div>
}
