import { useState } from 'react'
import type { Detail } from '../api/toolCalls'
import { Status, agentLabel, timestamp } from './ActivityList'
import './ApprovalDetails.css'

export type ApprovalAction = 'approve' | 'deny'
interface Props {
  request: Detail
  busy: boolean
  stale?: boolean
  onDecision: (action: ApprovalAction) => void
}

export default function ApprovalDetails({ request, busy, stale, onDecision }: Props) {
  const [copy, setCopy] = useState('Copy ID')
  const { evaluation, arguments: args, approval_status: status } = request
  const body = typeof args.body === 'string' ? args.body : ''
  async function copyId() {
    try {
      await navigator.clipboard.writeText(request.request_id)
      setCopy('Copied')
    } catch {
      setCopy('Select the ID to copy manually')
    }
  }
  return (
    <>
      <div role="status">
        <Status item={request} />
      </div>
      <p className="reason">{request.reason}</p>
      <dl>
        <dt>Agent</dt>
        <dd>{agentLabel(request.agent_id)}</dd>
        {evaluation && (
          <>
            <dt>Action</dt>
            <dd>
              <code>{request.tool}</code>
            </dd>
            <dt>Origin</dt>
            <dd>{evaluation.actor === request.agent_id ? 'Agent API' : 'Reviewer simulation'}</dd>
            <dt>Goal</dt>
            <dd>{evaluation.goal}</dd>
          </>
        )}
        {request.tool === 'email.send' ? (
          <>
            <dt>Recipient</dt>
            <dd>{String(args.recipient ?? '—')}</dd>
            <dt>Subject</dt>
            <dd>{String(args.subject ?? '—')}</dd>
          </>
        ) : request.tool === 'notes.create' ? (
          <>
            <dt>Note</dt>
            <dd>{String(args.subject ?? '—')}</dd>
          </>
        ) : (
          <>
            <dt>Tool</dt>
            <dd>{request.tool}</dd>
          </>
        )}
      </dl>
      {body &&
        ['email.send', 'notes.create'].includes(request.tool) &&
        (body.length > 240 || body.split('\n').length > 5 ? (
          <details>
            <summary>Read full message</summary>
            <p className="body">{body}</p>
          </details>
        ) : (
          <p className="body">{body}</p>
        ))}
      {evaluation && (
        <div className="checks">
          <h3>Decision trace</h3>
          <ol className="trace">
            <li>
              <strong>Policy</strong>
              <p>{evaluation.policy_reason}</p>
            </li>
            <li>
              <strong>Security checks</strong>
              {evaluation.findings.map((f) => (
                <p className="warning" key={f.category}>
                  {f.severity.toUpperCase()} ·{' '}
                  {f.category === 'prompt_injection'
                    ? 'Possible prompt injection in ' +
                      (evaluation.source?.replaceAll('_', ' ') ?? 'source text') +
                      '.'
                    : f.category === 'credential'
                      ? 'Possible credential. Content withheld.'
                      : f.category === 'payment_card'
                        ? 'Possible payment card. Content withheld.'
                        : 'Finding requires investigation.'}
                </p>
              ))}
              {evaluation.sensitive_checked === true &&
                !evaluation.findings.some((f) => ['credential', 'payment_card'].includes(f.category)) && (
                  <p>No credential or payment card pattern detected.</p>
                )}
              {!evaluation.findings.some((f) => f.category === 'prompt_injection') && (
                <p>
                  {evaluation.source
                    ? 'No matching instruction pattern.'
                    : 'No source text to inspect for prompt injection.'}
                </p>
              )}
            </li>
            <li>
              <strong>Gateway decision</strong>
              <p>
                {request.decision === 'approval_required'
                  ? 'Human review required'
                  : request.decision === 'block'
                    ? 'Execution blocked'
                    : 'Execution allowed'}
              </p>
            </li>
          </ol>
        </div>
      )}
      {status === 'pending' && (
        <div className="review">
          <p>
            Approval saves this simulation to the local outbox. Denial stops the request. Both decisions are
            final.
          </p>
          <div className="actions">
            <button className="primary" disabled={busy || stale} onClick={() => onDecision('approve')}>
              Approve
            </button>
            <button className="danger" disabled={busy || stale} onClick={() => onDecision('deny')}>
              Deny
            </button>
            {busy && <span role="status">Saving…</span>}
          </div>
        </div>
      )}
      <h3>Request history</h3>
      <ol className="timeline">
        <li>Evaluated · {timestamp(request.timestamp)}</li>
        {request.reviewed_at && (
          <li>
            {status === 'approved' ? 'Approved' : 'Denied'} by {request.reviewer_id} ·{' '}
            {timestamp(request.reviewed_at)}
          </li>
        )}
        {request.simulated_at && <li>Simulated in local outbox · {timestamp(request.simulated_at)}</li>}
      </ol>
      <details>
        <summary>Technical details</summary>
        <p>
          {request.tool} · {request.agent_id}
        </p>
        {evaluation && (
          <p>
            {evaluation.policy} {evaluation.rule} · Submitted by {evaluation.actor}
          </p>
        )}
        <code>{request.request_id}</code> <button onClick={copyId}>{copy}</button>
      </details>
    </>
  )
}
