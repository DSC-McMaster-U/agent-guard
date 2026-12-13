import { useEffect, useRef, useState } from 'react'
import { evaluateToolCall } from '../api/toolCalls'
import type { ToolCallSummary } from '../types/toolCall'
import { Status } from './ActivityList'
import ToolCallForm, { type ToolCallFormValues } from './ToolCallForm'

export default function Simulator({
  onSaved,
  onOpen,
  notesEnabled,
  denied,
}: {
  denied: string[]
  notesEnabled: boolean
  onSaved: () => void
  onOpen: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const submitting = useRef(false)
  const [note, setNote] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ToolCallSummary | null>(null)
  const outcome = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (result) outcome.current?.focus()
  }, [result])

  async function submit({ original_goal, source, ...args }: ToolCallFormValues) {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError(null)
    try {
      const saved = await evaluateToolCall({
        request_id: crypto.randomUUID(),
        agent_id: 'assistant_2',
        user_id: 'demo-user',
        session_id: 'demo-session',
        tool: note ? 'notes.create' : 'email.send',
        original_goal,
        arguments: note ? { subject: args.subject, body: args.body } : args,
        ...(source && {
          trigger_source: { type: 'untrusted_document', trust_level: 'untrusted', content: source },
        }),
      })
      setResult(saved)
      onSaved()
    } catch (e) {
      setError(
        'Evaluation could not be confirmed. ' +
          (e instanceof Error ? e.message + ' ' : '') +
          'Check activity before retrying.',
      )
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  return (
    <>
      <button className="primary" onClick={() => dialog.current?.showModal()}>
        + Simulate request
      </button>
      <dialog
        ref={dialog}
        aria-label="Simulate request"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
        onClose={() => {
          setResult(null)
          setError(null)
        }}
      >
        <button className="close" disabled={busy} onClick={() => dialog.current?.close()}>
          Close
        </button>
        {notesEnabled && !result && (
          <label className="tool-choice">
            Tool{' '}
            <select
              disabled={busy}
              value={note ? 'note' : 'email'}
              onChange={(e) => {
                setNote(e.target.value === 'note')
                setError(null)
              }}
            >
              <option value="email">Send email</option>
              <option value="note">Create shared note</option>
            </select>
          </label>
        )}
        {result ? (
          <div className="outcome">
            <h2 tabIndex={-1} ref={outcome}>
              Evaluation complete
            </h2>
            <div role="status">
              <Status item={result} />
              <p>{result.reason}</p>
            </div>
            <p>{String(result.arguments.recipient ?? result.arguments.subject)}</p>
            <p>
              {result.decision === 'allow' ? 'Recorded in the local outbox.' : 'No delivery simulated.'} No
              real email was sent.
            </p>
            <div className="actions">
              <button
                className="primary"
                onClick={() => {
                  dialog.current?.close()
                  onOpen(result.request_id)
                }}
              >
                {result.approval_status === 'pending' ? 'Review request' : 'View details'}
              </button>
              <button onClick={() => setResult(null)}>Run another example</button>
            </div>
          </div>
        ) : (
          <ToolCallForm
            key={String(note)}
            note={note}
            denied={denied}
            onSubmit={submit}
            busy={busy}
            error={error}
            onEdit={() => setError(null)}
          />
        )}
      </dialog>
    </>
  )
}
