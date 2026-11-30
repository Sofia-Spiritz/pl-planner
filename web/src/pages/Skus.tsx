// SKU profit: for one period, what each SKU sold, what it cost and what was left after marketing.
// Revenue is actual (Shopify). Every cost is an estimate from the client's own rates.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight } from 'lucide-react'
import { DateRangeSlider } from '@/components/DateRangeSlider'
import { Ring } from 'loading-dev'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { categoryKey, usePlannerScope } from '@/lib/planner-scope'
import { fmtDay, MARKETS, money, pct, type CampaignSpend, type Provider, type SkuPl, type SkuRow } from '@/lib/data'

const FIELDS = ['units', 'gross_sales', 'discounts', 'net_sales', 'shipping_income', 'product_cost', 'duty_freight', 'pick_pack', 'postage', 'payment_fees', 'ad_spend'] as const
type Sum = Record<(typeof FIELDS)[number], number>
type Line = Sum & { key: string; sku: string; title: string; collection: string; is_gift: boolean; markets: Record<string, Sum> }
const zero = (): Sum => ({ units: 0, gross_sales: 0, discounts: 0, net_sales: 0, shipping_income: 0, product_cost: 0, duty_freight: 0, pick_pack: 0, postage: 0, payment_fees: 0, ad_spend: 0 })
const add = (t: Sum, r: Sum | SkuRow) => { for (const f of FIELDS) t[f] += +r[f] || 0 }
const revenue = (s: Sum) => s.net_sales + s.shipping_income
const otherCosts = (s: Sum) => s.duty_freight + s.pick_pack + s.postage + s.payment_fees
const gross = (s: Sum) => revenue(s) - s.product_cost - otherCosts(s)
const profit = (s: Sum) => gross(s) - s.ad_spend

// The lines of the breakdown, top to bottom, and whether each is actual or an estimate.
const BREAKDOWN: [string, (s: Sum) => number, 'actual' | 'estimate' | 'total', string][] = [
  ['List price of items sold', (s) => s.gross_sales, 'actual', 'revenue'],
  ['Discounts (includes free items at full price)', (s) => s.discounts, 'actual', 'revenue'],
  ['Net sales', (s) => s.net_sales, 'actual', 'revenue'],
  ['Shipping paid by customers', (s) => s.shipping_income, 'actual', 'revenue'],
  ['Revenue', revenue, 'total', ''],
  ['Product cost', (s) => -s.product_cost, 'estimate', 'product_cost'],
  ['Duty and inbound freight', (s) => -s.duty_freight, 'estimate', 'duty_freight'],
  ['Pick and pack', (s) => -s.pick_pack, 'estimate', 'pick_pack'],
  ['Postage', (s) => -s.postage, 'estimate', 'postage'],
  ['Payment fees', (s) => -s.payment_fees, 'estimate', 'payment_fees'],
  ['Profit before marketing', gross, 'total', ''],
  ['Marketing', (s) => -s.ad_spend, 'estimate', 'ad_spend'],
  ['Estimated contribution', profit, 'total', ''],
]

type SortKey = 'sku' | 'units' | 'revenue' | 'product' | 'unit' | 'other' | 'ads' | 'profit' | 'margin'
const SORT: Record<SortKey, (l: Line) => number | string> = {
  sku: (l) => l.sku, units: (l) => l.units, revenue, product: (l) => l.product_cost, unit: (l) => (l.units > 0 ? l.product_cost / l.units : 0),
  other: otherCosts, ads: (l) => l.ad_spend, profit, margin: (l) => (revenue(l) > 0 ? profit(l) / revenue(l) : -Infinity),
}
const COLS: [SortKey, string][] = [['units', 'Units'], ['revenue', 'Revenue'], ['product', 'Product cost'], ['unit', 'Cost per unit'], ['other', 'Other costs'], ['ads', 'Marketing'], ['profit', 'Est. contribution'], ['margin', 'Margin']]

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'good' | 'bad' }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="px-4">
        <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{label}</div>
        <div className={'text-2xl font-bold tracking-tight tabular-nums ' + (tone === 'bad' ? 'text-destructive' : tone === 'good' ? 'text-primary' : '')}>{value}</div>
        <div className="text-xs text-muted-foreground">{sub}</div>
      </CardContent>
    </Card>
  )
}

const CAMPAIGN_GROUPS = [['bags', 'Bags'], ['cases', 'Glasses cases'], ['card-holders', 'Card holders']] as const
const campaignCurrency = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })

function CampaignContribution({ spend, rows, market }: { spend?: CampaignSpend; rows: SkuRow[]; market: string }) {
  const markets = market ? [market] : [...new Set([...rows.map(row => row.market), ...(spend?.rows.flatMap(row => row.market ? [row.market] : []) ?? [])])]
  return <Card>
    <CardHeader>
      <CardTitle>Campaign spend by market and category</CardTitle>
      <CardDescription>Category contribution uses the current cost estimates and subtracts directly mapped campaign spend.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3 overflow-x-auto">
      {!spend ? <p className="text-sm text-muted-foreground">Campaign spend hasn’t been loaded for this period.</p> : <>
        <p className="text-sm text-muted-foreground">{spend.source} · {spend.campaigns} campaigns · {campaignCurrency.format(spend.total)} total across all markets.</p>
        <Table>
          <TableHeader><TableRow>
            {['Market', 'Category', 'Est. before ads', 'Campaign spend', 'Est. after mapped ads'].map(label => <TableHead key={label}>{label}</TableHead>)}
          </TableRow></TableHeader>
          <TableBody>
            {markets.flatMap(m => CAMPAIGN_GROUPS.map(([bucket, label]) => {
              const sales = rows.filter(row => row.market === m && (categoryKey(row.collection) || row.collection) === label)
              const ads = spend.rows.find(row => row.market === m && row.bucket === bucket)?.spend ?? 0
              if (!sales.length && !ads) return null
              const before = sales.reduce((sum, row) => sum + gross(row), 0)
              return <TableRow key={m + bucket}>
                <TableCell>{MARKETS[m] || m}</TableCell><TableCell>{label}</TableCell>
                <TableCell>{sales.length ? campaignCurrency.format(before) : '–'}</TableCell>
                <TableCell>{campaignCurrency.format(ads)}</TableCell>
                <TableCell>{sales.length ? campaignCurrency.format(before - ads) : '–'}</TableCell>
              </TableRow>
            }))}
            {spend.rows.filter(row => (!market || row.market === market || !row.market) && (row.bucket === 'shared' || row.bucket === 'unclassified')).map(row => (
              <TableRow key={(row.market ?? '') + row.bucket}>
                <TableCell>{row.market ? MARKETS[row.market] || row.market : 'No single market'}</TableCell>
                <TableCell>{row.bucket === 'shared' ? 'Shared' : 'Unclassified'}</TableCell>
                <TableCell>–</TableCell><TableCell>{campaignCurrency.format(row.spend)}</TableCell><TableCell>–</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">Shared and unclassified spend is shown separately and excluded from category contribution.</p>
      </>}
    </CardContent>
  </Card>
}

const COMPARISON_METRICS: { label: string; value: (sum: Sum) => number | null; format: 'units' | 'money' | 'margin' }[] = [
  { label: 'Units', value: sum => sum.units, format: 'units' },
  { label: 'Revenue', value: revenue, format: 'money' },
  { label: 'Estimated product cost', value: sum => sum.product_cost, format: 'money' },
  { label: 'Estimated cost per unit', value: sum => sum.units > 0 ? sum.product_cost / sum.units : null, format: 'money' },
  { label: 'Estimated fulfilment and fees', value: otherCosts, format: 'money' },
  { label: 'Estimated contribution before ads', value: gross, format: 'money' },
  { label: 'Estimated margin before ads', value: sum => revenue(sum) > 0 ? gross(sum) / revenue(sum) * 100 : null, format: 'margin' },
]

function comparisonValue(value: number | null, format: typeof COMPARISON_METRICS[number]['format'], difference = false) {
  if (value === null) return '–'
  const sign = difference && value > 0 ? '+' : ''
  const formatted = format === 'money' ? campaignCurrency.format(value)
    : format === 'units' ? value.toLocaleString('en-GB')
    : value.toFixed(1) + (difference ? ' pp' : '%')
  return sign + formatted
}

function SkuComparison({ rows, market, sample }: { rows: SkuRow[]; market: string; sample: boolean }) {
  const [left, setLeft] = useState('')
  const [right, setRight] = useState('')
  const skus = new Map<string, string>()
  for (const row of rows) skus.set(row.sku, row.title || row.collection)
  const options = [...skus].sort(([a], [b]) => a.localeCompare(b))
  const selection = (sku: string) => {
    const matching = rows.filter(row => row.sku === sku && (!market || row.market === market))
    if (!matching.length) return null
    const sum = zero()
    for (const row of matching) add(sum, row)
    return sum
  }
  const leftSum = selection(left)
  const rightSum = selection(right)
  const pickers = [
    { label: 'First SKU', sku: left, other: right, choose: setLeft },
    { label: 'Second SKU', sku: right, other: left, choose: setRight },
  ]

  return <Card>
    <CardHeader>
      <CardTitle>Compare SKUs side by side</CardTitle>
      <CardDescription>
        Uses the selected SKU profit period and {market ? MARKETS[market] || market : 'all markets'}.
        {sample ? ' Sample figures.' : ' Campaign spend is shown by category further down this page.'}
      </CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {pickers.map(({ label, sku, other, choose }) => (
          <label key={label} className="grid min-w-0 gap-1 text-sm font-medium">
            {label}
            <select className="w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm"
              value={skus.has(sku) ? sku : ''} onChange={event => choose(event.target.value)}>
              <option value="">Choose a SKU</option>
              {options.map(([code, title]) => <option key={code} value={code} disabled={code === other}>{code} · {title}</option>)}
            </select>
          </label>
        ))}
      </div>
      {skus.has(left) && skus.has(right) ? <>
        {(!leftSum || !rightSum) && <p className="text-sm text-muted-foreground">A selected SKU has no profit rows for this market. Missing figures appear as a dash.</p>}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Metric</TableHead><TableHead className="text-right">{left}</TableHead>
              <TableHead className="text-right">{right}</TableHead><TableHead className="text-right">Second minus first</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {COMPARISON_METRICS.map(({ label, value, format }) => {
                const a = leftSum ? value(leftSum) : null
                const b = rightSum ? value(rightSum) : null
                return <TableRow key={label}>
                  <TableCell className="font-medium">{label}</TableCell>
                  <TableCell className="text-right tabular-nums">{comparisonValue(a, format)}</TableCell>
                  <TableCell className="text-right tabular-nums">{comparisonValue(b, format)}</TableCell>
                  <TableCell className="text-right tabular-nums">{comparisonValue(a === null || b === null ? null : b - a, format, true)}</TableCell>
                </TableRow>
              })}
            </TableBody>
          </Table>
        </div>
      </> : <p className="text-sm text-muted-foreground">Choose two SKUs to compare sales, estimated costs and margin.</p>}
    </CardContent>
  </Card>
}

export function SkusPage({ provider }: { provider: Provider }) {
  const [data, setData] = useState<SkuPl | null>(null)
  const { scope, change } = usePlannerScope()
  const [periods, setPeriods] = useState<SkuPl['periods']>([])
  const range = scope.range
  const selected = range && periods.filter(period => period.from <= range[1] && period.to >= range[0])
    .sort((a, b) => b.from.localeCompare(a.from))[0]?.from
  const [request, setRequest] = useState<{ from?: string }>()
  const loading = !request || request.from !== selected
  const { market, category } = scope
  const setMarket = (value: string) => change({ market: value })
  const [coll, setColl] = useState('')
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<[SortKey, 1 | -1]>(['revenue', -1])
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    provider.skuPl(selected).then(d => {
      if (!alive) return
      setData(d)
      if (d?.periods.length) setPeriods(d.periods)
      setRequest({ from: selected })
    }).catch(() => {
      if (alive) { setData(null); setRequest({ from: selected }) }
    })
    return () => { alive = false }
  }, [provider, selected])

  const v = useMemo(() => {
    if (!data?.rows?.length) return null
    const markets = [...new Set(data.rows.map((r) => r.market))].sort((a, b) => (a === 'Other' ? 1 : b === 'Other' ? -1 : 0))
    const inMarket = data.rows.filter((r) => !market || r.market === market)
      .map(row => data.period?.sample ? row : { ...row, ad_spend: 0 })
    const byColl: Record<string, Sum> = {}
    for (const r of inMarket) add((byColl[r.collection] ||= zero()), r)
    const collections = Object.keys(byColl).sort((a, b) => revenue(byColl[b]) - revenue(byColl[a]))
    const lines: Record<string, Line> = {}
    const total = zero()
    const q = find.trim().toLowerCase()
    for (const r of inMarket) {
      if (category && categoryKey(r.collection) !== category) continue
      if (!category && coll && r.collection !== coll) continue
      if (q && !(r.sku + ' ' + r.title).toLowerCase().includes(q)) continue
      const l = (lines[r.sku] ||= { ...zero(), key: r.sku, sku: r.sku, title: r.title, collection: r.collection, is_gift: r.is_gift, markets: {} })
      add(l, r); add((l.markets[r.market] ||= zero()), r); add(total, r)
    }
    const [k, dir] = sort
    const list = Object.values(lines).sort((a, b) => {
      const x = SORT[k](a), y = SORT[k](b)
      return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * dir
    })
    const maxColl = Math.max(1, ...collections.map((c) => Math.max(revenue(byColl[c]), Math.abs(profit(byColl[c])))))
    return { markets, collections, byColl, list, total, maxColl }
  }, [data, market, category, coll, find, sort])

  const dates = [...new Set(periods.map(period => period.from))].sort()
  const periodSlider = <DateRangeSlider label="SKU profit periods" dates={dates} range={selected ? [selected, selected] : undefined}
    single onChange={([start]) => {
      const period = periods.find(item => item.from === start)
      if (period) change({ range: [period.from, period.to] })
    }} format={start => {
      const period = periods.find(item => item.from === start)
      return period ? fmtDay(start) + ' – ' + fmtDay(period.to, true) : fmtDay(start, true)
    }} />
  if (loading) return <div className="space-y-4">{periodSlider}<div className="grid h-64 place-items-center"><Ring size={28} /></div></div>
  if (!data?.period || !v || (scope.range && !selected)) return <div className="space-y-4">{periodSlider}<Card><CardContent className="text-sm text-muted-foreground">No SKU profit figures are available for this period.</CardContent></Card></div>

  const p = data.period, t = v.total, rev = revenue(t)
  const sample = p.sample === true
  const notes = p.notes || {}
  const sortBy = (k: SortKey) => setSort(([cur, dir]) => (cur === k ? [k, dir === 1 ? -1 : 1] : [k, k === 'sku' ? 1 : -1]))
  const num = 'text-right tabular-nums'

  return (
    <div className="space-y-4">
      {periodSlider}
      <SkuComparison rows={data.rows} market={market} sample={sample} />
      <Card className="py-3">
        <CardContent className="px-4 text-sm text-muted-foreground">
          {p.sample
            ? <><Badge variant="secondary" className="mr-2 bg-amber-100 text-amber-800">Sample data</Badge>Invented products and figures for the demo. Signed in, this page shows the real week.</>
            : <><Badge className="mr-2">Real revenue</Badge><Badge variant="secondary" className="mr-2 bg-amber-100 text-amber-800">Estimated costs</Badge>
              Whole estimate period from {fmtDay(p.from)} to {fmtDay(p.to, true)}. Shopify recorded the sales. SKU rows show contribution before ads. Gift and missing unit costs may make the result too high. <a href="#evidence" className="font-medium text-primary underline">Open source evidence</a>.</>}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        {['', ...v.markets].map((m) => (
          <Button key={m || 'all'} size="sm" variant={market === m ? 'default' : 'outline'} onClick={() => setMarket(m)}>{m ? MARKETS[m] || m : 'All markets'}</Button>
        ))}
        <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a SKU or product" className="ml-auto h-8 w-56" />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Revenue" value={money(rev)} sub={`${Math.round(t.units).toLocaleString('en-GB')} units, ex tax`} />
        <Kpi label="Product cost" value={money(t.product_cost)} sub={pct(t.product_cost, rev) + ' of revenue'} />
        <Kpi label="Shipping and handling" value={money(t.duty_freight + t.pick_pack + t.postage)} sub={pct(t.duty_freight + t.pick_pack + t.postage, rev) + ' of revenue'} />
        <Kpi label="Payment fees" value={money(t.payment_fees)} sub={pct(t.payment_fees, rev) + ' of revenue'} />
        {sample && <Kpi label="Marketing" value={money(t.ad_spend)} sub={pct(t.ad_spend, rev) + ' of revenue'} />}
        <Kpi label={sample ? 'Estimated contribution' : 'Estimated contribution before ads'} value={money(profit(t))} sub={pct(profit(t), rev) + ' margin'} tone={profit(t) < 0 ? 'bad' : 'good'} />
      </div>

      {!sample && <CampaignContribution spend={p.campaignSpend} rows={data.rows} market={market} />}

      <Card>
        <CardHeader><CardTitle>By product group</CardTitle><CardDescription>Revenue against estimated contribution {sample ? 'after marketing' : 'before ads'}. Select a group to filter the SKU table.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {v.collections.map((c) => {
            const s = v.byColl[c], r = revenue(s), pr = profit(s)
            return (
              <button key={c} type="button" onClick={() => {
                const group = categoryKey(c)
                if (group) { change({ category: category === group ? '' : group }); setColl('') }
                else { change({ category: '' }); setColl(coll === c ? '' : c) }
              }}
                className={'grid w-full grid-cols-[minmax(5rem,1fr)_1fr_minmax(6rem,auto)] sm:grid-cols-[9rem_1fr_13rem] items-center gap-3 rounded-md px-2 py-1 text-left text-sm hover:bg-muted ' + (coll === c ? 'bg-muted' : '')}>
                <span className="font-medium">{c}</span>
                <span className="space-y-1">
                  <span className="block h-2 rounded bg-primary/70" style={{ width: Math.max(0.5, (r / v.maxColl) * 100) + '%' }} />
                  <span className={'block h-2 rounded ' + (pr < 0 ? 'bg-destructive/70' : 'bg-chart-3')} style={{ width: Math.max(0.5, (Math.abs(pr) / v.maxColl) * 100) + '%' }} />
                </span>
                <span className="text-right text-xs tabular-nums text-muted-foreground">
                  {money(r)} revenue<br /><span className={pr < 0 ? 'text-destructive' : ''}>{money(pr)} profit</span>
                </span>
              </button>
            )
          })}
          {!category && coll && <Button size="sm" variant="outline" onClick={() => setColl('')}>Show all groups</Button>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Each SKU{coll ? `: ${coll}` : ''}</CardTitle>
          <CardDescription>{v.list.length} SKUs. Select a column heading to sort, or a row to see every line of its sum.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead><button type="button" className="font-medium" onClick={() => sortBy('sku')}>SKU</button></TableHead>
                {COLS.filter(([k]) => sample || k !== 'ads').map(([k, label]) => (
                  <TableHead key={k} className="text-right">
                    <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => sortBy(k)}>
                      {k === 'profit' && !sample ? 'Est. before ads' : label}{sort[0] === k && (sort[1] === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                    </button>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="bg-muted/60 font-semibold">
                <TableCell>All shown</TableCell>
                <TableCell className={num}>{Math.round(t.units).toLocaleString('en-GB')}</TableCell>
                <TableCell className={num}>{money(rev)}</TableCell>
                <TableCell className={num}>{money(t.product_cost)}</TableCell>
                <TableCell className={num}>–</TableCell>
                <TableCell className={num}>{money(otherCosts(t))}</TableCell>
                {sample && <TableCell className={num}>{money(t.ad_spend)}</TableCell>}
                <TableCell className={num + (profit(t) < 0 ? ' text-destructive' : '')}>{money(profit(t))}</TableCell>
                <TableCell className={num}>{pct(profit(t), rev)}</TableCell>
              </TableRow>
              {v.list.map((l) => {
                const r = revenue(l), pr = profit(l), isOpen = open === l.key
                return (
                  <Fragment key={l.key}>
                    <TableRow className="cursor-pointer" onClick={() => setOpen(isOpen ? null : l.key)}>
                      <TableCell>
                        <button type="button" aria-expanded={isOpen} onClick={(event) => { event.stopPropagation(); setOpen(isOpen ? null : l.key) }} className="flex items-center gap-1.5 rounded-sm text-left focus-visible:outline-2">
                          {isOpen ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                          <div>
                            <div className="font-medium">{l.sku}{l.is_gift && <Badge variant="secondary" className="ml-2">Free gift</Badge>}</div>
                            <div className="max-w-[18rem] truncate text-xs text-muted-foreground">{l.title || l.collection}</div>
                          </div>
                        </button>
                      </TableCell>
                      <TableCell className={num}>{Math.round(l.units).toLocaleString('en-GB')}</TableCell>
                      <TableCell className={num}>{money(r)}</TableCell>
                      <TableCell className={num}>{money(l.product_cost)}</TableCell>
                      <TableCell className={num}>{l.units > 0 && l.product_cost > 0 ? '£' + (l.product_cost / l.units).toFixed(2) : '–'}</TableCell>
                      <TableCell className={num}>{money(otherCosts(l))}</TableCell>
                      {sample && <TableCell className={num}>{money(l.ad_spend)}</TableCell>}
                      <TableCell className={num + (pr < 0 ? ' text-destructive' : '')}>{money(pr)}</TableCell>
                      <TableCell className={num}>{r > 0 ? pct(pr, r) : '–'}</TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell colSpan={sample ? 9 : 8} className="p-4">
                          <div className="overflow-x-auto">
                            <table className="w-full max-w-3xl text-sm">
                              <thead>
                                <tr className="text-xs text-muted-foreground">
                                  <th className="py-1 text-left font-medium">Line</th>
                                  {Object.keys(l.markets).map((m) => <th key={m} className="py-1 text-right font-medium">{MARKETS[m] || m}</th>)}
                                  <th className="py-1 text-right font-medium">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {BREAKDOWN.filter(([, , , key]) => sample || key !== 'ad_spend').map(([label, fn, kind]) => (
                                  <tr key={label} className={kind === 'total' ? 'border-t font-semibold' : ''}>
                                    <td className="py-1">{label}{kind === 'estimate' && <span className="ml-2 text-xs text-amber-700 dark:text-amber-400">estimate</span>}</td>
                                    {Object.values(l.markets).map((s, i) => <td key={i} className={'py-1 ' + num}>{money(fn(s))}</td>)}
                                    <td className={'py-1 ' + num}>{money(fn(l))}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>How each line is worked out</CardTitle><CardDescription>What is real and what is still an estimate.</CardDescription></CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-[11rem_1fr]">
            {([['Revenue', 'revenue'], ['Product cost', 'product_cost'], ['Which warehouse', 'three_pl'], ['Duty and freight', 'duty_freight'], ['Pick and pack', 'pick_pack'],
              ['Postage', 'postage'], ['Payment fees', 'payment_fees'], ['Marketing', 'ad_spend'], ['Cancelled and returned', 'cancelled']] as [string, string][])
              .filter(([, k]) => notes[k] && (sample || k !== 'ad_spend')).map(([label, k]) => (
                <Fragment key={k}><dt className="font-medium">{label}</dt><dd className="text-muted-foreground">{notes[k]}</dd></Fragment>
              ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  )
}
