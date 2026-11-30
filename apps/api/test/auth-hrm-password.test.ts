import { currentDb, runWithContext, SYSTEM_CONTEXT } from '@elvine-sk/platform-db'
import { dbTestsEnabled } from '@elvine-sk/platform-db/testing'
import type { PlatformApp } from '@elvine-sk/platform-server'
import { TestClient } from '@elvine-sk/platform-server/testing'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { hrmAuthTransport, verifyHrmPassword } from '../src/modules/hrm-password-login/client.ts'
import { API, bootApp } from './helpers.ts'

// The real HRM_AUTH_API_URL is the production login: never called from tests.
const URL = 'http://hrm-auth.test/login'
const cfg = { url: URL, timeoutMs: 1000 }
const realFetch = hrmAuthTransport.fetch

type Seen = { url: string; init: RequestInit }
function fake(answer: (seen: Seen) => Promise<Response> | Response) {
  const seen: Seen[] = []
  hrmAuthTransport.fetch = (async (url: string, init: RequestInit) => {
    const s = { url: String(url), init }
    seen.push(s)
    return answer(s)
  }) as typeof fetch
  return seen
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('verifyHrmPassword', () => {
  afterEach(() => {
    hrmAuthTransport.fetch = realFetch
  })

  it('sends the trimmed user id and the MD5 of the password', async () => {
    const seen = fake(() => json({ code: 200, type: 'success', data: [{ eid: '10001' }] }))
    expect(await verifyHrmPassword(cfg, ' 10001 ', 'secret')).toEqual({ eid: '10001' })
    expect(seen).toHaveLength(1)
    expect(seen[0]!.url).toBe(URL)
    expect(seen[0]!.init.method).toBe('POST')
    expect(new Headers(seen[0]!.init.headers).get('content-type')).toBe('application/json')
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ userId: '10001', pwd: '5ebe2294ecd0e0f08eab7690d2a6ee69' })
  })

  it.each([200, 403])('refuses a wrong password with HRM message (HTTP %i)', async (status) => {
    fake(() => json({ code: 403, type: 'error', data: 'ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ' }, status))
    await expect(verifyHrmPassword(cfg, 'someone', 'bad')).rejects.toMatchObject({
      code: 'auth_hrm.bad_password',
      message: 'ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ',
    })
  })

  it('reads an answer wrapped in an array', async () => {
    fake(() => json([{ code: 200, type: 'success', data: [{ eid: '10001' }] }]))
    expect(await verifyHrmPassword(cfg, '10001', 'secret')).toEqual({ eid: '10001' })
    fake(() => json([{ code: 403, type: 'error', data: 'ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ' }]))
    await expect(verifyHrmPassword(cfg, '10001', 'bad')).rejects.toMatchObject({
      code: 'auth_hrm.bad_password',
      message: 'ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ',
    })
  })

  it('reads a refusal whose message is in an array', async () => {
    fake(() => json({ code: 403, type: 'error', data: ['ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ'] }))
    await expect(verifyHrmPassword(cfg, '10001', 'bad')).rejects.toMatchObject({
      code: 'auth_hrm.bad_password',
      message: 'ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ',
    })
  })

  it('is unavailable without a URL', async () => {
    await expect(verifyHrmPassword({ timeoutMs: 1000 }, 'a', 'b')).rejects.toMatchObject({ code: 'auth_hrm.unavailable' })
  })

  it.each([
    ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
    ['a 500', () => new Response('oops', { status: 500 })],
    ['empty data', () => json({ code: 200, type: 'success', data: [] })],
    ['no eid', () => json({ code: 200, type: 'success', data: [{ eid: '' }] })],
    ['a body that is not JSON', () => new Response('<html>', { status: 200 })],
  ])('is unavailable on %s', async (_name, answer) => {
    fake(answer as () => Promise<Response>)
    await expect(verifyHrmPassword(cfg, 'a', 'b')).rejects.toMatchObject({ code: 'auth_hrm.unavailable' })
  })

  it('is unavailable when HRM does not answer in time', async () => {
    fake(
      ({ init }) =>
        new Promise<Response>((_resolve, reject) =>
          init.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError'))),
        ),
    )
    await expect(verifyHrmPassword({ url: URL, timeoutMs: 50 }, 'a', 'b')).rejects.toMatchObject({
      code: 'auth_hrm.unavailable',
    })
  })
})

describe.skipIf(!dbTestsEnabled)('POST /auth/hrm/password', () => {
  let platform: PlatformApp
  const url = `${API}/auth/hrm/password`

  beforeAll(async () => {
    platform = await bootApp({ config: { HRM_LOGIN_URL: 'https://hrm.test/login', HRM_AUTH_API_URL: URL } })
  })
  afterAll(async () => {
    await platform?.ctx.db.destroy()
  })
  afterEach(() => {
    hrmAuthTransport.fetch = realFetch
  })

  /** HRM's login API as the tests see it: `<eid>` with password `ok` signs in as that EID. */
  const hrm = () =>
    fake(({ init }) => {
      const { userId, pwd } = JSON.parse(String(init.body)) as { userId: string; pwd: string }
      if (pwd !== '444bcb3a3fcf8389296c49467f27e1d6') return json({ code: 403, type: 'error', data: 'ຜິດ' })
      return json({ code: 200, type: 'success', data: [{ eid: userId }] })
    })

  it('signs in a staff member and opens a session', async () => {
    hrm()
    const client = new TestClient(platform)
    // 10002, not 10001: test/auth-hrm.test.ts checks the roles of 10001 in the same database.
    const res = await client.post(url, { userId: ' 10002 ', password: 'ok' })
    expect(res.status, JSON.stringify(res.body)).toBe(204)
    const session = await client.get(`${API}/auth/session`)
    expect(session.body.data.authenticated).toBe(true)
    expect(session.body.data.user.username).toBe('10002')
    const rows = await runWithContext(SYSTEM_CONTEXT, () =>
      currentDb().selectFrom('hrmPasswordSessions' as never).selectAll().where('eid' as never, '=', '10002' as never).execute(),
    )
    expect(rows.length).toBeGreaterThan(0)
    // Signed in this way, a staff member may check and correct the master data (temporary review).
    const review = await client.get(`${API}/master-review`)
    expect(review.status, JSON.stringify(review.body)).toBe(200)
  })

  it('refuses a wrong password', async () => {
    hrm()
    const client = new TestClient(platform)
    const res = await client.post(url, { userId: '10001', password: 'wrong' })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('auth_hrm.bad_password')
    // HRM's own text reaches the user (account locked, expired password, …), not a fixed translation.
    expect(res.body.error.message).toBe('ຜິດ')
    expect((await client.get(`${API}/auth/session`)).body.data.authenticated).toBe(false)
  })

  it("refuses an EID that HRM's database does not allow", async () => {
    hrm()
    const res = await new TestClient(platform).post(url, { userId: '10003', password: 'ok' })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('auth_hrm.not_selectable')
  })

  it("answers 503 when HRM's login API is down", async () => {
    fake(() => Promise.reject(new TypeError('fetch failed')))
    const res = await new TestClient(platform).post(url, { userId: '10001', password: 'ok' })
    expect(res.status).toBe(503)
    expect(res.body.error.code).toBe('auth_hrm.unavailable')
  })

  it('rejects an empty body', async () => {
    expect((await new TestClient(platform).post(url, { userId: '', password: '' })).status).toBe(422)
  })

  it('limits attempts per user id', async () => {
    hrm()
    const client = new TestClient(platform)
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) statuses.push((await client.post(url, { userId: 'Brute-1', password: 'wrong' })).status)
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true)
    expect(statuses[10]).toBe(429)
  })
})
