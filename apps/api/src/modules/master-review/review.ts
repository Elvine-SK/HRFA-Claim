import { createHash } from 'node:crypto'
import { AppError, uuidv7 } from '@elvine-sk/platform-core'
import { currentDb, uuidBin, type DbTables } from '@elvine-sk/platform-db'
import { toIso } from '@elvine-sk/platform-server'
import type { AppTables } from '../../shared/db.ts'
import { employeeOfUser } from '../auth-hrm/users.ts'
import { creatableOf, EDITABLE, rowKeyOf } from './edit.ts'
import { laoName } from '../../shared/names.ts'

interface MasterReviewVotesTable {
  id: string
  section: string
  userId: string
  dataHash: string
  createdAt: Date
}

interface MasterReviewCommentsTable {
  id: string
  section: string
  userId: string
  body: string
  resolved: boolean
  resolvedBy: string | null
  createdAt: Date
}

// The review tables stay out of `shared/db.ts` so the whole review can be removed with this folder.
const db = () =>
  currentDb<
    AppTables &
      DbTables & { masterReviewVotes: MasterReviewVotesTable; masterReviewComments: MasterReviewCommentsTable }
  >()

/** The sections of `/master`, in the order of its cards, with the table each one reads. */
export const SECTIONS = {
  rankMap: { table: 'travelRankMap', edit: '/master/rank-map' },
  // No page of its own on /master: zones are corrected here only.
  zones: { table: 'travelZones', edit: null },
  countries: { table: 'travelCountries', edit: '/master/countries' },
  borderRoutes: { table: 'travelBorderRoutes', edit: '/master/border-routes' },
  rates: { table: 'travelRates', edit: '/master/rates' },
  flatRates: { table: 'travelFlatRates', edit: '/master/flat-rates' },
  advanceBands: { table: 'travelAdvanceBands', edit: '/master/advance-bands' },
  glAccounts: { table: 'travelGlAccounts', edit: '/master/gl-accounts' },
  postingEntries: { table: 'travelPostingEntries', edit: '/master/posting-entries' },
} as const

export type SectionKey = keyof typeof SECTIONS
/** Comment "section" for notes that belong to no section. */
export const GENERAL = 'general'
export const COMMENT_SECTIONS = [...(Object.keys(SECTIONS) as SectionKey[]), GENERAL] as const
export const SECTION_KEYS = Object.keys(SECTIONS) as SectionKey[]

/** Bookkeeping columns: hidden from the reviewers, but still part of the hash. */
const HIDDEN = new Set(['id', 'version', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'deletedAt', 'deletedBy'])

const plain = (value: unknown): string | number | boolean | null => {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (Buffer.isBuffer(value)) return value.toString('hex')
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') return value
  return String(value)
}

/** The section's rows (all columns, in a stable order) and the SHA-256 of them. */
async function snapshot(section: SectionKey) {
  const raw = (await (db() as any).selectFrom(SECTIONS[section].table).selectAll().execute()) as Record<string, unknown>[]
  const rows = raw
    .map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, plain(v)])))
    .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  const hash = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  const columns = rows[0] ? Object.keys(rows[0]).filter((k) => !HIDDEN.has(k)) : []
  // `_key` identifies the row for a quick correction (see edit.ts).
  const shown = rows.map((row) => ({
    ...Object.fromEntries(columns.map((k) => [k, row[k] ?? null])),
    _key: rowKeyOf(section, row),
  }))
  return { hash, columns, rows: shown, all: rows }
}

/**
 * Everything the review collected, for the migration into the app later: each section's table with every column
 * (ids and stamps included), its hash, its votes and comments, and the general comments.
 */
export async function reviewExport(me: string) {
  const { sections, general } = await reviewOverview(me)
  return {
    exportedAt: new Date().toISOString(),
    sections: Object.fromEntries(
      await Promise.all(
        sections.map(async (s) => [
          s.key,
          {
            table: SECTIONS[s.key].table,
            hash: s.hash,
            changedSinceLastVote: s.changed,
            rows: (await snapshot(s.key)).all,
            votes: s.votes,
            staleVotes: s.staleVotes,
            comments: s.comments.map(({ mine: _mine, ...c }) => c),
          },
        ]),
      ),
    ),
    generalComments: general.map(({ mine: _mine, ...c }) => c),
  }
}

/** The Lao name of the HRM employee linked to the user, else the user's display name. */
async function nameOf(userId: string): Promise<string> {
  const employee = await employeeOfUser(userId).catch(() => null)
  if (employee) return laoName(employee)
  const user = await db().selectFrom('users').select('displayName').where('id', '=', uuidBin(userId)).executeTakeFirst()
  return user?.displayName ?? ''
}

export async function reviewOverview(me: string) {
  const votes = await db()
    .selectFrom('masterReviewVotes')
    .select(['section', 'userId', 'dataHash', 'createdAt'])
    .orderBy('createdAt', 'asc')
    .execute()
  const comments = await db()
    .selectFrom('masterReviewComments')
    .select(['id', 'section', 'userId', 'body', 'resolved', 'resolvedBy', 'createdAt'])
    .orderBy('createdAt', 'asc')
    .execute()
  const names = new Map<string, string>()
  const people = [...votes.map((v) => v.userId), ...comments.flatMap((c) => [c.userId, c.resolvedBy ?? c.userId])]
  for (const userId of new Set(people)) names.set(userId, await nameOf(userId))

  const commentsOf = (section: string) =>
    comments
      .filter((c) => c.section === section)
      .map((c) => ({
        id: c.id,
        name: names.get(c.userId) ?? '',
        body: c.body,
        at: toIso(c.createdAt),
        mine: c.userId === me,
        resolved: Boolean(c.resolved),
        resolvedBy: c.resolvedBy ? (names.get(c.resolvedBy) ?? '') : null,
      }))

  const sections = await Promise.all(
    SECTION_KEYS.map(async (key) => {
      const { hash, columns, rows } = await snapshot(key)
      const mine = votes.filter((v) => v.section === key)
      const toVote = (v: (typeof mine)[number]) => ({
        userId: v.userId,
        name: names.get(v.userId) ?? '',
        at: toIso(v.createdAt),
      })
      const current = mine.filter((v) => v.dataHash === hash)
      const stale = mine.filter((v) => v.dataHash !== hash)
      // Changed since the last confirmation: the newest vote was given on other data.
      const changed = mine.length > 0 && mine[mine.length - 1]!.dataHash !== hash
      return {
        key,
        edit: SECTIONS[key].edit,
        editable: Object.keys(EDITABLE[key]),
        creatable: creatableOf(key),
        hash,
        columns,
        rows,
        votes: current.map(toVote),
        staleVotes: stale.map(toVote),
        changed,
        votedByMe: current.some((v) => v.userId === me),
        comments: commentsOf(key),
      }
    }),
  )
  // Comments not about one section: missing master data, or anything else the developers should know.
  return { sections, general: commentsOf(GENERAL) }
}

/** Confirm the section as it is now; `hash` is what the voter saw, refused when the data changed since. */
export async function vote(section: SectionKey, userId: string, hash: string) {
  const now = await snapshot(section)
  if (now.hash !== hash) {
    throw new AppError('master_review.data_changed', 'The data changed since you loaded it; reload and check again', {
      status: 409,
    })
  }
  // Voting twice on the same data keeps the first vote.
  await db()
    .insertInto('masterReviewVotes')
    .ignore()
    .values({ id: uuidBin(uuidv7()) as never, section, userId: uuidBin(userId) as never, dataHash: hash, createdAt: new Date() })
    .execute()
}

/** Take back the user's confirmation of the section's current data. */
export async function unvote(section: SectionKey, userId: string) {
  const { hash } = await snapshot(section)
  await db()
    .deleteFrom('masterReviewVotes')
    .where('section', '=', section)
    .where('userId', '=', uuidBin(userId) as never)
    .where('dataHash', '=', hash)
    .execute()
}

// Comments: notes from the reviewers to the developers.

export async function addComment(section: SectionKey | typeof GENERAL, userId: string, body: string) {
  await db()
    .insertInto('masterReviewComments')
    .values({
      id: uuidBin(uuidv7()) as never,
      section,
      userId: uuidBin(userId) as never,
      body,
      resolved: false,
      resolvedBy: null,
      createdAt: new Date(),
    })
    .execute()
}

async function requireComment(id: string) {
  const row = await db()
    .selectFrom('masterReviewComments')
    .select(['id', 'userId'])
    .where('id', '=', uuidBin(id) as never)
    .executeTakeFirst()
  if (!row) throw new AppError('master_review.comment_not_found', 'Comment not found', { status: 404 })
  return row
}

/** Mark a comment done (or open again); anyone on the review may, typically the developer who handled it. */
export async function resolveComment(id: string, userId: string, resolved: boolean) {
  await requireComment(id)
  await db()
    .updateTable('masterReviewComments')
    .set({ resolved, resolvedBy: resolved ? (uuidBin(userId) as never) : null })
    .where('id', '=', uuidBin(id) as never)
    .execute()
}

/** Only the author deletes a comment. */
export async function deleteComment(id: string, userId: string) {
  const row = await requireComment(id)
  if (row.userId !== userId) {
    throw new AppError('master_review.not_your_comment', 'Only the author can delete this comment', { status: 403 })
  }
  await db().deleteFrom('masterReviewComments').where('id', '=', uuidBin(id) as never).execute()
}
