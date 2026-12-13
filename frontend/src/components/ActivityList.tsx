import { filters, statusOf } from '../api/toolCalls'
import type { ToolCallSummary } from '../types/toolCall'
import './ActivityList.css'

export function Status({ item }: { item: ToolCallSummary }) {
  const status = statusOf(item)
  return (
    <span className={'state ' + status}>{status === 'pending' ? 'Pending approval' : filters[status]}</span>
  )
}

export function agentLabel(id: string) {
  return id === 'assistant_2' ? 'Project Assistant' : id
}

export function timestamp(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
}

function relative(value: string, now: number) {
  const minutes = Math.floor((now - Date.parse(value)) / 60000)
  if (minutes < 0) return timestamp(value)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + 'm ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago'
  return Math.floor(minutes / 1440) + 'd ago'
}

interface Props {
  items: ToolCallSummary[]
  selected: string | null
  now: number
  firstLoad?: number
  onSelect: (id: string) => void
}

export default function ActivityList({ items, onSelect, selected, now, firstLoad }: Props) {
  return (
    <ul className="feed">
      {items.map((item) => {
        const { recipient, subject } = item.arguments
        const email = item.tool === 'email.send'
        const note = item.tool === 'notes.create'
        return (
          <li key={item.request_id}>
            <button
              className="entry"
              aria-current={item.request_id === selected}
              onClick={() => onSelect(item.request_id)}
            >
              <svg className="entry-icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                {email ? <><rect x="2" y="4" width="20" height="16" rx="3" /><path d="m3 6 9 7 9-7" /></>
                : <><rect x="4" y="2" width="16" height="20" rx="2" /><path d="M8 8h8M8 12h8M8 16h4" /></>}
              </svg>
              <span className="entry-main">
                <strong>
                  {email && typeof recipient === 'string'
                    ? recipient
                    : note
                      ? 'Create shared note'
                      : item.tool}
                </strong>
                {(email || note) && typeof subject === 'string' && <span>{subject}</span>}
                <small>
                  {item.from_agent === true && 'Agent API · '}{agentLabel(item.agent_id)} · {item.tool}
                </small>
              </span>
              <span className="entry-end">
                <Status item={item} />
                <time title={timestamp(item.timestamp)} dateTime={item.timestamp}>
                  {firstLoad && Date.parse(item.timestamp) > firstLoad && 'New · '}
                  {relative(item.timestamp, now)}
                </time>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
