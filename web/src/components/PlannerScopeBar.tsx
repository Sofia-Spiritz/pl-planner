import { Button } from '@/components/ui/button'
import { fmtDay, MARKETS } from '@/lib/data'
import { defaultScope, usePlannerScope } from '@/lib/planner-scope'

export function PlannerScopeBar() {
  const { scope, change } = usePlannerScope()
  const selectClass = 'h-9 rounded-md border bg-background px-2 text-sm'
  return <section aria-label="Shared planner filters" className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border bg-card p-3">
    <label className="grid gap-1 text-xs font-medium">Market
      <select className={selectClass} value={scope.market} onChange={event => change({ market: event.target.value })}>
        <option value="">All markets</option>
        {Object.entries(MARKETS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        {scope.market && !MARKETS[scope.market] && <option value={scope.market}>{scope.market}</option>}
      </select>
    </label>
    <label className="grid gap-1 text-xs font-medium">Product category
      <select className={selectClass} value={scope.category} onChange={event => change({ category: event.target.value })}>
        <option value="">All products</option><option>Bags</option><option>Glasses cases</option>
      </select>
    </label>
    <p className="pb-2 text-xs text-muted-foreground" aria-live="polite">{scope.range
      ? fmtDay(scope.range[0]) + ' – ' + fmtDay(scope.range[1], true)
      : 'Dates follow each view until you select a range.'}</p>
    <Button type="button" size="sm" variant="outline" className="sm:ml-auto" disabled={!scope.range && !scope.market && !scope.category}
      onClick={() => change({ ...defaultScope, range: undefined })}>Clear shared filters</Button>
  </section>
}
