import { currentDb, runWithContext, SYSTEM_CONTEXT, uuidBin } from '@elvine-sk/platform-db'
import { dbTestsEnabled } from '@elvine-sk/platform-db/testing'
import type { PlatformApp } from '@elvine-sk/platform-server'
import type { TestClient } from '@elvine-sk/platform-server/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminClient, API, bootApp, role, userWith } from './helpers.ts'

describe.skipIf(!dbTestsEnabled)('master review (temporary)', () => {
  let platform: PlatformApp
  let admin: TestClient
  let reviewer: TestClient

  const section = async (client: TestClient, key: string) => {
    const res = await client.get(`${API}/master-review`)
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    return res.body.data.sections.find((s: { key: string }) => s.key === key)
  }

  beforeAll(async () => {
    platform = await bootApp()
    admin = await adminClient(platform)
    const roleId = await role(admin, `master_reviewer_${Date.now()}`, ['travel_master.manage'])
    reviewer = (await userWith(platform, admin, [roleId])).client
  })
  afterAll(async () => {
    await platform?.ctx.db.destroy()
  })

  it('records a vote, voids it when the data changes, and refuses a vote on old data', async () => {
    const before = await section(reviewer, 'countries')
    expect(before.rows.length).toBeGreaterThan(0)
    expect(before.columns).not.toContain('id')

    const voted = await reviewer.post(`${API}/master-review/countries/vote`, { hash: before.hash })
    expect(voted.status, JSON.stringify(voted.body)).toBe(204)
    const after = await section(reviewer, 'countries')
    expect(after.votedByMe).toBe(true)
    expect(after.changed).toBe(false)

    // Any change of the section's data voids the votes given on the old data.
    const created = await admin.post(`${API}/travel-master/countries`, {
      iso2: 'ZZ',
      nameLo: 'ທົດສອບ',
      nameEn: 'Review test',
      zoneCode: 'OE1',
    })
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    const changed = await section(reviewer, 'countries')
    expect(changed.changed).toBe(true)
    expect(changed.votedByMe).toBe(false)
    expect(changed.staleVotes.length).toBeGreaterThan(0)

    const stale = await reviewer.post(`${API}/master-review/countries/vote`, { hash: before.hash })
    expect(stale.status).toBe(409)
    expect(stale.body.error.code).toBe('master_review.data_changed')

    expect((await reviewer.delete(`${API}/master-review/countries/vote`)).status).toBe(204)
  })

  it('keeps comments per section; the author deletes, anyone marks done', async () => {
    const posted = await reviewer.post(`${API}/master-review/rates/comments`, { body: 'OE1 P3 daily should be 150' })
    expect(posted.status, JSON.stringify(posted.body)).toBe(204)
    const comment = (await section(reviewer, 'rates')).comments.at(-1)
    expect(comment).toMatchObject({ body: 'OE1 P3 daily should be 150', mine: true, resolved: false })

    const done = await admin.patch(`${API}/master-review/comments/${comment.id}`, { resolved: true })
    expect(done.status).toBe(204)
    expect((await section(reviewer, 'rates')).comments.at(-1)).toMatchObject({ resolved: true })

    // Someone else's comment cannot be deleted.
    expect((await admin.delete(`${API}/master-review/comments/${comment.id}`)).status).toBe(403)
    expect((await reviewer.delete(`${API}/master-review/comments/${comment.id}`)).status).toBe(204)
    expect((await reviewer.post(`${API}/master-review/rates/comments`, { body: '  ' })).status).toBe(422)

    // Notes on no section (missing data) go to "general"; it takes no votes.
    const general = await reviewer.post(`${API}/master-review/general/comments`, { body: 'Visa fee rate is missing' })
    expect(general.status, JSON.stringify(general.body)).toBe(204)
    const overview = await reviewer.get(`${API}/master-review`)
    expect(overview.body.data.general.at(-1)).toMatchObject({ body: 'Visa fee rate is missing', mine: true })
    expect((await reviewer.post(`${API}/master-review/general/vote`, { hash: 'a'.repeat(64) })).status).toBe(422)
  })

  it('corrects a row in place, even read-only and in-effect data, and refuses bad values', async () => {
    const gl = await section(reviewer, 'glAccounts')
    expect(gl.editable).toEqual(['nameLo', 'nameEn'])
    const account = gl.rows[0]
    const saved = await reviewer.patch(`${API}/master-review/glAccounts/rows/${encodeURIComponent(account._key)}`, {
      values: { nameEn: 'Corrected name' },
    })
    expect(saved.status, JSON.stringify(saved.body)).toBe(204)
    const after = await section(reviewer, 'glAccounts')
    expect(after.rows.find((r: { _key: string }) => r._key === account._key).nameEn).toBe('Corrected name')
    // Seeded data other test files read: put it back.
    await reviewer.patch(`${API}/master-review/glAccounts/rows/${encodeURIComponent(account._key)}`, {
      values: { nameEn: account.nameEn },
    })

    // A rate of a set already in effect: locked on /master/rates, open here.
    const rate = (await section(reviewer, 'rates')).rows.find((r: { personal: unknown }) => r.personal !== null)
    const rateUrl = `${API}/master-review/rates/rows/${rate._key}`
    expect((await reviewer.patch(rateUrl, { values: { daily: '123.45' } })).status).toBe(204)
    expect((await reviewer.patch(rateUrl, { values: { daily: '12,5' } })).status).toBe(422)
    expect((await reviewer.patch(rateUrl, { values: { effectiveFrom: '2020-01-01' } })).status).toBe(422)
    expect((await reviewer.patch(rateUrl, { values: { daily: rate.daily } })).status).toBe(204)

    const country = (await section(reviewer, 'countries')).rows[0]
    const unknownZone = await reviewer.patch(`${API}/master-review/countries/rows/${country._key}`, {
      values: { zoneCode: 'ZZ9' },
    })
    expect(unknownZone.status, JSON.stringify(unknownZone.body)).toBe(422)
  })

  it('adds a GL account and points a posting entry at it', async () => {
    const body = { gl: '9999999999', seq: '0001', nameLo: 'ທົດສອບ', nameEn: 'Review test GL' }
    const created = await reviewer.post(`${API}/master-review/gl-accounts`, body)
    expect(created.status, JSON.stringify(created.body)).toBe(204)
    expect((await reviewer.post(`${API}/master-review/gl-accounts`, body)).status).toBe(409)
    expect((await reviewer.post(`${API}/master-review/gl-accounts`, { ...body, gl: '123' })).status).toBe(422)

    const entry = (await section(reviewer, 'postingEntries')).rows.find(
      (r: { accountKind: string }) => r.accountKind === 'gl',
    )
    const url = `${API}/master-review/postingEntries/rows/${entry._key}`
    expect((await reviewer.patch(url, { values: { gl: '9999999999', seq: '0001' } })).status).toBe(204)
    // A GL account that does not exist is refused by the database.
    expect((await reviewer.patch(url, { values: { gl: '8888888888', seq: '0001' } })).status).toBe(422)

    // Put the seed back for the other test files (seven GL accounts).
    expect((await reviewer.patch(url, { values: { gl: entry.gl, seq: entry.seq } })).status).toBe(204)
    await runWithContext(SYSTEM_CONTEXT, () =>
      currentDb().deleteFrom('travelGlAccounts').where('gl', '=', '9999999999').execute(),
    )
  })

  it('adds rows to a section and refuses bad ones', async () => {
    const rates = await section(reviewer, 'flatRates')
    expect(rates.creatable.map((c: { column: string }) => c.column)).toEqual(['key', 'effectiveFrom', 'amount'])
    const add = (key: string, values: Record<string, unknown>) =>
      reviewer.post(`${API}/master-review/${key}/rows`, { values })

    const flat = await add('flatRates', { key: 'same_day', effectiveFrom: '2099-01-01', amount: '160000' })
    expect(flat.status, JSON.stringify(flat.body)).toBe(204)
    // The same set row twice: the database refuses it.
    expect((await add('flatRates', { key: 'same_day', effectiveFrom: '2099-01-01', amount: '1' })).status).toBe(422)
    expect((await add('flatRates', { key: 'nope', effectiveFrom: '2099-01-01', amount: '1' })).status).toBe(422)

    const entry = { caseKey: 'payment', zoneKind: 'domestic', component: 'fare', side: 'CR', accountKind: 'member' }
    const keysBefore = new Set((await section(reviewer, 'postingEntries')).rows.map((r: { _key: string }) => r._key))
    expect((await add('postingEntries', entry)).status).toBe(204)
    const added = (await section(reviewer, 'postingEntries')).rows.find(
      (r: { _key: string }) => !keysBefore.has(r._key),
    )
    expect(added).toMatchObject(entry)
    // A member entry with a GL account, or a GL entry without one, is refused.
    expect((await add('postingEntries', { ...entry, gl: '4405100001', seq: '0001' })).status).toBe(422)
    expect((await add('postingEntries', { ...entry, accountKind: 'gl' })).status).toBe(422)

    // Put the seed back for the other test files.
    await runWithContext(SYSTEM_CONTEXT, async () => {
      await currentDb().deleteFrom('travelFlatRates').where('effectiveFrom', '=', '2099-01-01').execute()
      await currentDb().deleteFrom('travelPostingEntries').where('id', '=', uuidBin(added._key)).execute()
    })
  })

  it('edits and adds zones', async () => {
    const zones = await section(reviewer, 'zones')
    expect(zones.editable).toEqual(['nameLo', 'nameEn', 'kind', 'currency'])
    expect(zones.creatable).toContainEqual({ column: 'kind', options: ['domestic', 'border', 'overseas'] })
    expect(zones.creatable).toContainEqual({ column: 'currency', options: ['LAK', 'USD'] })
    const oe2 = zones.rows.find((r: { code: string }) => r.code === 'OE2')
    expect(oe2._key).toBe('OE2')

    const url = `${API}/master-review/zones/rows/OE2`
    const saved = await reviewer.patch(url, { values: { nameEn: 'Europe group 2 (fixed)' } })
    expect(saved.status, JSON.stringify(saved.body)).toBe(204)
    expect((await section(reviewer, 'zones')).rows.find((r: { code: string }) => r.code === 'OE2').nameEn).toBe(
      'Europe group 2 (fixed)',
    )
    expect((await reviewer.patch(url, { values: { kind: 'moon' } })).status).toBe(422)
    expect((await reviewer.patch(url, { values: { currency: 'EUR' } })).status).toBe(422)
    // The code is the key other tables point at: not editable.
    expect((await reviewer.patch(url, { values: { code: 'OE3' } })).status).toBe(422)

    const add = (values: Record<string, unknown>) => reviewer.post(`${API}/master-review/zones/rows`, { values })
    const zone = { code: 'oz9', kind: 'overseas', currency: 'USD', nameLo: 'ທົດສອບ', nameEn: 'Test zone' }
    const created = await add(zone)
    expect(created.status, JSON.stringify(created.body)).toBe(204)
    const row = (await section(reviewer, 'zones')).rows.find((r: { code: string }) => r.code === 'OZ9')
    expect(row).toMatchObject({ kind: 'overseas', currency: 'USD', nameEn: 'Test zone' })
    expect(row.sortOrder).toBeGreaterThan(6)
    // The same code twice is refused.
    expect((await add(zone)).status).toBe(422)

    await runWithContext(SYSTEM_CONTEXT, async () => {
      await currentDb().deleteFrom('travelZones').where('code', '=', 'OZ9').execute()
      await currentDb().updateTable('travelZones').set({ nameEn: 'Europe group 2' }).where('code', '=', 'OE2').execute()
    })
  })

  it('refuses a user without travel_master.manage', async () => {
    const outsider = (await userWith(platform, admin)).client
    expect((await outsider.get(`${API}/master-review`)).status).toBe(403)
    const res = await outsider.post(`${API}/master-review/rates/vote`, { hash: 'a'.repeat(64) })
    expect(res.status).toBe(403)
    const edit = await outsider.patch(`${API}/master-review/glAccounts/rows/x`, { values: { nameEn: 'x' } })
    expect(edit.status).toBe(403)
  })

  it('exports everything to an administrator only', async () => {
    // A reviewer (travel_master.manage) may not export.
    expect((await reviewer.get(`${API}/master-review/export`)).status).toBe(403)
    const res = await admin.get(`${API}/master-review/export`)
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.headers.get('content-disposition')).toMatch(/attachment/)
    expect(Object.keys(res.body.sections)).toHaveLength(9)
    expect(res.body.sections.countries.rows[0]).toHaveProperty('id')
    expect(res.body.sections.glAccounts.table).toBe('travelGlAccounts')
    expect(res.body).toHaveProperty('generalComments')
  })
})
