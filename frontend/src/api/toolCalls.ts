import type { ApprovalStatus, ToolCallDecision, ToolCallSummary } from '../types/toolCall'

// Relative on purpose: the Vite dev server proxies /api to the local backend.
export const TOOL_CALLS_PATH = '/api/v1/tool-calls'

export type TriggerSourceType =
  | 'user_instruction'
  | 'untrusted_email_body'
  | 'untrusted_webpage'
  | 'untrusted_document'
  | 'tool_result'
  | 'unknown'

export type TrustLevel = 'trusted' | 'untrusted' | 'unknown'

// Mirrors backend/app/schemas.py TriggerSource. Every field has a server default.
export interface TriggerSource {
  type?: TriggerSourceType
  content?: string
  trust_level?: TrustLevel
}

// Mirrors backend/app/schemas.py ToolCallRequest. The backend rejects extra keys.
export interface ToolCallRequest {
  request_id: string
  agent_id: string
  user_id: string
  session_id: string
  original_goal: string
  tool: string
  arguments: Record<string, unknown>
  trigger_source?: TriggerSource | null
}

export type ToolCallApiErrorKind =
  'network' | 'validation' | 'conflict' | 'unavailable' | 'http' | 'malformed'

export class ToolCallApiError extends Error {
  readonly kind: ToolCallApiErrorKind
  readonly status: number | null

  constructor(kind: ToolCallApiErrorKind, message: string, status: number | null = null) {
    super(message)
    this.name = 'ToolCallApiError'
    this.kind = kind
    this.status = status
  }
}

const DECISIONS: readonly ToolCallDecision[] = ['allow', 'block', 'approval_required']
const APPROVAL_STATUSES: readonly ApprovalStatus[] = ['not_required', 'pending', 'approved', 'denied']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function isToolCallSummary(value: unknown): value is ToolCallSummary {
  if (!isRecord(value)) return false
  return (
    isNonEmptyString(value.request_id) &&
    isNonEmptyString(value.agent_id) &&
    isNonEmptyString(value.tool) &&
    isRecord(value.arguments) &&
    typeof value.decision === 'string' &&
    (DECISIONS as readonly string[]).includes(value.decision) &&
    typeof value.reason === 'string' &&
    isNonEmptyString(value.timestamp) &&
    !Number.isNaN(Date.parse(value.timestamp)) &&
    typeof value.approval_status === 'string' &&
    (APPROVAL_STATUSES as readonly string[]).includes(value.approval_status) &&
    (value.decision === 'approval_required') === (value.approval_status !== 'not_required')
  )
}

// Copies only the contract keys so unexpected fields never reach the UI.
function toSummary(value: ToolCallSummary): ToolCallSummary {
  return {
    request_id: value.request_id,
    agent_id: value.agent_id,
    tool: value.tool,
    arguments: value.arguments,
    decision: value.decision,
    reason: value.reason,
    timestamp: value.timestamp,
    approval_status: value.approval_status,
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch (error) {
    if (isAbortError(error)) throw error
    return undefined
  }
}

// FastAPI 422 bodies look like {"detail": [{"loc": [...], "msg": "..."}]}.
function describeValidationError(body: unknown): string {
  if (!isRecord(body)) return 'Request failed validation.'
  const { detail } = body
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail) && detail.length > 0) {
    const first: unknown = detail[0]
    if (isRecord(first) && typeof first.msg === 'string') {
      const loc = Array.isArray(first.loc) ? first.loc.join('.') : ''
      const more = detail.length > 1 ? ` (+${detail.length - 1} more)` : ''
      return `${loc ? `${loc}: ` : ''}${first.msg}${more}`
    }
  }
  return 'Request failed validation.'
}

function errorForStatus(status: number, body: unknown): ToolCallApiError {
  switch (status) {
    case 422:
      return new ToolCallApiError('validation', describeValidationError(body), status)
    case 409:
      return new ToolCallApiError('conflict', 'A tool call with this request ID already exists.', status)
    // 502/504 are what the dev proxy returns when the backend is not running.
    case 502:
    case 503:
    case 504:
      return new ToolCallApiError('unavailable', 'The AgentGuard service is temporarily unavailable.', status)
    default:
      return new ToolCallApiError('http', `Unexpected response from AgentGuard (HTTP ${status}).`, status)
  }
}

async function requestJson(init: RequestInit, url = TOOL_CALLS_PATH): Promise<unknown> {
  let response: Response
  try {
    const token = globalThis.sessionStorage?.getItem('agentguard-reviewer')
    response = await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: init.signal ?? AbortSignal.timeout(15000),
      headers: { ...init.headers, ...(token && { Authorization: 'Bearer ' + token }) },
    })
  } catch (error) {
    // Let callers ignore their own cancellations.
    if (isAbortError(error)) throw error
    throw new ToolCallApiError('network', 'Could not reach the AgentGuard API.')
  }

  if (response.status === 401 || response.status === 403) {
    throw new ToolCallApiError('http', 'Sign in with a reviewer token.', response.status)
  }
  const body = await readJson(response)
  if ((url === '/api/v1/reviews' || url === '/api/v1/policy') && response.status === 409) {
    throw new ToolCallApiError(
      'conflict',
      isRecord(body) && typeof body.detail === 'string'
        ? body.detail
        : 'Review conflict. Check the latest status.',
      409,
    )
  }
  if (!response.ok) throw errorForStatus(response.status, body)
  return body
}

export async function evaluateToolCall(
  request: ToolCallRequest,
  signal?: AbortSignal,
): Promise<ToolCallSummary> {
  const body = await requestJson({
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  })
  if (
    !isToolCallSummary(body) ||
    body.request_id !== request.request_id ||
    body.agent_id !== request.agent_id ||
    body.tool !== request.tool
  ) {
    throw new ToolCallApiError('malformed', 'AgentGuard returned an invalid tool call summary.')
  }
  return toSummary(body)
}

export async function getRecentToolCalls(signal?: AbortSignal): Promise<ToolCallSummary[]> {
  const body = await requestJson({
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!Array.isArray(body) || !body.every(isToolCallSummary)) {
    throw new ToolCallApiError('malformed', 'AgentGuard returned an invalid tool call list.')
  }
  return body.map(toSummary)
}

export const filters = {
  all: 'All requests',
  pending: 'Pending',
  allow: 'Allowed',
  block: 'Blocked',
  approved: 'Approved',
  denied: 'Denied',
  findings: 'Security findings',
  outbox: 'Simulated outbox',
}
export type Filter = keyof typeof filters
export interface ActivityQuery {
  status: Filter
  q: string
  agent: string
  day: string
  offset: number
}
export interface Activity {
  signals?: { injection: number; sensitive: number; escalated: number }
  policy?: { version: string; internal: string[]; denied: string[]; revision: number; extra: string[] }
  notesEnabled?: boolean
  items: ToolCallSummary[]
  counts: Record<Filter, number>
  agents: string[]
}
export interface Detail extends ToolCallSummary {
  evaluation: null | {
    goal: string
    policy: string
    rule?: string
    sensitive_checked?: boolean
    policy_reason: string
    actor: string
    source: string | null
    findings: { category: string; severity: string }[]
  }
  reviewed_at: string | null
  reviewer_id: string | null
  simulated_at: string | null
}

export function statusOf(item: ToolCallSummary): Filter {
  if (item.decision !== 'approval_required') return item.decision
  return item.approval_status === 'not_required' ? 'pending' : item.approval_status
}

export async function getActivity(query: ActivityQuery, signal: AbortSignal): Promise<Activity> {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query)) {
    if (value) params.set(name, String(value))
  }
  const result = await requestJson({ signal }, '/api/v1/activity?' + params)
  if (
    isRecord(result) &&
    Array.isArray(result.items) &&
    result.items.every(isToolCallSummary) &&
    Array.isArray(result.agents) &&
    result.agents.every(isNonEmptyString)
  ) {
    const counts = result.counts
    const policy = result.policy
    const validPolicy =
      isRecord(policy) &&
      isNonEmptyString(policy.version) &&
      Array.isArray(policy.internal) &&
      policy.internal.every(isNonEmptyString) &&
      Array.isArray(policy.denied) &&
      policy.denied.every(isNonEmptyString) &&
      Number.isSafeInteger(policy.revision) &&
      Array.isArray(policy.extra) &&
      policy.extra.every(isNonEmptyString)
    const signals = result.signals
    const validSignals =
      isRecord(signals) &&
      ['injection', 'sensitive', 'escalated'].every(
        (key) => Number.isSafeInteger(signals[key]) && Number(signals[key]) >= 0,
      )
    if (
      isRecord(counts) &&
      Object.keys(filters).every((key) => Number.isSafeInteger(counts[key]) && Number(counts[key]) >= 0)
    ) {
      return {
        signals: validSignals ? (signals as Activity['signals']) : undefined,
        policy: validPolicy ? (policy as Activity['policy']) : undefined,
        notesEnabled: result.notes_enabled === true,
        items: result.items,
        agents: result.agents,
        counts: counts as Activity['counts'],
      }
    }
  }
  throw new ToolCallApiError('malformed', 'Could not read activity. Please refresh.')
}

function validateDetail(value: unknown, id: string): Detail {
  if (isRecord(value) && isToolCallSummary(value) && value.request_id === id) {
    const info = value.evaluation
    if (value.simulated_at && value.decision !== 'allow' && value.approval_status !== 'approved') {
      throw new ToolCallApiError('malformed', 'Unexpected delivery status. Refresh and retry.')
    }
    if (
      (info === null ||
        (isRecord(info) &&
          isNonEmptyString(info.goal) &&
          isNonEmptyString(info.policy) &&
          (info.rule === undefined || isNonEmptyString(info.rule)) &&
          isNonEmptyString(info.policy_reason) &&
          isNonEmptyString(info.actor) &&
          (info.source === null || isNonEmptyString(info.source)) &&
          Array.isArray(info.findings) &&
          info.findings.every(
            (f) => isRecord(f) && isNonEmptyString(f.category) && isNonEmptyString(f.severity),
          ))) &&
      (value.reviewer_id === null || isNonEmptyString(value.reviewer_id)) &&
      [value.reviewed_at, value.simulated_at].every(
        (t) => t === null || (isNonEmptyString(t) && !Number.isNaN(Date.parse(t))),
      )
    ) {
      return {
        ...value,
        evaluation: info as Detail['evaluation'],
        reviewed_at: value.reviewed_at as string | null,
        reviewer_id: value.reviewer_id,
        simulated_at: value.simulated_at as string | null,
      }
    }
  }
  throw new ToolCallApiError('malformed', 'Could not verify request details. Refresh and retry.')
}

export async function getDetail(id: string, signal: AbortSignal) {
  return validateDetail(
    await requestJson({ signal }, '/api/v1/request?request_id=' + encodeURIComponent(id)),
    id,
  )
}

export async function reviewRequest(request_id: string, action: 'approve' | 'deny') {
  const result = await requestJson(
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request_id, action }),
    },
    '/api/v1/reviews',
  )
  const detail = validateDetail(result, request_id)
  if (
    detail.approval_status !== (action === 'approve' ? 'approved' : 'denied') ||
    !detail.reviewer_id ||
    !detail.reviewed_at ||
    Boolean(detail.simulated_at) !== (action === 'approve')
  ) {
    throw new ToolCallApiError('malformed', 'Review could not be confirmed. Refresh to check.')
  }
  return detail
}

export async function saveRestrictions(revision: number, denied: string[]) {
  const response = await requestJson(
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, denied }),
    },
    '/api/v1/policy',
  )
  if (!isRecord(response) || !Number.isSafeInteger(response.revision)) {
    throw new Error('Refresh activity to verify the policy revision.')
  }
}
