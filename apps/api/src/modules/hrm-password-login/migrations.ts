import { uuidv7 } from '@elvine-sk/platform-core'
import { createTable, datetimeType, sql, uuidBin, uuidType, type Kysely, type MigrationSet } from '@elvine-sk/platform-db'

/** Granted at every HRM password sign-in, so staff can check and correct the master data (temporary review). */
export const MASTER_REVIEWER_ROLE_KEY = 'master_reviewer'

/**
 * TEMPORARY: the sessions opened with the HRM password (the logout sync of `auth-hrm` does not check them against
 * `tb_current_login`) and the role those users get. To remove the module, add a migration here that drops the
 * table and deletes the role (its `user_roles` and `role_permissions` rows first).
 */
export const hrmPasswordLoginMigrations: MigrationSet = {
  '202611300300_hrm-password-login_create': {
    async up(db: Kysely<any>) {
      await createTable(db, 'hrm_password_sessions')
        .addColumn('session_id', uuidType, (c) => c.primaryKey().notNull())
        .addColumn('eid', sql`varchar(16)`, (c) => c.notNull())
        .addColumn('created_at', datetimeType, (c) => c.notNull())
        .execute()
    },
  },

  '202611300400_hrm-password-login_reviewer_role': {
    async up(db: Kysely<any>) {
      const id = uuidv7()
      const now = new Date()
      await db
        .insertInto('roles')
        .values({
          id: uuidBin(id),
          key: MASTER_REVIEWER_ROLE_KEY,
          name: 'Master data reviewer',
          description: 'Temporary: every staff member signed in with the HRM password may check and correct the travel master data.',
          is_super: 0,
          is_system: 0,
          created_at: now,
          updated_at: now,
        })
        .execute()
      await db
        .insertInto('role_permissions')
        .values({ role_id: uuidBin(id), permission_key: 'travel_master.manage' })
        .execute()
    },
  },
}
