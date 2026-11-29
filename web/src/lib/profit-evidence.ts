import { sb } from '@/lib/data'

export type SkuSale = { month: string; sku: string; units: number | null; sales: number }
export type WeekSale = {
  day: string; market: string; sku: string; units: number; gross: number; discounts: number;
  reversals: number; sales: number; tax: number; lines: number
}
export type MailReport = {
  id: string; title: string; from: string; through: string; received: string;
  copies: number; issues: number; type: 'Snapshot' | 'Incomplete' | 'Unavailable'; lines: string[]
}
export type TradingRow = {
  month: string; market: string; segment: string; shopify_sales: number | null;
  net_revenue: number | null; ad_spend: number | null; contribution: number | null
}
export type ProfitEvidence = {
  version: 1
  asOf: string
  shopifyThrough: string
  dailyThrough: string
  catalog: Record<string, { title?: string; product: string; category: string }>
  sales: SkuSale[]
  week: {
    from: string; through: string; rows: WeekSale[]; lineCount: number; distinctOrderRefs: number; shopifyOrderCount: number;
    controls: { period: string; field: string; actual: number }[]
  }
  reports: MailReport[]
  trading: TradingRow[]
  adjustments: { id: number; priority: string; area: string; action: string }[]
  coverage: {
    monthlyChecks: number
    flowMatches: { label: string; month: string; unitDelta: number | null; penceDelta: number | null }[]
  }
  benchmark: Record<string, { landed: string | null; positiveUnits: number }>
}

export async function readProfitEvidence(signal: AbortSignal): Promise<ProfitEvidence | null> {
  const { data, error } = await sb.from('planner_evidence').select('payload')
    .eq('snapshot', 'profit').abortSignal(signal).maybeSingle()
  if (error) throw new Error('Could not load the private evidence snapshot.')
  if (!data) return null
  const snapshot = data.payload as ProfitEvidence
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.sales) || !Array.isArray(snapshot.week?.rows) || !Array.isArray(snapshot.reports)) {
    throw new Error('The profit evidence snapshot has an unsupported format.')
  }
  return snapshot
}
