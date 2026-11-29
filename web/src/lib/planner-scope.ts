import { createContext, useContext } from 'react'
import type { DateRange } from '@/components/DateRangeSlider'
import { monthEnd } from '@/lib/data'

export type Scope = { range?: DateRange; market: string; category: string }
export const defaultScope: Scope = { market: '', category: '' }
export const PlannerScope = createContext<{ scope: Scope; change: (next: Partial<Scope>) => void }>({
  scope: defaultScope, change: () => {},
})
export const usePlannerScope = () => useContext(PlannerScope)

export function marketKey(value: string) {
  const market = value.trim().toUpperCase()
  if (['AU', 'AUS', 'AUSTRALIA'].includes(market)) return 'AU'
  if (['UK', 'GB', 'UNITED KINGDOM'].includes(market)) return 'UK'
  if (['US', 'USA', 'UNITED STATES'].includes(market)) return 'US'
  return market === 'ALL MARKETS' ? '' : value
}

export function categoryKey(value: string) {
  const name = value.trim().toLowerCase()
  if (['bags', 'alba', 'alba plus', 'lyla', 'elara'].includes(name)) return 'Bags'
  if (name === 'glasses cases' || name === 'glasses case') return 'Glasses cases'
  return ''
}

export function includesMonth(range: DateRange | undefined, month: string) {
  return !range || (month <= range[1] && monthEnd(month) >= range[0])
}

export function monthSelection(range: DateRange | undefined): DateRange | undefined {
  return range && [range[0].slice(0, 7) + '-01', range[1].slice(0, 7) + '-01']
}
