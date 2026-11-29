// The app shell: sign-in or demo first, then a side menu with Sheets, Marketing funnel and Data notes.
import { useCallback, useEffect, useState } from 'react'
import { BookOpen, FileCheck2, GitCompareArrows, LogOut, Moon, Package, Sheet as SheetIcon, Sun, TrendingUp } from 'lucide-react'
import { Ring } from 'loading-dev'
import { toast } from 'sonner'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger,
} from '@/components/ui/sidebar'
import { PlannerScopeBar } from '@/components/PlannerScopeBar'
import { defaultScope, PlannerScope, type Scope } from '@/lib/planner-scope'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { demo, live, sb, type Provider } from '@/lib/data'
import { FunnelPage } from '@/pages/Funnel'
import { ProfitEvidencePage } from '@/pages/ProfitEvidence'
import { NotesPage } from '@/pages/Notes'
import { ReconciliationPage } from '@/pages/Reconciliation'
import { SheetsPage } from '@/pages/Sheets'
import { SignInPage } from '@/pages/SignIn'
import { SkusPage } from '@/pages/Skus'

type Page = 'sheets' | 'funnel' | 'skus' | 'evidence' | 'reconciliation' | 'notes'
const PAGES: { id: Page; label: string; icon: typeof SheetIcon }[] = [
  { id: 'evidence', label: 'Profit evidence', icon: FileCheck2 },
  { id: 'skus', label: 'SKU profit', icon: Package },
  { id: 'reconciliation', label: 'Reconciliation', icon: GitCompareArrows },
  { id: 'funnel', label: 'Marketing funnel', icon: TrendingUp },
  { id: 'sheets', label: 'Sheets', icon: SheetIcon },
  { id: 'notes', label: 'Data notes', icon: BookOpen },
]
const pageFromHash = (): Page => {
  const h = location.hash.replace('#', '')
  return PAGES.some((p) => p.id === h) ? (h as Page) : PAGES[0].id
}

// Light or dark, remembered in this browser only.
function readTheme() {
  try { return localStorage.getItem('pl-theme') === 'dark' } catch { return false }
}

export default function App() {
  const [provider, setProvider] = useState<Provider | null>(null)
  const [scope, setScope] = useState<Scope>(defaultScope)
  const change = useCallback((next: Partial<Scope>) => setScope(previous => ({ ...previous, ...next })), [])
  const [checking, setChecking] = useState(true)
  const [page, setPage] = useState<Page>(pageFromHash)
  const [dark, setDark] = useState(readTheme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    try { localStorage.setItem('pl-theme', dark ? 'dark' : 'light') } catch { /* private window */ }
  }, [dark])

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => {
      if (data.session) setProvider(live)
      setChecking(false)
    }).catch(() => setChecking(false))
  }, [])

  useEffect(() => {
    const onHash = () => setPage(pageFromHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const go = useCallback((p: Page) => { location.hash = p; setPage(p) }, [])

  async function leave() {
    if (provider?.mode === 'live') await sb.auth.signOut()
    setProvider(null)
    setScope(defaultScope)
    toast(provider?.mode === 'live' ? 'Signed out' : 'Left the demo')
  }

  let body
  if (checking) body = <div className="grid min-h-svh place-items-center"><Ring size={32} /></div>
  else if (!provider) body = (
    <SignInPage
      onSignedIn={() => { setProvider(live); toast.success('Signed in') }}
      onDemo={() => {
        setProvider(demo())
        if (!location.hash) go('funnel')
      }}
    />
  )
  else {
    const current = PAGES.find((p) => p.id === page)!
    body = (
      <PlannerScope.Provider value={{ scope, change }}>
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="px-4 py-4 group-data-[collapsible=icon]:px-2">
            <div className="text-[10px] font-semibold tracking-widest uppercase opacity-70 group-data-[collapsible=icon]:hidden">Sofia &amp; Spiritz</div>
            <div className="text-lg font-bold group-data-[collapsible=icon]:hidden">P&amp;L Planner</div>
            <div className="hidden text-sm font-bold group-data-[collapsible=icon]:block">PL</div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarMenu>
                {PAGES.map((p) => (
                  <SidebarMenuItem key={p.id}>
                    <SidebarMenuButton isActive={page === p.id} tooltip={p.label} onClick={() => go(p.id)}>
                      <p.icon /><span>{p.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={dark ? 'Light mode' : 'Dark mode'} onClick={() => setDark(!dark)}>
                  {dark ? <Sun /> : <Moon />}<span>{dark ? 'Light mode' : 'Dark mode'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={provider.mode === 'live' ? 'Sign out' : 'Leave demo'} onClick={leave}>
                  <LogOut /><span>{provider.mode === 'live' ? 'Sign out' : 'Leave demo'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur">
            <SidebarTrigger />
            <Separator orientation="vertical" className="mx-1 h-5" />
            <h1 className="text-base font-semibold">{current.label}</h1>
            {provider.mode === 'demo' && page !== 'reconciliation' && <Badge variant="secondary" className="ml-auto bg-amber-100 text-amber-800">Demo · sample data</Badge>}
          </header>
          <div className="min-w-0 p-4 md:p-6">
            {page !== 'sheets' && page !== 'notes' && (provider.mode === 'live' || page !== 'evidence') && <PlannerScopeBar />}
            {page === 'sheets' && <SheetsPage provider={provider} />}
            {page === 'funnel' && <FunnelPage provider={provider} dark={dark} />}
            {page === 'skus' && <SkusPage provider={provider} />}
            {page === 'evidence' && <ProfitEvidencePage mode={provider.mode} />}
            {page === 'reconciliation' && <ReconciliationPage mode={provider.mode} />}
            {page === 'notes' && <NotesPage provider={provider} />}
          </div>
        </SidebarInset>
      </SidebarProvider>
      </PlannerScope.Provider>
    )
  }

  return (
    <TooltipProvider>
      {body}
      <Toaster theme={dark ? 'dark' : 'light'} position="bottom-right" />
    </TooltipProvider>
  )
}
