import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { fmtDay, MARKETS, money2, sb } from '@/lib/data'
import type { DateRange } from '@/components/DateRangeSlider'

const columns = 'row_no,day,order_ref,market,sku,line_type,units,gross,discounts,reversals,net_sales,tax,shipping,total'
const pageSize = 25
const money = (pence: number) => money2(pence / 100)

type SaleLine = {
  row_no: number; day: string; order_ref: string; market: string; sku: string; line_type: string;
  units: number; gross: number; discounts: number; reversals: number; net_sales: number;
  tax: number; shipping: number; total: number
}
type Result = { key: string; rows: SaleLine[]; count: number; error: boolean }

export function ShopifyOrderDrill({ sku, range, market }: { sku: string; range: DateRange; market: string }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState('')
  const [result, setResult] = useState<Result>()
  const [retry, setRetry] = useState(0)
  const [from, through] = range
  const orderDigits = query.trim().replace(/^#/, '')
  const validSearch = /^\d*$/.test(orderDigits)
  const key = JSON.stringify([from, through, market, sku, order, page, orderDigits, retry])

  useEffect(() => {
    if (!open || (!order && !validSearch)) return
    const controller = new AbortController()
    async function read() {
      let source = sb.from('planner_shopify_lines').select(columns, { count: 'exact' })
      if (order) source = source.eq('order_ref', order)
      else {
        source = source.eq('sku', sku).eq('line_type', 'product').gte('day', from).lte('day', through)
        if (market) source = source.eq('market', market)
        if (orderDigits) source = source.like('order_ref', '#' + orderDigits + '%')
      }
      const { data, count, error } = await source.order('day').order('row_no')
        .range(page * pageSize, (page + 1) * pageSize - 1).abortSignal(controller.signal)
      if (!controller.signal.aborted) setResult({ key, rows: data ?? [], count: count ?? 0, error: Boolean(error) })
    }
    void read().catch(() => {
      if (!controller.signal.aborted) setResult({ key, rows: [], count: 0, error: true })
    })
    return () => controller.abort()
  }, [open, order, from, through, market, sku, orderDigits, validSearch, page, key])

  const current = result?.key === key ? result : undefined
  if (!open) return <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Show Shopify order lines</Button>

  const activePage = current?.count ? page + 1 : 0
  const pages = current?.count ? Math.ceil(current.count / pageSize) : 0
  return <section className="space-y-3 rounded-lg border p-3" aria-label="Shopify order drill-down">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{order ? 'Shopify order ' + order : 'Shopify order lines for ' + sku}</h3>
      {order
        ? <Button variant="outline" size="sm" onClick={() => { setOrder(''); setPage(0) }}><ArrowLeft /> Back to SKU orders</Button>
        : <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Hide order lines</Button>}
    </div>
    <p className="text-xs text-muted-foreground">{order
      ? 'Sales and refund lines for this order within the available Shopify export, including other products and shipping where recorded.'
      : fmtDay(from) + ' – ' + fmtDay(through, true) + ' · ' + (MARKETS[market] || market || 'All markets') + '. Select an order reference to see its other lines.'}</p>
    {!order && <Input type="search" inputMode="numeric" aria-label="Search Shopify order reference" placeholder="Search by order number"
      className="max-w-sm" value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} />}
    {!order && !validSearch ? <p role="status" className="text-sm text-muted-foreground">Enter an order number using digits.</p>
      : !current ? <p role="status" className="text-sm text-muted-foreground">Loading Shopify lines…</p>
      : current.error ? <div className="flex items-center gap-2"><p role="status" className="text-sm text-muted-foreground">Could not load Shopify lines.</p>
        <Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>Retry</Button></div>
      : !current.rows.length ? <p role="status" className="text-sm text-muted-foreground">No Shopify lines match this selection.</p>
      : <>
        <Table>
          <TableHeader><TableRow>{(order ? ['Day', 'SKU and type', 'Units', 'Net sales', 'Tax', 'Shipping', 'Shopify total']
            : ['Day', 'Order', 'Market', 'Units', 'Discounts', 'Reversals', 'Net sales', 'Tax']).map((header, i) =>
            <TableHead key={header} className={i > (order ? 1 : 2) ? 'text-right' : undefined}>{header}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{current.rows.map(row => <TableRow key={row.row_no}>
            <TableCell className="whitespace-nowrap">{fmtDay(row.day)}</TableCell>
            {order ? <TableCell><span>{row.sku === '(unmapped)' ? '—' : row.sku}</span><span className="ml-2 text-xs text-muted-foreground capitalize">{row.line_type}</span></TableCell>
              : <><TableCell><Button variant="ghost" size="sm" className="-ml-2" onClick={() => { setOrder(row.order_ref); setPage(0) }}>{row.order_ref}</Button></TableCell>
                <TableCell>{MARKETS[row.market] || row.market}</TableCell></>}
            <TableCell className="text-right tabular-nums">{row.units.toLocaleString('en-GB')}</TableCell>
            {(order ? [row.net_sales, row.tax, row.shipping, row.total] : [row.discounts, row.reversals, row.net_sales, row.tax]).map((amount, index) =>
              <TableCell key={index} className="text-right whitespace-nowrap tabular-nums">{money(amount)}</TableCell>)}
          </TableRow>)}</TableBody>
        </Table>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{current.count.toLocaleString('en-GB')} lines · Page {activePage} of {pages}</span>
          {pages > 1 && <div className="flex gap-1">
            <Button size="sm" variant="outline" aria-label="Previous order lines page" disabled={page === 0}
              onClick={() => setPage(value => value - 1)}><ChevronLeft /></Button>
            <Button size="sm" variant="outline" aria-label="Next order lines page" disabled={activePage >= pages}
              onClick={() => setPage(value => value + 1)}><ChevronRight /></Button>
          </div>}
        </div>
      </>}
  </section>
}
