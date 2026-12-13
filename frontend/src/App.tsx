import { useEffect, useRef, useState } from 'react'
import {
  filters,
  getActivity,
  getDetail,
  reviewRequest,
  ToolCallApiError,
  type Activity,
  type ActivityQuery,
  type Detail,
  type Filter,
} from './api/toolCalls'
import ActivityList, { agentLabel } from './components/ActivityList'
import ApprovalDetails, { type ApprovalAction } from './components/ApprovalDetails'
import GatewayInfo from './components/GatewayInfo'
import Simulator from './components/Simulator'
import ThemeSwitch from './components/ThemeSwitch'
import './App.css'

const initial: ActivityQuery = { q: '', day: '', agent: '', status: 'all', offset: 0 }
const metrics: Filter[] = ['all', 'pending', 'allow', 'block', 'approved', 'denied']
const tokenKey = 'agentguard-reviewer'

function Mark() {
  return (
    <svg className="mark" aria-hidden="true" viewBox="0 0 28 32">
      <path fill="currentColor" d="M14 1 27 6v9q0 10-13 16Q1 25 1 15V6Z" />
      <path fill="none" stroke="var(--surface)" strokeWidth="3" d="m7 15 5 5 9-10" />
    </svg>
  )
}

function message(error: unknown) {
  return error instanceof Error && error.name !== 'TimeoutError'
    ? error.message
    : 'Request timed out. Try again.'
}

function Dashboard({ signOut, expired }: { signOut: () => void; expired: () => void }) {
  const [query, setQuery] = useState(initial)
  const [search, setSearch] = useState('')
  const [snapshot, setSnapshot] = useState<{ data: Activity; query: ActivityQuery; at: number }>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [auto, setAuto] = useState(false)
  const [firstLoad] = useState(Date.now)
  const [now, setNow] = useState(Date.now)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [detailError, setDetailError] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  const feed = useRef<HTMLHeadingElement>(null)
  const lock = useRef(false)
  const position = useRef(0)
  const focusAfterLoad = useRef(false)
  const refresh = () => {
    setLoading(true)
    setError('')
    setRevision((r) => r + 1)
  }
  // Keep counts and rows from the same successful response until the next one arrives.
  const data = snapshot?.data
  const displayed = snapshot?.query ?? query
  const count = data?.counts[displayed.status] ?? 0
  const switching = !!snapshot && displayed !== query
  const changingDetail = !!detail && selected !== detail.request_id

  function change(update: Partial<ActivityQuery>) {
    setLoading(true)
    setError('')
    setQuery((q) => ({ ...q, offset: 0, ...update }))
  }

  useEffect(() => {
    if (query.q === search) return
    const timer = setTimeout(() => change({ q: search }), 250)
    return () => clearTimeout(timer)
  }, [search, query.q])

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
      if (auto && !document.hidden && !lock.current) refresh()
    }, 30000)
    return () => clearInterval(timer)
  }, [auto])

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    getActivity(query, signal)
      .then((result) => {
        if (controller.signal.aborted) return
        if (!result.items.length && query.offset) {
          change({ offset: 0 })
          return
        }
        setSnapshot({ data: result, query, at: Date.now() })
        setNow(Date.now())
        setLoading(false)
      })
      .catch((e) => {
        if (controller.signal.aborted) return
        if (e instanceof ToolCallApiError && (e.status === 401 || e.status === 403)) return expired()
        setError(message(e))
        setLoading(false)
      })
    return () => controller.abort()
  }, [query, revision, expired])

  useEffect(() => {
    if (!selected || saving) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    getDetail(selected, signal)
      .then((item) => {
        if (controller.signal.aborted) return
        setDetail(item)
        setDetailError('')
      })
      .catch((e) => {
        if (!controller.signal.aborted) setDetailError(message(e))
      })
    return () => controller.abort()
  }, [selected, revision, saving])

  function showHeading() {
    heading.current?.focus({ preventScroll: true })
    if (window.innerWidth <= 992) heading.current?.scrollIntoView?.({ block: 'start' })
    else if (heading.current) heading.current.closest('.inspector')?.scrollTo?.(0, 0)
  }

  useEffect(() => {
    if (!focusAfterLoad.current || !(detail?.request_id === selected || detailError)) return
    focusAfterLoad.current = false
    if (document.activeElement === heading.current) showHeading()
  }, [detail, detailError, selected])

  function open(id: string) {
    if (lock.current) return
    previous.current = document.activeElement as HTMLElement
    position.current = window.scrollY
    focusAfterLoad.current = id !== selected || !detail
    setSelected(id)
    setNotice('')
    if (detailError) refresh()
    setDetailError('')
    requestAnimationFrame(() => {
      if (heading.current?.closest('.inspecting')) showHeading()
    })
  }

  function back() {
    focusAfterLoad.current = false
    setSelected(null)
    setDetail(null)
    setNotice('')
    setDetailError('')
    const target = previous.current?.isConnected ? previous.current : feed.current
    if (window.scrollY !== position.current) window.scrollTo(0, position.current)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'nearest' })
  }

  async function decide(action: ApprovalAction) {
    if (!selected || changingDetail || lock.current) return
    lock.current = true
    setSaving(true)
    setNotice('')
    try {
      const saved = await reviewRequest(selected, action)
      setDetail(saved)
      setNotice(
        action === 'approve'
          ? 'Approved and saved to the simulated outbox.'
          : 'Denied. No delivery simulated.',
      )
    } catch (e) {
      setNotice(
        e instanceof ToolCallApiError && e.status === 409
          ? e.message
          : 'Could not confirm your review. Check the latest status before retrying. ' + message(e),
      )
      setDetail(null)
    } finally {
      lock.current = false
      setSaving(false)
      refresh()
      heading.current?.focus()
    }
  }

  return (
    <>
      <header>
        <div className="brand">
          <Mark />
          AgentGuard
        </div>
        <span className="demo">Local demo · No real email</span>
        <span className={error ? 'connection offline' : snapshot ? 'connection online' : 'connection'}>
          {error ? 'Activity unavailable' : snapshot ? 'Connected' : 'Connecting…'}
        </span>
        <ThemeSwitch />
        <button onClick={signOut}>Sign out</button>
      </header>
      <div className="intro">
        <div>
          <h1>Agent security gateway</h1>
          <p>Inspect tool calls and review actions before simulated execution.</p>
        </div>
        <div className="actions">
          <GatewayInfo data={data} refresh={refresh} />
          <Simulator
            denied={data?.policy ? [...data.policy.denied, ...data.policy.extra] : []}
            notesEnabled={!!snapshot?.data.notesEnabled}
            onSaved={() => {
              setSearch('')
              change(initial)
              refresh()
            }}
            onOpen={open}
          />
        </div>
      </div>
      <div className="metrics" role="group" aria-label="Filter by outcome">
        {metrics.map((status) => (
          <button
            key={status}
            className={status}
            aria-pressed={query.status === status}
            onClick={() => change({ status })}
          >
            <span>{filters[status]}</span> <strong>{data?.counts[status] ?? '—'}</strong>
          </button>
        ))}
      </div>
      {displayed.status === 'findings' && data?.signals && (
        <section className="signals" aria-label="Security findings across matching requests">
          <span>
            <strong>{data.signals.injection}</strong> Prompt injection
          </span>
          <span>
            <strong>{data.signals.sensitive}</strong> Sensitive data
          </span>
          <span>
            <strong>{data.signals.escalated}</strong> Escalated to review
          </span>
          <small>One request can match multiple checks.</small>
        </section>
      )}
      <div className={'panels' + (selected ? ' inspecting' : '')}>
        <section aria-labelledby="activity" aria-busy={loading}>
          <div className="bar">
            <h2 id="activity" ref={feed} tabIndex={-1}>
              Activity
            </h2>
            <button
              className="utility"
              aria-pressed={query.status === 'findings'}
              onClick={() => change({ status: query.status === 'findings' ? 'all' : 'findings' })}
            >
              Findings ({data?.counts.findings ?? '—'})
            </button>
            <button
              className="utility"
              aria-pressed={query.status === 'outbox'}
              onClick={() => change({ status: query.status === 'outbox' ? 'all' : 'outbox' })}
            >
              <svg
                width="16"
                height="16"
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 5h16l2 9v5H2v-5zM2 14h6l2 2h4l2-2h6" />
              </svg>
              Outbox ({data?.counts.outbox ?? '—'})
            </button>
            <button className="utility" disabled={loading} onClick={refresh}>
              <svg
                width="16"
                height="16"
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6" />
              </svg>
              Refresh
            </button>
          </div>
          <div className="search">
            <label className="query">
              <svg
                width="16"
                height="16"
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="10" cy="10" r="7" />
                <path d="m15 15 6 6" />
              </svg>
              <input
                type="search"
                aria-label="Search requests"
                placeholder="Search requests"
                title="Search by recipient, subject, agent or ID"
                maxLength={200}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              value={query.agent}
              aria-label="Filter by agent"
              onChange={(e) => change({ agent: e.target.value })}
            >
              <option value="">All agents</option>
              {snapshot?.data.agents.map((a) => (
                <option key={a} value={a}>
                  {agentLabel(a)}
                </option>
              ))}
            </select>
            <label>
              UTC{' '}
              <input
                type="date"
                value={query.day}
                onChange={(e) => change({ day: e.target.value })}
                aria-label="Date in UTC"
              />
            </label>
          </div>
          <div className="bar meta">
            <span>
              {filters[displayed.status]}{' '}
              {count > 0 &&
                displayed.offset + 1 + '–' + (displayed.offset + (data?.items.length ?? 0)) + ' of ' + count}
            </span>
            <button
              className="clear-filters"
              disabled={!search && !query.day && !query.agent && query.status === 'all'}
              onClick={() => {
                setSearch('')
                change(initial)
              }}
            >
              Clear filters
            </button>
            <label>
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />{' '}
              Auto-refresh 30s
            </label>
          </div>
          {error && (
            <p role="alert">
              {error} {data && 'Showing the last successful result.'} <button onClick={refresh}>Retry</button>
            </p>
          )}
          {data &&
            (data.items.length ? (
              <ActivityList
                items={data.items}
                onSelect={open}
                selected={selected}
                now={now}
                firstLoad={firstLoad}
              />
            ) : (
              !error &&
              !loading && (
                <p className="empty">
                  {query.status !== 'all' || query.q || query.agent || query.day
                    ? 'No matches. Clear filters to see all requests.'
                    : 'No activity yet. Choose Simulate request to try an example.'}
                </p>
              )
            ))}
          {data && count > 20 && (
            <div className="actions">
              <button
                disabled={switching || !query.offset}
                onClick={() => change({ offset: query.offset - 20 })}
              >
                Previous
              </button>
              <button
                disabled={switching || query.offset + 20 >= count}
                onClick={() => change({ offset: query.offset + 20 })}
              >
                Next
              </button>
            </div>
          )}
          <small className="last-updated" role="status">
            {loading
              ? 'Loading activity…'
              : snapshot && 'Last updated ' + new Date(snapshot.at).toLocaleTimeString()}
          </small>
        </section>
        <section className="inspector" aria-labelledby="details" aria-busy={changingDetail && !detailError}>
          <div className="bar">
            <h2 id="details" tabIndex={-1} ref={heading}>
              Request details
            </h2>
            {selected && (
              <button disabled={saving} onClick={back}>
                Back to activity
              </button>
            )}
          </div>
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          {detailError && (
            <p role="alert">
              {detailError} <button onClick={refresh}>Retry</button>
            </p>
          )}
          {!selected ? (
            <div className="empty">
              <svg
                className="empty-icon"
                aria-hidden="true"
                width="48"
                height="48"
                viewBox="0 0 48 48"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <rect x="7" y="6" width="28" height="36" rx="5" />
                <path d="M14 15h14M14 22h8M14 29h5" />
                <circle cx="33" cy="31" r="8" fill="var(--surface)" />
                <path d="m39 37 6 6" />
              </svg>
              <h3>{data?.counts.pending ? `${data.counts.pending} awaiting review` : 'Choose a request'}</h3>
              <p>Select a request to inspect its policy decision and history.</p>
              {!!data?.counts.pending && query.status !== 'pending' && (
                <button onClick={() => change({ status: 'pending' })}>Show pending requests</button>
              )}
            </div>
          ) : detail && !(changingDetail && detailError) ? (
            <ApprovalDetails
              key={detail.request_id}
              request={detail}
              onDecision={decide}
              busy={saving}
              stale={changingDetail || !!detailError}
            />
          ) : (
            !detailError && <p role="status">Loading request…</p>
          )}
        </section>
      </div>
    </>
  )
}

function App() {
  const [signedIn, setSignedIn] = useState(() => !!sessionStorage.getItem(tokenKey))
  const [invalid, setInvalid] = useState(false)
  function signOut() {
    sessionStorage.removeItem(tokenKey)
    setSignedIn(false)
  }
  return (
    <main>
      {signedIn ? (
        <Dashboard
          signOut={signOut}
          expired={() => {
            setInvalid(true)
            signOut()
          }}
        />
      ) : (
        <section className="login">
          <Mark />
          <h1>AgentGuard</h1>
          <p>Inspect agent tool calls, investigate security findings and review simulated actions.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              sessionStorage.setItem(tokenKey, String(new FormData(e.currentTarget).get('token')).trim())
              setSignedIn(true)
            }}
          >
            <label>
              Reviewer token <input name="token" type="password" autoComplete="current-password" required />
            </label>
            <p>Use your reviewer credential. It stays in this tab.</p>
            {invalid && <p role="alert">Enter a valid reviewer token to continue.</p>}
            <button className="primary">Open dashboard</button>
          </form>
        </section>
      )}
    </main>
  )
}

export default App
