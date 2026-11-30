import type { SessionStore } from '@elvine-sk/platform-auth'
import { AppError, ErrorCodes, now } from '@elvine-sk/platform-core'
import { currentDb, isSourceUnavailable, sql } from '@elvine-sk/platform-db'
import { selectableEmployees } from '../hrm/employees.ts'
import { loggedInEids } from '../hrm/logins.ts'

const BATCH = 500

export const SYNC_JOB = 'auth_hrm.sync_sessions'

/**
 * Below `minUsers` signed-in users the guard is off; above it, a run that would sign out more than
 * `maxMissingShare` of them is refused: an emptied or lagging `tb_current_login` must not end everyone's session.
 */
export interface SyncGuard {
  minUsers: number
  maxMissingShare: number
}

const DEFAULT_GUARD: SyncGuard = { minUsers: 10, maxMissingShare: 0.5 }

const norm = (eid: string) => eid.trim().toUpperCase()

const unavailable = (err: unknown) =>
  (err instanceof AppError && err.code === ErrorCodes.sourceUnavailable) || isSourceUnavailable(err)

/**
 * Ends the app sessions of HRM users who logged out of HRM (HRM deletes their `tb_current_login` row on logout and
 * on its 4-hour idle timeout, ຂ6) or who are no longer selectable (deleted, unapproved, not working, subsidiary).
 * Returns how many sessions were revoked. While HRM is unreachable nothing is revoked: the next run catches up.
 * Throws, revoking nothing, when the guard trips; the job then shows as failed.
 */
export async function syncHrmSessions(
  sessions: Pick<SessionStore, 'revoke'>,
  options: { guard?: SyncGuard } = {},
): Promise<number> {
  const guard = options.guard ?? DEFAULT_GUARD
  const active = await currentDb()
    .selectFrom('hrmUserLinks')
    .innerJoin('sessions', 'sessions.userId', 'hrmUserLinks.userId')
    .select(['hrmUserLinks.eid', 'hrmUserLinks.userId', 'sessions.id as sessionId'])
    // TEMPORARY (hrm-password-login): a session opened with the HRM password is not in tb_current_login, so only
    // "no longer selectable" ends it. Remove this column and the `password` handling below with that module.
    .select(sql<number>`EXISTS (SELECT 1 FROM hrm_password_sessions p WHERE p.session_id = sessions.id)`.as('password'))
    .where('sessions.revokedAt', 'is', null)
    .where('sessions.absoluteExpiresAt', '>', now())
    .where('sessions.idleExpiresAt', '>', now())
    .execute()
  const portal = active.filter((r) => !Number(r.password))
  const password = active.filter((r) => Number(r.password))
  const eidsOf = (rows: typeof active) => [...new Set(rows.map((r) => r.eid))]
  const signedIn = eidsOf(portal)
  const all = eidsOf(active)

  const present = new Set<string>()
  const selectable = new Set<string>()
  try {
    for (let i = 0; i < all.length; i += BATCH) {
      const eids = all.slice(i, i + BATCH)
      const portalEids = eids.filter((e) => signedIn.includes(e))
      const [logged, ok] = await Promise.all([
        portalEids.length ? loggedInEids(portalEids) : Promise.resolve(new Set<string>()),
        selectableEmployees().select('hrmEmployee.eid').where('hrmEmployee.eid', 'in', eids).execute(),
      ])
      for (const eid of logged) present.add(norm(eid))
      for (const row of ok) if (row.eid) selectable.add(norm(row.eid))
    }
  } catch (err) {
    if (unavailable(err)) return 0
    throw err
  }

  const keep = (eid: string) => present.has(norm(eid)) && selectable.has(norm(eid))
  const leaving = signedIn.filter((eid) => !keep(eid))
  if (signedIn.length >= guard.minUsers && leaving.length / signedIn.length > guard.maxMissingShare)
    throw new Error(
      `auth-hrm: refusing to sign out ${leaving.length} of ${signedIn.length} HRM users at once; check tb_current_login`,
    )
  // Session by session: a portal session ends on HRM logout or deselection, a password session only on deselection.
  const ending = [
    ...portal.filter((r) => !keep(r.eid)),
    ...password.filter((r) => !selectable.has(norm(r.eid))),
  ]
  let revoked = 0
  for (const row of ending) if (await sessions.revoke(row.sessionId, 'hrm_logout')) revoked++
  return revoked
}
