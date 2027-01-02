import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react'
import { lazyPart } from '@renderer/components/lazy-part'
import { PartBoundary } from '@renderer/components/part-boundary'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  UserIcon,
  DashboardSquare01Icon,
  Settings01Icon,
  Invoice01Icon,
  Activity01Icon,
  Layers01Icon,
  Film02Icon,
  Sun01Icon,
  Moon02Icon,
  RefreshIcon,
  Menu01Icon,
} from '@hugeicons/core-free-icons'
import { CatalogEditor } from './catalog-editor'
import { PausedDrafts } from './paused-drafts'
import { GlideList } from '@renderer/components/glide-list'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { StaffLogin } from './staff-login'
import { MemberAccount } from './member-account'
import fox from '@renderer/assets/kettu-fox.svg'
import type { StaffData } from '@shared/operations'
import en from '@shared/locales/en/operations.json'
import zh from '@shared/locales/zh-CN/operations.json'
import { Editor } from './admin-actions'
import { type Draft, type Submission } from './draft'
import { AdminViews, type Go, type Page, type Route } from './admin-views'
import { Alert, Loading, Tag } from './display'
import { useWords } from './words'
import { api, DiscoverModels, memberPage, passwordMinimum } from './client'
import './portal.css'

const VideoAssets = lazyPart(() => import('./video-assets'))
const pages = {
  overview: DashboardSquare01Icon,
  users: UserIcon,
  orders: Invoice01Icon,
  models: Layers01Icon,
  videoAssets: Film02Icon,
  requests: Activity01Icon,
  settings: Settings01Icon,
}
const primaryPages = Object.keys(pages) as (keyof typeof pages)[]
const related: Partial<Record<Page, Page>> = {
  users: 'entries',
  orders: 'products',
  settings: 'events',
}
const first: Route = { view: 'overview', q: '', page: 0, filter: '' }
const reviewFromLink = () => /^#review=(V-[a-f0-9]{20})$/.exec(location.hash)?.[1]
function watchLink(read: () => void) {
  window.addEventListener('hashchange', read)
  return () => window.removeEventListener('hashchange', read)
}
const language = memberPage
  ? location.pathname.startsWith('/zh-CN/')
    ? 'zh-CN'
    : 'en'
  : (localStorage.getItem('ops-language') ?? (navigator.language.startsWith('zh') ? 'zh-CN' : 'en'))
void i18n.use(initReactI18next).init({
  lng: language,
  fallbackLng: 'en',
  defaultNS: 'operations',
  resources: { 'zh-CN': { operations: zh }, en: { operations: en } },
  interpolation: { escapeValue: false, defaultVariables: { passwordMinimum } },
})
function Preferences() {
  const { t } = useWords()
  const [dark, setDark] = useState(() =>
    localStorage.getItem('ops-theme')
      ? localStorage.getItem('ops-theme') === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches,
  )
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.lang = i18n.language
    document.title = t('brand') + ' · ' + t(memberPage ? 'myAccount' : 'platform')
  }, [dark, t])
  return (
    <div className="flex items-center gap-1">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          const lng = i18n.language === 'en' ? 'zh-CN' : 'en'
          if (!memberPage) localStorage.setItem('ops-language', lng)
          void i18n.changeLanguage(lng)
        }}
      >
        {t('language')}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('theme')}
        onClick={() => {
          localStorage.setItem('ops-theme', dark ? 'light' : 'dark')
          setDark(!dark)
        }}
      >
        <HugeiconsIcon icon={dark ? Sun01Icon : Moon02Icon} strokeWidth={1.9} />
      </Button>
    </div>
  )
}
function SignIn({ start, changed }: { start: (token: string) => void; changed: boolean }) {
  const linkedReview = useSyncExternalStore(watchLink, reviewFromLink)
  const { t } = useWords()
  return (
    <main className="flex min-h-dvh flex-col bg-radial from-(--bg-app) to-(--bg-sidebar) text-ui">
      <header className="flex items-center justify-between gap-2 p-4 sm:px-8 sm:py-6">
        <div className="flex items-center gap-3">
          <span className="font-display text-lg font-bold tracking-tight">{t('brand')}</span>
          <span className="border-l border-default pl-3 text-(--text-secondary)">
            {t(memberPage ? 'myAccount' : 'platform')}
          </span>
        </div>
        <Preferences />
      </header>
      <div className="grid flex-1 place-items-center px-4 py-8 sm:pb-24">
        <section className="grid w-full max-w-sm min-w-0 gap-6 rounded-3xl border border-default bg-(--bg-surface) p-6 shadow-lg sm:p-8">
          {memberPage ? (
            <MemberAccount />
          ) : (
            <StaffLogin start={start} review={!!linkedReview} changed={changed} />
          )}
        </section>
      </div>
    </main>
  )
}
function Console({ token, logout }: { token: string; logout: (changed?: boolean) => void }) {
  const { t, word, date } = useWords()
  const linkedReview = reviewFromLink()
  const [route, navigate] = useState<Route>(
    linkedReview ? { ...first, view: 'reviews', q: linkedReview, record: linkedReview } : first,
  )
  const [query, change] = useState(linkedReview ?? '')
  const [loaded, update] = useState<{ route: Route; data: StaffData } | null>(null)
  const [error, setError] = useState('')
  const [revision, refresh] = useState(0)
  const [draft, open] = useState<Draft | null>(null)
  const [paused, keep] = useState<Draft[]>([])
  const [review, setReview] = useState('')
  const [notice, setNotice] = useState('')
  const [trail, setTrail] = useState<Route[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const data = loaded?.route === route ? loaded.data : null
  const { view, page, q, filter } = route
  const secondary = related[view]
  const go: Go = (view, q = '', filter = '', record, source) => {
    setMenuOpen(false)
    if (linkedReview && linkedReview !== record) history.replaceState(null, '', location.pathname)
    setTrail((previous) => [...previous.slice(-29), source ?? route])
    navigate({ view, q, filter, record, page: 0 })
    change(q)
    setNotice('')
    window.scrollTo({ top: 0 })
  }
  const followLink = useEffectEvent(() => {
    const id = reviewFromLink()
    if (id) go('reviews', id, '', id)
  })
  useEffect(() => watchLink(() => followLink()), [])
  useEffect(() => {
    let alive = true
    const read = () => {
      const params = new URLSearchParams({ view, q, filter, page: String(page) })
      void api<StaffData>('staff/data?' + params, token)
        .then((data) => {
          if (alive) {
            update({ route, data })
            setError('')
          }
        })
        .catch((error) => {
          if (alive) {
            if (error.message === 'unauthorized') logout()
            else setError(error.message)
          }
        })
    }
    read()
    const timer = setInterval(() => {
      if (!document.hidden) read()
    }, 30000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [route, token, view, q, filter, page, revision, logout])
  const submit = async (body: Submission) => {
    if (body.action === 'changePassword') {
      await api('staff/password', token, body.values)
      logout(true)
      return
    }
    if (body.action === 'dailyReport') {
      const { csv, from, to } = await api<{ csv: string; from: string; to: string }>(
        'staff/report',
        token,
        { days: body.values.days, reason: body.reason },
      )
      const file = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = file
      link.download = 'kettu-' + from + '-' + to + '.csv'
      link.click()
      setTimeout(() => URL.revokeObjectURL(file), 30000)
      setReview('')
      setNotice(t('reportSent'))
      return
    }
    const { reviewId } = await api<{ reviewId?: string }>('staff/command', token, body)
    setReview(reviewId ?? '')
    setNotice(t(reviewId ? 'sentForReview' : 'submitted'))
    refresh((n) => n + 1)
  }
  const search = ['users', 'orders', 'requests', 'events', 'entries', 'reviews'].includes(view)
  const callFilter = view === 'requests' && (filter === 'modelCode' || filter === 'channelCode')
  return (
    <div className="min-h-dvh bg-(--bg-sidebar) text-ui md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
      <aside className="flex min-w-0 flex-col gap-4 px-3 py-3 md:sticky md:top-0 md:h-dvh md:overflow-auto md:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-2">
          <div className="flex items-center gap-2">
            <img src={fox} alt="" draggable={false} className="size-8" />
            <div>
              <div className="text-base font-semibold tracking-tight">{t('brand')}</div>
              <div className="text-hint text-(--text-secondary)">{t('platform')}</div>
            </div>
          </div>
          <Button
            className="md:hidden"
            variant="outline"
            size="sm"
            aria-controls="ops-menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <HugeiconsIcon icon={Menu01Icon} strokeWidth={1.9} />
            {t(menuOpen ? 'closeMenu' : 'menu')}
          </Button>
        </div>
        <div
          id="ops-menu"
          className={(menuOpen ? 'flex' : 'hidden') + ' flex-1 flex-col gap-4 md:flex'}
        >
          <nav>
            <GlideList
              rows="button"
              className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-1"
            >
              {primaryPages
                .filter(
                  (key) =>
                    key !== 'videoAssets' ||
                    loaded?.data.role === 'owner' ||
                    loaded?.data.role === 'operator',
                )
                .map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-current={
                      key === view ||
                      related[key] === view ||
                      (view === 'reviews' && key === 'overview')
                        ? 'page'
                        : undefined
                    }
                    className="focus-ring relative flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-left aria-[current=page]:bg-(--bg-selected) aria-[current=page]:font-semibold"
                    onClick={() => go(key)}
                  >
                    <HugeiconsIcon icon={pages[key]} size={17} strokeWidth={1.9} />
                    {t(key)}
                    {key === 'overview' && !!data?.report.pending && (
                      <span className="ml-auto rounded-full bg-warning-tint px-2 text-hint text-warning">
                        {data.report.pending}
                      </span>
                    )}
                  </button>
                ))}
            </GlideList>
          </nav>
          <div className="mt-auto grid gap-3 border-t border-default px-2 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">{data?.actor}</p>
                <p className="text-hint text-(--text-secondary)">{data && word(data.role)}</p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void api('staff/logout', token, {}).catch(() => {})
                  logout()
                }}
              >
                {t('signOut')}
              </Button>
            </div>
          </div>
        </div>
      </aside>
      <main className="min-w-0 rounded-2xl border border-default bg-(--bg-app) md:m-2 md:ml-0">
        <div className="mx-auto grid max-w-screen-2xl gap-5 p-4 sm:p-7 lg:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid gap-1">
              <h1 className="text-2xl font-semibold tracking-tight">{t(view)}</h1>
              <p className="text-hint text-(--text-secondary)">
                {view === 'overview' ? t('daily') + ' · ' : ''}
                {data ? t('updated') + ' ' + date(data.report.at) : t('load')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Preferences />
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t('refresh')}
                onClick={() => refresh((n) => n + 1)}
              >
                <HugeiconsIcon icon={RefreshIcon} strokeWidth={1.9} />
              </Button>
              {secondary && (
                <Button variant="outline" size="sm" onClick={() => go(secondary)}>
                  {t(secondary)}
                </Button>
              )}
              {view !== 'overview' &&
                (q || route.record || filter || !primaryPages.some((key) => key === view)) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const prev = trail.at(-1) ?? first
                      setTrail(trail.slice(0, -1))
                      navigate(prev)
                      change(prev.q)
                      setNotice('')
                      window.scrollTo({ top: 0 })
                    }}
                  >
                    ← {t('back')}
                  </Button>
                )}
            </div>
          </div>
          {search && (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                go(
                  view,
                  query.trim(),
                  view === 'reviews' || (query.trim() && callFilter) ? filter : '',
                )
              }}
            >
              <Input
                placeholder={
                  callFilter
                    ? word(filter)
                    : t(
                        view === 'events'
                          ? 'searchAudit'
                          : view === 'reviews'
                            ? 'searchReview'
                            : 'lookup',
                      )
                }
                aria-label={t('search')}
                className="min-w-40 flex-1"
                value={query}
                maxLength={180}
                onChange={(e) => change(e.target.value)}
              />
              <Button type="submit">{t('search')}</Button>
              {view === 'reviews' && (
                <Button
                  type="button"
                  variant={filter ? 'secondary' : 'outline'}
                  aria-pressed={filter === 'pending'}
                  onClick={() => go('reviews', q, filter ? '' : 'pending')}
                >
                  {t('onlyPending')}
                </Button>
              )}
              {view === 'orders' && data && ['owner', 'finance'].includes(data.role) && (
                <Button
                  variant="outline"
                  type="button"
                  onClick={() =>
                    open({
                      action: 'dailyReport',
                      target: 'orders',
                      summary: t('reportHint'),
                      values: { days: 7 },
                    })
                  }
                >
                  {t('dailyReport')}
                </Button>
              )}
              {(q || filter) && (
                <Button variant="outline" type="button" onClick={() => go(view)}>
                  {t('reset')}
                </Button>
              )}
            </form>
          )}
          {!!notice && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-success-tint p-2 text-success"
            >
              <span>{notice}</span>
              {review && (
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => go('reviews', review, '', review)}
                  >
                    {t('seeApplication')}
                  </Button>
                  <a
                    href={'/admin#review=' + review}
                    target="_blank"
                    rel="noreferrer"
                    className="focus-ring rounded-md text-link"
                  >
                    {t('openForReview')} ↗
                  </a>
                </div>
              )}
              <Button variant="ghost" size="sm" onClick={() => setNotice('')}>
                {t('close')}
              </Button>
            </div>
          )}
          {error && <Alert code={error} retry={() => refresh((n) => n + 1)} />}
          {view === 'models' && data && paused.length > 0 && (
            <PausedDrafts
              data={data}
              drafts={paused}
              open={open}
              forget={(item) => keep((all) => all.filter((d) => item !== d))}
            />
          )}
          {view === 'videoAssets' && data ? (
            <PartBoundary fallback={<Loading />}>
              {data.videoAssets ? (
                <VideoAssets
                  rows={data.videoAssets}
                  token={token}
                  refresh={() => refresh((n) => n + 1)}
                  logout={logout}
                />
              ) : (
                <Alert code="unavailable" />
              )}
            </PartBoundary>
          ) : data ? (
            <AdminViews
              key={JSON.stringify(route)}
              data={data}
              route={route}
              go={go}
              open={open}
              paginate={(page) => navigate({ ...route, page })}
            />
          ) : (
            !error && <Loading />
          )}
          {data?.paymentsPaused && <Tag value="paymentsOff" />}
        </div>
      </main>
      {draft?.catalog ? (
        <CatalogEditor
          draft={draft}
          canConnect={!!data?.canConnect}
          products={data?.products}
          submit={submit}
          close={() => open(null)}
          pause={(item) => {
            keep((all) => [item, ...all])
            setNotice('')
            open(null)
          }}
        />
      ) : (
        draft && <Editor draft={draft} submit={submit} close={() => open(null)} />
      )}
    </div>
  )
}
export function App() {
  const [token, start] = useState('')
  const [changed, setChanged] = useState(false)
  if (!token) return <SignIn start={start} changed={changed} />
  return (
    <DiscoverModels
      value={(channel, protocol) => api('staff/provider-models', token, { channel, protocol })}
    >
      <Console
        token={token}
        logout={(changed = false) => {
          setChanged(changed)
          start('')
        }}
      />
    </DiscoverModels>
  )
}
