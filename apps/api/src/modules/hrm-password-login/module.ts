import { AUDIT } from '@elvine-sk/platform-audit'
import { AUTH } from '@elvine-sk/platform-auth'
import { AUTHORIZATION_ADMIN } from '@elvine-sk/platform-authorization'
import { AppError, ErrorCodes, now } from '@elvine-sk/platform-core'
import { currentDb, getContext, inTransaction, uuidBin } from '@elvine-sk/platform-db'
import { createRoute, defineModule, ErrorSchema, errorResponses, jsonBody, jsonContent, z } from '@elvine-sk/platform-server'
import { hrmError } from '../auth-hrm/handoff.ts'
import { ensureHrmUser } from '../auth-hrm/users.ts'
import { findEmployee } from '../hrm/employees.ts'
import { verifyHrmPassword } from './client.ts'
import { hrmPasswordLoginMigrations, MASTER_REVIEWER_ROLE_KEY } from './migrations.ts'

/** Per IP: generous, a branch signs in from one address. Per user id: strict, against password guessing. */
const RATE_IP = { limit: 300, windowSeconds: 600 }
const RATE_USER = { limit: 10, windowSeconds: 600 }

const Body = z
  .object({ userId: z.string().trim().min(1).max(64), password: z.string().min(1).max(256) })
  .openapi('HrmPasswordSignIn')

/**
 * TEMPORARY (until the HRM portal sign-in, ຂ5, is live at HRM): sign-in with the Weblocal user or EID and the HRM
 * password, checked by HRM's login API (`HRM_AUTH_API_URL`; off without it). Same user and session as the portal
 * sign-in of `auth-hrm`; the session is listed in `hrm_password_sessions` so the logout sync leaves it alone.
 * Remove: see HANDOFF.md "TEMPORARY: HRM password login".
 */
export const hrmPasswordLoginModule = defineModule({
  name: 'hrm-password-login',
  dependsOn: ['auth', 'authorization', 'audit', 'hrm', 'auth-hrm'],
  migrations: hrmPasswordLoginMigrations,
  publicRoutes: ['POST /auth/hrm/password'],
  // No translation for `auth_hrm.bad_password` on purpose: the platform would show it instead of HRM's own message
  // (wrong password, locked account, …), which the client puts in the error.
  routes: (api, ctx) => {
    const auth = () => ctx.services.get(AUTH)
    const audit = () => ctx.services.get(AUDIT)

    api.openapi(
      createRoute({
        method: 'post',
        path: '/auth/hrm/password',
        tags: ['HRM sign-in'],
        summary: 'Sign in with the Weblocal user or EID and the HRM password (temporary)',
        request: jsonBody(Body),
        responses: {
          204: { description: 'Signed in; the session cookie is set' }, ...errorResponses(400, 422, 429),
          503: jsonContent(ErrorSchema, 'HRM is unavailable'),
        },
      }),
      async (c) => {
        const { userId, password } = c.req.valid('json')
        try {
          await ctx.rateLimiter.enforce([
            { bucket: `hrm-password:ip:${getContext().ip ?? 'unknown'}`, rule: RATE_IP },
            { bucket: `hrm-password:user:${userId.toLowerCase()}`, rule: RATE_USER },
          ])
          const { eid } = await verifyHrmPassword(
            { url: ctx.config.HRM_AUTH_API_URL as string | undefined, timeoutMs: Number(ctx.config.HRM_AUTH_TIMEOUT_MS ?? 10_000) },
            userId,
            password,
            // Why HRM could not be used (status, answer shape, network error), never the password or the answer data.
            (problem) => c.var.log.warn({ hrmAuth: problem }, 'hrm password sign-in: HRM login API unusable'),
          )
          const employee = await findEmployee(eid)
          if (!employee) throw hrmError('not_selectable', 'Your HRM record does not allow access to this system')
          const previous = c.var.auth?.kind === 'session' ? c.var.auth.sessionId : undefined
          const session = await inTransaction(async () => {
            const { userId: id, created } = await ensureHrmUser(employee)
            const user = await auth().findUserById(id)
            if (!user || user.status !== 'active') throw hrmError('account_inactive', 'This account is not active')
            if (previous) await auth().sessions.revoke(previous, 'replaced')
            // Staff signed in this way may check and correct the master data (temporary review). Kept if held.
            await ctx.services.get(AUTHORIZATION_ADMIN).grantRolesAsSystem(id, [MASTER_REVIEWER_ROLE_KEY])
            const opened = await auth().sessions.create(user, 'active', false)
            await currentDb()
              .insertInto('hrmPasswordSessions' as never)
              .values({ sessionId: uuidBin(opened.id), eid: employee.eid, createdAt: now() } as never)
              .execute()
            await currentDb().updateTable('users').set({ lastLoginAt: now() }).where('id', '=', uuidBin(id)).execute()
            await currentDb().updateTable('hrmUserLinks').set({ lastLoginAt: now() }).where('eid', '=', employee.eid).execute()
            const actor = { type: 'user' as const, id }
            if (created)
              await audit().record({
                action: 'auth.hrm.user_created',
                actor,
                targetType: 'user',
                targetId: id,
                details: { eid: employee.eid, method: 'password' },
              })
            await audit().record({
              action: 'auth.hrm.login',
              actor,
              targetType: 'user',
              targetId: id,
              details: { eid: employee.eid, method: 'password' },
            })
            return opened
          })
          c.header('Cache-Control', 'no-store')
          c.header('Set-Cookie', `${auth().settings.cookieName}=${session.token}; Path=/; HttpOnly; Secure; SameSite=Lax`)
          return c.body(null, 204)
        } catch (err) {
          const code =
            err instanceof AppError
              ? err.code === ErrorCodes.rateLimited
                ? 'auth_hrm.rate_limited'
                : err.code
              : 'auth_hrm.failed'
          if (code === 'auth_hrm.failed') c.var.log.error({ err }, 'hrm password sign-in failed')
          // No user id, no password in the audit: only what went wrong.
          await audit()
            .record({ action: 'auth.hrm.failed', actor: { type: 'system', id: null }, details: { code, method: 'password' } })
            .catch((e: unknown) => c.var.log.error({ err: e }, 'hrm password sign-in: audit failed'))
          throw err
        }
      },
    )
  },
})
