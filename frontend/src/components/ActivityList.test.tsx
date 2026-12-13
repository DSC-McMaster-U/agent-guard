// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ToolCallSummary } from '../types/toolCall'
import ActivityList from './ActivityList'

function summary(overrides: Partial<ToolCallSummary>): ToolCallSummary {
  return {
    request_id: 'req-000',
    agent_id: 'assistant_1',
    tool: 'email.send',
    arguments: { recipient: 'teammate@example.com', subject: 'Hi', body: 'Hello' },
    decision: 'allow',
    reason: 'Internal recipient is allowed.',
    timestamp: '2026-11-03T18:00:00Z',
    approval_status: 'not_required',
    ...overrides,
  }
}

const allowed = summary({ request_id: 'req-allow' })
const blocked = summary({
  request_id: 'req-block',
  decision: 'block',
  reason: 'Recipient domain is blocked by policy.',
})
const pending = summary({
  request_id: 'req-pending',
  decision: 'approval_required',
  reason: 'External recipient requires approval.',
  approval_status: 'pending',
})
const approved = summary({
  request_id: 'req-approved',
  decision: 'approval_required',
  reason: 'External recipient requires approval.',
  approval_status: 'approved',
})

afterEach(cleanup)

describe('ActivityList', () => {
  it('makes the entire row actionable and identifies the current request', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<ActivityList now={Date.now()} selected={pending.request_id}
      items={[allowed, blocked, pending, approved]} onSelect={onSelect} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(4)
    expect(buttons[2].getAttribute('aria-current')).toBe('true')
    expect(buttons[2].textContent).toContain('Pending approval')
    await user.click(buttons[2])
    expect(onSelect).toHaveBeenCalledWith(pending.request_id)
    expect(screen.getByText('Approved')).toBeTruthy()
  })

  it('shows the recipient and subject with an exact timestamp', () => {
    render(<ActivityList selected={null} now={Date.parse(allowed.timestamp) + 120000}
      items={[allowed]} onSelect={vi.fn()} />)
    expect(screen.getByText('teammate@example.com')).toBeTruthy()
    expect(screen.getByText('Hi')).toBeTruthy()
    expect(screen.getByText('2m ago').getAttribute('datetime')).toBe(allowed.timestamp)
  })
})
