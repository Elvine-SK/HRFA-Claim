import { createHash } from 'node:crypto'
import { AppError } from '@elvine-sk/platform-core'
import { z } from '@elvine-sk/platform-server'

/**
 * TEMPORARY (until the HRM portal sign-in, ຂ5, is live): sign-in with the HRM password through HRM's login API.
 * The API is HRM's production login; tests replace `hrmAuthTransport.fetch` and never call it.
 */

/** Config merged into `loadConfig` in `src/app.ts`. Without `HRM_AUTH_API_URL` the password sign-in is off. */
export const hrmPasswordConfigSchema = {
  /** HRM / Weblocal login API (POST `{ userId, pwd: MD5(password) }`). */
  HRM_AUTH_API_URL: z.string().url().optional(),
  HRM_AUTH_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
}

export interface HrmAuthConfig {
  url?: string
  timeoutMs: number
}

/** The HTTP call, replaceable in tests. */
export const hrmAuthTransport: { fetch: typeof fetch } = { fetch: (...args) => globalThis.fetch(...args) }

/** Why HRM could not be used, for the server log only: no password, no MD5, no personal data from the answer. */
export interface HrmAuthProblem {
  reason: 'no_url' | 'network' | 'timeout' | 'not_json' | 'unexpected_answer'
  status?: number
  contentType?: string | null
  error?: string
  /** The shape of the answer: its `code` and `type` values and what kind of `data` it has. */
  shape?: { code: unknown; type: unknown; data: string; keys: string[] }
}

const unavailable = () =>
  new AppError('auth_hrm.unavailable', 'HRM is unavailable. Try again later', { status: 503 })

const kindOf = (v: unknown) => (Array.isArray(v) ? `array(${v.length})` : v === null ? 'null' : typeof v)

/**
 * Checks a Weblocal user or EID and password with HRM. Resolves the employee's EID; rejects with
 * `auth_hrm.bad_password` (HRM's own message) or `auth_hrm.unavailable` (no URL, network, timeout, unexpected answer;
 * `onProblem` gets the reason for the log). Neither the password nor its MD5 is put in an error or a problem.
 */
export async function verifyHrmPassword(
  config: HrmAuthConfig,
  userId: string,
  password: string,
  onProblem: (problem: HrmAuthProblem) => void = () => {},
): Promise<{ eid: string }> {
  const fail = (problem: HrmAuthProblem) => {
    onProblem(problem)
    return unavailable()
  }
  if (!config.url) throw fail({ reason: 'no_url' })
  const pwd = createHash('md5').update(password, 'utf8').digest('hex')
  let res: Response
  try {
    res = await hrmAuthTransport.fetch(config.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ userId: userId.trim(), pwd }),
      signal: AbortSignal.timeout(config.timeoutMs),
    })
  } catch (err) {
    const name = (err as { name?: string }).name ?? 'Error'
    const cause = (err as { cause?: { code?: string } }).cause?.code
    throw fail({ reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network', error: cause ?? name })
  }
  const contentType = res.headers.get('content-type')
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw fail({ reason: 'not_json', status: res.status, contentType })
  }
  // HRM wraps its answer in an array: `[{ code, type, data }]`. A bare object is accepted too.
  const unwrapped: unknown = Array.isArray(body) ? body[0] : body
  const answer = (unwrapped && typeof unwrapped === 'object' ? unwrapped : {}) as {
    code?: unknown
    type?: unknown
    data?: unknown
  }
  const unexpected = () =>
    fail({
      reason: 'unexpected_answer',
      status: res.status,
      contentType,
      shape: { code: answer.code, type: answer.type, data: kindOf(answer.data), keys: Object.keys(answer) },
    })
  const code = Number(answer.code)
  if (code === 200) {
    // `data` is a list of one employee; a single object is accepted too.
    const first = (Array.isArray(answer.data) ? answer.data[0] : answer.data) as { eid?: unknown } | undefined
    const eid = first && typeof first === 'object' ? first.eid : undefined
    if ((typeof eid === 'string' || typeof eid === 'number') && String(eid).trim()) return { eid: String(eid).trim() }
    throw unexpected()
  }
  // HRM answers a refusal as `[{ code: 403, type: "error", data: "<message>" }]`, with HTTP 200 or 403.
  if (code === 403 || (answer.type === 'error' && res.status < 500)) {
    // The message is a string, or strings in an array.
    const text = (Array.isArray(answer.data) ? answer.data : [answer.data])
      .filter((v): v is string => typeof v === 'string' && !!v.trim())
      .map((v) => v.trim())
      .join(' ')
    const message = text || 'Wrong user or password'
    throw new AppError('auth_hrm.bad_password', message, { status: 400 })
  }
  throw unexpected()
}
