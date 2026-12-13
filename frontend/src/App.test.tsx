// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import * as api from './api/toolCalls'

vi.mock(import('./api/toolCalls'), async (original) => ({
  ...(await original()),
  getActivity: vi.fn(),
  getDetail: vi.fn(),
  reviewRequest: vi.fn(),
  evaluateToolCall: vi.fn(),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => {
    resolve = accept
  })
  return { promise, resolve }
}
const pending: api.Detail = {
  request_id: 'external',
  agent_id: 'assistant_2',
  tool: 'email.send',
  arguments: { recipient: 'partner@example.org', subject: 'Update', body: 'Project update' },
  decision: 'approval_required',
  approval_status: 'pending',
  reason: 'External recipient requires review.',
  timestamp: '2026-12-01T12:00:00Z',
  evaluation: null,
  reviewer_id: null,
  reviewed_at: null,
  simulated_at: null,
}
const empty: api.Activity = {
  items: [],
  agents: [],
  counts: { all: 0, allow: 0, block: 0, pending: 0, approved: 0, denied: 0, outbox: 0, findings: 0 },
}
const activity = { ...empty, items: [pending], counts: { ...empty.counts, pending: 1, all: 1 } }
const history = vi.mocked(api.getActivity)
const evaluate = vi.mocked(api.evaluateToolCall)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const view = () => screen.findByRole('button', { name: /^partner@example.org/ })
const failed = new api.ToolCallApiError('unavailable', 'Unavailable', 503)

beforeEach(() => {
  sessionStorage.setItem('agentguard-reviewer', 'test')
  history.mockResolvedValue(activity)
  vi.mocked(api.getDetail).mockResolvedValue(pending)
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.resetAllMocks()
})

it('waits for history and suggests a simulator example when empty', async () => {
  const first = deferred<api.Activity>()
  history.mockReturnValueOnce(first.promise)
  render(<App />)
  expect(screen.getByText('Loading activity…')).toBeTruthy()
  expect(button('Refresh').hasAttribute('disabled')).toBe(true)
  first.resolve(empty)
  expect(await screen.findByText(/No activity yet/)).toBeTruthy()
})

it.each([405, 503])('retries an HTTP %i history failure without fallback rows', async (status) => {
  history.mockRejectedValueOnce(new api.ToolCallApiError('http', 'Unavailable', status))
  render(<App />)
  await screen.findByRole('alert')
  expect(screen.queryByText(/No activity yet/)).toBeNull()
  await userEvent.click(button('Retry'))
  expect(await view()).toBeTruthy()
})

it('does not show an empty message after a failed refresh', async () => {
  history.mockResolvedValueOnce(empty).mockRejectedValueOnce(failed)
  render(<App />)
  await screen.findByText(/No activity yet/)
  await userEvent.click(button('Refresh'))
  await screen.findByRole('alert')
  expect(screen.queryByText(/No activity yet/)).toBeNull()
})

it('preserves the last successful activity and selection on refresh failure', async () => {
  render(<App />)
  await userEvent.click(await view())
  history.mockRejectedValueOnce(failed)
  await userEvent.click(button('Refresh'))
  expect((await screen.findByRole('alert')).textContent).toContain('last successful')
  expect((await view()).getAttribute('aria-current')).toBe('true')
  expect(screen.getByText(pending.reason)).toBeTruthy()
})

it('opens a request by keyboard and returns focus to the same row', async () => {
  const user = userEvent.setup()
  render(<App />)
  const row = await view()
  row.focus()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(document.activeElement).toBe(screen.getByText('Request details')))
  await user.click(button('Back to activity'))
  expect(document.activeElement).toBe(row)
})

it('submits once, shows the result immediately and ignores older history', async () => {
  const first = deferred<api.Activity>()
  const post = deferred<api.Detail>()
  history.mockReturnValueOnce(first.promise)
  evaluate.mockReturnValueOnce(post.promise)
  render(<App />)
  await userEvent.click(button(/Simulate request/))
  await userEvent.click(button(/^External recipient:/))
  const form = (button('Evaluate email') as HTMLButtonElement).form!
  act(() => {
    form.requestSubmit()
    form.requestSubmit()
  })
  expect(evaluate).toHaveBeenCalledTimes(1)
  post.resolve(pending)
  await screen.findByText('Evaluation complete')
  await act(async () => first.resolve(empty))
  expect(within(screen.getByRole('dialog')).getByText(pending.reason)).toBeTruthy()
  expect(await view()).toBeTruthy()
})

it('keeps the form and previous activity on a failed POST and clears errors on edit', async () => {
  evaluate.mockRejectedValueOnce(failed)
  render(<App />)
  await view()
  await userEvent.click(button(/Simulate request/))
  await userEvent.click(button(/^Safe internal email:/))
  await userEvent.click(button('Evaluate email'))
  expect((await screen.findByRole('alert')).textContent).toContain('Unavailable')
  const input = screen.getByLabelText<HTMLInputElement>('Recipient email')
  expect(input.value).toBe('teammate@example.com')
  await userEvent.clear(input)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(await view()).toBeTruthy()
})

it.each(['approve', 'deny'] as const)('persists %s and refreshes the pending queue', async (action) => {
  const saved = {
    ...pending,
    approval_status: action === 'approve' ? ('approved' as const) : ('denied' as const),
  }
  vi.mocked(api.reviewRequest).mockResolvedValueOnce(saved)
  render(<App />)
  await userEvent.click(await view())
  await userEvent.click(button(/^Pending 1/))
  expect(history.mock.calls.at(-1)?.[0].status).toBe('pending')
  history.mockResolvedValue(empty)
  vi.mocked(api.getDetail).mockResolvedValue(saved)
  await userEvent.click(button(action === 'approve' ? 'Approve' : 'Deny'))
  expect(api.reviewRequest).toHaveBeenCalledWith('external', action)
  await screen.findByText(/No matches/)
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
})

it('ignores an aborted StrictMode request that finishes late', async () => {
  const old = deferred<api.Activity>()
  history.mockReturnValueOnce(old.promise)
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  await view()
  expect(history.mock.calls[0][1].aborted).toBe(true)
  await act(async () => old.resolve(empty))
  expect(await view()).toBeTruthy()
})

it('keeps the complete previous page during a filter request and ignores late responses', async () => {
  const slow = deferred<api.Activity>()
  const latest = deferred<api.Activity>()
  history
    .mockResolvedValueOnce(activity)
    .mockReturnValueOnce(slow.promise)
    .mockReturnValueOnce(latest.promise)
  render(<App />)
  const row = await view()
  await userEvent.click(button(/^Blocked 0/))
  expect(row.isConnected).toBe(true)
  expect(button(/^Pending 1/)).toBeTruthy()
  await userEvent.click(button(/^Pending 1/))
  expect(history.mock.calls[1][1].aborted).toBe(true)
  await act(async () => latest.resolve(activity))
  await act(async () => slow.resolve(empty))
  expect(row.isConnected).toBe(true)
  expect(button(/^Pending 1/).getAttribute('aria-pressed')).toBe('true')
})

it('prevents reviewing the previous request while switching details', async () => {
  const next = deferred<api.Detail>()
  const second = { ...pending, request_id: 'second', arguments: { recipient: 'other@example.org' } }
  history.mockResolvedValue({ ...activity, items: [pending, second] })
  vi.mocked(api.getDetail).mockResolvedValueOnce(pending).mockReturnValueOnce(next.promise)
  render(<App />)
  await userEvent.click(await view())
  await screen.findByText(pending.reason)
  await userEvent.click(button(/other@example.org/))
  expect(button('Approve').hasAttribute('disabled')).toBe(true)
  await userEvent.click(button('Approve'))
  expect(api.reviewRequest).not.toHaveBeenCalled()
  await act(async () => next.resolve(second))
  expect(button('Approve').hasAttribute('disabled')).toBe(false)
})
