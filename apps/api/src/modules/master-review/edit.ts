import { getAudit } from '@elvine-sk/platform-audit'
import { AppError, uuidv7 } from '@elvine-sk/platform-core'
import { createdStamp, currentDb, inTransaction, uuidBin } from '@elvine-sk/platform-db'
import type { ModuleContext } from '@elvine-sk/platform-server'
import { createBorderRoute, createCountry, putRankMap } from '../travel-master/queries.ts'
import { SECTIONS, type SectionKey } from './review.ts'

/**
 * Temporary quick corrections from the review page. Deliberately skips the rules of the `/master` pages (sets in
 * effect stay editable, GL accounts and posting entries too): the reviewers asked for it while the data is being
 * cleaned up. Every change is audited with its before and after values.
 */

type Kind =
  | 'text'
  | 'code'
  | 'amount'
  | 'amountOrNull'
  | 'count'
  | 'countOrNull'
  | 'bool'
  | 'side'
  | 'glOrNull'
  | 'seqOrNull'
  | 'int'
  | 'date'
  | 'iso2'
  | 'enum'
  | 'zoneType'
  | 'currency'

/** The values of the `enum` columns, as the database checks and the payment code know them. */
export const ENUMS: Record<string, string[]> = {
  key: ['same_day', 'fuel_price', 'km_per_litre'],
  kind: ['domestic_days', 'group_size'],
  caseKey: ['payment', 'settlement', 'clearing'],
  zoneKind: ['domestic', 'border', 'overseas'],
  component: ['daily', 'accommodation', 'fuel', 'personal', 'advance', 'fare', 'holding', 'returned', 'excess'],
  accountKind: ['gl', 'member'],
}

/** Lists checked by kind, not by column name (a zone's `kind` is not an advance band's `kind`). */
const KIND_LISTS: Partial<Record<Kind, string[]>> = {
  zoneType: ['domestic', 'border', 'overseas'],
  currency: ['LAK', 'USD'],
}

/** The columns a reviewer may change per section; keys and dates stay as they are. */
export const EDITABLE: Record<SectionKey, Record<string, Kind>> = {
  rankMap: { rankCode: 'code' },
  zones: { nameLo: 'text', nameEn: 'text', kind: 'zoneType', currency: 'currency' },
  countries: { nameLo: 'text', nameEn: 'text', zoneCode: 'code' },
  borderRoutes: { nameLo: 'text', nameEn: 'text', active: 'bool' },
  rates: { daily: 'amount', accommodation: 'amount', personal: 'amountOrNull' },
  flatRates: { amount: 'amount' },
  advanceBands: { minCount: 'count', maxCount: 'countOrNull', amount: 'amount' },
  glAccounts: { nameLo: 'text', nameEn: 'text' },
  postingEntries: { side: 'side', gl: 'glOrNull', seq: 'seqOrNull' },
}

/** Tables with the platform's standard columns get their version and update stamp bumped. */
const STANDARD = new Set<SectionKey>(['rankMap', 'countries', 'borderRoutes'])

const AMOUNT = /^\d{1,13}(\.\d{1,2})?$/

const invalid = (column: string) =>
  new AppError('master_review.invalid_value', `Invalid value for ${column}`, { status: 422, details: { column } })

function parse(column: string, kind: Kind, value: unknown): string | number | boolean | null {
  const s = typeof value === 'string' ? value.trim() : value
  const empty = s === null || s === undefined || s === ''
  switch (kind) {
    case 'text':
      if (typeof s !== 'string' || !s || s.length > 300) throw invalid(column)
      return s
    case 'code':
      if (typeof s !== 'string' || !/^[A-Za-z0-9]{1,4}$/.test(s)) throw invalid(column)
      return s.toUpperCase()
    case 'amountOrNull':
      if (empty) return null
    // falls through
    case 'amount':
      if (typeof s !== 'string' || !AMOUNT.test(s)) throw invalid(column)
      return s
    case 'countOrNull':
      if (empty) return null
    // falls through
    case 'count': {
      const n = Number(s)
      if (!Number.isInteger(n) || n < 1 || n > 999_999) throw invalid(column)
      return n
    }
    case 'bool':
      if (typeof s !== 'boolean') throw invalid(column)
      return s
    case 'side':
      if (s !== 'DR' && s !== 'CR') throw invalid(column)
      return s
    case 'glOrNull':
      if (empty) return null
      if (typeof s !== 'string' || !/^\d{10}$/.test(s)) throw invalid(column)
      return s
    case 'seqOrNull':
      if (empty) return null
      if (typeof s !== 'string' || !/^\d{4}$/.test(s)) throw invalid(column)
      return s
    case 'int': {
      const n = Number(s)
      if (!Number.isInteger(n) || n < 1) throw invalid(column)
      return n
    }
    case 'date':
      if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw invalid(column)
      return s
    case 'iso2':
      if (typeof s !== 'string' || !/^[A-Za-z]{2}$/.test(s)) throw invalid(column)
      return s.toUpperCase()
    case 'enum':
      if (typeof s !== 'string' || !ENUMS[column]?.includes(s)) throw invalid(column)
      return s
    case 'zoneType':
    case 'currency':
      if (typeof s !== 'string' || !KIND_LISTS[kind]?.includes(s)) throw invalid(column)
      return s
  }
}

/** The row key the review page sends back: the id, `gl/seq` for GL accounts, the code for zones (no id column). */
export const rowKeyOf = (section: SectionKey, row: Record<string, unknown>) =>
  section === 'glAccounts' ? `${row.gl}/${row.seq}` : section === 'zones' ? String(row.code) : String(row.id)

export async function editRow(
  ctx: ModuleContext,
  section: SectionKey,
  key: string,
  values: Record<string, unknown>,
  userId: string,
) {
  const allowed = EDITABLE[section]
  const entries = Object.entries(values)
  if (!entries.length) throw invalid('values')
  const set: Record<string, string | number | boolean | null> = {}
  for (const [column, value] of entries) {
    const kind = allowed[column]
    if (!kind) throw invalid(column)
    set[column] = parse(column, kind, value)
  }

  const table = SECTIONS[section].table
  const db = currentDb() as any
  const where = (q: any) => {
    if (section === 'zones') return q.where('code', '=', key)
    if (section !== 'glAccounts') return q.where('id', '=', uuidBin(key))
    const [gl, seq] = key.split('/')
    return q.where('gl', '=', gl ?? '').where('seq', '=', seq ?? '')
  }

  await inTransaction(async () => {
    const before = await where(db.selectFrom(table).selectAll()).executeTakeFirst()
    if (!before) throw new AppError('master_review.row_not_found', 'This row no longer exists', { status: 404 })
    const stamp = STANDARD.has(section)
      ? { version: Number(before.version) + 1, updatedAt: new Date(), updatedBy: uuidBin(userId) }
      : {}
    try {
      await where(db.updateTable(table).set({ ...set, ...stamp })).execute()
    } catch (error) {
      // A code that does not exist (zone, rank) or a duplicate key: the database refuses it.
      const code = (error as { code?: string }).code ?? ''
      if (/^ER_(NO_REFERENCED_ROW|DUP_ENTRY|CHECK_CONSTRAINT|DATA_TOO_LONG|TRUNCATED)/.test(code)) {
        throw new AppError('master_review.invalid_value', 'The database refused this value', {
          status: 422,
          details: { reason: code },
        })
      }
      throw error
    }
    await getAudit(ctx).record({
      action: 'master_review.row_edited',
      targetType: table,
      targetId: key,
      details: {
        section,
        before: Object.fromEntries(Object.keys(set).map((c) => [c, before[c] ?? null])),
        after: set,
      },
    })
  })
}

/** Add a GL account from the review page (a posting entry can only point at a GL account that exists). */
export async function createGlAccount(
  ctx: ModuleContext,
  values: { gl: string; seq: string; nameLo: string; nameEn: string },
) {
  const row = {
    gl: parse('gl', 'glOrNull', values.gl),
    seq: parse('seq', 'seqOrNull', values.seq),
    nameLo: parse('nameLo', 'text', values.nameLo),
    nameEn: parse('nameEn', 'text', values.nameEn),
  }
  if (row.gl === null || row.seq === null) throw invalid(row.gl === null ? 'gl' : 'seq')
  await inTransaction(async () => {
    const db = currentDb() as any
    const exists = await db
      .selectFrom('travelGlAccounts')
      .select('gl')
      .where('gl', '=', row.gl)
      .where('seq', '=', row.seq)
      .executeTakeFirst()
    if (exists) {
      throw new AppError('master_review.gl_exists', 'This GL account and SEQ already exist', { status: 409 })
    }
    await db.insertInto('travelGlAccounts').values(row).execute()
    await getAudit(ctx).record({
      action: 'master_review.row_created',
      targetType: 'travel_gl_accounts',
      targetId: `${row.gl}/${row.seq}`,
      details: { section: 'glAccounts', after: row },
    })
  })
}

// Adding rows from the review page.

/** The columns asked for a new row, per section, in form order. */
export const CREATABLE: Record<SectionKey, Record<string, Kind>> = {
  rankMap: { postId: 'int', rankCode: 'code' },
  zones: { code: 'code', kind: 'zoneType', currency: 'currency', nameLo: 'text', nameEn: 'text' },
  countries: { iso2: 'iso2', nameLo: 'text', nameEn: 'text', zoneCode: 'code' },
  borderRoutes: { nameLo: 'text', nameEn: 'text' },
  rates: {
    zoneCode: 'code',
    rankCode: 'code',
    effectiveFrom: 'date',
    daily: 'amount',
    accommodation: 'amount',
    personal: 'amountOrNull',
  },
  flatRates: { key: 'enum', effectiveFrom: 'date', amount: 'amount' },
  advanceBands: { kind: 'enum', effectiveFrom: 'date', minCount: 'count', maxCount: 'countOrNull', amount: 'amount' },
  glAccounts: { gl: 'glOrNull', seq: 'seqOrNull', nameLo: 'text', nameEn: 'text' },
  postingEntries: {
    caseKey: 'enum',
    zoneKind: 'enum',
    component: 'enum',
    side: 'side',
    accountKind: 'enum',
    gl: 'glOrNull',
    seq: 'seqOrNull',
  },
}

/** What the review page needs to draw the "Add row" form of a section. */
export const creatableOf = (section: SectionKey) =>
  Object.entries(CREATABLE[section]).map(([column, kind]) => ({
    column,
    options: KIND_LISTS[kind] ?? (kind === 'enum' ? (ENUMS[column] ?? null) : null),
  }))

function dbRefusal(error: unknown): never {
  const code = (error as { code?: string }).code ?? ''
  if (/^ER_(NO_REFERENCED_ROW|DUP_ENTRY|CHECK_CONSTRAINT|DATA_TOO_LONG|TRUNCATED)/.test(code)) {
    throw new AppError('master_review.invalid_value', 'The database refused this row', {
      status: 422,
      details: { reason: code },
    })
  }
  throw error
}

/**
 * Add one row. Zones are inserted with the next sort order. The rank map, countries, border routes and GL accounts go through the functions of their own pages
 * (HRM position check, history); set rows (rates, flat rates, bands) and posting entries are inserted as given,
 * without the set rules of `/master`. Audited either way.
 */
export async function createRow(ctx: ModuleContext, section: SectionKey, values: Record<string, unknown>) {
  const spec = CREATABLE[section]
  for (const column of Object.keys(values)) if (!spec[column]) throw invalid(column)
  const row: Record<string, string | number | boolean | null> = {}
  for (const [column, kind] of Object.entries(spec)) row[column] = parse(column, kind, values[column])

  if (section === 'glAccounts') {
    return createGlAccount(ctx, row as { gl: string; seq: string; nameLo: string; nameEn: string })
  }
  if (section === 'postingEntries' && (row.accountKind === 'member') !== (row.gl === null || row.seq === null)) {
    throw invalid('gl')
  }
  const audit = (targetId: string) =>
    getAudit(ctx).record({
      action: 'master_review.row_created',
      targetType: SECTIONS[section].table,
      targetId,
      details: { section, after: row },
    })

  try {
    if (section === 'rankMap') {
      await putRankMap(row.postId as number, row.rankCode as string)
      await audit(String(row.postId))
      return
    }
    if (section === 'countries') {
      const created = await createCountry(row as { iso2: string; nameLo: string; nameEn: string; zoneCode: string })
      await audit(created.id)
      return
    }
    if (section === 'borderRoutes') {
      const created = await createBorderRoute(row as { nameLo: string; nameEn: string })
      await audit(String(created.id))
      return
    }
    await inTransaction(async () => {
      const db = currentDb() as any
      const stamp = createdStamp(uuidv7())
      let extra: Record<string, unknown> = { id: stamp.id, createdAt: stamp.createdAt, createdBy: stamp.createdBy }
      if (section === 'zones') {
        // A new zone goes after the others in every zone list.
        const last = await db
          .selectFrom('travelZones')
          .select((eb: any) => eb.fn.max('sortOrder').as('max'))
          .executeTakeFirst()
        await db.insertInto('travelZones').values({ ...row, sortOrder: Number(last?.max ?? 0) + 1 }).execute()
        await audit(String(row.code))
        return
      }
      if (section === 'postingEntries') {
        const last = await db
          .selectFrom('travelPostingEntries')
          .select((eb: any) => eb.fn.max('sortOrder').as('max'))
          .executeTakeFirst()
        extra = { id: stamp.id, sortOrder: Number(last?.max ?? 0) + 1 }
      }
      await db.insertInto(SECTIONS[section].table).values({ ...row, ...extra }).execute()
      await audit(String(row.effectiveFrom ?? row.caseKey ?? ''))
    })
  } catch (error) {
    dbRefusal(error)
  }
}
