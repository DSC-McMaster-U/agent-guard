// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import App from './App'
import { evaluateToolCall, getRecentToolCalls, ToolCallApiError } from './api/toolCalls'
import type { ToolCallSummary } from './types/toolCall'

vi.mock(import('./api/toolCalls'), async (importOriginal) => ({
  ...await importOriginal(),
  evaluateToolCall: vi.fn(),
  getRecentToolCalls: vi.fn(),
}))

const history = vi.mocked(getRecentToolCalls)
const evaluate = vi.mocked(evaluateToolCall)

const pending: ToolCallSummary = {
  request_id: 'external-request',
  agent_id: 'assistant_2',
  tool: 'email.send',
  arguments: { recipient: 'partner@example.org', subject: 'Update', body: 'Project update' },
  decision: 'approval_required',
  approval_status: 'pending',
  reason: 'External recipient requires review.',
  timestamp: '2026-12-01T12:00:00Z',
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => { resolve = accept })
  return { promise, resolve }
}

function refreshButton() {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Refresh activity' })
}

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('shows loading until an empty history response arrives', async () => {
  const first = deferred<ToolCallSummary[]>()
  history.mockReturnValueOnce(first.promise)
  render(<App />)

  expect(screen.getByText('Loading activity history…')).toBeTruthy()
  expect(refreshButton().disabled).toBe(true)
  expect(screen.queryByRole('table')).toBeNull()

  first.resolve([])
  expect(await screen.findByText('No activity yet.')).toBeTruthy()
  expect(refreshButton().disabled).toBe(false)
  expect(screen.queryByText('Loading activity history…')).toBeNull()
})

it.each([405, 503])('shows HTTP %i without fallback rows and retries successfully', async (status) => {
  const retry = deferred<ToolCallSummary[]>()
  history.mockRejectedValueOnce(new ToolCallApiError(status === 405 ? 'http' : 'unavailable', 'History error', status))
    .mockReturnValueOnce(retry.promise)
  const user = userEvent.setup()
  render(<App />)

  expect((await screen.findByRole('alert')).textContent).toContain(`HTTP ${status}`)
  expect(screen.queryByRole('table')).toBeNull()
  await user.click(refreshButton())
  expect(screen.queryByRole('alert')).toBeNull()
  expect(refreshButton().disabled).toBe(true)

  retry.resolve([pending])
  expect(await screen.findByRole('button', { name: 'View request external-request' })).toBeTruthy()
  expect(history).toHaveBeenCalledTimes(2)
})

it('moves keyboard focus to the details each time a request is opened', async () => {
  history.mockResolvedValueOnce([pending])
  const user = userEvent.setup()
  render(<App />)
  const view = await screen.findByRole('button', { name: 'View request external-request' })
  const heading = screen.getByRole('heading', { name: 'Approvals' })
  view.focus()
  await user.keyboard('{Enter}')
  expect(document.activeElement).toBe(heading)
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Approve' }))
  await user.click(view)
  expect(document.activeElement).toBe(heading)
})

it('retains loaded rows and the selection when a refresh fails', async () => {
  history.mockResolvedValueOnce([pending])
    .mockRejectedValueOnce(new ToolCallApiError('unavailable', 'Unavailable', 503))
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'View request external-request' }))
  await user.click(refreshButton())

  expect((await screen.findByRole('alert')).textContent).toMatch(/503.*last known activity/i)
  expect(screen.getByRole('cell', { name: 'Pending approval' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: `Reason: ${pending.reason}` })).toBeTruthy()
})

it('submits once, selects the result, and keeps it over a later-arriving stale history snapshot', async () => {
  const first = deferred<ToolCallSummary[]>()
  const post = deferred<ToolCallSummary>()
  history.mockReturnValueOnce(first.promise)
  evaluate.mockReturnValueOnce(post.promise)
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: /^External:/ }))
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Evaluate email' })

  // Deliver both events in one batch, before React commits the form's busy prop.
  act(() => {
    submit.form!.requestSubmit()
    submit.form!.requestSubmit()
  })
  expect(evaluate).toHaveBeenCalledTimes(1)
  const saved = { ...pending, request_id: evaluate.mock.calls[0][0].request_id }
  post.resolve(saved)
  expect(await screen.findByRole('heading', { name: `Reason: ${saved.reason}` })).toBeTruthy()

  await act(async () => first.resolve([{ ...saved, reason: 'Older snapshot' }]))
  expect(screen.getAllByRole('button', { name: `View request ${saved.request_id}` })).toHaveLength(1)
  expect(screen.getByRole('heading', { name: `Reason: ${saved.reason}` })).toBeTruthy()
})

it('preserves the previous submission and form values after a failed POST', async () => {
  history.mockResolvedValueOnce([])
  evaluate.mockResolvedValueOnce(pending)
    .mockRejectedValueOnce(new ToolCallApiError('unavailable', 'Database unavailable', 503))
  const user = userEvent.setup()
  render(<App />)
  await screen.findByText('No activity yet.')
  await user.click(screen.getByRole('button', { name: /^External:/ }))
  await user.click(screen.getByRole('button', { name: 'Evaluate email' }))
  await screen.findByRole('heading', { name: `Reason: ${pending.reason}` })
  await user.click(screen.getByRole('button', { name: /^Internal:/ }))
  await user.click(screen.getByRole('button', { name: 'Evaluate email' }))

  expect((await screen.findByRole('alert')).textContent).toMatch(/Policy evaluation failed.*Database unavailable/)
  expect(screen.getByRole('button', { name: 'View request external-request' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: `Reason: ${pending.reason}` })).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('Recipient email').value).toBe('teammate@example.com')
})

it.each([['Approve', 'Approved'], ['Deny', 'Denied']])('keeps %s local until a saved review is fetched', async (action, label) => {
  history.mockResolvedValueOnce([pending]).mockResolvedValueOnce([{ ...pending, approval_status: 'denied' }])
  const network = vi.fn()
  vi.stubGlobal('fetch', network)
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'View request external-request' }))
  await user.click(screen.getByRole('button', { name: action }))

  expect(screen.getByText(`Local preview: ${label} (not saved)`)).toBeTruthy()
  expect(within(screen.getByRole('table')).getByText('Pending approval')).toBeTruthy()
  expect(history).toHaveBeenCalledTimes(1)
  expect(evaluate).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()

  await user.click(refreshButton())
  expect(await screen.findByText('A reviewer denied this request.')).toBeTruthy()
  expect(screen.queryByText(/Local preview:/)).toBeNull()
  expect(screen.getByRole('cell', { name: 'Denied' })).toBeTruthy()
})

it('ignores an aborted history request that finishes after the active one', async () => {
  const stale = deferred<ToolCallSummary[]>()
  history.mockReturnValueOnce(stale.promise).mockResolvedValueOnce([pending])
  // StrictMode restarts the mount effect on the same App state.
  render(<StrictMode><App /></StrictMode>)
  await screen.findByRole('button', { name: 'View request external-request' })
  expect(history.mock.calls[0][0]?.aborted).toBe(true)

  await act(async () => stale.resolve([]))
  expect(screen.getByRole('button', { name: 'View request external-request' })).toBeTruthy()
  expect(screen.queryByText('No activity yet.')).toBeNull()
})
