import { runWithContext, SYSTEM_CONTEXT, uuidBin } from '@elvine-sk/platform-db'
import { dbTestsEnabled } from '@elvine-sk/platform-db/testing'
import type { PlatformApp } from '@elvine-sk/platform-server'
import type { TestClient } from '@elvine-sk/platform-server/testing'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays, todayHrm } from '../src/shared/dates.ts'
import { appDb } from '../src/shared/db.ts'
import { approve, createWorkflow, domesticBodies, roleIds } from './agreement-fixtures.ts'
import { adminClient, API, bootApp, hrmClient } from './helpers.ts'
import { attachFile, exportedPayment } from './payment-fixtures.ts'

const url = (p = '') => `${API}/settlements${p}`
const form1 = domesticBodies(2034, '10102')
/**
 * Default trip: ended yesterday, so a submit never needs a late reason whatever day the suite runs (a fixed trip
 * went late once its due date passed). The late-submission test passes its own dates.
 */
const domestic = (over: Record<string, unknown> = {}) =>
  form1({ travelFrom: addDays(todayHrm(), -4), travelTo: addDays(todayHrm(), -1), ...over })
let seq = 900 // 888050 Doc.nos this file builds by hand

/** Leader 10102, advance holder 10103, deputy 10104. */
const team = {
  hasAdvance: true,
  members: [
    { eid: '10102', isLeader: true },
    { eid: '10103', isAdvanceHolder: true },
    { eid: '10104', isDeputy: true },
  ],
}

describe.skipIf(!dbTestsEnabled)('settlements (submit and approval chain)', () => {
  let platform: PlatformApp
  let admin: TestClient
  let finance: TestClient // 10100, finance officer at head office
  let hr: TestClient // 10101, HR officer at head office
  let leader: TestClient // 10102
  let holder: TestClient // 10103
  let deputy: TestClient // 10104
  let sectionHead: TestClient // 10106, finance section head at head office
  let departmentHead: TestClient // 10107, head of the Administration–Finance department
  let brFinance: TestClient // 10110, office–IT officer at branch 888050 (finance officer)
  let brMember: TestClient // 10111
  let brSectionHead: TestClient // 10112, office–IT section head (finance section head)
  let brManagement: TestClient // 10113, branch management

  beforeAll(async () => {
    platform = await bootApp()
    admin = await adminClient(platform)
    await createWorkflow(admin, join(import.meta.dirname, '../src/modules/settlements/workflow.json'))
    const [fin, head, dept, mgmt, officer] = await roleIds(
      'finance_officer',
      'finance_section_head',
      'finance_department_head',
      'management',
      'hr_officer',
    )
    finance = (await hrmClient(platform, admin, '10100', [fin!])).client
    hr = (await hrmClient(platform, admin, '10101', [officer!])).client
    leader = (await hrmClient(platform, admin, '10102')).client
    holder = (await hrmClient(platform, admin, '10103')).client
    deputy = (await hrmClient(platform, admin, '10104')).client
    sectionHead = (await hrmClient(platform, admin, '10106', [head!])).client
    departmentHead = (await hrmClient(platform, admin, '10107', [dept!])).client
    brFinance = (await hrmClient(platform, admin, '10110', [fin!])).client
    brMember = (await hrmClient(platform, admin, '10111')).client
    brSectionHead = (await hrmClient(platform, admin, '10112', [head!])).client
    brManagement = (await hrmClient(platform, admin, '10113', [mgmt!])).client
  })
  afterAll(async () => {
    await platform?.ctx.db.destroy()
  })

  /** A draft settlement filed by `by`, with one fare line of 1,000,000 LAK and its receipt. */
  async function drafted(by: TestClient, body: Record<string, unknown> = domestic(team), payer = finance) {
    const { agreement } = await exportedPayment(platform, payer, hr, body)
    const created = await by.post(url(), { agreementId: agreement.id })
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    const id = created.body.data.id as string
    const receipt = await attachFile(platform, by, 'settlement', id)
    expect(receipt.status, JSON.stringify(receipt.body)).toBe(201)
    const saved = await by.put(url(`/${id}`), {
      version: 1,
      caseKind: 'partly_used',
      lines: [
        { description: 'Bus tickets', expenseType: 'fare', currency: 'LAK', amount: '1000000', receiptFileId: receipt.body.data.id },
      ],
    })
    expect(saved.status, JSON.stringify(saved.body)).toBe(200)
    return saved.body.data
  }

  const get = async (id: string) => (await finance.get(url(`/${id}`))).body.data

  it('runs the head office chain: leader, finance officer, section head, department head', async () => {
    const s = await drafted(holder)
    const res = await holder.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.data).toMatchObject({ status: 'in_approval', leaderEid: '10102', filedByEid: '10103' })
    // The leader step comes first: Finance has nothing yet.
    expect((await finance.get(`${API}/approval/inbox`)).body.data.map((i: any) => i.entityId)).not.toContain(s.id)
    for (const step of [leader, finance, sectionHead, departmentHead]) await approve(step, s.id)
    expect((await get(s.id)).status).toBe('approved')
    const told = (await finance.get(`${API}/notifications`)).body.data.filter((n: any) => n.type === 'settlements.approved')
    expect(told.map((n: any) => n.link)).toContain(`/settlements/${s.id}`)
  })

  it('runs the branch chain and skips step 2 for a lone leader', async () => {
    seq += 1
    const body = domestic({
      docNo: `${seq}.BCEL.888050.2034`,
      hasAdvance: true,
      members: [{ eid: '10111', isLeader: true, isAdvanceHolder: true }],
    })
    const s = await drafted(brMember, body, brFinance)
    expect(s.candidates).toEqual([])
    const res = await brMember.post(url(`/${s.id}/submit`), { version: s.version })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    for (const step of [brFinance, brSectionHead, brManagement]) await approve(step, s.id)
    expect((await brFinance.get(url(`/${s.id}`))).body.data.status).toBe('approved')
  })

  it('refuses a wrong step 2 EID and leaves the settlement a draft', async () => {
    const s = await drafted(holder)
    const refused = async (body: Record<string, unknown>) => {
      const res = await holder.post(url(`/${s.id}/submit`), { version: s.version, ...body })
      expect(res.status, JSON.stringify(res.body)).toBe(422)
      return res.body.error.code
    }
    expect(await refused({ leaderEid: '10101' })).toBe('settlements.not_leader')
    expect(await refused({})).toBe('settlements.leader_required')

    // The filer's own EID: the leader filed this one.
    const own = await drafted(leader)
    const res = await leader.post(url(`/${own.id}/submit`), { version: own.version, leaderEid: '10102' })
    expect([res.status, res.body.error.code]).toEqual([422, 'settlements.own_eid'])

    // A deputy who has never opened the app has no account to take the step.
    const absent = await drafted(
      holder,
      domestic({ hasAdvance: true, members: [{ eid: '10102', isLeader: true }, { eid: '10103', isAdvanceHolder: true }, { eid: '10105', isDeputy: true }] }),
    )
    const none = await holder.post(url(`/${absent.id}/submit`), { version: absent.version, leaderEid: '10105' })
    expect([none.status, none.body.error.code]).toEqual([422, 'settlements.leader_no_account'])
    for (const id of [s.id, own.id, absent.id]) expect((await get(id)).status).toBe('draft')
  })

  it('needs a reason after the due date', async () => {
    // Returned on Monday 5 January 2026: due Monday 12 January, long past.
    const s = await drafted(holder, domestic({ ...team, travelFrom: '2026-01-02', travelTo: '2026-01-05' }))
    expect(s).toMatchObject({ dueDate: '2026-01-12', isLate: true })
    const late = await holder.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })
    expect([late.status, late.body.error.code]).toEqual([422, 'settlements.late_reason_required'])
    const ok = await holder.post(url(`/${s.id}/submit`), {
      version: s.version,
      leaderEid: '10102',
      lateReason: 'Receipts came late from the hotel',
    })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(ok.body.data.lateReason).toBe('Receipts came late from the hotel')
  })

  it('refuses a case that does not match the totals, or no case', async () => {
    const s = await drafted(holder)
    const unused = await holder.put(url(`/${s.id}`), { version: s.version, caseKind: 'unused', lines: s.lines.map(line) })
    const res = await holder.post(url(`/${s.id}/submit`), { version: unused.body.data.version, leaderEid: '10102' })
    expect([res.status, res.body.error.code]).toEqual([422, 'settlements.case_mismatch'])
    const blank = await holder.put(url(`/${s.id}`), { version: unused.body.data.version, caseKind: null, lines: s.lines.map(line) })
    const none = await holder.post(url(`/${s.id}/submit`), { version: blank.body.data.version, leaderEid: '10102' })
    expect([none.status, none.body.error.code]).toEqual([422, 'settlements.case_required'])
  })

  it('goes back to draft when returned, and the filer is told', async () => {
    const s = await drafted(holder)
    expect((await holder.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })).status).toBe(200)
    await approve(leader, s.id)
    await approve(finance, s.id, 'return')
    const back = await get(s.id)
    expect(back.status).toBe('draft')
    const edit = await holder.put(url(`/${s.id}`), { version: back.version, caseKind: 'partly_used', lines: back.lines.map(line) })
    expect(edit.status, JSON.stringify(edit.body)).toBe(200)
    const told = (await holder.get(`${API}/notifications`)).body.data.filter((n: any) => n.type === 'settlements.returned')
    expect(told.map((n: any) => n.link)).toContain(`/settlements/${s.id}`)
    // Resubmitted: the chain starts again with the leader.
    const again = await holder.post(url(`/${s.id}/submit`), { version: edit.body.data.version, leaderEid: '10102' })
    expect(again.status, JSON.stringify(again.body)).toBe(200)
    expect((await leader.get(`${API}/approval/inbox`)).body.data.map((i: any) => i.entityId)).toContain(s.id)
  })

  it('lets another member resubmit a returned settlement', async () => {
    const s = await drafted(holder)
    expect((await holder.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })).status).toBe(200)
    await approve(leader, s.id)
    await approve(finance, s.id, 'return')
    const back = await get(s.id)
    const res = await deputy.post(url(`/${s.id}/submit`), { version: back.version, leaderEid: '10102' })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.data).toMatchObject({ status: 'in_approval', filedByEid: '10104' })
    expect((await leader.get(`${API}/approval/inbox`)).body.data.map((i: any) => i.entityId)).toContain(s.id)
  })

  it('records the leader and the late reason in the history', async () => {
    const s = await drafted(holder)
    expect((await holder.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })).status).toBe(200)
    const rows = await runWithContext(SYSTEM_CONTEXT, () =>
      appDb()
        .selectFrom('recordHistory')
        .select(['action', 'changes'])
        .where('entityType', '=', 'settlement')
        .where('entityId', '=', uuidBin(s.id))
        .execute(),
    )
    const changed = rows.map((r) => JSON.stringify(r.changes))
    expect(changed.some((c) => c.includes('leaderEid') && c.includes('10102'))).toBe(true)
  })

  const cancelAgreement = async (agreementId: string) => {
    const ag = (await hr.get(`${API}/agreements/${agreementId}`)).body.data
    return hr.post(`${API}/agreements/${agreementId}/cancel`, { version: ag.version, reason: 'Trip dropped' })
  }

  it('cancelling the agreement voids a draft settlement', async () => {
    const s = await drafted(holder)
    const res = await cancelAgreement(s.agreementId)
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect((await get(s.id)).status).toBe('void')
  })

  it('cancelling the agreement voids a settlement in approval and withdraws its request', async () => {
    const s = await drafted(holder)
    expect((await holder.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })).status).toBe(200)
    const task = (await leader.get(`${API}/approval/inbox`)).body.data.find((i: any) => i.entityId === s.id)
    expect(task, 'in the inbox').toBeTruthy()
    const res = await cancelAgreement(s.agreementId)
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect((await get(s.id)).status).toBe('void')
    expect((await leader.get(`${API}/approval/inbox`)).body.data.map((i: any) => i.entityId)).not.toContain(s.id)
    expect((await holder.get(`${API}/approval/requests/${task.requestId}`)).body.data.status).toBe('cancelled')
  })

  it('a withdrawn request takes the settlement back to draft', async () => {
    const s = await drafted(holder)
    expect((await holder.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })).status).toBe(200)
    const task = (await leader.get(`${API}/approval/inbox`)).body.data.find((i: any) => i.entityId === s.id)
    const res = await holder.post(`${API}/approval/requests/${task.requestId}/cancel`, { comment: 'Wrong receipt' })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect((await get(s.id)).status).toBe('draft')
  })

  it('refuses a submission by someone who is not a member', async () => {
    const s = await drafted(holder)
    // Finance reads the settlement, so the refusal says why (plan 6; it was 404 before).
    const res = await finance.post(url(`/${s.id}/submit`), { version: s.version, leaderEid: '10102' })
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('settlements.not_member')
  })
})

/** A stored line as the draft body takes it again. */
function line(l: any) {
  const out: Record<string, unknown> = { description: l.description, currency: l.currency, amount: l.amount }
  for (const k of ['expenseType', 'crossRate', 'receiptFileId', 'noReceiptReason', 'rateProofFileId'])
    if (l[k] !== null) out[k] = l[k]
  return out
}
