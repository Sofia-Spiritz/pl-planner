import { CalendarRange } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { addDays, fmtDay, ms } from '@/lib/data'

export type DateRange = readonly [string, string]

export function daysBetween(from: string, through: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(through) || ms(through) - ms(from) > 3660 * 864e5) return []
  const days = []
  for (let day = from; day <= through; day = addDays(day, 1)) days.push(day)
  return days
}

export function includesDay(range: DateRange | undefined, day: string) {
  return !range || (day >= range[0] && day <= range[1])
}

type Props = {
  dates: string[]
  range?: DateRange
  onChange: (range: DateRange) => void
  label?: string
  format?: (day: string) => string
  single?: boolean
}

export function DateRangeSlider({ dates, range, onChange, label = 'Date range', format = day => fmtDay(day, true), single }: Props) {
  if (!dates.length) return null
  const last = dates.length - 1
  const through = range ? Math.max(0, dates.findLastIndex(day => day <= range[1])) : last
  const first = range ? dates.findIndex(day => day >= range[0]) : 0
  const from = single ? through : Math.min(first < 0 ? last : first, through)

  function control(start: boolean) {
    const index = start ? from : through
    return <label className="grid gap-1 text-xs text-muted-foreground">
      <span className="flex justify-between gap-2"><span>{single ? 'Selected period' : start ? 'From' : 'Through'}</span><span className="text-foreground">{format(dates[index])}</span></span>
      <input type="range" aria-label={label + (single ? ' selection' : start ? ' start' : ' end')}
        aria-valuetext={format(dates[index])} min={0} max={last} value={index}
        onChange={event => {
          const value = +event.target.value
          if (single) onChange([dates[value], dates[value]])
          else if (start) onChange([dates[Math.min(value, through)], dates[through]])
          else onChange([dates[from], dates[Math.max(from, value)]])
        }} className="h-6 w-full cursor-pointer accent-primary" />
    </label>
  }

  return <fieldset className="min-w-0 rounded-xl border bg-card px-4 pt-2 pb-3">
    <legend className="px-2 text-sm font-medium"><span className="inline-flex items-center gap-1.5"><CalendarRange className="size-4 text-muted-foreground" />{label}</span></legend>
    {last === 0 ? <p className="text-sm text-muted-foreground">Available: {format(dates[0])}</p> : <div className="grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className={single ? '' : 'grid gap-x-6 gap-y-1 sm:grid-cols-2'}>
        {!single && control(true)}{control(false)}
      </div>
      <Button type="button" size="sm" variant="outline" disabled={single ? through === last : from === 0 && through === last}
        onClick={() => onChange([dates[single ? last : 0], dates[last]])}>{single ? 'Latest period' : 'Full range'}</Button>
    </div>}
  </fieldset>
}
