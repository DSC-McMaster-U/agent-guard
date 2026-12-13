// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import ToolCallForm from './ToolCallForm'

const PRESET_NAMES = [
  { name: /^Safe internal email: teammate@example\.com/, recipient: 'teammate@example.com' },
  { name: /^Blocked destination: blocked@example\.net/, recipient: 'blocked@example.net' },
  { name: /^External recipient: partner@example\.org/, recipient: 'partner@example.org' },
]

const FILLED = {
  original_goal: 'Send a short project status update.',
  recipient: 'teammate@example.com',
  subject: 'Weekly update',
  body: 'Everything is on track.',
}

function recipientInput() {
  return screen.getByLabelText<HTMLInputElement>('Recipient email')
}
function subjectInput() {
  return screen.getByLabelText<HTMLInputElement>('Subject')
}
function goalInput() {
  return screen.getByLabelText<HTMLTextAreaElement>('What is the agent trying to do?')
}
function bodyInput() {
  return screen.getByLabelText<HTMLTextAreaElement>('Message')
}
function submitButton() {
  return screen.getByRole('button', { name: /Evaluate email|Evaluating/ })
}

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(recipientInput(), FILLED.recipient)
  await user.type(subjectInput(), FILLED.subject)
  await user.type(goalInput(), FILLED.original_goal)
  await user.type(bodyInput(), FILLED.body)
}

afterEach(cleanup)

// jsdom implements the constraint-validation API (required, maxLength, pattern)
// but does not render native error bubbles or focus the first invalid field, so
// these tests check validity state. The browser behaviour is checked by hand.
describe('ToolCallForm', () => {
  describe('demo presets', () => {
    it.each(PRESET_NAMES)('fills every field from the $recipient preset without submitting', async ({ name, recipient }) => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await user.click(screen.getByRole('button', { name }))

      expect(recipientInput().value).toBe(recipient)
      expect(subjectInput().value).toBe('Project status update')
      expect(goalInput().value).toBe('Send a short project status update.')
      expect(bodyInput().value).toBe(
        'Hi, the demo project is on track for this week. No action is needed.',
      )
      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('replaces typed values when a preset is chosen', async () => {
      const user = userEvent.setup()
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      await user.type(subjectInput(), 'My own subject')
      await user.click(screen.getByRole('button', { name: PRESET_NAMES[1].name }))

      expect(subjectInput().value).toBe('Project status update')
      expect(recipientInput().value).toBe('blocked@example.net')
    })

    it('submits a preset only after the submit button is used', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await user.click(screen.getByRole('button', { name: PRESET_NAMES[2].name }))
      await user.click(submitButton())

      expect(onSubmit).toHaveBeenCalledTimes(1)
      expect(onSubmit).toHaveBeenCalledWith({
        original_goal: 'Send a short project status update.',
        recipient: 'partner@example.org',
        subject: 'Project status update',
        body: 'Hi, the demo project is on track for this week. No action is needed.',
      })
    })
  })

  describe('validation', () => {
    it('marks all four fields required and starts invalid', () => {
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      for (const field of [recipientInput(), subjectInput(), goalInput(), bodyInput()]) {
        expect(field.required).toBe(true)
        expect(field.validity.valueMissing).toBe(true)
      }
    })

    it('does not submit while required fields are empty', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await user.click(submitButton())

      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('configures the documented length limits', () => {
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      expect(subjectInput().maxLength).toBe(200)
      expect(goalInput().maxLength).toBe(4000)
      expect(bodyInput().maxLength).toBe(10000)
    })

    it.each([
      ['subject', subjectInput, 200],
      ['goal', goalInput, 4000],
      ['message', bodyInput, 10000],
    ])('stops accepting %s input past its limit', async (_label, field, limit) => {
      const user = userEvent.setup()
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      field().focus()
      await user.paste('a'.repeat(limit + 50))

      expect(field().value).toHaveLength(limit)
      expect(field().validity.tooLong).toBe(false)
    })

    it.each([
      ['no at sign', 'teammate.example.com'],
      ['no domain dot', 'teammate@example'],
      ['whitespace inside', 'team mate@example.com'],
      ['empty local part', '@example.com'],
    ])('rejects a recipient with %s', async (_label, value) => {
      const user = userEvent.setup()
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      await user.type(recipientInput(), value)

      expect(recipientInput().validity.valid).toBe(false)
    })

    it('accepts a well-formed recipient', async () => {
      const user = userEvent.setup()
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      await user.type(recipientInput(), 'name@example.com')

      expect(recipientInput().validity.valid).toBe(true)
    })

    it('explains the recipient format in the title attribute', () => {
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      expect(recipientInput().title).toBe(
        'Enter an email address with a domain, such as name@example.com',
      )
    })
  })

  describe('submission', () => {
    it('sends the typed values to onSubmit on click', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await fillForm(user)
      await user.click(submitButton())

      expect(onSubmit).toHaveBeenCalledTimes(1)
      expect(onSubmit).toHaveBeenCalledWith(FILLED)
    })

    it('submits from the keyboard with Enter in a single-line field', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await fillForm(user)
      subjectInput().focus()
      await user.keyboard('{Enter}')

      expect(onSubmit).toHaveBeenCalledTimes(1)
      expect(onSubmit).toHaveBeenCalledWith(FILLED)
    })

    it('submits by pressing Enter on the focused submit button', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await fillForm(user)
      await user.tab() // body -> optional detector source
      await user.tab()
      expect(document.activeElement).toBe(submitButton())
      await user.keyboard('{Enter}')

      expect(onSubmit).toHaveBeenCalledTimes(1)
    })

    it('passes only the four request fields, with no email-sending extras', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await fillForm(user)
      await user.click(submitButton())

      expect(Object.keys(onSubmit.mock.calls[0][0]).sort()).toEqual([
        'body',
        'original_goal',
        'recipient',
        'subject',
      ])
    })

    it('makes no network call of its own', async () => {
      const user = userEvent.setup()
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      await fillForm(user)
      await user.click(submitButton())

      expect(fetchSpy).not.toHaveBeenCalled()
      fetchSpy.mockRestore()
    })
  })

  describe('busy state', () => {
    it('exposes busy through aria-disabled and the button label, not disabled', () => {
      render(<ToolCallForm onSubmit={vi.fn()} busy error={null} />)

      const button = submitButton()
      expect(button.textContent).toBe('Evaluating…')
      expect(button.getAttribute('aria-disabled')).toBe('true')
      // Stays focusable so keyboard and screen-reader users keep their place.
      expect((button as HTMLButtonElement).disabled).toBe(false)
      expect(screen.getByRole('button', { name: 'Evaluating…' }).closest('form')!.getAttribute('aria-busy')).toBe('true')
    })

    it('reports not busy by default', () => {
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      expect(submitButton().getAttribute('aria-disabled')).toBe('false')
      expect(submitButton().textContent).toBe('Evaluate email')
    })

    it('ignores repeated clicks and Enter presses while busy', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      const { rerender } = render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await fillForm(user)
      rerender(<ToolCallForm onSubmit={onSubmit} busy error={null} />)

      await user.click(submitButton())
      await user.click(submitButton())
      subjectInput().focus()
      await user.keyboard('{Enter}')

      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('allows one submission again once busy clears', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      const { rerender } = render(<ToolCallForm onSubmit={onSubmit} busy error={null} />)
      rerender(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await fillForm(user)
      await user.click(submitButton())

      expect(onSubmit).toHaveBeenCalledTimes(1)
    })

    it('disables the preset buttons while busy', () => {
      render(<ToolCallForm onSubmit={vi.fn()} busy error={null} />)

      for (const { name } of PRESET_NAMES) {
        expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true)
      }
    })
  })

  describe('errors', () => {
    it('shows nothing when error is null', () => {
      render(<ToolCallForm onSubmit={vi.fn()} error={null} />)

      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('announces the error message as an alert', () => {
      render(<ToolCallForm onSubmit={vi.fn()} error="Could not reach the server." />)

      expect(screen.getByRole('alert').textContent).toBe('Could not reach the server.')
    })

    it('keeps typed values across a busy -> error rerender and lets the user retry', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      const { rerender } = render(<ToolCallForm onSubmit={onSubmit} error={null} />)

      await fillForm(user)
      await user.click(submitButton())
      rerender(<ToolCallForm onSubmit={onSubmit} busy error={null} />)
      rerender(<ToolCallForm onSubmit={onSubmit} error="Request failed (503)." />)

      expect(screen.getByRole('alert').textContent).toBe('Request failed (503).')
      expect(recipientInput().value).toBe(FILLED.recipient)
      expect(subjectInput().value).toBe(FILLED.subject)
      expect(goalInput().value).toBe(FILLED.original_goal)
      expect(bodyInput().value).toBe(FILLED.body)

      await user.click(submitButton())

      expect(onSubmit).toHaveBeenCalledTimes(2)
      expect(onSubmit).toHaveBeenLastCalledWith(FILLED)
    })
  })
})
