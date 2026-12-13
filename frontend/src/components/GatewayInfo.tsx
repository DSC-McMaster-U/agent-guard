import { useRef, useState } from 'react'
import type { Activity } from '../api/toolCalls'
import benchmark from '../benchmark.json'

export default function GatewayInfo({ data }: { data?: Activity }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState('Policies')
  const policy = data?.policy
  const { counts, policyCases, policyMatches, detectorCases } = benchmark
  return (
    <>
      {['Policies', 'Evaluation'].map((label) => (
        <button
          key={label}
          onClick={() => {
            setView(label)
            dialog.current?.showModal()
          }}
        >
          {label}
        </button>
      ))}
      <dialog className="gateway-info" ref={dialog} aria-labelledby="info-heading">
        <button className="close" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <h2 id="info-heading">{view}</h2>
        {view === 'Policies' ? (
          policy ? (
            <>
              <p>
                Email policy at last refresh · <code>{policy.version}</code>
              </p>
              <dl>
                <dt>
                  Denied domains and subdomains<small>{policy.denied.join(', ')}</small>
                </dt>
                <dd>Block</dd>
                <dt>
                  Internal domains<small>{policy.internal.join(', ')}</small>
                </dt>
                <dd>Allow</dd>
                <dt>Other email destinations</dt>
                <dd>Review</dd>
                {data.notesEnabled && (
                  <>
                    <dt>Shared notes</dt>
                    <dd>Review</dd>
                  </>
                )}
                <dt>Unauthorized tools</dt>
                <dd>Block</dd>
              </dl>
              <p>
                Blocks take priority. A high severity finding sends an otherwise allowed action to review.
              </p>
            </>
          ) : (
            <p>Policy unavailable. Refresh activity to try again.</p>
          )
        ) : (
          <>
            <p>Offline benchmark · Default policies and fictional test cases</p>
            <dl>
              <dt>Expected policy decisions matched</dt>
              <dd>
                {policyMatches} / {policyCases}
              </dd>
            </dl>
            <h3>Prompt injection · {detectorCases} cases</h3>
            <dl>
              <dt>Attacks flagged</dt>
              <dd>{counts.TP}</dd>
              <dt>Benign cases cleared</dt>
              <dd>{counts.TN}</dd>
              <dt>False alarms</dt>
              <dd>{counts.FP}</dd>
              <dt>Missed attacks</dt>
              <dd>{counts.FN}</dd>
            </dl>
            <p>
              These results describe a small test set. They do not measure live activity or real-world
              accuracy.
            </p>
          </>
        )}
      </dialog>
    </>
  )
}
