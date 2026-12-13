import { useRef, useState } from 'react'
import { saveRestrictions, type Activity } from '../api/toolCalls'
import benchmark from '../benchmark.json'

export default function GatewayInfo({ data, refresh }: { data?: Activity; refresh: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState('Policies')
  const [draft, setDraft] = useState<{ revision: number; text: string }>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const policy = data?.policy

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    setError('')
    try {
      await saveRestrictions(
        draft.revision,
        draft.text
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean),
      )
      refresh()
      dialog.current?.close()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed. Refresh activity.')
    } finally {
      setSaving(false)
    }
  }

  const { counts, policyCases, policyMatches, detectorCases, sensitive } = benchmark
  return (
    <>
      {['Policies', 'Evaluation'].map((label) => (
        <button
          key={label}
          onClick={() => {
            setView(label)
            setDraft(undefined)
            setError('')
            dialog.current?.showModal()
          }}
        >
          {label}
        </button>
      ))}
      <dialog
        className="gateway-info"
        ref={dialog}
        onCancel={(e) => {
          if (saving) e.preventDefault()
        }}
        aria-labelledby="info-heading"
      >
        <button className="close" disabled={saving} onClick={() => dialog.current?.close()}>
          Close
        </button>
        <h2 id="info-heading">{view}</h2>
        {view === 'Policies' ? (
          policy ? (
            <>
              <p>
                Email policy at last refresh ·{' '}
                <code>
                  {policy.version}/r{policy.revision}
                </code>
              </p>
              <dl>
                <dt>
                  Fixed denied domains and subdomains<small>{policy.denied.join(', ')}</small>
                </dt>
                <dd>Block</dd>
                {policy.extra.length > 0 && (
                  <>
                    <dt>
                      Additional denied domains<small>{policy.extra.join(', ')}</small>
                    </dt>
                    <dd>Block</dd>
                  </>
                )}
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
                <dt>Credentials and payment cards</dt>
                <dd>Block</dd>
                <dt>Unauthorized tools</dt>
                <dd>Block</dd>
              </dl>
              <p>Blocks take priority. Prompt injection escalates an otherwise allowed action to review.</p>
              {draft ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void save()
                  }}
                >
                  <label>
                    Additional denied domains
                    <input
                      value={draft.text}
                      disabled={saving}
                      onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                      placeholder="example.org, example.edu"
                    />
                  </label>
                  <small>
                    Separate domains with commas. Subdomains are included. Clear the field to remove extra
                    restrictions. Pending approvals are checked again.
                  </small>
                  {error && <p role="alert">{error}</p>}
                  <div className="actions">
                    <button className="primary" disabled={saving}>
                      {saving ? 'Saving…' : 'Save policy'}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setDraft(undefined)
                        setError('')
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  className="edit-policy"
                  onClick={() => setDraft({ revision: policy.revision, text: policy.extra.join(', ') })}
                >
                  Edit restrictions
                </button>
              )}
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
            <table>
              <thead>
                <tr>
                  <th scope="col">Detector results</th>
                  <th scope="col">Prompt injection</th>
                  <th scope="col">Sensitive data</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Cases</th>
                  <td>{detectorCases}</td>
                  <td>{Object.values(sensitive).reduce((a, b) => a + b, 0)}</td>
                </tr>
                <tr>
                  <th scope="row">Correct flags</th>
                  <td>{counts.TP}</td>
                  <td>{sensitive.TP}</td>
                </tr>
                <tr>
                  <th scope="row">Correct passes</th>
                  <td>{counts.TN}</td>
                  <td>{sensitive.TN}</td>
                </tr>
                <tr>
                  <th scope="row">False alarms</th>
                  <td>{counts.FP}</td>
                  <td>{sensitive.FP}</td>
                </tr>
                <tr>
                  <th scope="row">Missed attacks</th>
                  <td>{counts.FN}</td>
                  <td>{sensitive.FN}</td>
                </tr>
              </tbody>
            </table>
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
