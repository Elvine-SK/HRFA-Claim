# HRM Password Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff sign in on `/auth/hrm-login` with their Weblocal user or EID and HRM password, checked against `HRM_AUTH_API_URL`, getting the same user and session as the HRM portal sign-in.

**Temporary** (until the HRM portal sign-in, ຂ5, is live): everything lives in its own module `hrm-password-login`, off unless `HRM_AUTH_API_URL` is set; the only change outside it is one marked condition in the logout sync. No commits until the user asks.

**Architecture:** A client in the `hrm-password-login` module calls HRM's login API (MD5 of the password, server side); a new public route reuses the portal sign-in's user provisioning and session creation, records the session in `hrm_password_sessions`, and the every-minute logout sync skips those sessions. A new web page posts to the route.

**Tech Stack:** Hono + zod-openapi (`@elvine-sk/platform-server`), Kysely/MariaDB, Vitest with `TestClient`, Nuxt UI.

**Spec:** `docs/superpowers/specs/2026-11-30-hrm-password-login-design.md`

## Global Constraints

- Never call the real `HRM_AUTH_API_URL` from tests: it is the production login.
- The password and its MD5 never appear in logs, audit details or error details.
- Request body to HRM: `{ "userId": <weblocal user or eid>, "pwd": <MD5 hex of the password> }`, `POST`, JSON.
- HRM success: `{ code: 200, type: string, data: [{ eid, full_name_lao, branch_code, … }] }`; error: `{ code: 403, type: "error", data: "<Lao message>" }`.
- Every UI string in en and lo (`apps/web/i18n/locales/app.*.json`), API messages in the module's `messages`.
- New migration only; never edit `202610200100_auth_hrm_create`.
- Test each route through the HTTP API, including a refusal.

## Review Focus

- HRM answers 200 with an empty `data` array or no `eid`: treat as `auth_hrm.unavailable`, not a crash (Task 1 test).
- HRM hangs: the request ends after `HRM_AUTH_TIMEOUT_MS` with `auth_hrm.unavailable` (Task 1 test).
- User id with spaces or different case (`" 10001 "`): trimmed before sending; EID from HRM is what links the user (Task 2 test).
- Same person signed in by portal and by password: the sync revokes only the portal session (Task 3 test).
- Brute force on one user id from many IPs: the per-user-id limit answers `auth_hrm.rate_limited` (Task 2 test).

---

### Task 1: HRM auth client and config

**Files:**
- Create: `apps/api/src/modules/hrm-password-login/client.ts` (config keys + client)
- Create: `apps/api/src/modules/hrm-password-login/module.ts` (messages; registered in `modules/index.ts`; config merged in `src/app.ts`)
- Modify: `apps/api/.env.example` (document the two variables, response shapes as comments)
- Test: `apps/api/test/auth-hrm-password.test.ts`

**Interfaces:**
- Produces: `verifyHrmPassword(config: { url?: string; timeoutMs: number }, userId: string, password: string): Promise<{ eid: string }>`; throws `AppError` `auth_hrm.bad_password` (status 400, message = HRM's `data` string), `auth_hrm.unavailable` (status 503).
- Produces: `hrmAuthTransport: { fetch: typeof fetch }` (exported object; tests replace `.fetch`).
- Config: `HRM_AUTH_API_URL: z.string().url().optional()`, `HRM_AUTH_TIMEOUT_MS: z.coerce.number().int().positive().default(10000)`.

- [ ] **Step 1: Write failing unit tests** (no DB) in `auth-hrm-password.test.ts`, `describe('verifyHrmPassword')`, with `hrmAuthTransport.fetch` replaced by a fake that records the request:
  - `sends the trimmed user id and the MD5 of the password`: `verifyHrmPassword(cfg, ' 10001 ', 'secret')` → fake receives body `{ userId: '10001', pwd: '5ebe2294ecd0e0f08eab7690d2a6ee69' }`, method `POST`, `content-type: application/json`; resolves `{ eid: '10001' }` from `{ code: 200, type: 'success', data: [{ eid: '10001' }] }`.
  - `refuses a wrong password with HRM's message`: fake answers HTTP 200 or 403 with `{ code: 403, type: 'error', data: 'ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ' }` → rejects `{ code: 'auth_hrm.bad_password', message: 'ຊື່ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ' }`.
  - `is unavailable without a URL, on a network error, a 500, empty data, or a timeout` (5 cases) → `auth_hrm.unavailable`; timeout case: fake never resolves, `timeoutMs: 50`.

- [ ] **Step 2: Run** `cd apps/api && npx vitest run test/auth-hrm-password.test.ts` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `password.ts`: `createHash('md5')`, `AbortSignal.timeout(timeoutMs)`, parse JSON; success when `body.code === 200` and `data[0].eid` is a non-empty string (EID trimmed). Add the config keys; add messages `auth_hrm.bad_password` (en "Wrong user or password", lo "ຊື່ຜູ້ໃຊ້ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ" as fallback when HRM sends no text).

- [ ] **Step 4: Run** the same command — Expected: PASS. Then `pnpm run typecheck` — no errors.


### Task 2: Password sign-in route

**Files:**
- Create: `apps/api/src/modules/hrm-password-login/migrations.ts` (`202611300300_hrm-password-login_create`)
- Create: `apps/api/src/modules/hrm-password-login/routes.ts` (own session code, same steps as the handoff `signIn`; `auth-hrm/routes.ts` untouched)
- Modify: `apps/api/src/modules/hrm-password-login/module.ts` (`publicRoutes: ['POST /auth/hrm/password']`; table type local to the module)
- Test: `apps/api/test/auth-hrm-password.test.ts` (DB part, `describe.skipIf(!dbTestsEnabled)`)

**Interfaces:**
- Consumes: `verifyHrmPassword`, `hrmAuthTransport` (Task 1); `findEmployee`, `ensureHrmUser` (existing).
- Produces: table `hrm_password_sessions (session_id BINARY(16) PK, eid VARCHAR(16) NOT NULL, created_at DATETIME NOT NULL)`; route `POST /auth/hrm/password` body `{ userId: string (1..64), password: string (1..256) }` → `204` + `Set-Cookie` (same attributes as the handoff), errors as JSON `AppError` (400 `bad_password` / `not_selectable` / `account_inactive`, 429 `rate_limited`, 503 `unavailable`).
- Rate limits: `hrm-password:ip:<ip>` 300 per 600 s; `hrm-password:user:<lowercased trimmed userId>` 10 per 600 s.
- Audit: `auth.hrm.login` / `auth.hrm.user_created` details `{ eid, method: 'password' }`; `auth.hrm.failed` details `{ code, method: 'password' }` (no user id, no password).

- [ ] **Step 1: Write failing HTTP tests** (fake transport answering by user id; fixture EIDs `10001` selectable, an EID absent from the fixture HRM):
  - `signs in a staff member and opens a session`: POST → 204; `GET /auth/session` → `authenticated: true`, user `username === '10001'`; a `hrm_password_sessions` row exists for that session.
  - `refuses a wrong password` → 400 `auth_hrm.bad_password`, no session.
  - `refuses an EID that HRM's database does not know` → 400 `auth_hrm.not_selectable`.
  - `answers 503 when HRM's login API is down` → `auth_hrm.unavailable`.
  - `limits attempts per user id` → the 11th wrong attempt for `'10001'` within the window → 429.
  - `rejects an empty body` → 422.

- [ ] **Step 2: Run** `RUN_DB_TESTS=1 npx vitest run test/auth-hrm-password.test.ts` (TEST_DATABASE_URL on :3308) — Expected: FAIL (404 on the route).

- [ ] **Step 3: Implement** the migration, the table type, `openSession` (shared with the handoff `signIn`, which keeps its own behaviour and audit details `{ eid }`), and the route; the password session row is inserted in the same transaction as the session.

- [ ] **Step 4: Run** the new tests and `test/auth-hrm.test.ts` (handoff unchanged) — Expected: PASS. `pnpm run typecheck`.


### Task 3: Logout sync skips password sessions

**Files:**
- Modify: `apps/api/src/modules/auth-hrm/logout-sync.ts`
- Mark the new condition `// TEMPORARY (hrm-password-login): remove with that module`
- Test: `apps/api/test/auth-hrm.test.ts` (sync describe)

**Interfaces:**
- Changes: `syncHrmSessions(sessions: Pick<SessionStore, 'revoke'>, options?)`: considers only active sessions without a `hrm_password_sessions` row; revokes each such session of a leaving user with `sessions.revoke(sessionId, 'hrm_logout')`; returns the number of sessions revoked. Guard counts users as before.

- [ ] **Step 1: Write the failing test** `keeps a password session when the user is not in tb_current_login`: user `10002` (no `tb_current_login` row) signs in by handoff and by password (fake transport) → `syncHrmSessions` returns 1; the password client is still authenticated, the handoff client is not.

- [ ] **Step 2: Run** `RUN_DB_TESTS=1 npx vitest run test/auth-hrm.test.ts` — Expected: the new test FAILS (both sessions revoked).

- [ ] **Step 3: Implement** the change (left join `hrm_password_sessions`, `where session_id is null`, select session ids).

- [ ] **Step 4: Run** the whole `auth-hrm.test.ts` — Expected: PASS (existing sync tests keep their counts).


### Task 4: Login page and docs

**Files:**
- Create: `apps/web/app/pages/auth/hrm-login.vue`
- Modify: `apps/web/i18n/locales/app.en.json`, `app.lo.json` (`hrmLogin.*`)
- Modify: `HANDOFF.md` (TEMPORARY section with removal steps + top reminder; `HRM_AUTH_API_URL`; optional `HRM_LOGIN_URL=<APP_ORIGIN>/auth/hrm-login`)
- Run: `pnpm run openapi`, `cd apps/web && pnpm run api:types`

**Interfaces:**
- Consumes: `POST /auth/hrm/password` (Task 2).
- Page: `definePageMeta({ layout: 'auth', auth: 'guest', title: 'hrmLogin.title' })`, like `pages/auth/sign-in.vue`; fields user id (autocomplete `username`) and password (`current-password`); on 204 refresh the session (`useSession()`) and go to `safeRedirect(route.query.redirect)` or `/`; API message shown in a `UAlert`; a link to `/auth/sign-in` for administrators.

- [ ] **Step 1: Implement** the page and strings (keys: `title`, `subtitle`, `userId`, `userIdHint` "Weblocal user or EID", `password`, `submit`, `adminLink`).

- [ ] **Step 2: Run** `pnpm run typecheck` and `npx vitest run test/web-locales.test.ts` in `apps/api` — Expected: PASS.

- [ ] **Step 3: Check in the browser** (user's running servers): `/auth/hrm-login` renders in lo and en; a wrong password shows the error. Do not sign in with a real account unless the user does it.

