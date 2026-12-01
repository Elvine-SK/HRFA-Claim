import { now, uuidv7 } from '@elvine-sk/platform-core'
import { createdStamp, currentDb, inTransaction, sql, uuidBin } from '@elvine-sk/platform-db'
import { findEmployee, type HrmEmployee } from '../hrm/employees.ts'
import { hrmError } from './handoff.ts'
import { EMPLOYEE_ROLE_KEY } from './migrations.ts'
import { laoName } from '../../shared/names.ts'

/** The platform user linked to an EID, if any. */
export async function linkedUserId(eid: string): Promise<string | null> {
  const row = await currentDb().selectFrom('hrmUserLinks').select('userId').where('eid', '=', eid).executeTakeFirst()
  return row?.userId ?? null
}

/** The EID linked to a platform user, if any. */
export async function linkedEid(userId: string): Promise<string | null> {
  const row = await currentDb()
    .selectFrom('hrmUserLinks')
    .select('eid')
    .where('userId', '=', uuidBin(userId))
    .executeTakeFirst()
  return row?.eid ?? null
}

/** The selectable HRM employee behind a platform user; `null` for a local user or one HRM no longer lists. */
export async function employeeOfUser(userId: string): Promise<HrmEmployee | null> {
  const eid = await linkedEid(userId)
  return eid ? findEmployee(eid) : null
}

/**
 * The platform user of an HRM employee, created on first use: username = EID, no e-mail, no password, no MFA
 * (HRM's login is the gate), and the `employee` role (ຂ8). Called on every sign-in: an existing user's display
 * name is reset to the HRM title and name.
 */
export async function ensureHrmUser(
  employee: Pick<HrmEmployee, 'eid' | 'nameLao' | 'snameLao'> & { titleLao?: string | null },
): Promise<{ userId: string; created: boolean }> {
  return inTransaction(async () => {
    const displayName = laoName(employee).slice(0, 128) || employee.eid
    const existing = await linkedUserId(employee.eid)
    if (existing) {
      // HRM is the source of the name: every sign-in brings it back to the HRM title and name.
      await currentDb()
        .updateTable('users')
        .set({ displayName, updatedAt: now() })
        .where('id', '=', uuidBin(existing))
        .where('displayName', '<>', displayName)
        .execute()
      return { userId: existing, created: false }
    }
    const id = uuidv7()
    await currentDb()
      .insertInto('users')
      .values({ ...createdStamp(id), username: employee.eid, email: null, displayName, status: 'active' })
      .execute()
      .catch((err: unknown) => {
        // A local account already uses the EID as its username. It is never taken over: an administrator links
        // it (a `hrm_user_links` row) or renames it.
        if ((err as { errno?: number }).errno === 1062)
          throw hrmError('eid_taken', 'Another account already uses this EID as its username')
        throw err
      })
    await currentDb()
      .insertInto('hrmUserLinks')
      .values({ eid: employee.eid, userId: uuidBin(id), createdAt: now(), lastLoginAt: null })
      .execute()
    // A brand-new user has no cached access yet, so a direct insert (as `grantSuper` does) needs no cache bump.
    await sql`INSERT IGNORE INTO user_roles (user_id, role_id, created_at)
      SELECT ${uuidBin(id)}, id, ${now()} FROM roles WHERE \`key\` = ${EMPLOYEE_ROLE_KEY}`.execute(currentDb())
    return { userId: id, created: true }
  })
}
